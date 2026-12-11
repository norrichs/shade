/**
 * Map a cut-pattern band back onto the 3D band it was cut from, as a mesh whose
 * UVs are the band's own pattern (path) space.
 *
 * Why this is exact: flattening is isometric per triangle and keeps vertex labels
 * (flat `a/b/c` ↔ 3D `a/b/c`, `getFlatTriangle`). The pattern paths are drawn in
 * quad space, which is the flat layout under ONE similarity per band —
 * `pixelScale`, an x-mirror for inside bands and a shift (`getQuadrilaterals`).
 * So a 3D vertex's UV is simply its flat position mapped into path space.
 *
 * `CutPattern.triangles` holds the flat triangles BEFORE that similarity, and
 * `CutPattern.quad` the quad AFTER it. `quad.a` is always `triangles[0].a` and
 * `quad.b` always `triangles[0].b` (both orientation branches of
 * `getQuadrilaterals`), which is what the transform is fitted from.
 *
 * Pure and Three-free so it is unit-testable and worker-safe.
 */
import type { BandCutPattern, PathSegment } from '#lib/types.js';
import { arcCenterParams, arcPointAt } from '#lib/patterns/arc.js';
import { parsePathD } from '#lib/download/parse-path-d.js';

type XY = { x: number; y: number };
type XYZ = XY & { z: number };
type Tri = { a: XY; b: XY; c: XY };
export type Tri3 = { a: XYZ; b: XYZ; c: XYZ };

/** Flat layout → path space: `x' = s·m·x + tx`, `y' = s·y + ty`. */
export type FlatToPath = { s: number; m: 1 | -1; tx: number; ty: number };

export type PatternBandMesh = {
	bandId: string;
	/** Non-indexed, 3 floats per vertex, 3 vertices per real facet. */
	positions: Float32Array;
	/**
	 * Per triangle: the real 3D band's facet index it was built from, or -1 for a
	 * neighbouring triangle the band's strokes reach into (see `EdgeIndex`).
	 */
	facetIndices: Int32Array;
	/** 2 floats per vertex, normalised to `bounds`, v flipped for a canvas texture. */
	uvs: Float32Array;
	/** The band's path-space box the UVs are normalised to (= the texture's extent). */
	bounds: { minX: number; minY: number; width: number; height: number };
};

/** Pattern facets that carry a quad and its two flat triangles, in quad order. */
const quadFacets = (band: BandCutPattern) =>
	band.facets.filter(
		(f): f is typeof f & { quad: NonNullable<typeof f.quad>; triangles: [Tri, Tri] } =>
			!!f.quad && !!f.triangles
	);

/**
 * Fit the band's flat → path similarity. The mirror is `getQuadrilaterals`' own
 * rule (inside bands are x-mirrored) — it cannot be read off an a→b edge that
 * alignment left vertical, which a one-quad split piece can be. Scale comes from
 * the longest a→b edge (a degenerate pole facet has none), the shift from
 * `quad.a ↔ triangles[0].a`. Undefined when nothing fits.
 */
export const fitFlatToPath = (band: BandCutPattern): FlatToPath | undefined => {
	const facets = quadFacets(band);
	let best: (typeof facets)[number] | undefined;
	let bestLen = 0;
	for (const f of facets) {
		const len = Math.hypot(
			f.triangles[0].b.x - f.triangles[0].a.x,
			f.triangles[0].b.y - f.triangles[0].a.y
		);
		if (len > bestLen) {
			bestLen = len;
			best = f;
		}
	}
	if (!best || bestLen < 1e-9) return undefined;
	const fa = best.triangles[0].a;
	const quadLen = Math.hypot(best.quad.b.x - best.quad.a.x, best.quad.b.y - best.quad.a.y);
	const s = quadLen / bestLen;
	// `getQuadrilaterals` treats an unset orientation as inside.
	const m: 1 | -1 = (band.sideOrientation ?? 'inside') === 'inside' ? -1 : 1;
	return {
		s,
		m,
		tx: best.quad.a.x - s * m * fa.x,
		ty: best.quad.a.y - s * fa.y
	};
};

