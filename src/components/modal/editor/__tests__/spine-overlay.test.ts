import type { BezierConfig } from '#lib/types.js';
import { computeSpinePlacement, Q_CAP, type ReachAt } from '#lib/spine/spine-placement.js';
import { generateDefaultGlobuleConfig } from '#lib/shades-config.js';
import { buildPrototypeAt } from '#lib/generate-shape.js';
import { spinePlacementInput } from '#lib/spine/spine-input.js';
import {
	appendTangentCurve,
	spineGuard,
	spineLevelLines,
	withSpineEdit,
	withSpineSeeded
} from '../spine-overlay';

type P = [number, number];

const bezier = (p0: P, p1: P, p2: P, p3: P): BezierConfig => ({
	type: 'BezierConfig',
	points: [p0, p1, p2, p3].map(([x, y]) => ({
		type: 'PointConfig2' as const,
		x,
		y
	})) as BezierConfig['points']
});

const line = (a: P, b: P): BezierConfig =>
	bezier(
		a,
		[a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3],
		[a[0] + (2 * (b[0] - a[0])) / 3, a[1] + (2 * (b[1] - a[1])) / 3],
		b
	);

const straight = [line([0, -100], [0, 100])];
/** A quarter turn of radius 8 between straight runs. */
const K = 0.5522847498;
const R = 8;
const tight = [
	line([0, -100], [0, 0]),
	bezier([0, 0], [0, K * R], [R - K * R, R], [R, R]),
	line([R, R], [R + 100, R])
];

const reachAt: ReachAt = () => ({ plus: 20, minus: 10 });

describe('spineLevelLines', () => {
	it('lines span the ring across the spine', () => {
		const spine = { type: 'SpineCurveConfig' as const, angle: 0, curves: straight };
		const placement = computeSpinePlacement({ spine, reachAt, divisions: 5, referenceV: 1 });
		const lines = spineLevelLines(placement, reachAt);
		expect(lines).toHaveLength(6);
		for (const { a, b } of lines) {
			expect(a.y).toBeCloseTo(b.y, 6);
			expect(a.x).toBeCloseTo(-10, 6);
			expect(b.x).toBeCloseTo(20, 6);
		}
	});
});

describe('spineGuard', () => {
	const guard = spineGuard({ reachAt, divisions: 10, angle: 0, referenceV: 1 });

	it('guard scores minQ', () => {
		const bad = guard(tight);
		expect(bad.ok).toBe(false);
		expect(bad.score).toBeLessThan(Q_CAP);
		const good = guard(straight);
		expect(good.ok).toBe(true);
		expect(good.score).toBeGreaterThanOrEqual(Q_CAP);
	});
});

describe('withSpineSeeded', () => {
	const globule = () => generateDefaultGlobuleConfig();

	it('seeds a missing spine from the silhouette', () => {
		const g = { ...globule(), spineCurveConfig: undefined } as unknown as ReturnType<
			typeof globule
		>;
		const seeded = withSpineSeeded(g);
		expect(seeded.spineCurveConfig.curves.length).toBeGreaterThan(0);
	});

	it('leaves an existing spine untouched', () => {
		const g = globule();
		expect(withSpineSeeded(g)).toBe(g);
	});

	it('returns the globule unchanged without a silhouette', () => {
		const g = {
			...globule(),
			spineCurveConfig: undefined,
			silhouetteConfig: undefined
		} as unknown as ReturnType<typeof globule>;
		expect(withSpineSeeded(g)).toBe(g);
	});
});

