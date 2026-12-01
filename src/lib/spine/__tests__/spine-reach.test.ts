import { describe, it, expect } from '@jest/globals';

import { generateSections } from '../../generate-level';
import { buildPrototypeAt } from '../../generate-shape';
import type { GlobuleConfig, LevelConfig, SilhouetteConfig } from '../../types';
import sconce from '../../__tests__/asymmetric-sconce-globule.fixture.json';
import { makeReachAt } from '../spine-reach';

const globule = sconce as unknown as GlobuleConfig;
const DIVISIONS = 10;

const offset = (scale: number) => ({
	x: 0,
	y: 0,
	z: 0,
	rotX: 0,
	rotY: 0,
	rotZ: 0,
	scaleX: scale,
	scaleY: scale,
	depth: 1
});

const levelConfigWith = (scales: number[]): LevelConfig => ({
	...globule.levelConfig,
	silhouetteSampleMethod: { method: 'divideCurvePath', divisions: DIVISIONS },
	levelOffsets: scales.map(offset)
});

const reachFor = (scales: number[], angle = 0, silhouetteConfig = globule.silhouetteConfig) => {
	const levelConfig = levelConfigWith(scales);
	return makeReachAt({
		silhouetteConfig,
		depthCurveConfig: globule.depthCurveConfig,
		prototypeAt: buildPrototypeAt({ ...globule, levelConfig }),
		levelConfig,
		angle
	});
};

describe('makeReachAt', () => {
	it("reach matches the ring's extent", () => {
		const levelConfig = levelConfigWith([1]);
		const sections = generateSections(
			levelConfig,
			globule.silhouetteConfig,
			globule.depthCurveConfig,
			buildPrototypeAt({ ...globule, levelConfig })
		);
		const reachAt = reachFor([1]);
		const i = DIVISIONS / 2;
		const maxX = Math.max(...sections[i].points.map((p) => p.x));
		const maxNegX = Math.max(...sections[i].points.map((p) => -p.x));
		expect(reachAt(i / DIVISIONS).plus).toBeCloseTo(Math.max(0, maxX), 6);
		expect(reachAt(i / DIVISIONS).minus).toBeCloseTo(Math.max(0, maxNegX), 6);
	});

	it('angle rotates the measuring axis', () => {
		const flat = reachFor([1], 0);
		const flipped = reachFor([1], Math.PI);
		for (const t of [0.2, 0.5, 0.8]) {
			expect(flipped(t).plus).toBeCloseTo(flat(t).minus, 9);
			expect(flipped(t).minus).toBeCloseTo(flat(t).plus, 9);
		}
	});

	it('pole has zero reach', () => {
		const silhouetteConfig = {
			type: 'SilhouetteConfig',
			curves: [
				{
					type: 'BezierConfig',
					points: [
						{ type: 'PointConfig2', x: 0, y: 0 },
						{ type: 'PointConfig2', x: 1, y: 1 },
						{ type: 'PointConfig2', x: 2, y: 2 },
						{ type: 'PointConfig2', x: 3, y: 3 }
					]
				}
			]
		} as unknown as SilhouetteConfig;
		const r = reachFor([1], 0, silhouetteConfig)(0);
		expect(r.plus).toBeCloseTo(0, 9);
		expect(r.minus).toBeCloseTo(0, 9);
	});

	it('offset scale is applied conservatively', () => {
		const base = reachFor([1])(0.5);
		const scaled = reachFor([1, 1.5])(0.5);
		expect(scaled.plus).toBeCloseTo(base.plus * 1.5, 9);
		expect(scaled.minus).toBeCloseTo(base.minus * 1.5, 9);
	});

	it('caches reach per t', () => {
		const levelConfig = levelConfigWith([1]);
		const prototypeAt = buildPrototypeAt({ ...globule, levelConfig });
		let calls = 0;
		const reachAt = makeReachAt({
			silhouetteConfig: globule.silhouetteConfig,
			depthCurveConfig: globule.depthCurveConfig,
			// One prototype per ring built, so this counts generateLevel runs.
			prototypeAt: (t) => {
				calls++;
				return prototypeAt(t);
			},
			levelConfig,
			angle: 0
		});
		const first = reachAt(0.5);
		const second = reachAt(0.5);
		expect(second).toEqual(first);
		expect(calls).toBe(1);
	});
});
