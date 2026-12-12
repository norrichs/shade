import { describe, it, expect } from '@jest/globals';
import type { BezierConfig, PointConfig2 } from '#lib/types.js';
import {
	allPointsInUnitSquare,
	guardAccepts,
	lockEndPoints,
	neighborPointMatch,
	pointOnRay,
	radialEndLock,
	type CurveGuard
} from '../../../../components/modal/editor/path-editor';
import { makeOutline, nearestOnOutline, type Outline, type Vec } from '../../outline';
import { sampleBezier } from '../fit-segment';
import { automatch, type AutomatchResult } from '../automatch';

// ---------------------------------------------------------------- fixtures

const pt = (p: Vec): PointConfig2 => ({ type: 'PointConfig2', x: p.x, y: p.y });

/** A run through `anchors` with straight-ish handles at a third of each chord. */
const runThrough = (anchors: Vec[], closed = false): BezierConfig[] => {
	const nodes = closed ? [...anchors, anchors[0]] : anchors;
	const curves: BezierConfig[] = [];
	for (let i = 0; i + 1 < nodes.length; i++) {
		const a = nodes[i];
		const b = nodes[i + 1];
		curves.push({
			type: 'BezierConfig',
			points: [
				pt(a),
				pt({ x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }),
				pt({ x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3 }),
				pt(b)
			]
		});
	}
	return curves;
};

const polar = (r: number, degrees: number, c: Vec = { x: 0, y: 0 }): Vec => ({
	x: c.x + r * Math.cos((degrees * Math.PI) / 180),
	y: c.y + r * Math.sin((degrees * Math.PI) / 180)
});

const circleOutline = (r: number, n = 720, c: Vec = { x: 0, y: 0 }): Outline =>
	makeOutline(
		Array.from({ length: n }, (_, i) => polar(r, (i / n) * 360, c)),
		true
	);

/** Samples a polyline through `corners` with ~`step` spacing, corners included. */
const polyline = (corners: Vec[], closed: boolean, step = 2): Outline => {
	const nodes = closed ? [...corners, corners[0]] : corners;
	const points: Vec[] = [];
	for (let i = 0; i + 1 < nodes.length; i++) {
		const a = nodes[i];
		const b = nodes[i + 1];
		const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
		for (let k = 0; k < n; k++)
			points.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
	}
	if (!closed) points.push(nodes[nodes.length - 1]);
	return makeOutline(points, closed);
};

const anchors = (curves: BezierConfig[]): Vec[] => [
	...curves.map((c) => c.points[0]),
	curves[curves.length - 1].points[3]
];

const allPoints = (curves: BezierConfig[]) => curves.flatMap((c) => c.points);

const ok = (result: AutomatchResult) => {
	if (!result.ok) throw new Error(`automatch failed: ${result.reason}`);
	return result;
};

/** Max distance from points along the outline to the fitted curve. */
const hausdorffOutlineToCurve = (o: Outline, curves: BezierConfig[]) => {
	const curvePoints = curves.flatMap((c) =>
		sampleBezier(c.points as unknown as [Vec, Vec, Vec, Vec], 200)
	);
	const polylineOfCurve = makeOutline(curvePoints, false);
	return Math.max(...o.points.map((p) => nearestOnOutline(polylineOfCurve, p).distance));
};

const expectSameShape = (input: BezierConfig[], output: BezierConfig[]) => {
	expect(output).toHaveLength(input.length);
	for (const curve of output) {
		for (const p of curve.points) {
			expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
		}
	}
};

/** Signed angular travel through the anchors, in degrees (+ = counter-clockwise). */
const angularTravel = (points: Vec[]) => {
	let total = 0;
	for (let i = 1; i < points.length; i++) {
		let d = Math.atan2(points[i].y, points[i].x) - Math.atan2(points[i - 1].y, points[i - 1].x);
		while (d > Math.PI) d -= 2 * Math.PI;
		while (d < -Math.PI) d += 2 * Math.PI;
		total += d;
	}
	return (total * 180) / Math.PI;
};

// ---------------------------------------------------------------- closed runs

