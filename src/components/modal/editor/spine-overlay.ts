import { deepClone } from '#lib/deep-clone.js';
import { straightSpineFor } from '#lib/shades-config.js';
import type {
	BezierConfig,
	CurveSampleMethod,
	GlobuleConfig,
	PointConfig2,
	SpineCurveConfig
} from '#lib/types.js';
import {
	computeSpinePlacement,
	Q_CAP,
	type ReachAt,
	type SpinePlacement
} from '#lib/spine/spine-placement.js';
import type { CurveGuard } from './path-editor';

type Point = { x: number; y: number };

/**
 * One segment per level across the spine, in (u, v): from the ring's -d reach to its +d reach,
 * where d = (cos phi, sin phi) is the ring's local axis.
 */
export const spineLevelLines = (
	placement: SpinePlacement,
	reachAt: ReachAt
): { a: Point; b: Point }[] =>
	placement.levels.map(({ t, point, phi }) => {
		const { plus, minus } = reachAt(t);
		const dx = Math.cos(phi);
		const dy = Math.sin(phi);
		return {
			a: { x: point.x - minus * dx, y: point.y - minus * dy },
			b: { x: point.x + plus * dx, y: point.y + plus * dy }
		};
	});

/** Scores a candidate spine by its tightest inside gap; ok while no stretch is below Q_CAP. */
export const spineGuard =
	({
		angle,
		...input
	}: Omit<Parameters<typeof computeSpinePlacement>[0], 'spine'> & { angle: number }): CurveGuard =>
	(curveDef: BezierConfig[]) => {
		const { minQ } = computeSpinePlacement({
			...input,
			spine: { type: 'SpineCurveConfig', angle, curves: curveDef }
		});
		return { score: minQ, ok: minQ >= Q_CAP };
	};

/** Gives a globule without a spine a straight one along its silhouette; otherwise leaves it as is. */
export const withSpineSeeded = (globule: GlobuleConfig): GlobuleConfig => {
	if (globule.spineCurveConfig) return globule;
	if (!globule.silhouetteConfig?.curves?.length) return globule;
	return { ...globule, spineCurveConfig: straightSpineFor(globule.silhouetteConfig) };
};

/** The Follow Spine sample method, keeping `divisions` and, if already following, `minInsideGap`. */
export const followSpineMethod = (method: CurveSampleMethod): CurveSampleMethod =>
	method.method === 'spineCurve' ? method : { method: 'spineCurve', divisions: method.divisions };

/**
 * Apply an edit to a globule's spine, seeding a straight spine first if it has none,
 * and switch sampling to Follow Spine in the same write: editing the spine is how
 * the designer opts into it. Without a silhouette to seed from, nothing changes.
 */
export const withSpineEdit = (
	globule: GlobuleConfig,
	edit: (spine: SpineCurveConfig) => SpineCurveConfig
): GlobuleConfig => {
	const seeded = withSpineSeeded(globule);
	if (!seeded.spineCurveConfig) return globule;
	return {
		...seeded,
		spineCurveConfig: edit(seeded.spineCurveConfig),
		levelConfig: {
			...seeded.levelConfig,
			silhouetteSampleMethod: followSpineMethod(seeded.levelConfig.silhouetteSampleMethod)
		}
	};
};

/** Unit direction a curve leaves its end anchor in: the last handle, or earlier points if it collapsed. */
const endDirection = (curve: BezierConfig): Point => {
	const [p0, p1, p2, p3] = curve.points;
	for (const from of [p2, p1, p0]) {
		const dx = p3.x - from.x;
		const dy = p3.y - from.y;
		const length = Math.hypot(dx, dy);
		if (length > 1e-9) return { x: dx / length, y: dy / length };
	}
	return { x: 0, y: -1 };
};

/**
 * Append a straight curve `step` long that continues along the last curve's end
 * tangent, handles at 1/3 and 2/3, so the join is smooth. A spine's "add curve":
 * the generic `addCurve` heads off sideways, which puts a corner at the join.
 */
export const appendTangentCurve = (curveDef: BezierConfig[], step: number): BezierConfig[] => {
	if (curveDef.length === 0) return curveDef;
	const curves = deepClone(curveDef);
	const last = curves[curves.length - 1];
	const direction = endDirection(last);
	const end = last.points[3];
	end.pointType = 'smooth';
	const at = (f: number): PointConfig2 => ({
		type: 'PointConfig2',
		x: end.x + direction.x * step * f,
		y: end.y + direction.y * step * f
	});
	curves.push({
		type: 'BezierConfig',
		points: [{ ...end }, at(1 / 3), at(2 / 3), at(1)]
	});
	return curves;
};
