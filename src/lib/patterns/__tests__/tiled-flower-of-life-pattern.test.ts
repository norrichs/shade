import { Vector3 } from 'three';
import type { ArcPathSegment, PathSegment, Point, TiledPatternConfig } from '#lib/types.js';
import { arcCenterParams, arcPointAt } from '#lib/patterns/arc.js';
import {
	adjustFlowerOfLifeAfterMapping,
	generateFlowerOfLifePreview,
	generateFlowerOfLifeSubunits
} from '#lib/patterns/tiled-flower-of-life-pattern.js';
import { tiledPatternConfigs } from '#lib/shades-config.js';

const H = Math.sqrt(3) / 2;

/** Each arc as [start, mid, end] in lattice units (x · 1, y · H). */
const arcs = (path: PathSegment[], rows = 1): [Point, Point, Point][] => {
	const out: [Point, Point, Point][] = [];
	let cur: Point = { x: 0, y: 0 };
	const lattice = (p: Point) => ({ x: p.x, y: p.y * H * rows });
	for (const seg of path) {
		if (seg[0] === 'M') cur = { x: seg[1], y: seg[2] };
		else if (seg[0] === 'A') {
			const params = arcCenterParams(cur, seg as ArcPathSegment)!;
			const end = { x: seg[6], y: seg[7] };
			out.push([lattice(cur), lattice(arcPointAt(params, 0.5)), lattice(end)]);
			cur = end;
		}
	}
	return out;
};

/** Lattice points: row k holds integer x when (k even) === cornersAtBottom. */
const isLatticeCentre = (c: Point, cornersAtBottom: boolean) => {
	const k = Math.round(c.y / H);
	if (Math.abs(c.y - k * H) > 1e-6) return false;
	const offset = (k % 2 === 0) === cornersAtBottom ? 0 : 0.5;
	const f = c.x - offset;
	return Math.abs(f - Math.round(f)) < 1e-6;
};

/** Centre of the circle through three points. */
const centre = (a: Point, b: Point, c: Point): Point => {
	const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
	const a2 = a.x ** 2 + a.y ** 2;
	const b2 = b.x ** 2 + b.y ** 2;
	const c2 = c.x ** 2 + c.y ** 2;
	return {
		x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
		y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d
	};
};

describe('tiledFlowerOfLifePattern-0', () => {
	const [B, A] = generateFlowerOfLifeSubunits();

	it.each([
		['B', B, true],
		['A', A, false]
	])(
		'subunit %s: every arc is a radius-1 circle on a lattice point, inside the quad',
		(_n, unit, corners) => {
			const list = arcs(unit);
			expect(list.length).toBeGreaterThan(0);
			for (const [p0, pm, p1] of list) {
				for (const p of [p0, pm, p1]) {
					expect(p.x).toBeGreaterThanOrEqual(-1e-9);
					expect(p.x).toBeLessThanOrEqual(1 + 1e-9);
					expect(p.y).toBeGreaterThanOrEqual(-1e-9);
					expect(p.y).toBeLessThanOrEqual(H + 1e-9);
				}
				const c = centre(p0, pm, p1);
				expect(Math.hypot(p0.x - c.x, p0.y - c.y)).toBeCloseTo(1, 9);
				expect(isLatticeCentre(c, corners)).toBe(true);
			}
		}
	);

	it('A is B mirrored top to bottom, so subunits meet along their shared edge', () => {
		const ends = (unit: PathSegment[], y: number) =>
			arcs(unit)
				.flatMap(([p0, , p1]) => [p0, p1])
				.filter((p) => Math.abs(p.y - y) < 1e-9)
				.map((p) => Math.round(p.x * 1e6) / 1e6 + 0)
				.sort((a, b) => a - b);
		// B's top edge meets A's bottom edge (quad i+1 above quad i).
		expect(ends(B, H)).toEqual(ends(A, 0));
		expect(ends(A, H)).toEqual(ends(B, 0));
	});

	it('the preview stacks two rows', () => {
		const list = arcs(generateFlowerOfLifePreview(), 2);
		for (const [p0, pm, p1] of list) {
			const c = centre(p0, pm, p1);
			expect(Math.hypot(p0.x - c.x, p0.y - c.y)).toBeCloseTo(1, 9);
			expect(isLatticeCentre(c, true)).toBe(true);
		}
	});

	describe('end caps', () => {
		const quad = (i: number) => ({
			a: new Vector3(0, i, 0),
			b: new Vector3(1, i, 0),
			c: new Vector3(1, i + 1, 0),
			d: new Vector3(0, i + 1, 0)
		});
		const quads = [quad(0), quad(1), quad(2), quad(3)];
		const band: PathSegment[][] = quads.map(() => [['M', 0.5, 0.5]]);
		const base = tiledPatternConfigs['tiledFlowerOfLifePattern-0'] as TiledPatternConfig;

		it('are off by default', () => {
			expect(adjustFlowerOfLifeAfterMapping(band, quads, base)).toBe(band);
		});

		it('close the start and end edges when on, without mutating the input', () => {
			const config = { ...base, config: { ...base.config, endCaps: true } };
			const out = adjustFlowerOfLifeAfterMapping(band, quads, config);
			expect(out[0].slice(-2)).toEqual([
				['M', 0, 0],
				['L', 1, 0]
			]);
			expect(out[3].slice(-2)).toEqual([
				['M', 0, 4],
				['L', 1, 4]
			]);
			expect(band[0]).toHaveLength(1);
		});
	});
});
