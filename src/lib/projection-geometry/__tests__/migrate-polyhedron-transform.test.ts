import { describe, it, expect } from '@jest/globals';
import { generateDefaultSuperGlobuleConfig } from '#lib/shades-config.js';
import type { SuperGlobuleConfig } from '#lib/types.js';
import { materializePolyhedronTransforms } from '../migrate-polyhedron-transform';

const withInherit = (): SuperGlobuleConfig => {
	const config = structuredClone(generateDefaultSuperGlobuleConfig());
	config.projectionConfigs[0].projectorConfig.polyhedron.transform = 'inherit';
	return config;
};

describe('materializePolyhedronTransforms', () => {
	it("replaces 'inherit' with a copy of meta.transform, which is what it resolves to", () => {
		const config = withInherit();
		const out = materializePolyhedronTransforms(config);
		const transform = out.projectionConfigs[0].projectorConfig.polyhedron.transform;
		expect(transform).toEqual(config.projectionConfigs[0].meta.transform);
		expect(transform).not.toBe(config.projectionConfigs[0].meta.transform);
		expect(config.projectionConfigs[0].projectorConfig.polyhedron.transform).toBe('inherit');
	});

	it('returns the config untouched when nothing inherits', () => {
		const config = materializePolyhedronTransforms(withInherit());
		expect(materializePolyhedronTransforms(config)).toBe(config);
	});
});
