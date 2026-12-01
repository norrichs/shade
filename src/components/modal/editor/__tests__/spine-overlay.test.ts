import type { BezierConfig } from '#lib/types.js';
import { computeSpinePlacement, Q_CAP, type ReachAt } from '#lib/spine/spine-placement.js';
import { generateDefaultGlobuleConfig } from '#lib/shades-config.js';
import { spineGuard, spineLevelLines, withSpineSeeded } from '../spine-overlay';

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
