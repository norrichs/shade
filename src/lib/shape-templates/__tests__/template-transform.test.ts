import { describe, it, expect } from '@jest/globals';
import { sampleOutline } from '../outline';
import {
	displayToTemplate,
	fitKeepingShape,
	fitTemplateTransform,
	outlineToModel,
	templateToDisplay,
	type TemplateTransform
} from '../template-transform';

const T: TemplateTransform = { x: 40, y: -7, scaleX: 2, scaleY: 0.5, rotation: 30 };
const centre = { x: 3, y: 4 };

describe('templateToDisplay', () => {
	it('round-trips through displayToTemplate with non-uniform scale and rotation', () => {
		const forward = templateToDisplay(T, centre);
		const back = displayToTemplate(T, centre);
		for (const p of [
			{ x: 0, y: 0 },
			{ x: 12.5, y: -3 },
			{ x: -100, y: 77 }
		]) {
			const q = back(forward(p));
			expect(q.x).toBeCloseTo(p.x, 9);
			expect(q.y).toBeCloseTo(p.y, 9);
		}
	});

	it('maps the template centre onto (x, y)', () => {
		const p = templateToDisplay(T, centre)(centre);
		expect(p.x).toBeCloseTo(40);
		expect(p.y).toBeCloseTo(-7);
	});

	it('scaleX stretches along the template x axis even when rotated', () => {
		const t = { x: 10, y: 20, scaleX: 2, scaleY: 1, rotation: 90 };
		const p = templateToDisplay(t, { x: 0, y: 0 })({ x: 1, y: 0 });
		expect(p.x).toBeCloseTo(10);
		expect(p.y).toBeCloseTo(22);
	});
});

describe('fitTemplateTransform', () => {
	it('centres the template and scales it to 90% of the tighter axis', () => {
		const t = fitTemplateTransform(
			{ x: 0, y: 0, width: 50, height: 10 },
			{ left: -100, top: -100, width: 200, height: 200 }
		);
		expect(t).toEqual({ x: 0, y: 0, scaleX: 3.6, scaleY: 3.6, rotation: 0 });
	});

	it('handles a zero-height template (a straight line)', () => {
		const t = fitTemplateTransform(
			{ x: 0, y: 0, width: 10, height: 0 },
			{ left: 0, top: 0, width: 1, height: 1 }
		);
		expect(t.scaleX).toBeCloseTo(0.09);
		expect(t.scaleY).toBeCloseTo(0.09);
	});

	it('falls back to scale 1 for a degenerate template', () => {
		const t = fitTemplateTransform(
			{ x: 0, y: 0, width: 0, height: 0 },
			{ left: 0, top: 0, width: 1, height: 1 }
		);
		expect(t.scaleX).toBe(1);
	});
});

describe('outlineToModel', () => {
	it('places the outline in display space, then converts to model with the given function', () => {
		const line = sampleOutline('M0 0 L10 0', 1);
		const t = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 90 };
		// Rotating 90° in y-down display puts the line pointing down the screen…
		const display = outlineToModel(line, t, { x: 0, y: 0 }, (p) => p);
		expect(display.points[display.points.length - 1].y).toBeCloseTo(10);
		// …and a flipY editor (reflection about y = 0 here) must see it pointing down in the model too.
		const model = outlineToModel(line, t, { x: 0, y: 0 }, (p) => ({ x: p.x, y: -p.y }));
		expect(model.points[model.points.length - 1].y).toBeCloseTo(-10);
		expect(model.length).toBeCloseTo(10);
	});

	it('keeps what is shown at the top of a flipY editor at the larger model y', () => {
		const vertical = sampleOutline('M0 0 L0 10', 1); // top of screen = y 0
		const flipAxis = 5;
		const reflect = (p: { x: number; y: number }) => ({ x: p.x, y: 2 * flipAxis - p.y });
		const model = outlineToModel(
			vertical,
			{ x: 0, y: 5, scaleX: 1, scaleY: 1, rotation: 0 },
			{ x: 0, y: 5 },
			reflect
		);
		expect(model.points[0].y).toBeGreaterThan(model.points[model.points.length - 1].y);
	});
});

describe('fitKeepingShape', () => {
	it('keeps rotation and the X:Y ratio while fitting the rotated extent', () => {
		const t = { x: 999, y: 999, scaleX: 4, scaleY: 1, rotation: 90 };
		const fitted = fitKeepingShape(
			t,
			{ x: 0, y: 0, width: 10, height: 10 },
			{ left: 0, top: 0, width: 100, height: 20 }
		);
		expect(fitted.rotation).toBe(90);
		expect(fitted.scaleX / fitted.scaleY).toBeCloseTo(4);
		// Rotated 90°, the 40-wide template is 40 tall: height decides (20 / 40 · 0.9).
		expect(fitted.scaleX).toBeCloseTo(4 * 0.45);
		expect(fitted.x).toBe(50);
		expect(fitted.y).toBe(10);
	});
});