describe('automatch: closed runs', () => {
	it('fits a 4-curve loop to a circle, keeping node order', () => {
		const input = runThrough(
			[10, 100, 190, 280].map((a) => polar(80, a)),
			true
		);
		const result = ok(automatch({ curves: input, outline: circleOutline(100) }));
		expectSameShape(input, result.curves);
		expect(result.rms).toBeLessThan(0.5);
		expect(result.corners).toEqual([false, false, false, false]);
		const out = result.curves;
		expect(out[0].points[0]).toEqual(out[3].points[3]);
		// Still one counter-clockwise lap, in the same order.
		expect(angularTravel(anchors(out))).toBeCloseTo(360, -1);
		for (const p of anchors(out)) expect(Math.hypot(p.x, p.y)).toBeCloseTo(100, 0);
		// Every joint is smooth on both sides.
		for (const c of out) {
			expect(c.points[0].pointType).toBe('smooth');
			expect(c.points[3].pointType).toBe('smooth');
		}
	});

	it('fits a loop drawn the other way round the outline', () => {
		const input = runThrough(
			[280, 190, 100, 10].map((a) => polar(80, a)),
			true
		);
		const result = ok(automatch({ curves: input, outline: circleOutline(100) }));
		expect(result.rms).toBeLessThan(0.5);
		expect(angularTravel(anchors(result.curves))).toBeCloseTo(-360, -1);
	});

	it('detects square corners', () => {
		const square = polyline(
			[
				{ x: -100, y: -100 },
				{ x: 100, y: -100 },
				{ x: 100, y: 100 },
				{ x: -100, y: 100 }
			],
			true
		);
		const input = runThrough(
			[
				{ x: -90, y: -100 },
				{ x: 100, y: -88 },
				{ x: 88, y: 100 },
				{ x: -100, y: 92 }
			],
			true
		);
		const result = ok(automatch({ curves: input, outline: square }));
		expect(result.corners).toEqual([true, true, true, true]);
		expect(result.rms).toBeLessThan(1);
		for (const p of anchors(result.curves)) {
			expect(Math.abs(Math.abs(p.x) - 100)).toBeLessThan(1);
			expect(Math.abs(Math.abs(p.y) - 100)).toBeLessThan(1);
		}
		for (const c of result.curves) expect(c.points[0].pointType).toBe('angled');
	});

	it('mixes corners and smooth nodes on a D shape', () => {
		const arc = Array.from({ length: 181 }, (_, i) => polar(100, -90 + i));
		const d = makeOutline(
			[...arc, ...Array.from({ length: 99 }, (_, i) => ({ x: 0, y: 98 - i * 2 }))],
			true
		);
		const input = runThrough([polar(95, -85), polar(95, -30), polar(95, 30), polar(95, 85)], true);
		const result = ok(automatch({ curves: input, outline: d }));
		expect(result.corners).toEqual([true, false, false, true]);
		expect(result.rms).toBeLessThan(1);
	});
});

// ---------------------------------------------------------------- open runs

