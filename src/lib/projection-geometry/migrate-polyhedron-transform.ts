import type { SuperGlobuleConfig } from '#lib/types.js';

/**
 * Replace a polyhedron's `transform: 'inherit'` with a concrete copy of what it
 * resolves to (`meta.transform`, see `prepareProjectionConfig`), so the
 * geometry is unchanged.
 *
 * Every polyhedron model ships `'inherit'`, and the Polyhedra panel needs a
 * real transform to edit. It used to materialise one from an `$effect` when
 * the panel opened, which wrote the config and so regenerated the geometry for
 * nothing. Doing it at load keeps panels read-only until the user edits.
 *
 * Surfaces keep their `'inherit'`: theirs resolves differently for the
 * projection (its `meta.transform`) and for Voronoi (`voronoiConfig.meta`), so
 * no single concrete value is equivalent.
 */
export const materializePolyhedronTransforms = (config: SuperGlobuleConfig): SuperGlobuleConfig => {
	if (
		!config.projectionConfigs?.some((pc) => isInherited(pc.projectorConfig?.polyhedron?.transform))
	) {
		return config;
	}
	return {
		...config,
		projectionConfigs: config.projectionConfigs.map((pc) => {
			const polyhedron = pc.projectorConfig?.polyhedron;
			if (!polyhedron || !isInherited(polyhedron.transform)) return pc;
			return {
				...pc,
				projectorConfig: {
					...pc.projectorConfig,
					polyhedron: { ...polyhedron, transform: JSON.parse(JSON.stringify(pc.meta.transform)) }
				}
			};
		})
	};
};

const isInherited = (transform: unknown): boolean => !transform || transform === 'inherit';
