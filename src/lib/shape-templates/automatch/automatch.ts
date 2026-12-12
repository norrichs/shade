/**
 * Automatch: fit an existing curve run to a template outline without adding,
 * removing or reordering nodes.
 *
 * Everything is in MODEL space. The optimizer is staged:
 *
 * 1. **Stretch.** Pick the part of the outline the run should cover: the wedge
 *    between the symmetry rays, the whole loop for a closed run, or (open run)
 *    the stretch between the end anchors' nearest points that holds the inner
 *    anchors.
 * 2. **Initialize** (the spec's option A). Each anchor becomes an arc-length
 *    parameter on the stretch: its projection, put in order and spaced, then
 *    pulled onto a nearby template corner if there is one.
 * 3. **Slide** (option B). Anchors slide along the stretch one at a time
 *    (golden-section search). Each candidate re-fits the two neighbouring
 *    segments' handles in closed form (`fitHandles`), with tangents taken from
 *    the template: one-sided at corners, shared (so collinear) at smooth
 *    nodes. The cost is fit error plus a mild pull toward the starting place.
 * 4. **Assemble.** Build the curves, replay them through the editor's limits
 *    (`constrainCurves`), re-fit handles to wherever the limits put the
 *    anchors, and back off by interpolation until the editor's guard accepts.
 */
import type { BezierConfig, PointConfig2 } from '#lib/types.js';
import {
	guardAccepts,
	type CurveGuard,
	type LimitFunction
} from '../../../components/modal/editor/path-editor';
import {
	clipOutlineToWedge,
	makeOutline,
	nearestOnOutline,
	pointAt,
	reverseOutline,
	subOutline,
	tangentAt,
	turningAngle,
	type Outline,
	type Vec
} from '../outline';
import { constrainCurves, isClosedRun } from './constrain';
import { fitHandles, sampleBezier } from './fit-segment';

export type AutomatchOptions = {
	/** A node becomes a corner when the outline turns more than this (radians). Default 35°. */
	cornerAngle?: number;
	/** Slide sweeps over all nodes. Default 40. */
	maxIterations?: number;
	/** Pull toward each node's starting place on the stretch. Default 0.002. */
	regularization?: number;
	/** Smallest gap between neighbouring nodes, as a fraction of the stretch. Default 0.02. */
	minSpacing?: number;
};

export type AutomatchInput = {
	curves: BezierConfig[];
	outline: Outline;
	closed?: boolean;
	/** The symmetry wedge the run authors (radial, radial-lateral, lateral). */
	wedgeAngle?: number;
	limits?: LimitFunction[];
	guard?: CurveGuard;
	options?: AutomatchOptions;
};

export type AutomatchFailure = 'outline-too-short' | 'wedge-not-spanned' | 'guard-rejected-all';

export type AutomatchResult =
	| { ok: true; curves: BezierConfig[]; rms: number; iterations: number; corners: boolean[] }
	| { ok: false; reason: AutomatchFailure };

const DEFAULTS = {
	cornerAngle: (35 * Math.PI) / 180,
	maxIterations: 40,
	regularization: 0.002,
	minSpacing: 0.02
};

const SEGMENT_SAMPLES = 48;
const GOLDEN_STEPS = 14;
const GOLDEN = (Math.sqrt(5) - 1) / 2;
const EPS = 1e-12;

type Frame = { p: Vec; outTan: Vec; inTan: Vec; corner: boolean };

const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
const neg = (a: Vec): Vec => ({ x: -a.x, y: -a.y });
const normalize = (v: Vec): Vec => {
	const l = Math.hypot(v.x, v.y);
	return l > EPS ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
};

const signedArea = (points: Vec[]) => {
	let area = 0;
	for (let i = 0; i < points.length; i++) {
		const a = points[i];
		const b = points[(i + 1) % points.length];
		area += a.x * b.y - b.x * a.y;
	}
	return area / 2;
};

const runAnchors = (curves: BezierConfig[], closed: boolean): Vec[] => {
	const anchors = curves.map((c) => ({ x: c.points[0].x, y: c.points[0].y }));
	if (!closed) {
		const end = curves[curves.length - 1].points[3];
		anchors.push({ x: end.x, y: end.y });
	}
	return anchors;
};

