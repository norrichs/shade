import { straightSpineFor } from '#lib/shades-config.js';
import type { BezierConfig, GlobuleConfig } from '#lib/types.js';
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
