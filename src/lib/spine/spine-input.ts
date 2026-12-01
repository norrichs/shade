import { silhouetteDirection } from '../generate-level';
import type { PrototypeAt } from '../gcs/gcs-blend';
import type { BezierConfig, GlobuleConfig } from '../types';
import type { computeSpinePlacement } from './spine-placement';
import { makeReachAt } from './spine-reach';

type SpinePlacementInput = Parameters<typeof computeSpinePlacement>[0];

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
		referenceV: silhouetteDirection(silhouetteConfig)
	};
};
