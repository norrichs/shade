import type { PathSegment, Quadrilateral, TiledPatternConfig } from '#lib/types.js';
import { transformPatternByQuad } from '#lib/patterns/quadrilateral.js';

/**
 * Flower of Life: circles of radius s centred on a triangular lattice of
 * spacing s. Lattice circles meet only at lattice points, so the pattern is
 * exactly one lens per lattice edge: two 60° arcs from one end to the other,
 * centred on the edge's two common neighbours. A band is a set of lenses.
 *
 * Layout (Ben's drawing, 2026-12-05). Lattice coordinates, s = 1, row height
 * h = √3/2. A quad is 2 wide and 2 rows tall, and every quad is the same
 * (one subunit; bands in phase). Lattice points: x = 0, 1, 2 on rows 0 and 2,
 * x = ½, 1½ on row 1. Each quad owns 12 lenses (4 lattice points × 3 edges):
 *   - the 8 diagonals inside it, including the right-edge pair whose outer arcs
 *     are the band's right outline;
 *   - the row-1 lenses (½,h)–(1½,h) and (−½,h)–(½,h), the second reaching the
 *     cusp at x = −½ in the left neighbour's quad;
 *   - the two row-2 (top edge) lenses, which bulge into the quad above.
 * The left outline is the outer half of the left neighbour's two edge lenses;
 * each band draws its own copy (`keepPartnerSeam`, default true) so a cut band
 * is closed. Band start adds the two row-0 lenses; `endCaps` instead trims
 * both ends to a straight line. Geometry outside the quad is extrapolated
 * through the band's own quad, so nothing reads a neighbouring band.
 */

export const FLOWER_OF_LIFE_SUBUNIT_COUNT = 1;

type P = [number, number];

const H = Math.sqrt(3) / 2;
const QUAD_W = 2;
const QUAD_H = 2 * H;

/** The lattice edges whose lenses one quad owns. */
const OWNED_EDGES: [P, P][] = [
	// Diagonals, row 0 → row 1.
	[
		[0, 0],
		[0.5, H]
	],
	[
		[1, 0],
		[0.5, H]
	],
	[
		[1, 0],
		[1.5, H]
	],
	[
		[2, 0],
		[1.5, H]
	],
	// Diagonals, row 1 → row 2.
	[
		[0.5, H],
		[0, 2 * H]
	],
	[
		[0.5, H],
		[1, 2 * H]
	],
	[
		[1.5, H],
		[1, 2 * H]
	],
	[
		[1.5, H],
		[2, 2 * H]
	],
	// Row 1.
	[
		[-0.5, H],
		[0.5, H]
	],
	[
		[0.5, H],
		[1.5, H]
	],
	// Row 2 (top edge).
	[
		[0, 2 * H],
		[1, 2 * H]
	],
	[
		[1, 2 * H],
		[2, 2 * H]
	]
];
/** The left neighbour's edge lenses; this band draws only their outer (+x) arcs. */
const LEFT_SEAM_EDGES: [P, P][] = [
	[
		[0, 0],
		[-0.5, H]
	],
	[
		[-0.5, H],
		[0, 2 * H]
	]
];
const START_EDGES: [P, P][] = [
	[
		[0, 0],
		[1, 0]
	],
	[
		[1, 0],
		[2, 0]
	]
];

/** The two common neighbours of lattice neighbours p and q. */
const commonNeighbours = (p: P, q: P): [P, P] => {
	const mx = (p[0] + q[0]) / 2;
	const my = (p[1] + q[1]) / 2;
	// Unit perpendicular to pq (|pq| = 1) scaled by the triangle height.
	const px = -(q[1] - p[1]) * H;
	const py = (q[0] - p[0]) * H;
	return [
		[mx + px, my + py],
		[mx - px, my - py]
	];
};

const toUnit = ([x, y]: P): P => [x / QUAD_W, y / QUAD_H];

/** The 60° arc from p to q centred on c, in unit space (an elliptical arc there). */
const arc = (p: P, q: P, c: P): PathSegment[] => {
	const cross = (p[0] - c[0]) * (q[1] - c[1]) - (p[1] - c[1]) * (q[0] - c[0]);
	const [ux0, uy0] = toUnit(p);
	const [ux1, uy1] = toUnit(q);
	return [
		['M', ux0, uy0],
		['A', 1 / QUAD_W, 1 / QUAD_H, 0, 0, cross > 0 ? 1 : 0, ux1, uy1]
	];
};

const lens = ([p, q]: [P, P]): PathSegment[] => commonNeighbours(p, q).flatMap((c) => arc(p, q, c));

export type FlowerOfLifeUnitOptions = {
	/** First quad: add the band-start lenses (or, with endCaps, a straight cap). */
	start?: boolean;
	/** Last quad: with endCaps, drop the top lenses' upper arcs and cap. */
	end?: boolean;
	endCaps?: boolean;
	/** Draw the left outline (the left neighbour's edge-lens outer arcs). */
	leftSeam?: boolean;
};

/** One quad's arcs in unit space (x across, y = 1 at the band's end). */
export const generateFlowerOfLifeUnit = ({
	start = false,
	end = false,
	endCaps = false,
	leftSeam = true
}: FlowerOfLifeUnitOptions = {}): PathSegment[] => {
	const path: PathSegment[] = [];
	for (const edge of OWNED_EDGES) {
		const [p, q] = edge;
		const isTop = p[1] === 2 * H && q[1] === 2 * H;
		if (end && endCaps && isTop) {
			// Keep only the half below the end line: the arc centred above it.
			const c = commonNeighbours(p, q).find(([, cy]) => cy > 2 * H)!;
			path.push(...arc(p, q, c));
		} else {
			path.push(...lens(edge));
		}
	}
	if (leftSeam) {
		for (const [p, q] of LEFT_SEAM_EDGES) {
			// The arc bulging toward +x is centred on the -x common neighbour.
			const [c0, c1] = commonNeighbours(p, q);
			path.push(...arc(p, q, c0[0] < c1[0] ? c0 : c1));
		}
	}
	if (start) {
		if (endCaps) path.push(['M', 0, 0], ['L', 1, 0]);
		else for (const edge of START_EDGES) path.push(...lens(edge));
	}
	if (end && endCaps) path.push(['M', 0, 1], ['L', 1, 1]);
	return path;
};

export const generateFlowerOfLifeSubunits = (): PathSegment[][] => [generateFlowerOfLifeUnit()];

/** One middle quad, for the picker tile. */
export const generateFlowerOfLifePreview = (): PathSegment[] => generateFlowerOfLifeUnit();

/**
 * Rebuilds the first and last quads (band start lenses, end caps) and, with
 * `keepPartnerSeam: false`, drops the left outline where a left partner band
 * draws it. Everything stays inside the band's own quads.
 */
export const adjustFlowerOfLifeAfterMapping = (
	patternBand: PathSegment[][],
	quadBand: Quadrilateral[],
	tiledPatternConfig: TiledPatternConfig,
	bandContext?: { leftPartnerBand?: number }
): PathSegment[][] => {
	const { endCaps = false, keepPartnerSeam = true } = tiledPatternConfig.config;
	const leftSeam = keepPartnerSeam || bandContext?.leftPartnerBand === undefined;
	const last = quadBand.length - 1;
	return patternBand.map((facet, i) => {
		const start = i === 0;
		const end = i === last;
		if (!start && !(end && endCaps) && leftSeam) return facet;
		return transformPatternByQuad(
			generateFlowerOfLifeUnit({ start, end, endCaps, leftSeam }),
			quadBand[i]
		);
	});
};
