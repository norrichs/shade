import type { BezierConfig, SpineCurveConfig } from '#lib/types.js';
import {
	buildSpineCurve,
	computeSpinePlacement,
	Q_CAP,
	type ReachAt,
	type SpinePlacement
} from '../spine-placement';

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

const spine = (curves: BezierConfig[]): SpineCurveConfig => ({
	type: 'SpineCurveConfig',
	angle: 0,
	curves
});

const constReach =
	(r: number): ReachAt =>
	() => ({ plus: r, minus: r });

/**
 * Straight lead-in up to (0,0), a quarter-circle-like cubic spanning 100 to (100,100), straight lead-out.
 * Handles of 62 (a true circle uses 55.2) keep curvature continuous inside the bend and q ≥ f at both
 * joins, so the midpoint estimate Δs·q_mid of the inside gap is accurate; q bottoms out near 0.39.
 */
const bendSpine = (handle = 62): SpineCurveConfig =>
	spine([
		line([0, -100], [0, 0]),
		bezier([0, 0], [0, handle], [100 - handle, 100], [100, 100]),
		line([100, 100], [200, 100])
	]);

/** Quarter circle of radius R from (0,0) heading up to (R,R) heading +u, with straight lead-in/out. */
const K = 0.5522847498;
const arcSpine = (R: number): SpineCurveConfig =>
	spine([
		line([0, -100], [0, 0]),
		bezier([0, 0], [0, K * R], [R - K * R, R], [R, R]),
		line([R, R], [R + 100, R])
	]);

/** Independent q(s) estimate from the curve itself: 1 − reach·|κ|, κ by central difference of the tangent angle. */
const qAt = (config: SpineCurveConfig, reach: number, s: number): number => {
	const curve = buildSpineCurve(config);
	const L = curve.getLength();
	const h = L / 400;
	const a = Math.max(0, s - h);
	const b = Math.min(L, s + h);
	const ta = curve.getTangentAt(a / L);
	const tb = curve.getTangentAt(b / L);
	let dTheta = Math.atan2(tb.y, tb.x) - Math.atan2(ta.y, ta.x);
	while (dTheta > Math.PI) dTheta -= 2 * Math.PI;
	while (dTheta < -Math.PI) dTheta += 2 * Math.PI;
	return 1 - reach * Math.abs(dTheta / (b - a));
};

const expectWellFormed = (placement: SpinePlacement, divisions: number) => {
	const { levels, length } = placement;
	expect(levels).toHaveLength(divisions + 1);
	expect(levels[0].s).toBe(0);
	expect(levels[divisions].s).toBe(length);
	for (let i = 1; i < levels.length; i++) expect(levels[i].s).toBeGreaterThan(levels[i - 1].s);
};

