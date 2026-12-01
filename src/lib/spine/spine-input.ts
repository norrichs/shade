import { silhouetteDirection } from '../generate-level';
import { generateSilhouette } from '../generate-shape';
import type { PrototypeAt } from '../gcs/gcs-blend';
import type { BezierConfig, GlobuleConfig, SilhouetteConfig } from '../types';
import type { computeSpinePlacement, HeightAt } from './spine-placement';
import { makeReachAt } from './spine-reach';

type SpinePlacementInput = Parameters<typeof computeSpinePlacement>[0];

/**
 * The silhouette's height at fraction t (the same arc-length fraction rings sample it at), normalized so
 * its start anchor is 0 and its end anchor 1. A rim that curls back goes below 0 or past 1. A silhouette
 * whose ends sit level has no height to keep, so it falls back to t.
 */
export const silhouetteHeightAt = (silhouetteConfig: SilhouetteConfig): HeightAt => {
	const curves = silhouetteConfig.curves;
	const y0 = curves[0]?.points[0].y ?? 0;
	const y1 = curves[curves.length - 1]?.points[3].y ?? 0;
	if (Math.abs(y1 - y0) < 1e-9) return (t) => t;
	const silhouette = generateSilhouette(silhouetteConfig);
	return (t) => (silhouette.getPointAt(t).y - y0) / (y1 - y0);
};

/**
 * Everything `computeSpinePlacement` needs for a globule, built one way for both the
 * generator and the editor overlay so they place levels identically. `curves`, when
 * given, replaces the stored spine's curves (a spine being dragged).
 *
 * Build it once per stored config: the returned `reachAt` memoizes per t.
 */
export const spinePlacementInput = (
	globule: Pick<
		GlobuleConfig,
		'levelConfig' | 'silhouetteConfig' | 'depthCurveConfig' | 'spineCurveConfig'
	>,
	prototypeAt: PrototypeAt,
	curves?: BezierConfig[]
): Required<Omit<SpinePlacementInput, 'minInsideGap'>> &
	Pick<SpinePlacementInput, 'minInsideGap'> => {
	const { levelConfig, silhouetteConfig, depthCurveConfig, spineCurveConfig } = globule;
	const spine = curves ? { ...spineCurveConfig, curves } : spineCurveConfig;
	const sampleMethod = levelConfig.silhouetteSampleMethod;
	return {
		spine,
		reachAt: makeReachAt({
			silhouetteConfig,
			depthCurveConfig,
			prototypeAt,
			levelConfig,
			angle: spine.angle
		}),
		divisions: sampleMethod.divisions,
		minInsideGap: sampleMethod.method === 'spineCurve' ? sampleMethod.minInsideGap : undefined,
		referenceV: silhouetteDirection(silhouetteConfig),
		heightAt: silhouetteHeightAt(silhouetteConfig)
	};
};
