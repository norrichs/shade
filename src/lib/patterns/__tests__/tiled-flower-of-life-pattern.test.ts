import { Vector3 } from 'three';
import type {
	ArcPathSegment,
	BandCutPattern,
	PathSegment,
	Point,
	Quadrilateral,
	TiledPatternConfig
} from '#lib/types.js';
import { arcCenterParams, arcPointAt, sampleArc } from '#lib/patterns/arc.js';
import { transformPatternByQuad } from '#lib/patterns/quadrilateral.js';
import {
	adjustFlowerOfLifeAfterMapping,
	adjustFlowerOfLifeAfterTiling,
	generateFlowerOfLifeSubunits,
	generateFlowerOfLifeUnit
} from '#lib/patterns/tiled-flower-of-life-pattern.js';
import { tiledPatternConfigs } from '#lib/shades-config.js';

const H = Math.sqrt(3) / 2;
// An ideal quad in lattice units: `columns` wide, 2 rows tall.
const QH = 2 * H;

type Arc = { p0: Point; pm: Point; p1: Point; c: Point; r: number };
type Line = { p0: Point; p1: Point };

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

/** Arcs and lines of a path, scaled from unit space into lattice units (s = 1). */
const parse = (path: PathSegment[], scale: { x: number; y: number }) => {
	const arcs: Arc[] = [];
	const lines: Line[] = [];
	let cur: Point = { x: 0, y: 0 };
	const lat = (p: Point) => ({ x: p.x * scale.x, y: p.y * scale.y });
	for (const seg of path) {
		if (seg[0] === 'M') cur = { x: seg[1], y: seg[2] };
		else if (seg[0] === 'L') {
			lines.push({ p0: lat(cur), p1: lat({ x: seg[1], y: seg[2] }) });
			cur = { x: seg[1], y: seg[2] };
		} else if (seg[0] === 'A') {
			const end = { x: seg[6], y: seg[7] };
			const params = arcCenterParams(cur, seg as ArcPathSegment)!;
			const p0 = lat(cur);
			const pm = lat(arcPointAt(params, 0.5));
			const p1 = lat(end);
			const c = centre(p0, pm, p1);
			arcs.push({ p0, pm, p1, c, r: Math.hypot(p0.x - c.x, p0.y - c.y) });
			cur = end;
		}
	}
	return { arcs, lines };
};

/** Lattice points: integer x on even rows, half-integer x on odd rows. */
const isLatticePoint = (p: Point) => {
	const k = Math.round(p.y / H);
	if (Math.abs(p.y - k * H) > 1e-6) return false;
	const f = p.x - (k % 2 === 0 ? 0 : 0.5);
	return Math.abs(f - Math.round(f)) < 1e-6;
};

const r6 = (n: number) => Math.round(n * 1e6) / 1e6 + 0;
const arcKey = (p0: Point, p1: Point, c: Point, wrapX: number) => {
	const w = (x: number) => r6(((r6(x) % wrapX) + wrapX) % wrapX);
	const ends = [p0, p1].map((p) => `${w(p.x)},${r6(p.y)}`).sort();
	return `${ends.join('|')}@${w(c.x)},${r6(c.y)}`;
};

const base = tiledPatternConfigs['tiledFlowerOfLifePattern-0'] as TiledPatternConfig;
const withConfig = (config: Partial<TiledPatternConfig['config']>): TiledPatternConfig => ({
	...base,
	config: { ...base.config, ...config }
});