describe('computeSpinePlacement', () => {
	it('straight spine spaces levels evenly', () => {
		const placement = computeSpinePlacement({
			spine: spine([line([0, 65], [0, -65])]),
			reachAt: constReach(20),
			divisions: 10
		});
		expect(placement.length).toBeCloseTo(130, 6);
		expect(placement.levels).toHaveLength(11);
		placement.levels.forEach((level, i) => {
			expect(Math.abs(level.s - (i * 130) / 10)).toBeLessThan(1e-6);
			expect(Math.abs(level.phi)).toBeLessThan(1e-6);
			expect(Math.abs(level.t - i / 10)).toBeLessThan(1e-6);
		});
		expect(placement.valid).toBe(true);
	});

	it('level points are exact curve points at s', () => {
		const config = bendSpine();
		const placement = computeSpinePlacement({
			spine: config,
			reachAt: constReach(20),
			divisions: 13
		});
		const curve = buildSpineCurve(config);
		placement.levels.forEach((level) => {
			const exact = curve.getPointAt(level.s / placement.length);
			expect(level.point.distanceTo(exact)).toBeLessThan(1e-9);
		});
	});

	it('bend keeps the inside gap at f of the base spacing', () => {
		const config = bendSpine();
		const reach = 50;
		const f = 0.6;
		const placement = computeSpinePlacement({
			spine: config,
			referenceV: 1,
			reachAt: constReach(reach),
			divisions: 20,
			minInsideGap: f
		});
		const { levels } = placement;
		const pairs = levels.slice(1).map((level, i) => {
			const a = levels[i].s;
			const b = level.s;
			return {
				ds: b - a,
				qa: qAt(config, reach, a),
				qb: qAt(config, reach, b),
				qMid: qAt(config, reach, (a + b) / 2)
			};
		});
		// The fixture must actually bend past f, and still have straight-enough stretches.
		expect(Math.min(...pairs.map((p) => p.qMid))).toBeLessThan(f);
		const straight = pairs.filter((p) => p.qa >= f && p.qb >= f && p.qMid >= f);
		expect(straight.length).toBeGreaterThan(0);
		const base = Math.min(...straight.map((p) => p.ds));
		for (const p of pairs) {
			expect(p.ds * p.qMid).toBeGreaterThanOrEqual(f * base - 1e-2 * base);
		}
	});

	it('true quarter circle keeps the integrated inside gap at f of the base spacing', () => {
		// A true circle has a curvature jump at each join, where Δs·q_mid is a poor estimate; integrate q instead.
		const config = arcSpine(100);
		const reach = 50;
		const f = 0.6;
		const { levels } = computeSpinePlacement({
			spine: config,
			referenceV: 1,
			reachAt: constReach(reach),
			divisions: 20,
			minInsideGap: f
		});
		const insideGap = (a: number, b: number) => {
			const steps = 200;
			let sum = 0;
			for (let j = 0; j < steps; j++) sum += qAt(config, reach, a + ((j + 0.5) * (b - a)) / steps);
			return (sum * (b - a)) / steps;
		};
		const gaps = levels.slice(1).map((l, i) => ({
			ds: l.s - levels[i].s,
			inside: insideGap(levels[i].s, l.s)
		}));
		const base = Math.min(...gaps.filter((g) => g.inside >= g.ds * (1 - 1e-9)).map((g) => g.ds));
		for (const g of gaps) expect(g.inside).toBeGreaterThanOrEqual(f * base - 1e-2 * base);
	});

	it('outside opens on the bend', () => {
		const placement = computeSpinePlacement({
			spine: bendSpine(),
			referenceV: 1,
			reachAt: constReach(50),
			divisions: 20,
			minInsideGap: 0.6
		});
		const gaps = placement.levels.slice(1).map((l, i) => l.s - placement.levels[i].s);
		expect(Math.max(...gaps)).toBeGreaterThan(Math.min(...gaps) * 1.05);
	});

	it('continuous in control points', () => {
		const a = bendSpine();
		const b = bendSpine();
		b.curves[1].points[1] = { ...b.curves[1].points[1], y: b.curves[1].points[1].y + 1e-4 };
		const input = {
			reachAt: constReach(50),
			divisions: 20,
			minInsideGap: 0.6,
			referenceV: 1 as const
		};
		const pa = computeSpinePlacement({ ...input, spine: a });
		const pb = computeSpinePlacement({ ...input, spine: b });
		const ds = pa.levels.map((l, i) => Math.abs(l.s - pb.levels[i].s));
		const dphi = pa.levels.map((l, i) => Math.abs(l.phi - pb.levels[i].phi));
		expect(Math.max(...ds)).toBeLessThan(1e-2);
		expect(Math.max(...dphi)).toBeLessThan(1e-3);
	});

	it('too-tight bend is invalid but finite', () => {
		const R = 30;
		const placement = computeSpinePlacement({
			spine: arcSpine(R),
			referenceV: 1,
			reachAt: constReach(50),
			divisions: 20
		});
		expect(placement.valid).toBe(false);
		expect(placement.minQ).toBeLessThan(Q_CAP);
		expect(placement.violations.length).toBeGreaterThan(0);
		// The bend runs from s = 100 to 100 + πR/2; allow a couple of samples of slop.
		const slop = (2 * placement.length) / 200;
		for (const [from, to] of placement.violations) {
			expect(from).toBeLessThanOrEqual(to);
			expect(from).toBeGreaterThanOrEqual(100 - slop);
			expect(to).toBeLessThanOrEqual(100 + (Math.PI * R) / 2 + slop);
		}
		for (const level of placement.levels) {
			expect(Number.isFinite(level.s)).toBe(true);
			expect(Number.isFinite(level.t)).toBe(true);
			expect(Number.isFinite(level.phi)).toBe(true);
		}
		expectWellFormed(placement, 20);
	});

	it('kink is invalid', () => {
		const placement = computeSpinePlacement({
			spine: spine([line([0, 0], [0, 50]), line([0, 50], [50, 50])]),
			reachAt: constReach(10),
			divisions: 10
		});
		expect(placement.valid).toBe(false);
	});

	it('degenerate spine', () => {
		const placement = computeSpinePlacement({
			spine: spine([line([3, 4], [3, 4])]),
			reachAt: constReach(10),
			divisions: 4
		});
		expect(placement.valid).toBe(true);
		expect(placement.levels).toHaveLength(5);
		placement.levels.forEach((level, i) => {
			expect(level.t).toBe(i / 4);
			expect(level.phi).toBe(0);
			expect(level.point.x).toBe(3);
			expect(level.point.y).toBe(4);
		});
	});

	it('extreme divisions', () => {
		for (const divisions of [1, 200]) {
			const placement = computeSpinePlacement({
				spine: bendSpine(),
				referenceV: 1,
				reachAt: constReach(50),
				divisions,
				minInsideGap: 0.6
			});
			expectWellFormed(placement, divisions);
		}
	});

	it('inside reach follows the rotated ring through a 90° bend', () => {
		// Spine goes up, then turns clockwise toward +u: the inside of the bend is the ring's +d side
		// all the way through, because the ring rotates rigidly with the tangent.
		const R = 50;
		const tightPlus = computeSpinePlacement({
			spine: arcSpine(R),
			referenceV: 1,
			reachAt: () => ({ plus: 45, minus: 5 }),
			divisions: 10
		});
		expect(tightPlus.valid).toBe(false);
		// The violation covers the end of the bend, where phi ≈ −π/2, not just its first half.
		const lateBend = 100 + ((Math.PI * R) / 2) * 0.85;
		expect(tightPlus.violations.some(([a, b]) => a <= lateBend && lateBend <= b)).toBe(true);

		const tightMinus = computeSpinePlacement({
			spine: arcSpine(R),
			referenceV: 1,
			reachAt: () => ({ plus: 5, minus: 45 }),
			divisions: 10
		});
		expect(tightMinus.valid).toBe(true);
		const end = tightMinus.levels[tightMinus.levels.length - 1];
		expect(end.phi).toBeCloseTo(-Math.PI / 2, 2);
	});

	it('dragging the start tangent past horizontal never makes levels jump', () => {
		const dragged = (handleV: number) =>
			spine([bezier([0, 0], [10, handleV], [40, -30], [40, -70]), line([40, -70], [40, -130])]);
		const place = (handleV: number) =>
			computeSpinePlacement({
				spine: dragged(handleV),
				reachAt: () => ({ plus: 20, minus: 5 }),
				divisions: 20
			});
		let previous = place(1);
		for (let step = 1; step <= 100; step++) {
			const next = place(1 - step * 0.02);
			const ds = next.levels.map((l, i) => Math.abs(l.s - previous.levels[i].s));
			const dphi = next.levels.map((l, i) => Math.abs(l.phi - previous.levels[i].phi));
			expect(Math.max(...ds)).toBeLessThan(1e-2);
			expect(Math.max(...dphi)).toBeLessThan(1e-2);
			previous = next;
		}
	});

	describe('corners between curves', () => {
		const deg = Math.PI / 180;
		/** Straight down 65, then 65 more turned by `angle`. */
		const corner = (angle: number) =>
			spine([
				line([0, 0], [0, -65]),
				line([0, -65], [65 * Math.sin(angle), -65 - 65 * Math.cos(angle)])
			]);
		const place = (config: SpineCurveConfig, r = 5) =>
			computeSpinePlacement({ spine: config, reachAt: constReach(r), divisions: 10 });

		it('a 10° corner is invalid, with a violation at the join', () => {
			const placement = place(corner(10 * deg));
			expect(placement.length).toBeCloseTo(130, 3);
			expect(placement.valid).toBe(false);
			expect(placement.violations.some(([a, b]) => a <= 65 + 1e-6 && 65 - 1e-6 <= b)).toBe(true);
		});

		it('a smooth join has no join violation', () => {
			const placement = computeSpinePlacement({
				spine: bendSpine(),
				referenceV: 1,
				reachAt: constReach(50),
				divisions: 20
			});
			expect(placement.valid).toBe(true);
			expect(placement.violations).toEqual([]);
		});

		it('a smaller corner gives a higher minQ', () => {
			const small = place(corner(5 * deg));
			const large = place(corner(10 * deg));
			expect(Number.isFinite(small.minQ)).toBe(true);
			expect(small.minQ).toBeGreaterThan(large.minQ);
		});

		it('corners do not change placement', () => {
			const placement = place(corner(10 * deg));
			const gaps = placement.levels.slice(1).map((l, i) => l.s - placement.levels[i].s);
			expect(Math.min(...gaps)).toBeGreaterThan(0);
			expect(placement.levels.every((l) => Number.isFinite(l.s) && Number.isFinite(l.phi))).toBe(
				true
			);
		});
	});

	it('a zero-length middle curve falls back to neighbouring tangents', () => {
		const placement = computeSpinePlacement({
			spine: spine([line([0, 65], [0, 0]), line([0, 0], [0, 0]), line([0, 0], [0, -65])]),
			reachAt: () => ({ plus: 20, minus: 5 }),
			divisions: 10
		});
		expect(placement.length).toBeCloseTo(130, 6);
		expect(placement.valid).toBe(true);
		expect(placement.violations).toEqual([]);
		placement.levels.forEach((level, i) => {
			expect(Math.abs(level.s - i * 13)).toBeLessThan(1e-6);
			expect(Math.abs(level.phi)).toBeLessThan(1e-6);
			expect(level.tangent.length()).toBeCloseTo(1, 9);
			expect(Number.isFinite(level.point.x) && Number.isFinite(level.point.y)).toBe(true);
		});
	});
});