const curveSamples = (curves: BezierConfig[], perCurve: number): Vec[] =>
	curves.flatMap((c) => sampleBezier(c.points as unknown as [Vec, Vec, Vec, Vec], perCurve));

/** Which way round is the shorter forward walk from a to b on a closed outline? */
const forwardSpan = (o: Outline, a: number, b: number) =>
	(((b - a) % o.length) + o.length) % o.length;

/**
 * The stretch to fit, oriented so arc length increases with node order. Open
 * runs get an open stretch from the first anchor's place to the last's.
 */
const chooseStretch = (
	outline: Outline,
	curves: BezierConfig[],
	closed: boolean,
	wedgeAngle: number | undefined
): Outline | AutomatchFailure => {
	if (wedgeAngle !== undefined)
		return clipOutlineToWedge(outline, wedgeAngle) ?? 'wedge-not-spanned';

	if (closed) {
		const loop = outline.closed ? outline : makeOutline(outline.points, true);
		const runArea = signedArea(curveSamples(curves, 8));
		return Math.sign(runArea) === Math.sign(signedArea(loop.points)) || runArea === 0
			? loop
			: reverseOutline(loop);
	}

	const anchors = runAnchors(curves, false);
	const first = anchors[0];
	const last = anchors[anchors.length - 1];
	if (!outline.closed) {
		const ta = nearestOnOutline(outline, first).t;
		const tb = nearestOnOutline(outline, last).t;
		return ta <= tb
			? subOutline(outline, ta, tb)
			: subOutline(reverseOutline(outline), outline.length - ta, outline.length - tb);
	}

	// A closed outline under an open run: of the two arcs between the ends'
	// places, take the one holding the inner anchors (or, with none, the
	// middle of the curve).
	const ta = nearestOnOutline(outline, first).t;
	const tb = nearestOnOutline(outline, last).t;
	const inner = anchors.slice(1, -1);
	const probes = inner.length
		? inner
		: [sampleBezier(curves[0].points as unknown as [Vec, Vec, Vec, Vec], 3)[1]];
	const span = forwardSpan(outline, ta, tb);
	// Both ends land on the same place (a run that nearly closes, or a template
	// far away): cover the whole loop, starting there.
	if (span <= outline.length * 1e-6 || span >= outline.length * (1 - 1e-6)) {
		return subOutline(outline, ta, ta + outline.length);
	}
	const votes = probes.reduce((sum, p) => {
		const along = forwardSpan(outline, ta, nearestOnOutline(outline, p).t);
		return sum + (along <= span ? 1 : -1);
	}, 0);
	if (votes >= 0) return subOutline(outline, ta, ta + span);
	const reversed = reverseOutline(outline);
	const ra = forwardSpan(outline, ta, 0);
	return subOutline(reversed, ra, ra + (outline.length - span));
};

/** Outline vertices where it turns sharply, merged to one per corner. */
const findCorners = (o: Outline, cornerAngle: number): number[] => {
	const window = o.length * 0.01;
	const flagged = o.points.map((_, i) => turningAngle(o, o.cum[i], window));
	const corners: number[] = [];
	for (let i = 0; i < flagged.length; i++) {
		if (flagged[i] <= cornerAngle) continue;
		const prev = flagged[(i - 1 + flagged.length) % flagged.length];
		const next = flagged[(i + 1) % flagged.length];
		// Keep only the local maximum of a cluster.
		if (flagged[i] >= prev && flagged[i] > next) corners.push(o.cum[i]);
	}
	return corners;
};

