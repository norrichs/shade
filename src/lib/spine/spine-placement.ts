import { CubicBezierCurve, CurvePath, Vector2 } from 'three';
import { DEFAULT_MIN_INSIDE_GAP, type SpineCurveConfig } from '#lib/types.js';

/** Floor on the inside-gap fraction q; below it a spine is invalid and the density stops shrinking. */
export const Q_CAP = 0.2;
/** Number of equal arc-length intervals the spine is sampled at. */
export const SPINE_SAMPLES = 200;

/** Reach of the untilted ring at silhouette fraction t, along local +d and −d (≥ 0). */
export type ReachAt = (t: number) => { plus: number; minus: number };
/** A frame on the spine in (u, v) space; phi is the ring's rotation about the bend axis. */
export type SpineFrame = { point: Vector2; tangent: Vector2; phi: number };
export type PlacedLevel = SpineFrame & { s: number; t: number };
export type SpinePlacement = {
	length: number;
	/** divisions + 1 levels, s strictly increasing, first 0, last length. */
	levels: PlacedLevel[];
	/** Min raw q over samples (before the Q_CAP floor). */
	minQ: number;
	/** minQ >= Q_CAP. */
	valid: boolean;
	/** s-ranges where raw q < Q_CAP, merged. */
	violations: [number, number][];
};

const DEGENERATE_LENGTH = 1e-6;
/** Joins whose tangents differ by more than this (radians) are corners. */
const JOIN_ANGLE_TOLERANCE = 1e-3;
/** A corner is scored as a bend of this length, as a fraction of the spine length. */
const JOIN_BEND_FRACTION = 1e-6;

export const buildSpineCurve = (config: SpineCurveConfig): CurvePath<Vector2> => {
	const path = new CurvePath<Vector2>();
	for (const curve of config.curves) {
		const [p0, p1, p2, p3] = curve.points;
		path.add(
			new CubicBezierCurve(
				new Vector2(p0.x, p0.y),
				new Vector2(p1.x, p1.y),
				new Vector2(p2.x, p2.y),
				new Vector2(p3.x, p3.y)
			)
		);
	}
	return path;
};

const isUsableTangent = (v: Vector2) =>
	Number.isFinite(v.x) && Number.isFinite(v.y) && v.lengthSq() > 1e-24;

/** Replace each unusable tangent with the nearest usable one (by index); all unusable → the reference. */
const repairTangents = (tangents: Vector2[], referenceV: 1 | -1): Vector2[] => {
	const good = tangents.map(isUsableTangent);
	if (!good.some(Boolean)) return tangents.map(() => new Vector2(0, referenceV));
	return tangents.map((tangent, k) => {
		if (good[k]) return tangent.clone().normalize();
		for (let offset = 1; ; offset++) {
			if (k - offset >= 0 && good[k - offset]) return tangents[k - offset].clone().normalize();
			if (k + offset < tangents.length && good[k + offset])
				return tangents[k + offset].clone().normalize();
		}
	});
};

const wrapAngle = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** Merge runs of samples whose q < Q_CAP into s-ranges, extended to the interpolated crossings. */
const findViolations = (s: number[], q: number[]): [number, number][] => {
	const crossing = (a: number, b: number) => {
		const denom = q[b] - q[a];
		const alpha = denom === 0 ? 0.5 : (Q_CAP - q[a]) / denom;
		return s[a] + (s[b] - s[a]) * Math.min(1, Math.max(0, alpha));
	};
	const ranges: [number, number][] = [];
	let k = 0;
	while (k < q.length) {
		if (q[k] >= Q_CAP) {
			k++;
			continue;
		}
		const first = k;
		while (k + 1 < q.length && q[k + 1] < Q_CAP) k++;
		const last = k;
		const from = first > 0 ? crossing(first - 1, first) : s[first];
		const to = last < q.length - 1 ? crossing(last, last + 1) : s[last];
		const previous = ranges[ranges.length - 1];
		if (previous && from <= previous[1]) previous[1] = Math.max(previous[1], to);
		else ranges.push([from, to]);
		k++;
	}
	return ranges;
};