describe('heightAt: levels keep the silhouette height', () => {
	// A rim that curls back past both ends: height runs 0 → −0.1 → … → 1.1 → 1.
	const curled = (t: number) => t - 0.2 * Math.sin(Math.PI * 2 * t);
	const straightDown = spine([line([0, 65], [0, -65])]);

	it('sits each level at heightAt(t)·length, t evenly spaced on a straight spine', () => {
		const placement = computeSpinePlacement({
			spine: straightDown,
			reachAt: constReach(10),
			divisions: 20,
			heightAt: curled
		});
		placement.levels.forEach((level, i) => {
			expect(level.t).toBeCloseTo(i / 20, 9);
			expect(level.s).toBeCloseTo(curled(level.t) * placement.length, 9);
			// Straight down from y 65: the level's v is 65 − s, wherever s falls, ends included.
			expect(level.point.y).toBeCloseTo(65 - level.s, 6);
			expect(level.point.x).toBeCloseTo(0, 9);
		});
		expect(Math.min(...placement.levels.map((l) => l.s))).toBeLessThan(0);
		expect(Math.max(...placement.levels.map((l) => l.s))).toBeGreaterThan(placement.length);
	});

	it('continues the spine straight along its end tangents past either end', () => {
		// Bends right then heads straight down-right at its end: tangent there is (1, -1)/√2.
		const bent = spine([bezier([0, 65], [0, 20], [20, 0], [65, -45])]);
		const placement = computeSpinePlacement({
			spine: bent,
			reachAt: constReach(0),
			divisions: 40,
			heightAt: (t) => t * 1.2
		});
		const end = buildSpineCurve(bent).getPointAt(1);
		const past = placement.levels.filter((l) => l.s > placement.length);
		expect(past.length).toBeGreaterThan(0);
		past.forEach((level) => {
			const run = level.s - placement.length;
			expect(level.point.x).toBeCloseTo(end.x + run / Math.SQRT2, 3);
			expect(level.point.y).toBeCloseTo(end.y - run / Math.SQRT2, 3);
			// Rotation carries on unchanged: the end tangent (1, -1)/√2 is π/4 from straight down.
			expect(level.phi).toBeCloseTo(Math.PI / 4, 3);
		});
	});

	it('defaults to arc length when heightAt is omitted', () => {
		const a = computeSpinePlacement({ spine: straightDown, reachAt: constReach(5), divisions: 10 });
		const b = computeSpinePlacement({
			spine: straightDown,
			reachAt: constReach(5),
			divisions: 10,
			heightAt: (t) => t
		});
		expect(b.levels.map((l) => l.s)).toEqual(a.levels.map((l) => l.s));
	});
});
