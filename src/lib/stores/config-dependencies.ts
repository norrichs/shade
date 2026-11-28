/**
 * THE place that decides what a config change regenerates.
 *
 * The config stores (config-store.svelte.ts) report every change, however it
 * was made. This module maps config paths to the work that depends on them, so
 * one change regenerates exactly what it affects:
 *
 * - each 3D geometry pipeline (globule tube, projection, voronoi), keyed per
 *   pipeline and only while its view gate is on;
 * - 2D pattern generation.
 *
 * Every leaf of the configs must be claimed here, either by a dependency list
 * or by an explicit "doesn't regenerate" list. `config-dependencies.test.ts`
 * walks the default configs and fails on an unclaimed path, so a new field
 * can't silently skip regeneration (or silently force it).
 *
 * Paths are dot-separated, and numeric segments index arrays. A path covers
 * everything under it.
 */
import type { PipelineGates, SuperGlobuleConfig } from '#lib/types.js';

type Pipeline = keyof PipelineGates;

/**
 * Read by every pipeline's output (`superGlobuleConfigId`, `name`), so a change
 * regenerates whatever is gated on.
 */
export const GEOMETRY_COMMON_DEPENDENCIES = ['type', 'id', 'name'] as const;

/** What each 3D pipeline reads (see generate-superglobule.ts and gcs-gates.ts). */
export const GEOMETRY_DEPENDENCIES: Record<Pipeline, readonly string[]> = {
	globuleTube: ['subGlobuleConfigs'],
	// A GlobuleConfig surface is resolved from the first sub-globule.
	projection: ['projectionConfigs', 'subGlobuleConfigs.0.globuleConfig'],
	// Voronoi is swept over the first projection's surface.
	voronoi: [
		'voronoiConfig',
		'projectionConfigs.0.surfaceConfig',
		'subGlobuleConfigs.0.globuleConfig'
	]
};

/** What 2D pattern generation reads from the super config (run-pattern-generation.ts). */
export const PATTERN_SUPER_CONFIG_DEPENDENCIES = ['id'] as const;

/**
 * What 2D pattern generation reads from the pattern config. This must match
 * what `patternGenerationConfig` (globulePatternStores.ts) copies;
 * config-dependencies.test.ts checks both directions.
 */
export const PATTERN_GENERATION_DEPENDENCIES = [
	'patternTypeConfig',
	'patternConfig.pixelScale',
	'patternConfig.splits',
	'patternViewConfig.showBands',
	'patternViewConfig.range',
	'patternViewConfig.patternSource'
] as const;

/**
 * Pattern config that does NOT regenerate the pattern: display, pan and zoom,
 * page layout and post-process (their own cheaper derived paths re-run them),
 * and legacy fields nothing generates from.
 */
export const PATTERN_NON_GENERATION_PATHS = [
	'type',
	'id',
	'name',
	'cutoutConfig',
	'patternConfig.showPattern',
	'patternConfig.cutouts',
	'patternConfig.axis',
	'patternConfig.pageLayout',
	'patternConfig.postProcess',
	'patternConfig.additionalPostProcesses',
	'patternConfig.page',
	'patternConfig.origin',
	'patternConfig.direction',
	'patternConfig.offset',
	'patternConfig.showTabs',
	'patternViewConfig.showQuads',
	'patternViewConfig.showTriangles',
	'patternViewConfig.showLabels',
	'patternViewConfig.width',
	'patternViewConfig.height',
	'patternViewConfig.zoom',
	'patternViewConfig.centerOffset',
	'patternViewConfig.hiddenSplitSections',
	'patternViewConfig.bandSortMode',
	'patternViewConfig.lineWrap',
	'patternViewConfig.wrapWidth',
	'patternViewConfig.gap',
	'patternViewConfig.patternLayoutMode'
] as const;

export const readPath = (value: unknown, path: string): unknown => {
	let current = value;
	for (const segment of path.split('.')) {
		if (current === null || typeof current !== 'object') return undefined;
		current = (current as Record<string, unknown>)[segment];
	}
	return current;
};

/** Structural key of the values at `paths`. Equal keys mean nothing those paths cover changed. */
export const dependencyKey = (value: unknown, paths: readonly string[]): string =>
	// `?? null`: JSON.stringify drops undefined inside objects but not in arrays.
	JSON.stringify(paths.map((path) => readPath(value, path) ?? null));

/**
 * Key of everything the gated-on geometry pipelines read, plus the gates
 * themselves. Geometry regenerates exactly when this changes: an edit to a
 * pipeline that is gated off waits until that pipeline is turned on, which
 * changes the key.
 */
export const geometryKey = (config: SuperGlobuleConfig, gates: PipelineGates): string => {
	const pipelines = (Object.keys(GEOMETRY_DEPENDENCIES) as Pipeline[]).filter((p) => gates[p]);
	return JSON.stringify({
		gates: pipelines,
		common: dependencyKey(config, GEOMETRY_COMMON_DEPENDENCIES),
		...Object.fromEntries(
			pipelines.map((p) => [p, dependencyKey(config, GEOMETRY_DEPENDENCIES[p])])
		)
	});
};

export const patternSuperConfigKey = (config: SuperGlobuleConfig): string =>
	dependencyKey(config, PATTERN_SUPER_CONFIG_DEPENDENCIES);