describe.each([1, 2, 3])('tiledFlowerOfLifePattern-0 unit, %i columns', (columns) => {
	const QW = columns;
	const gen = (opts: object = {}) => generateFlowerOfLifeUnit({ columns, ...opts });
	const scale = { x: QW, y: QH };
	it('is one subunit', () => {
		expect(generateFlowerOfLifeSubunits(columns)).toHaveLength(1);
	});

	it.each([
		['middle', {}],
		['start', { start: true }],
		['end', { end: true }],
		['capped start', { start: true, endCaps: true }],
		['capped end', { end: true, endCaps: true }],
		['no seam', { leftSeam: false }]
	])('%s: every arc is a minor 60° arc of a lattice circle between lattice points', (_n, opts) => {
		const { arcs } = parse(gen(opts), scale);
		expect(arcs.length).toBeGreaterThan(0);
		for (const a of arcs) {
			expect(a.r).toBeCloseTo(1, 9);
			expect(isLatticePoint(a.c)).toBe(true);
			expect(isLatticePoint(a.p0)).toBe(true);
			expect(isLatticePoint(a.p1)).toBe(true);
			expect(Math.hypot(a.p0.x - a.p1.x, a.p0.y - a.p1.y)).toBeCloseTo(1, 9);
			// Minor arc: the midpoint lies on the chord's far side from the centre.
			const mx = (a.p0.x + a.p1.x) / 2 - a.c.x;
			const my = (a.p0.y + a.p1.y) / 2 - a.c.y;
			expect(mx * (a.pm.x - a.c.x) + my * (a.pm.y - a.c.y)).toBeGreaterThan(0);
		}
	});

	it('middle quad: 6 lenses per column plus the 2-arc left outline', () => {
		expect(parse(gen(), scale).arcs).toHaveLength(12 * columns + 2);
		expect(parse(gen({ leftSeam: false }), scale).arcs).toHaveLength(12 * columns);
	});

	it('the left side reaches the cusp at x = −½; the right outline stays inside the quad', () => {
		const { arcs } = parse(gen(), scale);
		const xs = arcs.flatMap((a) => [a.p0.x, a.p1.x, a.pm.x]);
		expect(Math.min(...xs)).toBeCloseTo(-0.5, 9);
		expect(Math.max(...xs)).toBeLessThanOrEqual(QW + 1e-9);
	});

	it('band start adds the two bottom-edge lenses; capped, a straight line instead', () => {
		const onBottom = (a: Arc) => Math.abs(a.p0.y) < 1e-9 && Math.abs(a.p1.y) < 1e-9;
		expect(parse(gen(), scale).arcs.filter(onBottom)).toHaveLength(0);
		expect(parse(gen({ start: true }), scale).arcs.filter(onBottom)).toHaveLength(2 * columns);
		const capped = parse(gen({ start: true, endCaps: true }), scale);
		expect(capped.arcs.filter(onBottom)).toHaveLength(0);
		expect(capped.lines).toEqual([{ p0: { x: 0, y: 0 }, p1: { x: QW, y: 0 } }]);
	});

	it('a capped end keeps nothing above the end line', () => {
		const { arcs, lines } = parse(gen({ end: true, endCaps: true }), scale);
		for (const a of arcs) expect(a.pm.y).toBeLessThanOrEqual(QH + 1e-9);
		expect(lines).toHaveLength(1);
		expect(lines[0].p0.y).toBeCloseTo(QH, 9);
	});
});

describe.each([1, 2, 3])('tiledFlowerOfLifePattern-0 tiling, %i columns', (columns) => {
	const QW = columns;
	const config = (c: Partial<TiledPatternConfig['config']> = {}) =>
		withConfig({ columnCount: columns, ...c });
	const BANDS = 3;
	const QUADS = 4;
	const WRAP = BANDS * QW;
	const quad = (band: number, i: number): Quadrilateral => ({
		a: new Vector3(band * QW, i * QH, 0),
		b: new Vector3((band + 1) * QW, i * QH, 0),
		c: new Vector3((band + 1) * QW, (i + 1) * QH, 0),
		d: new Vector3(band * QW, (i + 1) * QH, 0)
	});
	const tile = (config: TiledPatternConfig, hasLeftPartner: boolean) =>
		Array.from({ length: BANDS }, (_, b) => {
			const quads = Array.from({ length: QUADS }, (_, i) => quad(b, i));
			const unit = generateFlowerOfLifeSubunits(columns)[0];
			const mapped = quads.map((q) => transformPatternByQuad(unit, q));
			return adjustFlowerOfLifeAfterMapping(mapped, quads, config, {
				leftPartnerBand: hasLeftPartner ? (b + BANDS - 1) % BANDS : undefined
			});
		});
	const keysOf = (bands: PathSegment[][][]) =>
		bands
			.flat()
			.flatMap((path) => parse(path, { x: 1, y: 1 }).arcs)
			.map((a) => arcKey(a.p0, a.p1, a.c, WRAP));

	it('with the seam drawn once, a wrapping tube draws every lens arc exactly once', () => {
		const keys = keysOf(tile(config({ keepPartnerSeam: false }), true));
		expect(new Set(keys).size).toBe(keys.length);

		// Every lattice edge from the band start line to the end line, both arcs.
		const expected = new Set<string>();
		for (let k = 0; k <= 2 * QUADS; k += 1) {
			for (let x2 = 0; x2 < 2 * WRAP; x2 += 1) {
				const p = { x: x2 / 2, y: k * H };
				if (!isLatticePoint(p)) continue;
				for (const [dx, dy] of [
					[1, 0],
					[0.5, H],
					[-0.5, H]
				]) {
					const q = { x: p.x + dx, y: p.y + dy };
					if (q.y > QUADS * QH + 1e-9) continue;
					for (const sign of [1, -1]) {
						const c = { x: (p.x + q.x) / 2 - sign * dy * H, y: (p.y + q.y) / 2 + sign * dx * H };
						expected.add(arcKey(p, q, c, WRAP));
					}
				}
			}
		}
		expect(new Set(keys)).toEqual(expected);
	});

	it('with keepPartnerSeam (default), each band also draws its left outline', () => {
		const once = keysOf(tile(config({ keepPartnerSeam: false }), true)).length;
		expect(keysOf(tile(config(), true)).length - once).toBe(BANDS * QUADS * 2);
	});

	it('a band with no left partner keeps its left outline even when the seam is dropped', () => {
		const once = keysOf(tile(config({ keepPartnerSeam: false }), true)).length;
		const open = keysOf(tile(config({ keepPartnerSeam: false }), false)).length;
		expect(open - once).toBe(BANDS * QUADS * 2);
	});

	it('the adjuster does not mutate its input', () => {
		const quads = [quad(0, 0), quad(0, 1)];
		const unit = generateFlowerOfLifeSubunits(columns)[0];
		const mapped = quads.map((q) => transformPatternByQuad(unit, q));
		const copy = JSON.stringify(mapped);
		adjustFlowerOfLifeAfterMapping(mapped, quads, config({ endCaps: true }), {});
		expect(JSON.stringify(mapped)).toBe(copy);
	});
});

