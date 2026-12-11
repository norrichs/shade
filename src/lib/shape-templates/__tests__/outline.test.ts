import { describe, it, expect } from '@jest/globals';
import { pointOnRay } from '../../../components/modal/editor/path-editor';
import {
	buildTemplatePaths,
	clipOutlineToWedge,
	mapOutline,
	nearestOnOutline,
	pointAt,
	reverseOutline,
	sampleOutline,
	subOutline,
	tangentAt,
	turningAngle,
	type Outline,
	type Vec
} from '../outline';

const SQUARE = 'M0 0 L1 0 L1 1 L0 1 Z';
const circleD = (cx: number, cy: number, r: number) =>
	`M${cx + r} ${cy} A${r} ${r} 0 0 1 ${cx} ${cy + r} A${r} ${r} 0 0 1 ${cx - r} ${cy} ` +
	`A${r} ${r} 0 0 1 ${cx} ${cy - r} A${r} ${r} 0 0 1 ${cx + r} ${cy} Z`;

const close = (a: Vec, b: Vec, eps = 1e-6) => {
	expect(a.x).toBeCloseTo(b.x, -Math.log10(eps));
	expect(a.y).toBeCloseTo(b.y, -Math.log10(eps));
};

describe('buildTemplatePaths', () => {
	it('applies the matrix', () => {
		const { paths, bounds } = buildTemplatePaths([
			{ id: 'sq', d: SQUARE, matrix: [2, 0, 0, 2, 10, 0] }
		]);
		expect(paths).toHaveLength(1);
		expect(paths[0].id).toBe('sq');
		expect(paths[0].closed).toBe(true);
		expect(paths[0].bounds.x).toBeCloseTo(10);
		expect(paths[0].bounds.width).toBeCloseTo(2);
		expect(bounds).toEqual(paths[0].bounds);
	});

	it('splits compound subpaths with distinct ids', () => {
		const { paths, bounds } = buildTemplatePaths([
			{ id: 'o', d: `${SQUARE} M5 5 L6 5 L6 6 Z`, matrix: [1, 0, 0, 1, 0, 0] }
		]);
		expect(paths.map((p) => p.id)).toEqual(['o#0', 'o#1']);
		expect(bounds.width).toBeCloseTo(6);
	});

	it('treats an open path drawn back to its start as closed', () => {
		const { paths } = buildTemplatePaths([
			{ id: 'p', d: 'M0 0 L1 0 L1 1 L0 0', matrix: [1, 0, 0, 1, 0, 0] }
		]);
		expect(paths[0].closed).toBe(true);
	});

	it('keeps open paths open and skips empty ones', () => {
		const { paths } = buildTemplatePaths([
			{ id: 'a', d: 'M0 0 L3 4', matrix: [1, 0, 0, 1, 0, 0] },
			{ id: 'b', d: 'M5 5', matrix: [1, 0, 0, 1, 0, 0] }
		]);
		expect(paths.map((p) => [p.id, p.closed])).toEqual([['a', false]]);
	});

	it('draws arcs (circle) with the right extent', () => {
		const { paths } = buildTemplatePaths([
			{ id: 'c', d: circleD(0, 0, 5), matrix: [1, 0, 0, 1, 0, 0] }
		]);
		expect(paths[0].bounds.width).toBeCloseTo(10, 3);
	});
});

describe('sampleOutline', () => {
	it('keeps corners and measures a closed square', () => {
		const o = sampleOutline(SQUARE, 0.1);
		expect(o.closed).toBe(true);
		expect(o.length).toBeCloseTo(4);
		for (const corner of [
			{ x: 0, y: 0 },
			{ x: 1, y: 0 },
			{ x: 1, y: 1 },
			{ x: 0, y: 1 }
		]) {
			expect(o.points.some((p) => Math.hypot(p.x - corner.x, p.y - corner.y) < 1e-9)).toBe(true);
		}
		// The closing point is not repeated.
		const first = o.points[0];
		const last = o.points[o.points.length - 1];
		expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeGreaterThan(1e-9);
		expect(o.cum[0]).toBe(0);
	});

	it('respects the maximum spacing', () => {
		const o = sampleOutline(circleD(0, 0, 100), 5);
		expect(o.length).toBeCloseTo(2 * Math.PI * 100, 0);
		for (let i = 1; i < o.points.length; i++) {
			expect(o.cum[i] - o.cum[i - 1]).toBeLessThanOrEqual(5 + 1e-9);
		}
	});

	it('samples an open path end to end', () => {
		const o = sampleOutline('M0 0 L10 0', 1);
		expect(o.closed).toBe(false);
		close(o.points[0], { x: 0, y: 0 });
		close(o.points[o.points.length - 1], { x: 10, y: 0 });
		expect(o.length).toBeCloseTo(10);
	});
});