/**
 * Reach toward the inside of a bend turning with sign `turn`, for a ring with tangent T and rotation phi.
 * The ring's local +d axis rotates rigidly with the tangent, so it stays perpendicular to T.
 */
const insideReach = (
	T: Vector2,
	phi: number,
	turn: number,
	reach: { plus: number; minus: number }
) => {
	const inside = turn > 0 ? new Vector2(-T.y, T.x) : new Vector2(T.y, -T.x);
	const d = new Vector2(Math.cos(phi), Math.sin(phi));
	return inside.dot(d) >= 0 ? reach.plus : reach.minus;
};

/**
 * Raw q at each corner between consecutive (non-degenerate) curves. Sampled curvature smears a corner
 * over two samples, which can read a shallow kink as valid; this scores it as a bend of length
 * JOIN_BEND_FRACTION·L. Finite, and rises as the corner eases.
 */
const joinQs = (
	path: CurvePath<Vector2>,
	length: number,
	thetaRef: number,
	reachAt: ReachAt
): { s: number; q: number }[] => {
	const ends = path.getCurveLengths();
	const curves = path.curves
		.map((c, i) => ({ c, end: ends[i] }))
		.filter(({ c }) => c.getLength() > 1e-9);
	const result: { s: number; q: number }[] = [];
	for (let i = 0; i + 1 < curves.length; i++) {
		const before = curves[i].c.getTangent(1);
		const after = curves[i + 1].c.getTangent(0);
		if (!isUsableTangent(before) || !isUsableTangent(after)) continue;
		before.normalize();
		after.normalize();
		const turn = Math.atan2(before.x * after.y - before.y * after.x, before.dot(after));
		if (Math.abs(turn) <= JOIN_ANGLE_TOLERANCE) continue;
		const s = curves[i].end;
		const phi = Math.atan2(before.y, before.x) - thetaRef;
		const r = insideReach(before, phi, turn, reachAt(s / length));
		if (r <= 0) continue;
		result.push({ s, q: 1 - (r * Math.abs(turn)) / (JOIN_BEND_FRACTION * length) });
	}
	return result;
};

/** Add zero-width [s, s] ranges to sorted, merged ranges, keeping them sorted and merged. */
const addPointViolations = (ranges: [number, number][], points: number[]): [number, number][] => {
	const all = [...ranges, ...points.map((p): [number, number] => [p, p])].sort(
		(a, b) => a[0] - b[0]
	);
	const merged: [number, number][] = [];
	for (const [from, to] of all) {
		const previous = merged[merged.length - 1];
		if (previous && from <= previous[1]) previous[1] = Math.max(previous[1], to);
		else merged.push([from, to]);
	}
	return merged;
};

const degeneratePlacement = (
	spine: SpineCurveConfig,
	length: number,
	divisions: number,
	referenceV: 1 | -1
): SpinePlacement => {
	const start = spine.curves[0]?.points[0];
	const levels: PlacedLevel[] = Array.from({ length: divisions + 1 }, (_, i) => ({
		s: (i / divisions) * length,
		t: i / divisions,
		point: new Vector2(start?.x ?? 0, start?.y ?? 0),
		tangent: new Vector2(0, referenceV),
		phi: 0
	}));
	return { length, levels, minQ: 1, valid: true, violations: [] };
};

/**
 * Place `divisions + 1` levels along the spine so that through bends the levels spread apart and the
 * inside gap stays at least `minInsideGap` of the straight-stretch spacing. Pure and deterministic.
 */
