import { describe, it, expect } from '@jest/globals';
import { Vector3 } from 'three';

import { generateSections } from '../../generate-level';
import { buildPrototypeAt } from '../../generate-shape';
import { generateDefaultGlobuleConfig, straightSpineFor } from '../../shades-config';
import type {
	BezierConfig,
	GlobuleConfig,
	LevelConfig,
	PointConfig2,
	SpineCurveConfig
} from '../../types';
import type { Section } from '../../projection-geometry/types';
import sconce from '../../__tests__/asymmetric-sconce-globule.fixture.json';
import { buildSpineCurve, computeSpinePlacement } from '../spine-placement';
import { spinePlacementInput } from '../spine-input';

const DIVISIONS = 12;

const zeroOffset = {
	x: 0,
	y: 0,
	z: 0,
	rotX: 0,
	rotY: 0,
	rotZ: 0,
	scaleX: 1,
	scaleY: 1,
	depth: 1
};

type Pt = [number, number];
const point = ([x, y]: Pt): PointConfig2 => ({ type: 'PointConfig2', x, y });
const bezier = (a: Pt, b: Pt, c: Pt, d: Pt): BezierConfig => ({
	type: 'BezierConfig',
	points: [point(a), point(b), point(c), point(d)]
});

const spine = (angle: number, ...curves: BezierConfig[]): SpineCurveConfig => ({
	type: 'SpineCurveConfig',
	angle,
	curves
});

const withMethod = (globule: GlobuleConfig, method: 'spineCurve' | 'divideCurvePath') => {
	const levelConfig: LevelConfig = {
		...globule.levelConfig,
		silhouetteSampleMethod: { method, divisions: DIVISIONS }
	};
	return { ...globule, levelConfig };
};

const sectionsFor = (globule: GlobuleConfig, method: 'spineCurve' | 'divideCurvePath') => {
	const g = withMethod(globule, method);
	return generateSections(
		g.levelConfig,
		g.silhouetteConfig,
		g.depthCurveConfig,
		buildPrototypeAt(g),
		g.spineCurveConfig
	);
};

/** Vertices without the closing duplicate. */
const ringOf = (section: Section) => section.points.slice(0, -1);

const centroid = (points: Vector3[]) =>
	points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length);

/** The spine point (mapped to 3D) and tangent at each placed level, as the generator should use. */
const expectedFrames = (globule: GlobuleConfig) => {
	const g = withMethod(globule, 'spineCurve');
	const spineConfig = g.spineCurveConfig;
	const placement = computeSpinePlacement(spinePlacementInput(g, buildPrototypeAt(g)));
	const curve = buildSpineCurve(spineConfig);
	const d = new Vector3(Math.cos(spineConfig.angle), Math.sin(spineConfig.angle), 0);
	const z = new Vector3(0, 0, 1);
	const to3D = (u: number, v: number) => d.clone().multiplyScalar(u).addScaledVector(z, v);
	return placement.levels.map((level) => {
		// On the spine itself the point is the exact curve point; past its ends, the straight extension.
		const onSpine = level.s >= 0 && level.s <= placement.length;
		const p = onSpine ? curve.getPointAt(level.s / placement.length) : level.point;
		return {
			point: to3D(p.x, p.y),
			uv: p,
			tangent: to3D(level.tangent.x, level.tangent.y).normalize()
		};
	});
};

/** The default globule: 5-fold radial shape, symmetric rings, zero offsets. */
const symmetricGlobule = (spineConfig: SpineCurveConfig): GlobuleConfig => {
	const g = generateDefaultGlobuleConfig();
	return {
		...g,
		levelConfig: { ...g.levelConfig, levelOffsets: [{ ...zeroOffset }] },
		spineCurveConfig: spineConfig
	};
};

// Default silhouette runs y 65 → -65.
const bentSpine = (angle = 0) => spine(angle, bezier([0, 65], [40, 30], [40, -30], [0, -65]));

const sconceGlobule = sconce as unknown as GlobuleConfig;

const allFinite = (sections: Section[]) =>
	sections.every((s) =>
		s.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))
	);

