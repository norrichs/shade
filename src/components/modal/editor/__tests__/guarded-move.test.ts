import type { BezierConfig, PointConfig2 } from '#lib/types.js';
import { guardedMove, type CurveGuard } from '../path-editor';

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
		expect(result).toBe(current);
	});
});