export const computeSpinePlacement = ({
	spine,
	reachAt,
	divisions,
	minInsideGap = DEFAULT_MIN_INSIDE_GAP,
	referenceV = -1
}: {
	spine: SpineCurveConfig;
	reachAt: ReachAt;
	divisions: number;
	minInsideGap?: number;
	/** Unrotated ring direction along v: a spine heading (0, referenceV) has phi = 0. Default down. */
	referenceV?: 1 | -1;
}): SpinePlacement => {
	const N = Math.max(1, Math.round(divisions));
	const f = Math.max(minInsideGap, 1e-6);
	const curve = buildSpineCurve(spine);
	const rawLength = spine.curves.length > 0 ? curve.getLength() : 0;
	const length = Number.isFinite(rawLength) ? rawLength : 0;
	if (length < DEGENERATE_LENGTH) return degeneratePlacement(spine, length, N, referenceV);

	// 1. Equal arc-length samples.
	const M = SPINE_SAMPLES;
	const s: number[] = [];
	const points: Vector2[] = [];
	const rawTangents: Vector2[] = [];
	for (let k = 0; k <= M; k++) {
		const u = k / M;
		s.push(u * length);
		points.push(curve.getPointAt(u));
		rawTangents.push(curve.getTangentAt(u));
	}
	const tangents = repairTangents(rawTangents, referenceV);

	// 2. Turning angle, unwrapped from the branch nearest the reference direction, and signed curvature.
	const thetaRef = Math.atan2(referenceV, 0);
	const theta: number[] = [];
	for (let k = 0; k <= M; k++) {
		const raw = Math.atan2(tangents[k].y, tangents[k].x);
		const previous = k === 0 ? thetaRef : theta[k - 1];
		theta.push(previous + wrapAngle(raw - previous));
	}
	const kappa = theta.map((_, k) => {
		const a = Math.max(0, k - 1);
		const b = Math.min(M, k + 1);
		return (theta[b] - theta[a]) / (s[b] - s[a]);
	});

	// 3. Ring rotation relative to a fixed reference, so phi is continuous in the start tangent.
	const phi = theta.map((th) => th - thetaRef);

	// 4–5. Inside reach, raw q and density.
	const q: number[] = [];
	const density: number[] = [];
	for (let k = 0; k <= M; k++) {
		const r = insideReach(tangents[k], phi[k], kappa[k], reachAt(k / M));
		const qk = 1 - r * Math.abs(kappa[k]);
		q.push(qk);
		density.push(Math.min(1, Math.max(qk, Q_CAP) / f));
	}

	// 6. Cumulative density by trapezoids, inverted at equal shares.
	const D: number[] = [0];
	for (let k = 1; k <= M; k++)
		D.push(D[k - 1] + ((density[k - 1] + density[k]) / 2) * (s[k] - s[k - 1]));
	const C = D[M];

	const levels: PlacedLevel[] = [];
	let k = 0;
	for (let i = 0; i <= N; i++) {
		if (i === 0 || i === N) {
			const at = i === 0 ? 0 : M;
			levels.push({
				s: s[at],
				t: at / M,
				point: points[at].clone(),
				tangent: tangents[at].clone(),
				phi: phi[at]
			});
			continue;
		}
		const target = (i * C) / N;
		while (k < M - 1 && D[k + 1] < target) k++;
		const alpha = Math.min(1, Math.max(0, (target - D[k]) / (D[k + 1] - D[k])));
		const levelS = s[k] + (s[k + 1] - s[k]) * alpha;
		const tangent = tangents[k].clone().lerp(tangents[k + 1], alpha);
		levels.push({
			s: levelS,
			t: levelS / length,
			// Exact, not interpolated: the generator places rings here and the overlay draws them here.
			point: curve.getPointAt(levelS / length),
			// Opposite tangents (a cusp) can cancel; fall back to the nearer sample's.
			tangent: isUsableTangent(tangent)
				? tangent.normalize()
				: tangents[alpha < 0.5 ? k : k + 1].clone(),
			phi: phi[k] + (phi[k + 1] - phi[k]) * alpha
		});
	}

	// Corners between curves count toward validity only; the density above already ignores them.
	const joins = joinQs(curve, length, thetaRef, reachAt);
	const minQ = Math.min(...q, ...joins.map((j) => j.q));
	const violations = addPointViolations(
		findViolations(s, q),
		joins.filter((j) => j.q < Q_CAP).map((j) => j.s)
	);
	return { length, levels, minQ, valid: minQ >= Q_CAP, violations };
};
