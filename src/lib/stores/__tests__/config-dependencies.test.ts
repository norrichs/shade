import { describe, it, expect } from '@jest/globals';
import {
	generateDefaultGlobulePatternConfig,
	generateDefaultSuperGlobuleConfig
} from '#lib/shades-config.js';
import type { GlobulePatternConfig, PipelineGates, SuperGlobuleConfig } from '#lib/types.js';
import {
	GEOMETRY_COMMON_DEPENDENCIES,
	GEOMETRY_DEPENDENCIES,
	PATTERN_GENERATION_DEPENDENCIES,
	PATTERN_NON_GENERATION_PATHS,
	geometryKey,
	readPath
} from '../config-dependencies';
import { buildPatternGenerationConfig } from '../globulePatternStores';

/** Every leaf path; arrays are indexed. */
const leafPaths = (value: unknown, prefix = ''): string[] => {
	if (value === null || typeof value !== 'object') return [prefix];
	const keys = Object.keys(value);
	if (keys.length === 0) return [prefix];
	return keys.flatMap((k) =>
		leafPaths((value as Record<string, unknown>)[k], prefix ? `${prefix}.${k}` : k)
	);
};

const covers = (path: string, claimed: readonly string[]) =>
	claimed.some((c) => path === c || path.startsWith(`${c}.`));

const setPath = (root: unknown, path: string, value: unknown) => {
	const segments = path.split('.');
	let current = root as Record<string, unknown>;
	for (const s of segments.slice(0, -1)) {
		current[s] ??= {};
		current = current[s] as Record<string, unknown>;
	}
	current[segments.at(-1)!] = value;
};

/** The default pattern config plus the optional fields it omits. */
const fullPatternConfig = (): GlobulePatternConfig => {
	// Cloned: the defaults share objects with the pattern registry.
	const config = structuredClone(generateDefaultGlobulePatternConfig());
	config.patternViewConfig.hiddenSplitSections = ['t0:0'];
	(config.patternConfig as unknown as Record<string, unknown>).additionalPostProcesses = [];
	return config;
};

const ALL_ON: PipelineGates = { globuleTube: true, projection: true, voronoi: true };

describe('every config path is claimed', () => {
	it('super config: each leaf feeds a geometry pipeline', () => {
		const claimed = [
			...GEOMETRY_COMMON_DEPENDENCIES,
			...Object.values(GEOMETRY_DEPENDENCIES).flat()
		];
		const unclaimed = leafPaths(generateDefaultSuperGlobuleConfig()).filter(
			(p) => !covers(p, claimed)
		);
		expect(unclaimed).toEqual([]);
	});

	it('pattern config: each leaf either regenerates the pattern or is declared not to', () => {
		const paths = leafPaths(fullPatternConfig());
		const unclaimed = paths.filter(
			(p) => !covers(p, PATTERN_GENERATION_DEPENDENCIES) && !covers(p, PATTERN_NON_GENERATION_PATHS)
		);
		const both = paths.filter(
			(p) => covers(p, PATTERN_GENERATION_DEPENDENCIES) && covers(p, PATTERN_NON_GENERATION_PATHS)
		);
		expect(unclaimed).toEqual([]);
		expect(both).toEqual([]);
	});
});

describe('patternGenerationConfig matches PATTERN_GENERATION_DEPENDENCIES', () => {
	const json = (c: GlobulePatternConfig) => JSON.stringify(buildPatternGenerationConfig(c, false));
	const paths = leafPaths(fullPatternConfig());

	it.each(paths.filter((p) => covers(p, PATTERN_GENERATION_DEPENDENCIES)))(
		'changing %s regenerates',
		(path) => {
			const changed = fullPatternConfig();
			setPath(changed, path, '__changed__');
			expect(json(changed)).not.toBe(json(fullPatternConfig()));
		}
	);

	it.each(paths.filter((p) => covers(p, PATTERN_NON_GENERATION_PATHS)))(
		'changing %s does not regenerate',
		(path) => {
			const changed = fullPatternConfig();
			setPath(changed, path, '__changed__');
			expect(json(changed)).toBe(json(fullPatternConfig()));
		}
	);
});

describe('geometryKey', () => {
	// Generated once: each call gets a fresh random id.
	const defaults = generateDefaultSuperGlobuleConfig();
	const base = () => structuredClone(defaults);
	const withChange = (path: string): SuperGlobuleConfig => {
		const c = base();
		setPath(c, path, '__changed__');
		return c;
	};
	const polyZ = 'projectionConfigs.0.projectorConfig.polyhedron.transform';

	it('changes when a gated-on pipeline input changes', () => {
		const gates = { ...ALL_ON, voronoi: false, globuleTube: false };
		expect(geometryKey(withChange(polyZ), gates)).not.toBe(geometryKey(base(), gates));
	});

	it('ignores edits to a gated-off pipeline until it is turned on', () => {
		const voronoiOnly = { globuleTube: false, projection: false, voronoi: true };
		expect(geometryKey(withChange(polyZ), voronoiOnly)).toBe(geometryKey(base(), voronoiOnly));
		expect(geometryKey(base(), { ...voronoiOnly, projection: true })).not.toBe(
			geometryKey(base(), voronoiOnly)
		);
	});

	it("tracks the voronoi model's surface, which lives in the first projection config", () => {
		const voronoiOnly = { globuleTube: false, projection: false, voronoi: true };
		expect(
			geometryKey(withChange('projectionConfigs.0.surfaceConfig.transform'), voronoiOnly)
		).not.toBe(geometryKey(base(), voronoiOnly));
	});

	it('is stable for an unchanged config', () => {
		expect(geometryKey(base(), ALL_ON)).toBe(geometryKey(base(), ALL_ON));
		expect(readPath(base(), 'projectionConfigs.0.surfaceConfig')).toBeDefined();
	});
});