const applyFlatToPath = (t: FlatToPath, p: XY): XY => ({
	x: t.s * t.m * p.x + t.tx,
	y: t.s * p.y + t.ty
});

const KEYS = ['a', 'b', 'c'] as const;

/** Outlined bands lead with an outline facet that has no quad. */
export const isOutlinedBand = (band: BandCutPattern) =>
	!!band.facets[0] && !band.facets[0].quad && band.facets.some((f) => f.quad);

/* ------------------------------------------------------------------------- */
/* Neighbour unfolding: strokes that reach past the band                      */
/* ------------------------------------------------------------------------- */

/*
 * Many tiled patterns adjust their lines after mapping so they reach into the
 * neighbouring facets (another quad of the same band, a side partner band, a
 * split piece's sibling). The adjusters lay the neighbour's quad rigidly onto
 * the shared edge (`alignPrevBandPath` and friends) — on the 3D model that is
 * exactly unfolding the neighbour's triangles across the shared edge into this
 * band's path space. So the band's texture is also mapped onto every
 * neighbouring 3D triangle its strokes reach, wherever it lies.
 */

const vertexKey = (p: XYZ) =>
	`${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)},${Math.round(p.z * 1e4)}`;
const edgeKey = (k1: string, k2: string) => (k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`);
const triKey = (t: Tri3) =>
	KEYS.map((k) => vertexKey(t[k]))
		.sort()
		.join('|');

/** Every real 3D triangle of the source, by the edges it has (shared vertices match by position). */
export type EdgeIndex = Map<string, Tri3[]>;

export const buildEdgeIndex = (triangles: Iterable<Tri3>): EdgeIndex => {
	const index: EdgeIndex = new Map();
	for (const t of triangles) {
		const k = KEYS.map((key) => vertexKey(t[key]));
		for (const [i, j] of [
			[0, 1],
			[1, 2],
			[2, 0]
		]) {
			if (k[i] === k[j]) continue;
			const e = edgeKey(k[i], k[j]);
			const list = index.get(e);
			if (list) list.push(t);
			else index.set(e, [t]);
		}
	}
	return index;
};

type Placed = { v3: [XYZ, XYZ, XYZ]; v2: [XY, XY, XY] };

const cross = (o: XY, a: XY, b: XY) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

const segmentDistance = (p: XY, a: XY, b: XY) => {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const len2 = dx * dx + dy * dy;
	const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
	return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};

/** Whether `p` is within `r` of the (filled) triangle. */
const nearTriangle = (p: XY, [a, b, c]: [XY, XY, XY], r: number) => {
	if (
		p.x < Math.min(a.x, b.x, c.x) - r ||
		p.x > Math.max(a.x, b.x, c.x) + r ||
		p.y < Math.min(a.y, b.y, c.y) - r ||
		p.y > Math.max(a.y, b.y, c.y) + r
	)
		return false;
	const d1 = cross(a, b, p);
	const d2 = cross(b, c, p);
	const d3 = cross(c, a, p);
	const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
	const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
	if (!(hasNeg && hasPos)) return true;
	return (
		segmentDistance(p, a, b) <= r || segmentDistance(p, b, c) <= r || segmentDistance(p, c, a) <= r
	);
};

const distance3 = (p: XYZ, q: XYZ) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

/**
 * A path as polylines in its own space: lines exactly, arcs and curves
 * subdivided until their chords sag less than `tolerance`.
 */
const pathPolylines = (path: PathSegment[], tolerance: number): XY[][] => {
	const lines: XY[][] = [];
	let line: XY[] = [];
	let cur: XY = { x: 0, y: 0 };
	let start: XY = cur;
	const to = (p: XY) => {
		if (!line.length) line.push(cur);
		line.push(p);
		cur = p;
	};
	for (const seg of path) {
		switch (seg[0]) {
			case 'M':
				if (line.length > 1) lines.push(line);
				line = [];
				cur = start = { x: seg[1], y: seg[2] };
				break;
			case 'L':
				to({ x: seg[1], y: seg[2] });
				break;
			case 'Z':
				to(start);
				break;
			case 'A': {
				const end = { x: seg[6], y: seg[7] };
				const params = arcCenterParams(cur, seg);
				if (params) {
					const radius = Math.max(params.rx, params.ry);
					// Chord sag R(1 - cos(θ/2)) ≤ tolerance.
					const step = 2 * Math.acos(Math.max(-1, 1 - tolerance / Math.max(radius, 1e-9)));
					const n = Math.max(2, Math.min(256, Math.ceil(Math.abs(params.dTheta) / step)));
					for (let i = 1; i < n; i++) to(arcPointAt(params, i / n));
				}
				to(end);
				break;
			}
			case 'C':
			case 'Q': {
				const nums = seg.slice(1) as number[];
				const pts: XY[] = [cur];
				for (let i = 0; i < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
				let hull = 0;
				for (let i = 1; i < pts.length; i++)
					hull += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
				const n = Math.max(2, Math.min(256, Math.ceil(Math.sqrt(hull / tolerance))));
				for (let i = 1; i <= n; i++) {
					// de Casteljau
					let level = pts;
					const t = i / n;
					while (level.length > 1)
						level = level.slice(1).map((p, j) => ({
							x: level[j].x + (p.x - level[j].x) * t,
							y: level[j].y + (p.y - level[j].y) * t
						}));
					to(level[0]);
				}
				break;
			}
		}
	}
	if (line.length > 1) lines.push(line);
	return lines;
};

const segmentsCross = (p: XY, q: XY, a: XY, b: XY) => {
	const d1 = cross(p, q, a);
	const d2 = cross(p, q, b);
	const d3 = cross(a, b, p);
	const d4 = cross(a, b, q);
	return d1 * d2 < 0 && d3 * d4 < 0;
};

/** Whether segment `p`–`q` passes within `r` of the (filled) triangle. */
const segmentNearTriangle = (p: XY, q: XY, tri: [XY, XY, XY], r: number) => {
	if (nearTriangle(p, tri, r) || nearTriangle(q, tri, r)) return true;
	for (let i = 0; i < 3; i++) {
		const a = tri[i];
		const b = tri[(i + 1) % 3];
		if (segmentDistance(a, p, q) <= r || segmentsCross(p, q, a, b)) return true;
	}
	return false;
};

/**
 * Lay triangle `n` (sharing edge `i`–`j` of placed triangle `from`) flat on the
 * far side of that edge, at path scale `s`. Undefined if it does not unfold
 * (degenerate, or the edge is not shared after all).
 */
const unfoldAcross = (from: Placed, n: Tri3, s: number): Placed | undefined => {
	const fromKeys = from.v3.map(vertexKey);
	const nv: XYZ[] = KEYS.map((k) => n[k]);
	const nKeys = nv.map(vertexKey);
	const shared = nKeys.map((k) => fromKeys.indexOf(k));
	const free = shared.findIndex((i) => i < 0);
	if (free < 0 || shared.filter((i) => i < 0).length !== 1) return undefined;
	const [ia, ib] = [0, 1, 2].filter((i) => i !== free).map((i) => shared[i]);
	const p = from.v2[ia];
	const q = from.v2[ib];
	const r = from.v2[3 - ia - ib];
	const d = Math.hypot(q.x - p.x, q.y - p.y);
	if (!(d > 1e-9)) return undefined;
	const a = distance3(nv[free], from.v3[ia]) * s;
	const b = distance3(nv[free], from.v3[ib]) * s;
	const x = (a * a - b * b + d * d) / (2 * d);
	const h = Math.sqrt(Math.max(0, a * a - x * x));
	const ux = (q.x - p.x) / d;
	const uy = (q.y - p.y) / d;
	// Opposite side of the shared edge from the placed triangle's third vertex.
	const side = cross(p, q, r) > 0 ? -1 : 1;
	const point = { x: p.x + x * ux - side * h * uy, y: p.y + x * uy + side * h * ux };
	if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return undefined;
	const v2 = nKeys.map((_, i) => (i === free ? point : from.v2[shared[i]])) as [XY, XY, XY];
	return { v3: nv as [XYZ, XYZ, XYZ], v2 };
};

/** How many rings of neighbours a stroke may reach through. */
const MAX_RINGS = 3;

/** Uniform grid over path space: cell → item indices whose box touches it. */
class Grid {
	private cells = new Map<number, number[]>();
	constructor(private size: number) {}
	private key = (i: number, j: number) => i * 1_000_003 + j;
	private span = (min: number, max: number) => [
		Math.floor(min / this.size),
		Math.floor(max / this.size)
	];
	insert(index: number, minX: number, minY: number, maxX: number, maxY: number) {
		const [i0, i1] = this.span(minX, maxX);
		const [j0, j1] = this.span(minY, maxY);
		for (let i = i0; i <= i1; i++)
			for (let j = j0; j <= j1; j++) {
				const k = this.key(i, j);
				const list = this.cells.get(k);
				if (list) list.push(index);
				else this.cells.set(k, [index]);
			}
	}
	/** Item indices in cells touching the box (may repeat). */
	*query(minX: number, minY: number, maxX: number, maxY: number) {
		const [i0, i1] = this.span(minX, maxX);
		const [j0, j1] = this.span(minY, maxY);
		for (let i = i0; i <= i1; i++)
			for (let j = j0; j <= j1; j++) yield* this.cells.get(this.key(i, j)) ?? [];
	}
}

const boxOf = (v: [XY, XY, XY], pad = 0) =>
	[
		Math.min(v[0].x, v[1].x, v[2].x) - pad,
		Math.min(v[0].y, v[1].y, v[2].y) - pad,
		Math.max(v[0].x, v[1].x, v[2].x) + pad,
		Math.max(v[0].y, v[1].y, v[2].y) + pad
	] as const;

/**
 * Neighbouring triangles (not the band's own) that the band's strokes reach,
 * unfolded into path space.
 */
const reachedNeighbours = (
	band: BandCutPattern,
	own: Placed[],
	edges: EdgeIndex,
	s: number
): Placed[] => {
	// Typical triangle size sets the grid cell and the sampling step.
	let edgeSum = 0;
	for (const t of own) edgeSum += Math.hypot(t.v2[1].x - t.v2[0].x, t.v2[1].y - t.v2[0].y);
	const size = Math.max(edgeSum / own.length, 1e-6);
	// Stroke segments with an end outside every own triangle.
	const EPS = 1e-3;
	const ownGrid = new Grid(size);
	own.forEach((t, i) => ownGrid.insert(i, ...boxOf(t.v2, EPS)));
	const isOwn = (p: XY) => {
		for (const i of ownGrid.query(p.x, p.y, p.x, p.y))
			if (nearTriangle(p, own[i].v2, EPS)) return true;
		return false;
	};
	const overhang: { p: XY; q: XY; r: number }[] = [];
	const overGrid = new Grid(size);
	for (const facet of band.facets) {
		let path: PathSegment[] = facet.path ?? [];
		if (!path.length && facet.svgPath) {
			try {
				path = parsePathD(facet.svgPath);
			} catch {
				continue;
			}
		}
		if (!path.length) continue;
		const r = (facet.strokeWidth ?? 1) / 2;
		for (const line of pathPolylines(path, Math.max(r / 2, size / 500))) {
			const inside = line.map(isOwn);
			for (let i = 1; i < line.length; i++) {
				if (inside[i - 1] && inside[i]) continue;
				const [p, q] = [line[i - 1], line[i]];
				overGrid.insert(
					overhang.length,
					Math.min(p.x, q.x) - r,
					Math.min(p.y, q.y) - r,
					Math.max(p.x, q.x) + r,
					Math.max(p.y, q.y) + r
				);
				overhang.push({ p, q, r });
			}
		}
	}
	if (!overhang.length) return [];

	const reaches = (t: Placed) => {
		for (const i of overGrid.query(...boxOf(t.v2))) {
			const { p, q, r } = overhang[i];
			if (segmentNearTriangle(p, q, t.v2, r)) return true;
		}
		return false;
	};

	const seen = new Set(own.map((t) => triKey({ a: t.v3[0], b: t.v3[1], c: t.v3[2] })));
	const reached: Placed[] = [];
	let frontier = own;
	for (let ring = 0; ring < MAX_RINGS && frontier.length; ring++) {
		const next: Placed[] = [];
		for (const from of frontier) {
			const keys = from.v3.map(vertexKey);
			for (const [i, j] of [
				[0, 1],
				[1, 2],
				[2, 0]
			]) {
				for (const n of edges.get(edgeKey(keys[i], keys[j])) ?? []) {
					const key = triKey(n);
					if (seen.has(key)) continue;
					const placed = unfoldAcross(from, n, s);
					if (!placed || !reaches(placed)) continue;
					seen.add(key);
					reached.push(placed);
					next.push(placed);
				}
			}
		}
		frontier = next;
	}
	return reached;
};

/**
 * The pattern band's mesh on its real 3D band. `realFacets` is the 3D band's
 * facet list (parent band for a split piece); pattern quad `q` covers real
 * facets `2(parentQuadOffset + q)` and `+1`. With `edges` (every 3D triangle of
 * the source), a tiled band's mesh also covers the neighbouring triangles its
 * adjusted strokes reach into, unfolded across the shared edges. Undefined when
 * the band cannot be mapped: no quads with triangles, an unfittable transform,
 * or a fit that does not reproduce the quads (a safety net, never expected).
 */
export const buildPatternBandMesh = (
	band: BandCutPattern,
	realFacets: { triangle: Tri3 }[],
	edges?: EdgeIndex
): PatternBandMesh | undefined => {
	const facets = quadFacets(band);
	const t = fitFlatToPath(band);
	if (!t || facets.length === 0) return undefined;

	const offset = band.parentQuadOffset ?? 0;
	const tolerance = 1e-6 * Math.max(1, t.s) * 1000;
	const own: Placed[] = [];
	const facetIndices: number[] = [];
	for (let q = 0; q < facets.length; q++) {
		const f = facets[q];
		// quad.a and quad.b are triangles[0].a and .b under the transform; a miss
		// means the fit (or the mirror rule) is wrong, so refuse rather than smear.
		for (const k of ['a', 'b'] as const) {
			const check = applyFlatToPath(t, f.triangles[0][k]);
			if (Math.hypot(check.x - f.quad[k].x, check.y - f.quad[k].y) > tolerance) return undefined;
		}
		for (let j = 0; j < 2; j++) {
			const realIndex = 2 * (offset + q) + j;
			const real = realFacets[realIndex]?.triangle;
			if (!real) continue;
			facetIndices.push(realIndex);
			own.push({
				v3: [real.a, real.b, real.c],
				v2: KEYS.map((k) => applyFlatToPath(t, f.triangles[j][k])) as [XY, XY, XY]
			});
		}
	}
	if (own.length === 0) return undefined;

	const extra = edges && !isOutlinedBand(band) ? reachedNeighbours(band, own, edges, t.s) : [];
	for (let i = 0; i < extra.length; i++) facetIndices.push(-1);
	const all = [...own, ...extra];

	const pos = new Float32Array(all.length * 9);
	const flat: XY[] = [];
	all.forEach((tri, i) => {
		for (let v = 0; v < 3; v++) {
			pos[9 * i + 3 * v] = tri.v3[v].x;
			pos[9 * i + 3 * v + 1] = tri.v3[v].y;
			pos[9 * i + 3 * v + 2] = tri.v3[v].z;
			flat.push(tri.v2[v]);
		}
	});

	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const p of flat) {
		if (p.x < minX) minX = p.x;
		if (p.y < minY) minY = p.y;
		if (p.x > maxX) maxX = p.x;
		if (p.y > maxY) maxY = p.y;
	}
	const width = Math.max(maxX - minX, 1e-9);
	const height = Math.max(maxY - minY, 1e-9);
	const uvs = new Float32Array(flat.length * 2);
	flat.forEach((p, i) => {
		uvs[2 * i] = (p.x - minX) / width;
		// Canvas row 0 is the top; CanvasTexture's default flipY puts it at v = 1.
		uvs[2 * i + 1] = 1 - (p.y - minY) / height;
	});
	return {
		bandId: band.id,
		positions: pos,
		facetIndices: new Int32Array(facetIndices),
		uvs,
		bounds: { minX, minY, width, height }
	};
};
