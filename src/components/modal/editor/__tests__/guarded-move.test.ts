import type { BezierConfig, PointConfig2 } from '#lib/types.js';
import { guardAccepts, guardedMove, type CurveGuard } from '../path-editor';

const pt = (x: number, y: number): PointConfig2 => ({ type: 'PointConfig2', x, y });

// Single cubic; the last point is the one dragged.
const cubic = (end: PointConfig2): BezierConfig[] => [
	{
		type: 'BezierConfig',
		points: [pt(0, 0), pt(1, 0), pt(2, 0), end] as BezierConfig['points']
	}
];

const maxY = (curveDef: BezierConfig[]) => Math.max(...curveDef[0].points.map((p) => p.y));
const guard: CurveGuard = (curveDef) => ({ score: 10 - maxY(curveDef), ok: maxY(curveDef) <= 10 });
const apply = (point: PointConfig2) => cubic(point);
const endOf = (curveDef: BezierConfig[]) => curveDef[0].points[3];

describe('guardedMove', () => {
	it('passes an acceptable move through', () => {
		const result = guardedMove({
			apply,
			oldPoint: pt(0, 5),
			newPoint: pt(3, 8),
			current: cubic(pt(0, 5)),
			guard
		});
		expect(endOf(result)).toMatchObject({ x: 3, y: 8 });
	});

	it('stops at the boundary', () => {
		const result = guardedMove({
			apply,
			oldPoint: pt(0, 5),
			newPoint: pt(0, 20),
			current: cubic(pt(0, 5)),
			guard
		});
		expect(Math.abs(endOf(result).y - 10)).toBeLessThan(1e-3);
	});

	it('slides along the blocked axis', () => {
		const result = guardedMove({
			apply,
			oldPoint: pt(0, 5),
			newPoint: pt(8, 20),
			current: cubic(pt(0, 5)),
			guard
		});
		expect(endOf(result).x).toBe(8);
		expect(Math.abs(endOf(result).y - 10)).toBeLessThan(1e-3);
	});

	it('allows easing an already-invalid curve', () => {
		const result = guardedMove({
			apply,
			oldPoint: pt(0, 15),
			newPoint: pt(0, 12),
			current: cubic(pt(0, 15)),
			guard
		});
		expect(endOf(result).y).toBe(12);
	});

	it('refuses making an invalid curve worse', () => {
		const current = cubic(pt(0, 15));
		const result = guardedMove({
			apply,
			oldPoint: pt(0, 15),
			newPoint: pt(0, 18),
			current,
			guard
		});
		// Only the score tolerance (1e-3) of slack past where it started.
		expect(endOf(result).y).toBeLessThanOrEqual(15 + 1e-3);
	});

	it('does not score the current curve when the full move is ok', () => {
		const current = cubic(pt(0, 5));
		const scored: BezierConfig[][] = [];
		const counting: CurveGuard = (curveDef) => {
			scored.push(curveDef);
			return guard(curveDef);
		};
		guardedMove({ apply, oldPoint: pt(0, 5), newPoint: pt(3, 8), current, guard: counting });
		expect(scored).not.toContain(current);
		expect(scored).toHaveLength(1);
	});

	it('tolerates a tiny score drop on an invalid curve', () => {
		// Score is a plain field here so the drop can be set exactly.
		const scoreOf = (curveDef: BezierConfig[]) => -endOf(curveDef).x;
		const flat: CurveGuard = (curveDef) => ({ score: scoreOf(curveDef), ok: false });
		const current = cubic(pt(0, 0));
		const small = guardedMove({
			apply,
			oldPoint: pt(0, 0),
			newPoint: pt(0.0005, 0),
			current,
			guard: flat
		});
		expect(endOf(small).x).toBe(0.0005);
		const large = guardedMove({
			apply,
			oldPoint: pt(0, 0),
			newPoint: pt(0.01, 0),
			current,
			guard: flat
		});
		expect(endOf(large).x).toBeLessThanOrEqual(1e-3 + 1e-9);
	});
});

describe('guardAccepts', () => {
	it('accepts ok outright without scoring the current curve', () => {
		const current = cubic(pt(0, 15));
		let currentScored = 0;
		const counting: CurveGuard = (curveDef) => {
			if (curveDef === current) currentScored++;
			return guard(curveDef);
		};
		expect(guardAccepts(counting, current)(cubic(pt(0, 5)))).toBe(true);
		expect(currentScored).toBe(0);
	});

	it('scores the current curve once for several failing candidates', () => {
		const current = cubic(pt(0, 15));
		let currentScored = 0;
		const counting: CurveGuard = (curveDef) => {
			if (curveDef === current) currentScored++;
			return guard(curveDef);
		};
		const accepts = guardAccepts(counting, current);
		expect(accepts(cubic(pt(0, 14)))).toBe(true);
		expect(accepts(cubic(pt(0, 16)))).toBe(false);
		expect(accepts(cubic(pt(0, 15.0005)))).toBe(true);
		expect(currentScored).toBe(1);
	});
});
