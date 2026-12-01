import { describe, it, expect } from '@jest/globals';
import { Vector3 } from 'three';

import { generateSections } from '../../generate-level';
import { buildPrototypeAt } from '../../generate-shape';
import { generateDefaultGlobuleConfig } from '../../shades-config';
import type { BezierConfig, GlobuleConfig, PointConfig2 } from '../../types';
import { computeSpinePlacement } from '../spine-placement';
import { spinePlacementInput } from '../spine-input';

type Pt = [number, number];
const point = ([x, y]: Pt): PointConfig2 => ({ type: 'PointConfig2', x, y });
const bezier = (a: Pt, b: Pt, c: Pt, d: Pt): BezierConfig => ({
	type: 'BezierConfig',
	points: [point(a), point(b), point(c), point(d)]
});

/** The default globule on the spineCurve method; its silhouette runs y 65 → -65. */
const spineGlobule = (): GlobuleConfig => {
	const g = generateDefaultGlobuleConfig();
	return {
		...g,
		levelConfig: {
			...g.levelConfig,
			silhouetteSampleMethod: { method: 'spineCurve', divisions: 12, minInsideGap: 0.5 }
		}
	};
};

const bent = [bezier([0, 65], [40, 30], [40, -30], [0, -65])];

describe('spinePlacementInput', () => {
	it('builds the full placement input from the globule', () => {
		const g = spineGlobule();
		const input = spinePlacementInput(g, buildPrototypeAt(g));
		expect(input.spine).toBe(g.spineCurveConfig);
		expect(input.divisions).toBe(12);
		expect(input.minInsideGap).toBe(0.5);
		expect(input.referenceV).toBe(-1);
		expect(input.reachAt(0.5).plus).toBeGreaterThan(0);
	});

	it('overrides the spine curves when given', () => {
		const g = spineGlobule();
		const input = spinePlacementInput(g, buildPrototypeAt(g), bent);
		expect(input.spine.curves).toBe(bent);
		expect(input.spine.angle).toBe(g.spineCurveConfig.angle);
	});

	it('placement level points are the generated section centroids', () => {
		const g = { ...spineGlobule() };
		g.spineCurveConfig = { ...g.spineCurveConfig, curves: bent };
		const prototypeAt = buildPrototypeAt(g);
		const input = spinePlacementInput(g, prototypeAt);
		const placement = computeSpinePlacement(input);
		const sections = generateSections(
			g.levelConfig,
			g.silhouetteConfig,
			g.depthCurveConfig,
			prototypeAt,
			g.spineCurveConfig
		);
		const { angle } = g.spineCurveConfig;
		const d = new Vector3(Math.cos(angle), Math.sin(angle), 0);
		const z = new Vector3(0, 0, 1);
		expect(sections).toHaveLength(placement.levels.length);
		placement.levels.forEach((level, i) => {
			const expected = d.clone().multiplyScalar(level.point.x).addScaledVector(z, level.point.y);
			const ring = sections[i].points.slice(0, -1);
			const centroid = ring.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(ring.length);
			expect(centroid.distanceTo(expected)).toBeLessThan(1e-6);
		});
	});
});