describe('generateSections with the spineCurve method', () => {
	it('straight spine reproduces divideCurvePath exactly, curled rim included', () => {
		// The default silhouette's lower handle (y -100) dips below its end anchor (y -65): it curls back.
		const base = symmetricGlobule(bentSpine());
		const globule = { ...base, spineCurveConfig: straightSpineFor(base.silhouetteConfig) };
		const zs = ringOf(sectionsFor(globule, 'divideCurvePath')[DIVISIONS - 1]).map((p) => p.z);
		expect(Math.min(...zs)).toBeLessThan(-65);
		const spineSections = sectionsFor(globule, 'spineCurve');
		const plainSections = sectionsFor(globule, 'divideCurvePath');
		expect(spineSections).toHaveLength(plainSections.length);
		spineSections.forEach((section, i) =>
			ringOf(section).forEach((p, j) => {
				expect(p.distanceTo(ringOf(plainSections[i])[j])).toBeLessThan(1e-6);
			})
		);
	});

	it('straight spine reproduces divideCurvePath radii', () => {
		const globule = {
			...sconceGlobule,
			spineCurveConfig: straightSpineFor(sconceGlobule.silhouetteConfig)
		};
		const spineSections = sectionsFor(globule, 'spineCurve');
		const plainSections = sectionsFor(globule, 'divideCurvePath');
		const frames = expectedFrames(globule);
		expect(spineSections).toHaveLength(plainSections.length);
		spineSections.forEach((section, i) => {
			const plainRing = ringOf(plainSections[i]);
			const plainCentre = new Vector3(0, 0, plainRing[0].z);
			ringOf(section).forEach((p, j) => {
				expect(p.distanceTo(frames[i].point)).toBeCloseTo(plainRing[j].distanceTo(plainCentre), 6);
			});
		});
	});

	it('level centres lie on the spine', () => {
		const globule = symmetricGlobule(bentSpine());
		const sections = sectionsFor(globule, 'spineCurve');
		const frames = expectedFrames(globule);
		expect(sections).toHaveLength(DIVISIONS + 1);
		sections.forEach((section, i) => {
			const ring = ringOf(section);
			// Pole levels collapse to a point, which is the centre too.
			expect(centroid(ring).distanceTo(frames[i].point)).toBeLessThan(1e-3);
		});
	});

	it('rings are perpendicular to the spine', () => {
		const globule = symmetricGlobule(bentSpine());
		const sections = sectionsFor(globule, 'spineCurve');
		const frames = expectedFrames(globule);
		let checked = 0;
		sections.forEach((section, i) => {
			const ring = ringOf(section);
			const n = ring.length;
			const a = ring[0];
			const b = ring[Math.floor(n / 3)];
			const c = ring[Math.floor((2 * n) / 3)];
			const normal = b.clone().sub(a).cross(c.clone().sub(a));
			if (normal.length() < 1e-9) return; // pole level: a point has no plane
			checked++;
			expect(Math.abs(normal.normalize().dot(frames[i].tangent))).toBeGreaterThan(0.999);
		});
		expect(checked).toBeGreaterThan(DIVISIONS - 2);
	});

	it('angle rotates the bend plane', () => {
		const globule = symmetricGlobule(bentSpine(Math.PI / 2));
		const sections = sectionsFor(globule, 'spineCurve');
		const frames = expectedFrames(globule);
		let bent = 0;
		sections.forEach((section, i) => {
			const c = centroid(ringOf(section));
			expect(Math.abs(c.x)).toBeLessThan(1e-3);
			expect(c.y).toBeCloseTo(frames[i].uv.x, 3);
			expect(c.z).toBeCloseTo(frames[i].uv.y, 3);
			if (Math.abs(c.y) > 1) bent++;
		});
		expect(bent).toBeGreaterThan(0);
	});

	it('invalid spine still generates', () => {
		// A quarter circle of radius 30 (kappa approximation), far tighter than the sconce's reach.
		const k = 0.5523 * 30;
		const globule = {
			...sconceGlobule,
			spineCurveConfig: spine(
				0,
				bezier([0, 0], [0, -20], [0, -40], [0, -60]),
				bezier([0, -60], [0, -60 - k], [30 - k, -90], [30, -90]),
				bezier([30, -90], [50, -90], [70, -90], [90, -90])
			)
		};
		const sections = sectionsFor(globule, 'spineCurve');
		expect(sections).toHaveLength(DIVISIONS + 1);
		expect(allFinite(sections)).toBe(true);
	});

	it('pole level is finite', () => {
		const globule = symmetricGlobule(bentSpine());
		const ends = globule.silhouetteConfig.curves[0].points;
		expect(ends[0].x).toBe(0);
		expect(ends[3].x).toBe(0);
		const sections = sectionsFor(globule, 'spineCurve');
		expect(allFinite(sections)).toBe(true);
	});

	it('falls back to divideCurvePath without a spine', () => {
		const globule = symmetricGlobule(bentSpine());
		const g = withMethod(globule, 'spineCurve');
		const fallback = generateSections(
			g.levelConfig,
			g.silhouetteConfig,
			g.depthCurveConfig,
			buildPrototypeAt(g)
		);
		const plain = sectionsFor(globule, 'divideCurvePath');
		fallback.forEach((section, i) =>
			section.points.forEach((p, j) => expect(p.distanceTo(plain[i].points[j])).toBeLessThan(1e-9))
		);
	});
});
