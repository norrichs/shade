import type { PathSegment, Point, Quadrilateral, TiledPatternConfig } from '#lib/types.js';

/**
 * Flower of Life: circles of radius s centred on a triangular lattice of
 * spacing s, so every circle passes through its six neighbours' centres.
 *
 * Lattice ↔ quads (Ben's drawing, 2026-12-05): a quad is one lattice spacing
 * wide and one triangle row (s·√3/2) tall. Lattice points sit on the quad row
 * lines, alternating row by row between the quad corners and the edge
 * midpoints, so two subunits alternate along a band:
 *   B (quad 0, 2, …): lattice points at the bottom corners and the top midpoint
 *   A (quad 1, 3, …): lattice points at the top corners and the bottom midpoint
 * Every band is in phase with its neighbours; inter-band adjustments come later.
 *
 * Each subunit is every lattice circle clipped to the quad, emitted as SVG arc
 * segments. In unit space (x across, y = 1 at the band's end) the quad is
 * squashed to a square, so the circles are ellipses there (rx 1, ry 2/√3); the
 * quad mapping turns each arc back into a circular arc on the real quad.
 */

export const FLOWER_OF_LIFE_SUBUNIT_COUNT = 2;

const ROW_HEIGHT = Math.sqrt(3) / 2;
const TAU = 2 * Math.PI;
/** Arc pieces shorter than this (radians) are tangent touches at a corner. */
const MIN_SWEEP = 1e-6;

const normalizeAngle = (a: number) => ((a % TAU) + TAU) % TAU;

/**
 * Arc pieces of the unit circle at `c` inside the rectangle [0,w]×[0,h], as
 * [start, end] angle pairs (counterclockwise, end > start, may exceed 2π).
 */
const clipCircleToRect = (c: Point, w: number, h: number): [number, number][] => {
	const cuts: number[] = [];
	for (const x0 of [0, w]) {
		const dx = x0 - c.x;
		if (Math.abs(dx) <= 1) {
			const dy = Math.sqrt(1 - dx * dx);
			cuts.push(normalizeAngle(Math.atan2(dy, dx)), normalizeAngle(Math.atan2(-dy, dx)));
		}
	}
	for (const y0 of [0, h]) {
		const dy = y0 - c.y;
		if (Math.abs(dy) <= 1) {
			const dx = Math.sqrt(1 - dy * dy);
			cuts.push(normalizeAngle(Math.atan2(dy, dx)), normalizeAngle(Math.atan2(dy, -dx)));
		}
	}
	if (cuts.length === 0) {
		// No crossing: the circle is wholly inside (impossible for r = 1 in a
		// quad of width 1) or wholly outside.
		return [];
	}
	const sorted = [...new Set(cuts)].sort((a, b) => a - b);
	const inside = (a: number) => {
		const x = c.x + Math.cos(a);
		const y = c.y + Math.sin(a);
		const eps = 1e-9;
		return x > eps && x < w - eps && y > eps && y < h - eps;
	};
	const pieces: [number, number][] = [];
	for (let i = 0; i < sorted.length; i += 1) {
		const start = sorted[i];
		const end = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + TAU;
		if (end - start < MIN_SWEEP) continue;
		if (inside((start + end) / 2)) pieces.push([start, end]);
	}
	return pieces;
};

/**
 * Every lattice circle clipped to `rows` triangle rows of one quad, in unit
 * space. `cornersAtBottom` places lattice points at the bottom corners (B);
 * otherwise at the bottom midpoint (A).
 */
const generateRows = (rows: number, cornersAtBottom: boolean): PathSegment[] => {
	const w = 1;
	const h = rows * ROW_HEIGHT;
	const toUnit = (x: number, y: number): [number, number] => [x / w, y / h];
	const rx = 1 / w;
	const ry = 1 / h;
	const path: PathSegment[] = [];
	for (let k = -2; k <= rows + 2; k += 1) {
		// Row k holds integer x when its parity matches the corner rows.
		const offset = (((k % 2) + 2) % 2 === 0) === cornersAtBottom ? 0 : 0.5;
		for (let i = -2; i <= 3; i += 1) {
			const c = { x: i + offset, y: k * ROW_HEIGHT };
			for (const [a0, a1] of clipCircleToRect(c, w, h)) {
				const [x0, y0] = toUnit(c.x + Math.cos(a0), c.y + Math.sin(a0));
				const [x1, y1] = toUnit(c.x + Math.cos(a1), c.y + Math.sin(a1));
				path.push(['M', x0, y0], ['A', rx, ry, 0, a1 - a0 > Math.PI ? 1 : 0, 1, x1, y1]);
			}
		}
	}
	return path;
};

/** [B, A]: quad 0 has its lattice points at the bottom corners. */
export const generateFlowerOfLifeSubunits = (): PathSegment[][] => [
	generateRows(1, true),
	generateRows(1, false)
];

/** Both subunits stacked into one quad, for the picker tile. */
export const generateFlowerOfLifePreview = (): PathSegment[] => generateRows(2, true);

/**
 * Optional straight caps across the band's start (quad 0's a→b edge) and end
 * (the last quad's d→c edge). No other adjustment yet.
 */
export const adjustFlowerOfLifeAfterMapping = (
	patternBand: PathSegment[][],
	quadBand: Quadrilateral[],
	tiledPatternConfig: TiledPatternConfig
): PathSegment[][] => {
	if (!tiledPatternConfig.config.endCaps || patternBand.length === 0) return patternBand;
	const out = patternBand.map((facet) => [...facet]);
	const first = quadBand[0];
	const last = quadBand[quadBand.length - 1];
	out[0].push(['M', first.a.x, first.a.y], ['L', first.b.x, first.b.y]);
	out[out.length - 1].push(['M', last.d.x, last.d.y], ['L', last.c.x, last.c.y]);
	return out;
};
