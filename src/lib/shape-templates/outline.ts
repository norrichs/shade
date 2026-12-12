/**
 * Template outlines: the geometry automatch fits to.
 *
 * `buildTemplatePaths` turns extracted SVG paths into placed, pickable subpaths
 * (paper.js parses the path data, including arcs, and applies the matrix).
 * Everything else works on an `Outline`, a sampled polyline with cumulative arc
 * length, so the optimizer's inner loop never touches paper.
 *
 * Arc-length parameters `t` run from 0 to `length`. On a closed outline they
 * wrap; on an open one they clamp.
 */
import { getPaperScope } from '#lib/paper/scope.js';
import type { RawSvgPath } from './svg-extract';

export type Vec = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };

export type TemplatePath = {
	/** The source element's id, with `#k` appended when it has several subpaths. */
	id: string;
	/** Path data in root (template) units, transform applied. */
	d: string;
	closed: boolean;
	bounds: Rect;
};

export type Outline = {
	points: Vec[];
	/** Arc length at each point; `cum[0] === 0`. */
	cum: number[];
	/** Total length; for a closed outline this includes the closing edge. */
	length: number;
	closed: boolean;
};

const EPS = 1e-9;

// paper's types aren't resolved for paper-core (see lib/paper/scope.ts).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PaperItem = any;

const rectOf = (b: PaperItem): Rect => ({ x: b.x, y: b.y, width: b.width, height: b.height });

const unionRect = (a: Rect | undefined, b: Rect): Rect => {
	if (!a) return b;
	const x = Math.min(a.x, b.x);
	const y = Math.min(a.y, b.y);
	return {
		x,
		y,
		width: Math.max(a.x + a.width, b.x + b.width) - x,
		height: Math.max(a.y + a.height, b.y + b.height) - y
	};
};

const endsMeet = (path: PaperItem): boolean => {
	const segments = path.segments;
	if (segments.length < 3) return false;
	const first = segments[0].point;
	const last = segments[segments.length - 1].point;
	return first.getDistance(last) <= EPS * Math.max(1, path.bounds.width, path.bounds.height);
};

/** Each subpath of each element, placed in template units. Empty subpaths are dropped. */
export const buildTemplatePaths = (raw: RawSvgPath[]): { paths: TemplatePath[]; bounds: Rect } => {
	const paper = getPaperScope();
	const paths: TemplatePath[] = [];
	let bounds: Rect | undefined;
	for (const source of raw) {
		const compound = new paper.CompoundPath({ pathData: source.d, insert: false });
		compound.transform(new paper.Matrix(...source.matrix));
		const children: PaperItem[] = compound.children.filter(
			(child: PaperItem) => child.segments.length > 1 && child.length > EPS
		);
		children.forEach((child: PaperItem, k: number) => {
			const box = rectOf(child.bounds);
			paths.push({
				id: children.length === 1 ? source.id : `${source.id}#${k}`,
				d: child.pathData,
				closed: !!child.closed || endsMeet(child),
				bounds: box
			});
			bounds = unionRect(bounds, box);
		});
	}
	return { paths, bounds: bounds ?? { x: 0, y: 0, width: 0, height: 0 } };
};

const withLengths = (points: Vec[], closed: boolean): Outline => {
	const cum = [0];
	for (let i = 1; i < points.length; i++) {
		cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
	}
	const last = points[points.length - 1];
	const closing =
		closed && points.length > 1 ? Math.hypot(points[0].x - last.x, points[0].y - last.y) : 0;
	return { points, cum, length: (cum[cum.length - 1] ?? 0) + closing, closed };
};

/**
 * Samples one subpath at most `maxSpacing` apart. Segment endpoints are always
 * included, so corners survive sampling exactly.
 */
export const sampleOutline = (d: string, maxSpacing: number): Outline => {
	const paper = getPaperScope();
	const compound = new paper.CompoundPath({ pathData: d, insert: false });
	const path: PaperItem = compound.children[0];
	if (!path) return { points: [], cum: [], length: 0, closed: false };
	const closed = !!path.closed || endsMeet(path);
	const points: Vec[] = [];
	for (const curve of path.curves as PaperItem[]) {
		const length = curve.length;
		const steps = Math.max(1, Math.ceil(length / Math.max(maxSpacing, EPS)));
		for (let k = 0; k < steps; k++) {
			const p = k === 0 ? curve.point1 : curve.getPointAt((k / steps) * length);
			points.push({ x: p.x, y: p.y });
		}
	}
	// paper's `curves` already includes the closing curve of a closed path, so
	// only an open path needs its end point added.
	if (!path.closed) {
		const last = path.lastSegment.point;
		points.push({ x: last.x, y: last.y });
	}
	// A closed outline doesn't repeat its first point (an open path drawn back
	// to its start ends on it).
	if (closed && points.length > 1) {
		const first = points[0];
		const end = points[points.length - 1];
		if (Math.hypot(first.x - end.x, first.y - end.y) <= EPS * Math.max(1, path.length)) {
			points.pop();
		}
	}
	return withLengths(points, closed);
};

