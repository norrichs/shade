import { describe, it, expect } from '@jest/globals';
import {
	MAX_ZOOM,
	MIN_ZOOM,
	defaultViewState,
	displayToScreen,
	fitViewState,
	panByPx,
	resizeTo,
	resolveView,
	screenToDisplay,
	viewBoxString,
	zoomAt
} from '../path-editor-view';
import type { PathEditorConfig } from '../path-editor-shared';

const silhouette: PathEditorConfig = {
	gutter: 300,
	padding: 100,
	contentBounds: { top: -100, left: -100, width: 200, height: 200 },
	size: { width: 300, height: 300 }
};

describe('path editor view', () => {
	it('defaults to the same region as today’s viewBox', () => {
		const view = resolveView(silhouette, defaultViewState(silhouette));
		expect(view.left).toBeCloseTo(-200);
		expect(view.top).toBeCloseTo(-200);
		expect(view.width).toBeCloseTo(400);
		expect(view.height).toBeCloseTo(400);
		expect(view.pxScale).toBeCloseTo(400 / 300);
		expect(viewBoxString(view)).toBe('-200 -200 400 400');
	});

	it('maps display space to screen pixels and back', () => {
		const view = resolveView(silhouette, defaultViewState(silhouette));
		expect(displayToScreen(view, { x: -200, y: -200 })).toEqual({ x: 0, y: 0 });
		const p = { x: 37.5, y: -12.25 };
		const back = screenToDisplay(view, displayToScreen(view, p));
		expect(back.x).toBeCloseTo(p.x);
		expect(back.y).toBeCloseTo(p.y);
	});

	it('zoomAt keeps the point under the cursor fixed', () => {
		const state = defaultViewState(silhouette);
		const screen = { x: 75, y: 210 };
		const before = screenToDisplay(resolveView(silhouette, state), screen);
		const zoomed = zoomAt(silhouette, state, 2, screen);
		const view = resolveView(silhouette, zoomed);
		const after = screenToDisplay(view, screen);
		expect(after.x).toBeCloseTo(before.x);
		expect(after.y).toBeCloseTo(before.y);
		expect(view.pxScale).toBeCloseTo(400 / 300 / 2);
	});

	it('zoomAt clamps to [MIN_ZOOM, MAX_ZOOM]', () => {
		const state = defaultViewState(silhouette);
		const zIn = zoomAt(silhouette, state, 1e6, { x: 10, y: 10 });
		const zOut = zoomAt(silhouette, state, 1e-6, { x: 10, y: 10 });
		expect(zIn.zoom).toBe(MAX_ZOOM);
		expect(zOut.zoom).toBe(MIN_ZOOM);
		for (const s of [zIn, zOut]) {
			const nums = viewBoxString(resolveView(silhouette, s)).split(' ').map(Number);
			expect(nums.every(Number.isFinite)).toBe(true);
		}
	});

	it('panByPx moves the content with the pointer', () => {
		const state = defaultViewState(silhouette);
		const panned = panByPx(silhouette, state, 30, -15);
		const s = 400 / 300;
		expect(panned.center.x).toBeCloseTo(state.center.x - 30 * s);
		expect(panned.center.y).toBeCloseTo(state.center.y + 15 * s);
		expect(panned.zoom).toBe(state.zoom);
	});

	it('resizeTo keeps center and zoom, and reveals more canvas', () => {
		const state = zoomAt(silhouette, defaultViewState(silhouette), 1.5, { x: 40, y: 40 });
		const resized = resizeTo(state, { width: 600, height: 300 }, { width: 2000, height: 2000 });
		expect(resized.center).toEqual(state.center);
		expect(resized.zoom).toBe(state.zoom);
		const before = resolveView(silhouette, state);
		const after = resolveView(silhouette, resized);
		expect(after.pxScale).toBeCloseTo(before.pxScale);
		expect(after.width).toBeCloseTo(before.width * 2);
		expect(after.height).toBeCloseTo(before.height);
	});

	it('resizeTo clamps the size to [MIN_SIZE, max]', () => {
		const resized = resizeTo(
			defaultViewState(silhouette),
			{ width: 50, height: 5000 },
			{ width: 900, height: 700 }
		);
		expect(resized.size).toEqual({ width: 120, height: 700 });
	});

	it('fitViewState frames the whole viewBox at any size', () => {
		const view = resolveView(silhouette, fitViewState(silhouette, { width: 600, height: 300 }));
		expect(view.height).toBeCloseTo(400);
		expect(view.width).toBeCloseTo(800);
		expect(view.left + view.width / 2).toBeCloseTo(0);
		expect(view.top + view.height / 2).toBeCloseTo(0);
	});
});