describe('appendTangentCurve', () => {
	const endTangent = (curve: BezierConfig) => {
		const [, , p2, p3] = curve.points;
		const len = Math.hypot(p3.x - p2.x, p3.y - p2.y);
		return { x: (p3.x - p2.x) / len, y: (p3.y - p2.y) / len };
	};
	const startTangent = (curve: BezierConfig) => {
		const [p0, p1] = curve.points;
		const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
		return { x: (p1.x - p0.x) / len, y: (p1.y - p0.y) / len };
	};

	it('continues along the end tangent, step long, handles at thirds', () => {
		const curves = [bezier([0, 0], [0, 10], [10, 20], [20, 20])];
		const result = appendTangentCurve(curves, 30);
		expect(result).toHaveLength(2);
		expect(curves).toHaveLength(1);
		const [p0, p1, p2, p3] = result[1].points;
		expect(p0).toMatchObject({ x: 20, y: 20 });
		const before = endTangent(result[0]);
		const after = startTangent(result[1]);
		expect(after.x).toBeCloseTo(before.x, 9);
		expect(after.y).toBeCloseTo(before.y, 9);
		expect(p1.x).toBeCloseTo(30, 9);
		expect(p2.x).toBeCloseTo(40, 9);
		expect(p3.x).toBeCloseTo(50, 9);
		expect(p3.y).toBeCloseTo(20, 9);
		expect(result[0].points[3].pointType).toBe('smooth');
		expect(p0.pointType).toBe('smooth');
	});

	it('falls back past a collapsed end handle', () => {
		const curves = [bezier([0, 0], [0, -10], [0, -20], [0, -20])];
		const [p0, , , p3] = appendTangentCurve(curves, 5)[1].points;
		expect(p3.x - p0.x).toBeCloseTo(0, 9);
		expect(p3.y - p0.y).toBeCloseTo(-5, 9);
	});

	it('leaves an empty run alone', () => {
		expect(appendTangentCurve([], 5)).toEqual([]);
	});

	it('the guard accepts it on a straight default spine', () => {
		const g = generateDefaultGlobuleConfig();
		const globule = {
			...g,
			levelConfig: {
				...g.levelConfig,
				silhouetteSampleMethod: { method: 'spineCurve' as const, divisions: 10 }
			}
		};
		const { spine, ...input } = spinePlacementInput(globule, buildPrototypeAt(globule));
		const guard = spineGuard({ ...input, angle: spine.angle });
		const appended = appendTangentCurve(spine.curves, 13);
		expect(guard(appended).ok).toBe(true);
	});
});

describe('withSpineEdit', () => {
	const bend = (spine: { curves: BezierConfig[] }) => ({
		...spine,
		curves: spine.curves.map((c) => ({
			...c,
			points: c.points.map((p, i) =>
				i === 1 ? { ...p, x: p.x + 10 } : p
			) as BezierConfig['points']
		}))
	});

	it('applies the edit and switches sampling to Follow Spine, keeping divisions', () => {
		const g = generateDefaultGlobuleConfig();
		const divisions = g.levelConfig.silhouetteSampleMethod.divisions;
		expect(g.levelConfig.silhouetteSampleMethod.method).not.toBe('spineCurve');
		const edited = withSpineEdit(g, (spine) => bend(spine) as typeof spine);
		expect(edited.levelConfig.silhouetteSampleMethod).toEqual({ method: 'spineCurve', divisions });
		expect(edited.spineCurveConfig.curves[0].points[1].x).toBe(
			g.spineCurveConfig.curves[0].points[1].x + 10
		);
	});

	it('seeds a missing spine before editing it', () => {
		const g = { ...generateDefaultGlobuleConfig(), spineCurveConfig: undefined } as never;
		const edited = withSpineEdit(g, (spine) => ({ ...spine, angle: 1 }));
		expect(edited.spineCurveConfig.angle).toBe(1);
		expect(edited.spineCurveConfig.curves).toHaveLength(1);
		expect(edited.levelConfig.silhouetteSampleMethod.method).toBe('spineCurve');
	});

	it('keeps an existing Follow Spine method and its minInsideGap', () => {
		const g = generateDefaultGlobuleConfig();
		const following = {
			...g,
			levelConfig: {
				...g.levelConfig,
				silhouetteSampleMethod: { method: 'spineCurve' as const, divisions: 7, minInsideGap: 0.4 }
			}
		};
		const edited = withSpineEdit(following, (spine) => ({ ...spine, angle: 0.5 }));
		expect(edited.levelConfig.silhouetteSampleMethod).toEqual({
			method: 'spineCurve',
			divisions: 7,
			minInsideGap: 0.4
		});
	});

	it('returns the globule unchanged without a silhouette or spine', () => {
		const g = {
			...generateDefaultGlobuleConfig(),
			spineCurveConfig: undefined,
			silhouetteConfig: undefined
		} as never;
		expect(withSpineEdit(g, (spine) => spine)).toBe(g);
	});
});
