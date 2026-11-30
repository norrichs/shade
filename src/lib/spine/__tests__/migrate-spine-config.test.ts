import { normalizeSpineConfig } from '../migrate-spine-config';
import type { SpineCurveConfig, SuperGlobuleConfig } from '#lib/types.js';

const bezier = (ys: [number, number, number, number]) => ({
	type: 'BezierConfig' as const,
	points: ys.map((y) => ({ type: 'PointConfig2' as const, x: 0, y })) as never
});

const spine = (id: string, ys: [number, number, number, number]): SpineCurveConfig => ({
	type: 'SpineCurveConfig',
	id,
	angle: 0,
	curves: [bezier(ys)]
});

const superWith = (globuleConfig: Record<string, unknown>): SuperGlobuleConfig =>
	({
		subGlobuleConfigs: [{ type: 'SubGlobuleConfig', id: 's', globuleConfig, transforms: [] }]
	}) as unknown as SuperGlobuleConfig;

const globuleOf = (config: SuperGlobuleConfig) =>
	config.subGlobuleConfigs[0].globuleConfig as unknown as Record<string, unknown>;

describe('normalizeSpineConfig', () => {
	it('migrates the first legacy spine', () => {
		const a = spine('a', [0, 1, 2, 3]);
		const b = spine('b', [4, 5, 6, 7]);
		const result = normalizeSpineConfig(superWith({ spineCurveConfigs: [a, b] }));
		const g = globuleOf(result);
		expect(g.spineCurveConfig).toEqual(a);
		expect('spineCurveConfigs' in g).toBe(false);
	});

	it('fills a missing spine from the silhouette', () => {
		const result = normalizeSpineConfig(
			superWith({
				silhouetteConfig: { type: 'SilhouetteConfig', curves: [bezier([65, 40, 20, -65])] }
			})
		);
		const s = globuleOf(result).spineCurveConfig as SpineCurveConfig;
		const pts = s.curves[0].points;
		expect(pts[0]).toMatchObject({ x: 0, y: 65 });
		expect(pts[3]).toMatchObject({ x: 0, y: -65 });
		expect(pts[1].y).toBeCloseTo(65 - 130 / 3);
		expect(pts[2].y).toBeCloseTo(65 - 260 / 3);
		expect(pts[1].x).toBe(0);
		expect(s.angle).toBe(0);
	});

	it('leaves a current config untouched', () => {
		const input = superWith({ spineCurveConfig: spine('a', [0, 1, 2, 3]) });
		expect(normalizeSpineConfig(input)).toEqual(input);
	});
});
