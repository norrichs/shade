import { describe, it, expect } from '@jest/globals';
import { isTypingTarget, wheelZoomFactor } from '../path-editor-gestures';

describe('isTypingTarget', () => {
	it('is true where Space types a character', () => {
		for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
			expect(isTypingTarget({ tagName } as unknown as EventTarget)).toBe(true);
		}
		expect(
			isTypingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)
		).toBe(true);
	});

	it('is false elsewhere', () => {
		expect(isTypingTarget({ tagName: 'DIV' } as unknown as EventTarget)).toBe(false);
		expect(isTypingTarget(null)).toBe(false);
	});
});

describe('wheelZoomFactor', () => {
	it('zooms in on a pinch-out (negative deltaY) and out on a pinch-in', () => {
		expect(wheelZoomFactor(-10)).toBeGreaterThan(1);
		expect(wheelZoomFactor(10)).toBeLessThan(1);
		expect(wheelZoomFactor(0)).toBe(1);
	});

	it('caps a single mouse-wheel notch', () => {
		expect(wheelZoomFactor(-1000)).toBeCloseTo(1.25);
		expect(wheelZoomFactor(1000)).toBeCloseTo(0.8);
	});
});
