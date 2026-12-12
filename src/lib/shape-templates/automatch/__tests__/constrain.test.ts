import { describe, it, expect } from '@jest/globals';
import type { BezierConfig, PointConfig2 } from '#lib/types.js';
import {
	lockEndPoints,
	neighborPointMatch,
	radialEndLock
} from '../../../../components/modal/editor/path-editor';
import { constrainCurves, isClosedRun } from '../constrain';

const pt = (x: number, y: number, pointType?: 'smooth' | 'angled'): PointConfig2 => ({
	type: 'PointConfig2',
	x,
	y,
	...(pointType ? { pointType } : {})
});
const curve = (...p: [number, number][]): BezierConfig => ({
	type: 'BezierConfig',
	points: p.map(([x, y]) => pt(x, y)) as BezierConfig['points']
});

const run = (): BezierConfig[] => [
	curve([0, 100], [-20, 100], [-40, 90], [-60, 80]),
	curve([-60, 80], [-80, 70], [-90, 50], [-100, 0])
];

describe('isClosedRun', () => {
	it('is true when the prop says so or the ends coincide', () => {
		expect(isClosedRun(run(), true)).toBe(true);
		expect(isClosedRun(run())).toBe(false);
		const loop = run();
		loop[1].points[3] = pt(0, 100 + 1e-12);
		expect(isClosedRun(loop)).toBe(true);
	});
});

describe('constrainCurves', () => {
	it('replays radialEndLock on moved end anchors', () => {
		const from = run();
		const target = run();
		target[0].points[0] = pt(15, 90);
		target[1].points[3] = pt(-90, -20);
		const out = constrainCurves(target, from, [radialEndLock(Math.PI / 2)], false);
		expect(out[0].points[0].x).toBeCloseTo(0);
		// Coupled radius: the last replayed end sets both.
		const r = Math.hypot(-90, -20);
		expect(out[0].points[0].y).toBeCloseTo(r);
		expect(out[1].points[3].x).toBeCloseTo(-r);
		expect(out[1].points[3].y).toBeCloseTo(0);
	});

	it('keeps locked ends where they were', () => {
		const from = run();
		const target = run();
		target[0].points[0] = pt(50, 50);
		target[0].points[1] = pt(-25, 95);
		const out = constrainCurves(target, from, [lockEndPoints], false);
		expect(out[0].points[0]).toMatchObject({ x: 0, y: 100 });
		expect(out[0].points[1]).toMatchObject({ x: -25, y: 95 });
	});

	it('keeps joint anchors identical, including pointType', () => {
		const target = run();
		target[0].points[3] = pt(-61, 79, 'smooth');
		target[1].points[0] = pt(-59, 81, 'angled');
		const out = constrainCurves(target, run(), [neighborPointMatch], false);
		expect(out[1].points[0]).toEqual(out[0].points[3]);
	});

	it('closes a closed run onto its last anchor', () => {
		const target = run();
		target[1].points[3] = pt(5, 95, 'smooth');
		const out = constrainCurves(target, run(), [], true);
		expect(out[0].points[0]).toEqual(out[1].points[3]);
	});

	it('is idempotent', () => {
		const limits = [radialEndLock(Math.PI / 2), neighborPointMatch];
		const target = run();
		target[0].points[0] = pt(12, 88);
		const once = constrainCurves(target, run(), limits, false);
		expect(constrainCurves(once, once, limits, false)).toEqual(once);
	});

	it('does not mutate its inputs', () => {
		const from = run();
		const target = run();
		target[0].points[0] = pt(5, 5);
		const fromCopy = JSON.parse(JSON.stringify(from));
		const targetCopy = JSON.parse(JSON.stringify(target));
		constrainCurves(target, from, [radialEndLock(1)], false);
		expect(from).toEqual(fromCopy);
		expect(target).toEqual(targetCopy);
	});
});
