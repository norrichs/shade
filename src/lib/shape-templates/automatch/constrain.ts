/**
 * Makes an automatch candidate obey the editor's constraints, the same way a
 * hand drag does: every changed point is replayed as a drag through the
 * editor's `limits` (`applyLimits`). Coupling is not replayed — automatch sets
 * every handle itself — but joints are kept coincident afterwards.
 */
import type { BezierConfig, PointConfig2 } from '#lib/types.js';
import { applyLimits, type LimitFunction } from '../../../components/modal/editor/path-editor';

const clone = (curves: BezierConfig[]): BezierConfig[] =>
	curves.map((curve) => ({
		...curve,
		points: curve.points.map((point) => ({ ...point })) as BezierConfig['points']
	}));

const extent = (curves: BezierConfig[]): number => {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const curve of curves) {
		for (const p of curve.points) {
			minX = Math.min(minX, p.x);
			minY = Math.min(minY, p.y);
			maxX = Math.max(maxX, p.x);
			maxY = Math.max(maxY, p.y);
		}
	}
	return Math.max(maxX - minX, maxY - minY, 0);
};

/**
 * A run is closed if the editor says so, or if its first and last anchors
 * coincide (an asymmetric GCS shape is a loop in the data without the prop).
 */
export const isClosedRun = (curves: BezierConfig[], closedProp = false): boolean => {
	if (closedProp) return true;
	if (curves.length === 0) return false;
	const first = curves[0].points[0];
	const last = curves[curves.length - 1].points[3];
	const tolerance = 1e-9 * Math.max(1, extent(curves));
	return Math.hypot(first.x - last.x, first.y - last.y) <= tolerance;
};

const same = (a: PointConfig2, b: PointConfig2) =>
	a.x === b.x && a.y === b.y && a.pointType === b.pointType;

/** Copy each joint's end anchor onto the next curve's start anchor (wrapping when closed). */
const syncJoints = (curves: BezierConfig[], closed: boolean): void => {
	for (let i = 0; i + 1 < curves.length; i++) {
		curves[i + 1].points[0] = { ...curves[i].points[3] };
	}
	if (closed && curves.length > 0) {
		curves[0].points[0] = { ...curves[curves.length - 1].points[3] };
	}
};

/**
 * `target` with every point that differs from `from` replayed as a drag from
 * its `from` position through `limits`: anchors first (they may drag
 * partners), then handles. Returns a new array; inputs are not mutated.
 */
export const constrainCurves = (
	target: BezierConfig[],
	from: BezierConfig[],
	limits: LimitFunction[],
	closed: boolean
): BezierConfig[] => {
	let acc = clone(from);
	if (acc.length !== target.length) acc = clone(target);
	const replay = (curveIndex: number, pointIndex: number) => {
		const wanted = target[curveIndex].points[pointIndex];
		const current = acc[curveIndex].points[pointIndex];
		if (same(wanted, current)) return;
		if (limits.length === 0) {
			acc[curveIndex].points[pointIndex] = { ...wanted };
			return;
		}
		acc = applyLimits({
			limits,
			curveDef: acc,
			curveIndex,
			pointIndex,
			newPoint: { ...wanted },
			oldPoint: { ...current },
			closed
		});
	};
	for (let c = 0; c < target.length; c++) {
		replay(c, 0);
		replay(c, 3);
	}
	for (let c = 0; c < target.length; c++) {
		replay(c, 1);
		replay(c, 2);
	}
	syncJoints(acc, closed);
	return acc;
};