describe('outline queries', () => {
	const square = sampleOutline(SQUARE, 0.05);

	it('pointAt wraps on a closed outline and clamps on an open one', () => {
		close(pointAt(square, 0.5), { x: 0.5, y: 0 });
		close(pointAt(square, 4.5), { x: 0.5, y: 0 });
		close(pointAt(square, -0.5), { x: 0, y: 0.5 });
		const line = sampleOutline('M0 0 L10 0', 1);
		close(pointAt(line, 20), { x: 10, y: 0 });
		close(pointAt(line, -1), { x: 0, y: 0 });
	});

	it('nearestOnOutline projects onto the closest edge, including the closing one', () => {
		const hit = nearestOnOutline(square, { x: 0.5, y: -1 });
		close(hit.point, { x: 0.5, y: 0 });
		expect(hit.t).toBeCloseTo(0.5);
		expect(hit.distance).toBeCloseTo(1);
		const closing = nearestOnOutline(square, { x: -1, y: 0.25 });
		close(closing.point, { x: 0, y: 0.25 });
		expect(closing.t).toBeCloseTo(3.75);
	});

	it('tangentAt is one-sided at a corner', () => {
		close(tangentAt(square, 1, 1, 0.01), { x: 0, y: 1 });
		close(tangentAt(square, 1, -1, 0.01), { x: 1, y: 0 });
	});

	it('turningAngle is π/2 at a square corner, 0 mid-edge, small on a circle', () => {
		expect(turningAngle(square, 1, 0.02)).toBeCloseTo(Math.PI / 2, 5);
		expect(turningAngle(square, 1.5, 0.02)).toBeCloseTo(0, 5);
		const circle = sampleOutline(circleD(0, 0, 100), 2);
		expect(turningAngle(circle, 123, 2)).toBeLessThan(0.1);
	});

	it('subOutline wraps forward on a closed outline', () => {
		const sub = subOutline(square, 3.5, 4.5);
		expect(sub.closed).toBe(false);
		expect(sub.length).toBeCloseTo(1);
		close(sub.points[0], { x: 0, y: 0.5 });
		close(sub.points[sub.points.length - 1], { x: 0.5, y: 0 });
		expect(sub.points.some((p) => Math.hypot(p.x, p.y) < 1e-9)).toBe(true);
		// A t1 below t0 also wraps.
		expect(subOutline(square, 3.5, 0.5).length).toBeCloseTo(1);
	});

	it('reverseOutline runs the other way with the same length', () => {
		const line = sampleOutline('M0 0 L10 0', 1);
		const back = reverseOutline(line);
		close(back.points[0], { x: 10, y: 0 });
		expect(back.length).toBeCloseTo(10);
		const sq = reverseOutline(square);
		expect(sq.length).toBeCloseTo(4);
		expect(sq.closed).toBe(true);
	});

	it('mapOutline recomputes lengths', () => {
		const scaled = mapOutline(square, (p) => ({ x: p.x * 3, y: p.y * 3 }));
		expect(scaled.length).toBeCloseTo(12);
		expect(scaled.cum[scaled.cum.length - 1]).toBeLessThan(12);
	});
});

describe('clipOutlineToWedge', () => {
	const circle = sampleOutline(circleD(0, 0, 100), 1);

	it('takes the stretch between the 0 ray and the wedge ray', () => {
		const wedge = Math.PI / 3;
		const stretch = clipOutlineToWedge(circle, wedge) as Outline;
		expect(stretch).toBeDefined();
		expect(stretch.closed).toBe(false);
		close(stretch.points[0], { x: 0, y: 100 }, 1e-3);
		close(stretch.points[stretch.points.length - 1], pointOnRay(100, wedge), 0.05); // paper approximates arcs with cubics (~3e-4·r)
		expect(stretch.length).toBeCloseTo((100 * Math.PI) / 3, 0);
	});

	it('covers the −x half for a lateral (π) wedge', () => {
		const stretch = clipOutlineToWedge(circle, Math.PI) as Outline;
		close(stretch.points[0], { x: 0, y: 100 }, 1e-3);
		close(stretch.points[stretch.points.length - 1], { x: 0, y: -100 }, 1e-3);
		expect(stretch.points.every((p) => p.x <= 1e-6)).toBe(true);
	});

	it('returns undefined when the outline does not cross both rays', () => {
		const away = sampleOutline(circleD(500, 500, 100), 1);
		expect(clipOutlineToWedge(away, Math.PI / 3)).toBeUndefined();
	});

	it('works whichever way the outline runs', () => {
		const stretch = clipOutlineToWedge(reverseOutline(circle), Math.PI / 2) as Outline;
		close(stretch.points[0], { x: 0, y: 100 }, 1e-3);
		close(stretch.points[stretch.points.length - 1], { x: -100, y: 0 }, 1e-3);
	});
});