/** An outline from points (a closed one doesn't repeat its first point). */
export const makeOutline = (points: Vec[], closed: boolean): Outline =>
	withLengths(
		points.map((p) => ({ x: p.x, y: p.y })),
		closed
	);

export const mapOutline = (o: Outline, f: (p: Vec) => Vec): Outline =>
	withLengths(o.points.map(f), o.closed);

/** Wraps `t` on a closed outline, clamps it on an open one. */
const normalizeT = (o: Outline, t: number): number => {
	if (o.closed && o.length > 0) return ((t % o.length) + o.length) % o.length;
	return Math.min(Math.max(t, 0), o.length);
};

const edgeCount = (o: Outline) => (o.closed ? o.points.length : o.points.length - 1);
const edgeEnd = (o: Outline, i: number) => o.points[(i + 1) % o.points.length];
const edgeStartT = (o: Outline, i: number) => o.cum[i];
const edgeEndT = (o: Outline, i: number) => (i + 1 < o.points.length ? o.cum[i + 1] : o.length);

/** Index of the edge containing normalized `t` (binary search on `cum`). */
const edgeAt = (o: Outline, t: number): number => {
	let lo = 0;
	let hi = o.points.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (o.cum[mid] <= t) lo = mid;
		else hi = mid - 1;
	}
	return Math.min(lo, Math.max(0, edgeCount(o) - 1));
};

export const pointAt = (o: Outline, t: number): Vec => {
	if (o.points.length === 0) return { x: NaN, y: NaN };
	if (o.points.length === 1) return { ...o.points[0] };
	const tt = normalizeT(o, t);
	const i = edgeAt(o, tt);
	const a = o.points[i];
	const b = edgeEnd(o, i);
	const span = edgeEndT(o, i) - edgeStartT(o, i);
	const f = span > EPS ? Math.min(Math.max((tt - edgeStartT(o, i)) / span, 0), 1) : 0;
	return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
};

/**
 * The closest point on the outline to `p`. This is the optimizer's hot loop, so
 * it allocates nothing per edge and compares squared distances (`Math.hypot`
 * is slow in V8).
 */
export const nearestOnOutline = (
	o: Outline,
	p: Vec
): { t: number; point: Vec; distance: number } => {
	const { points, cum } = o;
	const n = points.length;
	if (n === 0) return { t: 0, point: { x: NaN, y: NaN }, distance: Infinity };
	const edges = edgeCount(o);
	let bestD2 = Infinity;
	let bestEdge = 0;
	let bestF = 0;
	let bestX = points[0].x;
	let bestY = points[0].y;
	if (edges <= 0) {
		bestD2 = (p.x - bestX) ** 2 + (p.y - bestY) ** 2;
	}
	for (let i = 0; i < edges; i++) {
		const a = points[i];
		const b = points[i + 1 === n ? 0 : i + 1];
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const len2 = dx * dx + dy * dy;
		let f = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
		f = f < 0 ? 0 : f > 1 ? 1 : f;
		const qx = a.x + dx * f;
		const qy = a.y + dy * f;
		const d2 = (p.x - qx) * (p.x - qx) + (p.y - qy) * (p.y - qy);
		if (d2 < bestD2) {
			bestD2 = d2;
			bestEdge = i;
			bestF = f;
			bestX = qx;
			bestY = qy;
		}
	}
	const t0 = cum[bestEdge] ?? 0;
	const t1 = bestEdge + 1 < n ? cum[bestEdge + 1] : o.length;
	return { t: t0 + bestF * (t1 - t0), point: { x: bestX, y: bestY }, distance: Math.sqrt(bestD2) };
};

const unit = (v: Vec): Vec => {
	const length = Math.hypot(v.x, v.y);
	return length > EPS ? { x: v.x / length, y: v.y / length } : { x: 0, y: 0 };
};

/**
 * The forward direction of travel just after (`side` 1) or just before
 * (`side` −1) `t`, measured as the chord over `h`. One-sided, so at a corner
 * the two sides differ.
 */
export const tangentAt = (o: Outline, t: number, side: -1 | 1, h = o.length * 1e-3): Vec => {
	const here = pointAt(o, t);
	const there = pointAt(o, t + side * h);
	const v = { x: (there.x - here.x) * side, y: (there.y - here.y) * side };
	if (Math.hypot(v.x, v.y) > EPS) return unit(v);
	// At an open end there is nothing on that side; use the other one.
	const other = pointAt(o, t - side * h);
	return unit({ x: (here.x - other.x) * side, y: (here.y - other.y) * side });
};

/** The angle the outline turns through at `t` over ±`window` (0 = straight). */
export const turningAngle = (o: Outline, t: number, window: number): number => {
	const before = tangentAt(o, t, -1, window);
	const after = tangentAt(o, t, 1, window);
	const dot = Math.min(Math.max(before.x * after.x + before.y * after.y, -1), 1);
	return Math.acos(dot);
};

