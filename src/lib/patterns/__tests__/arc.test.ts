import { Vector3 } from 'three';
import type { ArcPathSegment, PathSegment } from '#lib/types.js';
import { arcCenterParams, arcPointAt, arcThroughPoints, sampleArc } from '#lib/patterns/arc.js';
import { transformPatternByQuad } from '#lib/patterns/quadrilateral.js';

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('arcCenterParams', () => {
	it('recovers a quarter circle (sweep 1 = increasing angle)', () => {
		const p = arcCenterParams({ x: 1, y: 0 }, ['A', 1, 1, 0, 0, 1, 0, 1])!;
		close(p.cx, 0);
		close(p.cy, 0);
		close(p.dTheta, Math.PI / 2);
		const mid = arcPointAt(p, 0.5);
		close(mid.x, Math.SQRT1_2);
		close(mid.y, Math.SQRT1_2);
	});

	it('takes the major arc with the large-arc flag', () => {
		const p = arcCenterParams({ x: 1, y: 0 }, ['A', 1, 1, 0, 1, 0, 0, 1])!;
		close(p.dTheta, -1.5 * Math.PI);
		close(p.cx, 0);
		close(p.cy, 0);
	});

	it('handles ellipses', () => {
		const p = arcCenterParams({ x: 2, y: 0 }, ['A', 2, 1, 0, 0, 1, 0, 1])!;
		const mid = arcPointAt(p, 0.5);
		close((mid.x / 2) ** 2 + mid.y ** 2, 1);
	});
});

describe('arcThroughPoints', () => {
	it.each([
		['minor, sweep 1', { x: 1, y: 0 }, { x: Math.SQRT1_2, y: Math.SQRT1_2 }, { x: 0, y: 1 }],
		['minor, sweep 0', { x: 0, y: 1 }, { x: Math.SQRT1_2, y: Math.SQRT1_2 }, { x: 1, y: 0 }],
		['major', { x: 1, y: 0 }, { x: -Math.SQRT1_2, y: Math.SQRT1_2 }, { x: 0, y: -1 }]
	])('round-trips a %s arc', (_name, p0, pm, p1) => {
		const seg = arcThroughPoints(p0, pm, p1) as ArcPathSegment;
		expect(seg[0]).toBe('A');
		close(seg[1], 1);
		const params = arcCenterParams(p0, seg)!;
		const mid = arcPointAt(params, 0.5);
		close(mid.x, pm.x, 1e-9);
		close(mid.y, pm.y, 1e-9);
	});

	it('degrades to a line for collinear points', () => {
		expect(arcThroughPoints({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 })).toEqual(['L', 2, 2]);
	});
});

describe('sampleArc', () => {
	it('samples on the circle and ends at the endpoint', () => {
		const pts = sampleArc({ x: 1, y: 0 }, ['A', 1, 1, 0, 0, 1, 0, 1], 8);
		expect(pts).toHaveLength(8);
		for (const p of pts) close(Math.hypot(p.x, p.y), 1);
		expect(pts[7]).toEqual({ x: 0, y: 1 });
	});
});

describe('transformPatternByQuad with arcs', () => {
	const quad = {
		a: new Vector3(10, 20, 0),
		b: new Vector3(40, 22, 0),
		c: new Vector3(43, 50, 0),
		d: new Vector3(8, 47, 0)
	};
	const mapUnit = (x: number, y: number) =>
		transformPatternByQuad([['M', x, y]], quad)[0].slice(1) as [number, number];

	it('maps the endpoints and passes through the mapped midpoint', () => {
		const path: PathSegment[] = [
			['M', 1, 0],
			['A', 1, 1, 0, 0, 1, 0, 1]
		];
		const [m, a] = transformPatternByQuad(path, quad);
		const [x0, y0] = mapUnit(1, 0);
		const [x1, y1] = mapUnit(0, 1);
		const [xm, ym] = mapUnit(Math.SQRT1_2, Math.SQRT1_2);
		expect(m).toEqual(['M', x0, y0]);
		expect(a[0]).toBe('A');
		close(a[6] as number, x1);
		close(a[7] as number, y1);
		// The mapped midpoint lies on the fitted circle, on the drawn (minor) side.
		const p = arcCenterParams({ x: x0, y: y0 }, a as ArcPathSegment)!;
		close(Math.hypot(xm - p.cx, ym - p.cy), p.rx, 1e-6);
		expect(Math.abs(p.dTheta)).toBeLessThan(Math.PI);
		// …and within the drawn sweep.
		const TAU = 2 * Math.PI;
		const delta = Math.atan2(ym - p.cy, xm - p.cx) - p.theta1;
		const along = p.dTheta > 0 ? ((delta % TAU) + TAU) % TAU : -(((-delta % TAU) + TAU) % TAU);
		const t = along / p.dTheta;
		expect(t).toBeGreaterThan(0);
		expect(t).toBeLessThan(1);
	});

	it('tracks the pen through Z for a following arc', () => {
		const path: PathSegment[] = [['M', 1, 0], ['L', 1, 1], ['Z'], ['A', 1, 1, 0, 0, 1, 0, 1]];
		const out = transformPatternByQuad(path, quad);
		const params = arcCenterParams(
			{ x: out[0][1] as number, y: out[0][2] as number },
			out[3] as ArcPathSegment
		);
		expect(params).not.toBeNull();
	});
});
