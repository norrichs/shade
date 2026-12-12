import { describe, it, expect } from '@jest/globals';
import { bezierPoint, fitHandles, sampleBezier } from '../fit-segment';
import type { Vec } from '../../outline';

const unit = (v: Vec): Vec => {
	const l = Math.hypot(v.x, v.y);
	return { x: v.x / l, y: v.y / l };
};
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const finite = (v: Vec) => Number.isFinite(v.x) && Number.isFinite(v.y);

describe('bezierPoint / sampleBezier', () => {
	it('hits the end points and samples evenly in u', () => {
		const p: [Vec, Vec, Vec, Vec] = [
			{ x: 0, y: 0 },
			{ x: 1, y: 2 },
			{ x: 3, y: 2 },
			{ x: 4, y: 0 }
		];
		expect(bezierPoint(...p, 0)).toEqual({ x: 0, y: 0 });
		expect(bezierPoint(...p, 1)).toEqual({ x: 4, y: 0 });
		const samples = sampleBezier(p, 5);
		expect(samples).toHaveLength(5);
		expect(samples[2].x).toBeCloseTo(2);
		expect(samples[2].y).toBeCloseTo(1.5);
	});
});

describe('fitHandles', () => {
	it('reproduces a known cubic from its own samples', () => {
		const p0 = { x: 0, y: 0 };
		const p1 = { x: 20, y: 60 };
		const p2 = { x: 80, y: 70 };
		const p3 = { x: 100, y: 0 };
		const samples = sampleBezier([p0, p1, p2, p3], 60);
		const tangents = [unit(sub(p1, p0)), unit(sub(p2, p3))] as const;
		// Alternating solve/reparametrize converges linearly: the default is
		// within 0.2% of the chord, and more passes keep closing in.
		const fit = fitHandles(samples, p0, p3, ...tangents);
		expect(fit.rmsError).toBeLessThan(0.2);
		const long = fitHandles(samples, p0, p3, ...tangents, { reparamIterations: 64 });
		expect(long.rmsError).toBeLessThan(0.01);
		expect(long.p1.x).toBeCloseTo(20, 0);
		expect(long.p2.y).toBeCloseTo(70, 0);
	});

	it('fits a quarter circle closely', () => {
		const samples: Vec[] = [];
		for (let i = 0; i <= 50; i++) {
			const a = (i / 50) * (Math.PI / 2);
			samples.push({ x: Math.cos(a), y: Math.sin(a) });
		}
		const fit = fitHandles(samples, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 1 }, { x: 1, y: 0 });
		expect(fit.maxError).toBeLessThan(3e-3);
	});

	it('puts handles on the chord for straight samples', () => {
		const samples = Array.from({ length: 11 }, (_, i) => ({ x: i, y: 0 }));
		const fit = fitHandles(
			samples,
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
			{ x: 1, y: 0 },
			{ x: -1, y: 0 }
		);
		expect(fit.p1.y).toBeCloseTo(0);
		expect(fit.p2.y).toBeCloseTo(0);
		expect(fit.p1.x).toBeGreaterThan(0);
		expect(fit.p2.x).toBeLessThan(10);
		expect(fit.maxError).toBeLessThan(1e-6);
	});

	it('never returns NaN for degenerate input', () => {
		const p = { x: 5, y: 5 };
		const fits = [
			fitHandles([p, p, p], p, p, { x: 1, y: 0 }, { x: -1, y: 0 }),
			fitHandles([], p, { x: 6, y: 5 }, { x: 1, y: 0 }, { x: -1, y: 0 }),
			fitHandles([p, { x: 6, y: 5 }], p, { x: 6, y: 5 }, { x: 0, y: 0 }, { x: 0, y: 0 })
		];
		for (const fit of fits) {
			expect(finite(fit.p1)).toBe(true);
			expect(finite(fit.p2)).toBe(true);
			expect(Number.isFinite(fit.maxError)).toBe(true);
		}
	});

	it('falls back to a third of the chord when the solve gives a backwards handle', () => {
		// Samples bulge the opposite way from the given tangents.
		const samples = Array.from({ length: 21 }, (_, i) => {
			const u = i / 20;
			return { x: u * 10, y: -Math.sin(u * Math.PI) * 3 };
		});
		const fit = fitHandles(
			samples,
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
			{ x: 0, y: 1 },
			{ x: 0, y: 1 }
		);
		// Handles stay on the given tangent rays.
		expect(fit.p1.x).toBeCloseTo(0);
		expect(fit.p1.y).toBeGreaterThanOrEqual(0);
		expect(fit.p2.x).toBeCloseTo(10);
		expect(fit.p2.y).toBeGreaterThanOrEqual(0);
	});
});