/**
 * The open stretch from `t0` to `t1`. On a closed outline it runs forward and
 * wraps (a `t1` below `t0` means "past the start"); a full loop is allowed.
 */
export const subOutline = (o: Outline, t0: number, t1: number): Outline => {
	if (o.points.length === 0) return { points: [], cum: [], length: 0, closed: false };
	let start: number;
	let end: number;
	if (o.closed) {
		start = normalizeT(o, t0);
		const span = t1 - t0;
		const wrapped = span >= o.length ? o.length : ((span % o.length) + o.length) % o.length;
		end = start + wrapped;
	} else {
		start = normalizeT(o, Math.min(t0, t1));
		end = normalizeT(o, Math.max(t0, t1));
	}
	const points: Vec[] = [pointAt(o, start)];
	const n = o.points.length;
	// Vertices strictly inside (start, end), walking forward (twice round at most).
	for (let lap = 0; lap < (o.closed ? 2 : 1); lap++) {
		for (let i = 0; i < n; i++) {
			const t = o.cum[i] + lap * o.length;
			if (t > start + EPS && t < end - EPS) points.push({ ...o.points[i] });
		}
	}
	points.push(pointAt(o, end));
	return withLengths(points, false);
};

export const reverseOutline = (o: Outline): Outline => {
	if (!o.closed) return withLengths([...o.points].reverse(), false);
	// Keep the same start point so `t = 0` still means the same place.
	const [first, ...rest] = o.points;
	return withLengths(first ? [first, ...rest.reverse()] : [], true);
};

const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;

/** Arc-length parameters where the outline crosses the ray from the origin along `dir`. */
const rayCrossings = (o: Outline, dir: Vec): number[] => {
	const hits: number[] = [];
	for (let i = 0; i < edgeCount(o); i++) {
		const a = o.points[i];
		const b = edgeEnd(o, i);
		const e = { x: b.x - a.x, y: b.y - a.y };
		const denom = cross(dir, e);
		if (Math.abs(denom) < EPS) continue;
		// a + s·e = λ·dir
		const s = cross(a, dir) / denom;
		const lambda = cross(a, e) / denom;
		const isLast = !o.closed && i === edgeCount(o) - 1;
		if (s < 0 || s > 1 || (s === 1 && !isLast) || lambda <= EPS) continue;
		hits.push(edgeStartT(o, i) + s * (edgeEndT(o, i) - edgeStartT(o, i)));
	}
	return hits;
};

/** Angle from +y toward −x, in [0, 2π): the `pointOnRay` convention. */
const sectorAngle = (p: Vec): number => {
	const a = Math.atan2(-p.x, p.y);
	return a < 0 ? a + 2 * Math.PI : a;
};

/**
 * The stretch of the outline inside the wedge from the +y ray (angle 0) to the
 * ray at `wedgeAngle` (toward −x), oriented from the 0-ray crossing to the
 * `wedgeAngle`-ray crossing. Undefined when the outline doesn't cross both rays
 * with a stretch between them that stays inside the wedge.
 */
export const clipOutlineToWedge = (o: Outline, wedgeAngle: number): Outline | undefined => {
	if (o.points.length < 2 || o.length <= EPS) return undefined;
	const ray0 = { x: 0, y: 1 };
	const rayW = { x: -Math.sin(wedgeAngle), y: Math.cos(wedgeAngle) };
	const starts = rayCrossings(o, ray0);
	const ends = rayCrossings(o, rayW);
	if (starts.length === 0 || ends.length === 0) return undefined;

	const all = [
		...starts.map((t) => ({ t, ray: 0 as const })),
		...ends.map((t) => ({ t, ray: 1 as const }))
	].sort((a, b) => a.t - b.t);

	const inside = (stretch: Outline) => {
		const mid = pointAt(stretch, stretch.length / 2);
		const angle = sectorAngle(mid);
		return angle > 1e-6 && angle < wedgeAngle - 1e-6;
	};

	let best: Outline | undefined;
	let bestRadius = -Infinity;
	const consider = (stretch: Outline) => {
		if (stretch.length <= EPS || !inside(stretch)) return;
		const a = stretch.points[0];
		const b = stretch.points[stretch.points.length - 1];
		const radius = Math.hypot(a.x, a.y) + Math.hypot(b.x, b.y);
		if (radius > bestRadius) {
			bestRadius = radius;
			best = stretch;
		}
	};

	// Adjacent crossings on different rays bound a candidate stretch.
	const pairs = o.closed ? all.length : all.length - 1;
	for (let k = 0; k < pairs; k++) {
		const from = all[k];
		const to = all[(k + 1) % all.length];
		if (from.ray === to.ray) continue;
		const stretch = subOutline(o, from.t, to.t);
		consider(from.ray === 0 ? stretch : reverseOutline(stretch));
	}
	return best;
};