export const automatch = (input: AutomatchInput): AutomatchResult => {
	const { curves, outline, wedgeAngle, guard } = input;
	const limits = input.limits ?? [];
	const options = { ...DEFAULTS, ...input.options };
	const closed = isClosedRun(curves, input.closed) && wedgeAngle === undefined;

	if (curves.length === 0 || outline.points.length < 2 || outline.length <= EPS) {
		return { ok: false, reason: 'outline-too-short' };
	}
	const stretchOrFailure = chooseStretch(outline, curves, closed, wedgeAngle);
	if (typeof stretchOrFailure === 'string') return { ok: false, reason: stretchOrFailure };
	const S = stretchOrFailure;
	const L = S.length;
	if (!(L > EPS)) return { ok: false, reason: 'outline-too-short' };

	const nodeCount = closed ? curves.length : curves.length + 1;
	const gap = Math.min(options.minSpacing * L, L / (nodeCount * 2));
	const corners = findCorners(S, options.cornerAngle);

	// ---- initialize
	const t = initialParams(S, runAnchors(curves, closed), closed, gap);
	snapToCorners(t, corners, closed, L, gap);
	const t0 = [...t];

	// Bounds and neighbours, with a closed run's wrap made explicit.
	const prevT = (j: number) => (j > 0 ? t[j - 1] : closed ? t[nodeCount - 1] - L : -Infinity);
	const nextT = (j: number) => (j < nodeCount - 1 ? t[j + 1] : closed ? t[0] + L : Infinity);
	const windowAt = (j: number, tj: number) => {
		const room = Math.min(tj - prevT(j), nextT(j) - tj);
		return Math.max(Math.min(0.02 * L, 0.4 * room), L * 1e-6);
	};

	const frameAt = (j: number, tj: number): Frame => {
		const p = pointAt(S, tj);
		const w = windowAt(j, tj);
		if (!closed && j === 0) {
			return { p, outTan: tangentAt(S, tj, 1, w), inTan: { x: 0, y: 0 }, corner: false };
		}
		if (!closed && j === nodeCount - 1) {
			return { p, outTan: { x: 0, y: 0 }, inTan: neg(tangentAt(S, tj, -1, w)), corner: false };
		}
		const before = tangentAt(S, tj, -1, w);
		const after = tangentAt(S, tj, 1, w);
		const corner = turningAngle(S, tj, w) > options.cornerAngle;
		if (corner) return { p, outTan: after, inTan: neg(before), corner };
		const shared = normalize(add(before, after));
		const tangent = shared.x === 0 && shared.y === 0 ? after : shared;
		return { p, outTan: tangent, inTan: neg(tangent), corner };
	};

	const segmentSamples = (ta: number, tb: number): Vec[] =>
		Array.from({ length: SEGMENT_SAMPLES }, (_, k) =>
			pointAt(S, ta + ((tb - ta) * k) / (SEGMENT_SAMPLES - 1))
		);

	/** Squared fit error of one segment, weighted by its share of the stretch. */
	const segmentCost = (a: Frame, b: Frame, ta: number, tb: number) => {
		const fit = fitHandles(segmentSamples(ta, tb), a.p, b.p, a.outTan, b.inTan);
		return ((fit.rmsError * fit.rmsError) / (L * L)) * ((tb - ta) / L);
	};

	const frames: Frame[] = t.map((tj, j) => frameAt(j, tj));
	const segmentsOf = (j: number): number[] =>
		closed
			? [(j - 1 + nodeCount) % nodeCount, j]
			: [j - 1, j].filter((s) => s >= 0 && s < curves.length);
	const segmentEnds = (s: number) => {
		const a = s;
		const b = (s + 1) % nodeCount;
		const ta = t[a];
		const tb = closed && b === 0 ? t[0] + L : t[b];
		return { a, b, ta, tb };
	};

	const localCost = (j: number, tj: number) => {
		const saved = t[j];
		const savedFrame = frames[j];
		t[j] = tj;
		frames[j] = frameAt(j, tj);
		let cost = options.regularization * ((tj - t0[j]) / L) ** 2;
		for (const s of segmentsOf(j)) {
			const { a, b, ta, tb } = segmentEnds(s);
			cost += segmentCost(frames[a], frames[b], ta, tb);
		}
		t[j] = saved;
		frames[j] = savedFrame;
		return cost;
	};

	const totalCost = () => {
		let cost = 0;
		for (let s = 0; s < curves.length; s++) {
			const { a, b, ta, tb } = segmentEnds(s);
			cost += segmentCost(frames[a], frames[b], ta, tb);
		}
		return cost;
	};

	// ---- slide
	const movable = Array.from({ length: nodeCount }, (_, j) => j).filter(
		(j) => closed || (j > 0 && j < nodeCount - 1)
	);
	let iterations = 0;
	let previous = totalCost();
	for (; iterations < options.maxIterations && movable.length > 0; iterations++) {
		for (const j of movable) {
			const lo = prevT(j) + gap;
			const hi = nextT(j) - gap;
			if (!(hi > lo)) continue;
			let bestT = t[j];
			let best = localCost(j, bestT);
			const consider = (candidate: number) => {
				const c = localCost(j, candidate);
				if (c < best - 1e-18) {
					best = c;
					bestT = candidate;
				}
			};
			consider(goldenSection((x) => localCost(j, x), lo, hi));
			for (const corner of corners) {
				for (const lap of closed ? [-L, 0, L] : [0]) {
					const c = corner + lap;
					if (c > lo && c < hi) consider(c);
				}
			}
			t[j] = bestT;
			frames[j] = frameAt(j, bestT);
			// Neighbours' windows depend on this node's place.
			for (const s of segmentsOf(j)) {
				const { a, b } = segmentEnds(s);
				frames[a] = frameAt(a, t[a]);
				frames[b] = frameAt(b, t[b]);
			}
		}
		const current = totalCost();
		if (previous - current <= 1e-6 * Math.max(previous, EPS)) {
			iterations++;
			break;
		}
		previous = current;
	}

	// ---- assemble
	const cornersOut = frames.map((f) => f.corner);
	const candidate = assemble(curves, frames, closed, limits, (s) => {
		const { ta, tb } = segmentEnds(s);
		return segmentSamples(ta, tb);
	});
	const accepted = guardStep(curves, candidate, guard, limits, closed);
	if (!accepted) return { ok: false, reason: 'guard-rejected-all' };

	return {
		ok: true,
		curves: accepted,
		rms: twoWayRms(accepted, S),
		iterations,
		corners: cornersOut
	};
};