describe('automatch: open runs', () => {
	const sCurve = makeOutline(
		sampleBezier(
			[
				{ x: 0, y: 0 },
				{ x: 100, y: 150 },
				{ x: 200, y: -150 },
				{ x: 300, y: 0 }
			],
			400
		),
		false
	);

	it('snaps the ends to their nearest points and spreads bunched inner anchors over the stretch', () => {
		const input = runThrough([
			{ x: -5, y: 5 },
			{ x: 20, y: 30 },
			{ x: 40, y: 50 },
			{ x: 305, y: -5 }
		]);
		const result = ok(automatch({ curves: input, outline: sCurve }));
		expectSameShape(input, result.curves);
		const a = anchors(result.curves);
		const start = nearestOnOutline(sCurve, input[0].points[0]).point;
		const end = nearestOnOutline(sCurve, input[2].points[3]).point;
		expect(Math.hypot(a[0].x - start.x, a[0].y - start.y)).toBeLessThan(1e-6);
		expect(Math.hypot(a[3].x - end.x, a[3].y - end.y)).toBeLessThan(1e-6);
		expect(hausdorffOutlineToCurve(sCurve, result.curves)).toBeLessThan(2);
		// Anchors stay in order along x.
		for (let i = 1; i < a.length; i++) expect(a[i].x).toBeGreaterThan(a[i - 1].x);
	});

	it('picks the arc of a closed outline that holds the inner anchors', () => {
		// The ends project onto the 720-gon slightly off its vertices, hence 0.1.
		const input = runThrough([polar(90, 0), polar(90, 90), polar(90, 180)]);
		const result = ok(automatch({ curves: input, outline: circleOutline(100) }));
		for (const p of anchors(result.curves)) expect(p.y).toBeGreaterThan(-0.1);
		expect(result.rms).toBeLessThan(0.5);
		const below = runThrough([polar(90, 0), polar(90, -90), polar(90, 180)]);
		const flipped = ok(automatch({ curves: below, outline: circleOutline(100) }));
		for (const p of anchors(flipped.curves)) expect(p.y).toBeLessThan(0.1);
		expect(anchors(flipped.curves)[1].y).toBeCloseTo(-100, 0);
	});
});

// ---------------------------------------------------------------- constraints

describe('automatch: constraints', () => {
	it('respects lockEndPoints', () => {
		const input = runThrough([
			{ x: 0, y: 0 },
			{ x: 0.5, y: 0.3 },
			{ x: 1, y: 1 }
		]);
		const outline = polyline(
			[
				{ x: 0, y: 0.1 },
				{ x: 0.6, y: 0.2 },
				{ x: 1, y: 0.9 }
			],
			false,
			0.01
		);
		const result = ok(automatch({ curves: input, outline, limits: [lockEndPoints] }));
		const a = anchors(result.curves);
		expect(a[0]).toMatchObject({ x: 0, y: 0 });
		expect(a[2]).toMatchObject({ x: 1, y: 1 });
	});

	it('respects allPointsInUnitSquare', () => {
		const input = runThrough(
			[
				{ x: 0.1, y: 0.5 },
				{ x: 0.5, y: 0.9 },
				{ x: 0.9, y: 0.5 },
				{ x: 0.5, y: 0.1 }
			],
			true
		);
		const result = ok(
			automatch({
				curves: input,
				outline: circleOutline(0.6, 720, { x: 0.5, y: 0.5 }),
				limits: [allPointsInUnitSquare]
			})
		);
		for (const p of allPoints(result.curves)) {
			expect(p.x).toBeGreaterThanOrEqual(0);
			expect(p.x).toBeLessThanOrEqual(1);
			expect(p.y).toBeGreaterThanOrEqual(0);
			expect(p.y).toBeLessThanOrEqual(1);
		}
	});

	it('keeps a radial wedge run on its rays', () => {
		const wedge = Math.PI / 3;
		const input = runThrough([pointOnRay(90, 0), pointOnRay(95, wedge / 2), pointOnRay(90, wedge)]);
		const result = ok(
			automatch({
				curves: input,
				outline: circleOutline(100),
				wedgeAngle: wedge,
				limits: [radialEndLock(wedge), neighborPointMatch]
			})
		);
		const a = anchors(result.curves);
		expect(a[0].x).toBeCloseTo(0, 6);
		expect(a[0].y).toBeCloseTo(100, 0);
		expect(Math.atan2(-a[2].x, a[2].y)).toBeCloseTo(wedge, 6);
		expect(result.rms).toBeLessThan(0.5);
	});

	it('fits a lateral half (wedge π) with both ends on the mirror axis', () => {
		const input = runThrough([
			pointOnRay(80, 0),
			pointOnRay(80, Math.PI / 2),
			pointOnRay(80, Math.PI)
		]);
		const result = ok(
			automatch({
				curves: input,
				outline: circleOutline(100),
				wedgeAngle: Math.PI,
				limits: [radialEndLock(Math.PI, { coupleRadius: false }), neighborPointMatch]
			})
		);
		const a = anchors(result.curves);
		expect(a[0].x).toBeCloseTo(0, 6);
		expect(a[2].x).toBeCloseTo(0, 6);
		expect(a[0].y).toBeCloseTo(100, 0);
		expect(a[2].y).toBeCloseTo(-100, 0);
		expect(a[1].x).toBeLessThan(0);
	});

	it('honours a guard by backing off', () => {
		const maxY = (curves: BezierConfig[]) => Math.max(...allPoints(curves).map((p) => p.y));
		const guard: CurveGuard = (curves) => ({
			score: -Math.max(maxY(curves) - 50, 0),
			ok: maxY(curves) <= 50
		});
		const input = runThrough(
			[0, 90, 180, 270].map((a) => polar(30, a)),
			true
		);
		expect(guard(input).ok).toBe(true);
		const result = ok(automatch({ curves: input, outline: circleOutline(100), guard }));
		expect(guardAccepts(guard, input)(result.curves)).toBe(true);
		// It still moved toward the template.
		expect(Math.hypot(result.curves[0].points[0].x, result.curves[0].points[0].y)).toBeGreaterThan(
			30
		);
	});
});