/** Distance from `p` to the nearest point of a path's strokes (arcs sampled finely). */
const distanceToPath = (p: Point, path: PathSegment[]) => {
	let best = Infinity;
	let cur: Point = { x: 0, y: 0 };
	const toSegment = (a: Point, b: Point) => {
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const t = Math.max(
			0,
			Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))
		);
		best = Math.min(best, Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y));
	};
	for (const seg of path) {
		if (seg[0] === 'M') cur = { x: seg[1], y: seg[2] };
		else if (seg[0] === 'L') {
			const next = { x: seg[1], y: seg[2] };
			toSegment(cur, next);
			cur = next;
		} else if (seg[0] === 'A') {
			let prev = cur;
			for (const q of sampleArc(cur, seg as ArcPathSegment, 256)) {
				toSegment(prev, q);
				prev = q;
			}
			cur = { x: seg[6], y: seg[7] };
		}
	}
	return best;
};

describe.each([1, 2, 3])('tiledFlowerOfLifePattern-0 label anchor, %i columns', (columns) => {
	// A slightly irregular quad, so the check does not rely on a rectangle.
	const quads: Quadrilateral[] = [
		{
			a: new Vector3(0, 0, 0),
			b: new Vector3(columns * 20, 1, 0),
			c: new Vector3(columns * 21, 36, 0),
			d: new Vector3(-1, 34, 0)
		},
		{
			a: new Vector3(-1, 34, 0),
			b: new Vector3(columns * 21, 36, 0),
			c: new Vector3(columns * 22, 70, 0),
			d: new Vector3(-2, 69, 0)
		}
	];

	it.each([false, true])('sits on a drawn stroke of the start cap (endCaps %s)', (endCaps) => {
		const config: TiledPatternConfig = {
			...base,
			config: { ...base.config, columnCount: columns, endCaps }
		};
		const unit = generateFlowerOfLifeSubunits(columns)[0];
		const paths = adjustFlowerOfLifeAfterMapping(
			quads.map((q) => transformPatternByQuad(unit, q)),
			quads,
			config,
			{}
		);
		const band = {
			facets: paths.map((path, i) => ({ path, quad: quads[i] })),
			tagAnchorPoint: { x: 0, y: 0 }
		} as unknown as BandCutPattern;
		const [adjusted] = adjustFlowerOfLifeAfterTiling([band], config);
		const anchor = adjusted.tagAnchorPoint;
		expect(distanceToPath(anchor, paths[0])).toBeLessThan(1e-3);
		// Not on the bare start edge a–b: without caps it lies outside the quad.
		const { a, b } = quads[0];
		const side = (b.x - a.x) * (anchor.y - a.y) - (b.y - a.y) * (anchor.x - a.x);
		if (endCaps) expect(Math.abs(side)).toBeLessThan(1e-6);
		else expect(side).toBeLessThan(-1);
		expect(adjusted.tagAnchorAutoAngle).toEqual(expect.any(Number));
		expect(band.tagAnchorPoint).toEqual({ x: 0, y: 0 });
	});
});