/** Anchor projections, put in order with at least `gap` between them. */
const initialParams = (S: Outline, anchors: Vec[], closed: boolean, gap: number): number[] => {
	const L = S.length;
	const n = anchors.length;
	if (!closed) {
		const t = anchors.map((a) => nearestOnOutline(S, a).t);
		t[0] = 0;
		t[n - 1] = L;
		for (let j = 1; j < n - 1; j++) t[j] = Math.max(t[j], t[j - 1] + gap);
		for (let j = n - 2; j > 0; j--) t[j] = Math.min(t[j], t[j + 1] - gap);
		return t;
	}
	const raw = anchors.map((a) => nearestOnOutline(S, a).t);
	const t = [raw[0]];
	for (let j = 1; j < n; j++) t.push(t[j - 1] + forwardSpan(S, raw[j - 1], raw[j]));
	// A scrambled order would need more than one lap: spread evenly instead.
	if (t[n - 1] - t[0] >= L - gap) return Array.from({ length: n }, (_, j) => raw[0] + (j * L) / n);
	for (let j = 1; j < n; j++) t[j] = Math.max(t[j], t[j - 1] + gap);
	return t;
};

/** Pull each node onto the nearest template corner that is nearer to it than to any other node. */
const snapToCorners = (t: number[], corners: number[], closed: boolean, L: number, gap: number) => {
	const n = t.length;
	const movable = (j: number) => closed || (j > 0 && j < n - 1);
	const taken = new Set<number>();
	for (let j = 0; j < n; j++) {
		if (!movable(j)) continue;
		const prev = j > 0 ? t[j - 1] : closed ? t[n - 1] - L : -Infinity;
		const next = j < n - 1 ? t[j + 1] : closed ? t[0] + L : Infinity;
		const lo = (prev + t[j]) / 2;
		const hi = (t[j] + next) / 2;
		let best: number | undefined;
		corners.forEach((corner, k) => {
			if (taken.has(k)) return;
			for (const lap of closed ? [-L, 0, L] : [0]) {
				const c = corner + lap;
				if (c <= lo || c >= hi || c <= prev + gap || c >= next - gap) continue;
				if (best === undefined || Math.abs(c - t[j]) < Math.abs(best - t[j])) {
					best = c;
					taken.add(k);
				}
			}
		});
		if (best !== undefined) t[j] = best;
	}
};