// ---------------------------------------------------------------- failures and robustness

describe('automatch: failure modes', () => {
	it('refuses a wedge the template does not span', () => {
		const input = runThrough([pointOnRay(90, 0), pointOnRay(90, Math.PI / 3)]);
		const result = automatch({
			curves: input,
			outline: circleOutline(100, 360, { x: 500, y: 500 }),
			wedgeAngle: Math.PI / 3
		});
		expect(result).toEqual({ ok: false, reason: 'wedge-not-spanned' });
	});

	it('stays finite with locked ends far from the template and zero-length handles', () => {
		const input: BezierConfig[] = [
			{
				type: 'BezierConfig',
				points: [pt({ x: 0, y: 0 }), pt({ x: 0, y: 0 }), pt({ x: 1, y: 1 }), pt({ x: 1, y: 1 })]
			},
			{
				type: 'BezierConfig',
				points: [pt({ x: 1, y: 1 }), pt({ x: 1, y: 1 }), pt({ x: 2, y: 0 }), pt({ x: 2, y: 0 })]
			}
		];
		const result = ok(
			automatch({
				curves: input,
				outline: circleOutline(50, 360, { x: 500, y: 500 }),
				limits: [lockEndPoints]
			})
		);
		expectSameShape(input, result.curves);
		const a = anchors(result.curves);
		expect(a[0]).toMatchObject({ x: 0, y: 0 });
		expect(a[2]).toMatchObject({ x: 2, y: 0 });
		expect(Number.isFinite(result.rms)).toBe(true);
	});

	it('refuses an outline with no length', () => {
		const input = runThrough([
			{ x: 0, y: 0 },
			{ x: 1, y: 1 }
		]);
		expect(automatch({ curves: input, outline: makeOutline([{ x: 3, y: 3 }], false) })).toEqual({
			ok: false,
			reason: 'outline-too-short'
		});
		expect(
			automatch({
				curves: input,
				outline: makeOutline(
					[
						{ x: 3, y: 3 },
						{ x: 3, y: 3 }
					],
					false
				)
			})
		).toEqual({ ok: false, reason: 'outline-too-short' });
	});

	it('does not mutate its input', () => {
		const input = runThrough(
			[10, 100, 190, 280].map((a) => polar(80, a)),
			true
		);
		const copy = JSON.parse(JSON.stringify(input));
		automatch({ curves: input, outline: circleOutline(100) });
		expect(input).toEqual(copy);
	});

	it('fits a 12-curve loop to a 2000-point outline quickly', () => {
		const input = runThrough(
			Array.from({ length: 12 }, (_, i) => polar(90 + (i % 2) * 5, i * 30 + 7)),
			true
		);
		const outline = circleOutline(100, 2000);
		automatch({ curves: input, outline }); // warm up the JIT
		const start = performance.now();
		const result = ok(automatch({ curves: input, outline }));
		const elapsed = performance.now() - start;
		expect(result.rms).toBeLessThan(0.5);
		expect(elapsed).toBeLessThan(300);
	});
});
