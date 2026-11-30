import { straightSpineFor } from '#lib/shades-config.js';
import type {
	GlobuleConfig,
	SilhouetteConfig,
	SpineCurveConfig,
	SuperGlobuleConfig
} from '#lib/types.js';

type LegacyGlobuleConfig = Omit<GlobuleConfig, 'spineCurveConfig'> & {
	spineCurveConfig?: SpineCurveConfig;
	spineCurveConfigs?: SpineCurveConfig[];
	silhouetteConfig?: SilhouetteConfig;
};

const migrateGlobule = (globule: GlobuleConfig): GlobuleConfig => {
	const legacy = globule as unknown as LegacyGlobuleConfig;
	if (legacy.spineCurveConfig && !('spineCurveConfigs' in legacy)) return globule;
	const { spineCurveConfigs, ...rest } = legacy;
	const spineCurveConfig =
		rest.spineCurveConfig ??
		spineCurveConfigs?.[0] ??
		(legacy.silhouetteConfig ? straightSpineFor(legacy.silhouetteConfig) : undefined);
	if (!spineCurveConfig) return rest as unknown as GlobuleConfig;
	return { ...rest, spineCurveConfig } as GlobuleConfig;
};

/**
 * Gives every sub-globule exactly one `spineCurveConfig`:
 *  - a legacy `spineCurveConfigs` array collapses to its first entry;
 *  - a missing spine becomes a straight one along the silhouette;
 *  - a current config is returned untouched.
 */
export function normalizeSpineConfig(config: SuperGlobuleConfig): SuperGlobuleConfig {
	return {
		...config,
		subGlobuleConfigs: (config.subGlobuleConfigs ?? []).map((sub) => ({
			...sub,
			globuleConfig: migrateGlobule(sub.globuleConfig)
		}))
	};
}
