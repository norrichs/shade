import { AUTO_PERSIST_KEY, bootstrapShouldUsePersisted } from '#lib/persistable.js';
import { configStore } from '#lib/stores/config-store.svelte.js';
import { generateDefaultGlobulePatternConfig } from '#lib/shades-config.js';
import type {
	GlobulePatternConfig,
	PatternSource,
	PatternTypeConfig,
	PixelScale,
	SplitConfig
} from '#lib/types.js';
import { migrateGlobulePatternConfig } from '#lib/validators.js';
import type { ProjectionRange } from '#lib/projection-geometry/filters.js';
import { derived } from 'svelte/store';
import { loadPersistedOrDefault } from './stores';
import { patternFilterSet } from './patternFilterSetStore';

export const patternConfigStore = configStore<GlobulePatternConfig>(
	((): GlobulePatternConfig => {
		const config = loadPersistedOrDefault(
			bootstrapShouldUsePersisted(),
			generateDefaultGlobulePatternConfig
		);
		return migrateGlobulePatternConfig(config as GlobulePatternConfig);
	})(),
	'GlobulePatternConfig',
	AUTO_PERSIST_KEY,
	bootstrapShouldUsePersisted()
);

export type PatternGenerationConfig = {
	patternTypeConfig: PatternTypeConfig;
	pixelScale: PixelScale;
	showBands: boolean;
	range: ProjectionRange;
	patternSource: PatternSource;
	/** Per-tube split positions. */
	splits?: SplitConfig;
};

let lastGenerationConfigJson = '';

/**
 * Exactly the pattern config that 2D generation reads, deduped by JSON so
 * view-only changes (zoom, pan, display toggles) don't re-trigger the worker.
 * The fields copied here are declared centrally as
 * PATTERN_GENERATION_DEPENDENCIES (config-dependencies.ts), and
 * config-dependencies.test.ts checks this builder against that list: a field
 * left out here would never regenerate.
 */
export const buildPatternGenerationConfig = (
	patternConfig: GlobulePatternConfig,
	filterEngaged: boolean
): PatternGenerationConfig => ({
	patternTypeConfig: patternConfig.patternTypeConfig,
	pixelScale: patternConfig.patternConfig.pixelScale,
	showBands: patternConfig.patternViewConfig.showBands,
	// An engaged click filter replaces the numerical range, and may name
	// bands outside it, so generate every tube while one is engaged. The
	// JSON guard below keeps further clicks from regenerating.
	range: filterEngaged ? {} : patternConfig.patternViewConfig.range,
	patternSource: patternConfig.patternViewConfig.patternSource ?? 'projection',
	splits: patternConfig.patternConfig.splits
});

export const patternGenerationConfig = derived<
	[typeof patternConfigStore, typeof patternFilterSet],
	PatternGenerationConfig
>([patternConfigStore, patternFilterSet], ([$patternConfigStore, $patternFilterSet], set) => {
	const config = buildPatternGenerationConfig($patternConfigStore, !!$patternFilterSet);
	const json = JSON.stringify(config);
	if (json !== lastGenerationConfigJson) {
		lastGenerationConfigJson = json;
		set(config);
	}
});