const goldenSection = (f: (x: number) => number, lo: number, hi: number): number => {
	let a = lo;
	let b = hi;
	let c = b - GOLDEN * (b - a);
	let d = a + GOLDEN * (b - a);
	let fc = f(c);
	let fd = f(d);
	for (let i = 0; i < GOLDEN_STEPS; i++) {
		if (fc < fd) {
			b = d;
			d = c;
			fd = fc;
			c = b - GOLDEN * (b - a);
			fc = f(c);
		} else {
			a = c;
			c = d;
			fc = fd;
			d = a + GOLDEN * (b - a);
			fd = f(d);
		}
	}
	return fc < fd ? c : d;
};

const point = (p: Vec, pointType?: 'smooth' | 'angled'): PointConfig2 => ({
	type: 'PointConfig2',
	x: p.x,
	y: p.y,
	...(pointType ? { pointType } : {})
});

/** Curves from node frames; limits replayed, then handles re-fitted to the constrained anchors. */
const assemble = (
	curves: BezierConfig[],
	frames: Frame[],
	closed: boolean,
	limits: LimitFunction[],
	samplesOf: (segment: number) => Vec[]
): BezierConfig[] => {
	const n = frames.length;
	const typeAt = (j: number, original: PointConfig2) => {
		const isFreeEnd = !closed && (j === 0 || j === n - 1);
		return isFreeEnd ? original.pointType : frames[j].corner ? 'angled' : 'smooth';
	};

	const build = (anchorAt: (s: number, end: 0 | 3) => Vec): BezierConfig[] =>
		curves.map((curve, s) => {
			const a = s;
			const b = (s + 1) % n;
			const p0 = anchorAt(s, 0);
			const p3 = anchorAt(s, 3);
			const fit = fitHandles(samplesOf(s), p0, p3, frames[a].outTan, frames[b].inTan);
			return {
				...curve,
				points: [
					point(p0, typeAt(a, curve.points[0])),
					point(fit.p1),
					point(fit.p2),
					point(p3, typeAt(b, curve.points[3]))
				] as BezierConfig['points']
			};
		});

	const target = build((s, end) => frames[end === 0 ? s : (s + 1) % n].p);
	const constrained = constrainCurves(target, curves, limits, closed);
	const refit = build((s, end) => constrained[s].points[end]);
	return constrainCurves(refit, constrained, limits, closed);
};

const lerpCurves = (a: BezierConfig[], b: BezierConfig[], f: number): BezierConfig[] =>
	b.map((curve, s) => ({
		...curve,
		points: curve.points.map((p, i) => {
			const q = a[s].points[i];
			return { ...p, x: q.x + (p.x - q.x) * f, y: q.y + (p.y - q.y) * f };
		}) as BezierConfig['points']
	}));

/** The candidate, or the closest interpolation toward it the guard accepts. */
const guardStep = (
	from: BezierConfig[],
	candidate: BezierConfig[],
	guard: CurveGuard | undefined,
	limits: LimitFunction[],
	closed: boolean
): BezierConfig[] | undefined => {
	if (!guard) return candidate;
	const accepts = guardAccepts(guard, from);
	if (accepts(candidate)) return candidate;
	for (const f of [0.5, 0.25, 0.125]) {
		const step = constrainCurves(lerpCurves(from, candidate, f), from, limits, closed);
		if (accepts(step)) return step;
	}
	return undefined;
};

/** Root-mean-square distance, both ways, between the curves and the stretch. */
const twoWayRms = (curves: BezierConfig[], S: Outline): number => {
	const curvePoints = curveSamples(curves, 16);
	const curveLine = makeOutline(curvePoints, false);
	const stretchPoints = Array.from({ length: 200 }, (_, k) =>
		pointAt(S, (S.length * k) / (S.closed ? 200 : 199))
	);
	let sum = 0;
	for (const p of curvePoints) sum += nearestOnOutline(S, p).distance ** 2;
	for (const p of stretchPoints) sum += nearestOnOutline(curveLine, p).distance ** 2;
	return Math.sqrt(sum / (curvePoints.length + stretchPoints.length));
};
