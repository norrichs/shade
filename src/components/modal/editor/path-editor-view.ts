/**
 * View math for `PathEditor`: zoom, pan and resize as pure view state.
 *
 * Coordinates:
 * - **display space** is what the editor's SVG draws in: model space, reflected
 *   when the editor sets `flipY`. All view state lives here.
 * - **screen space** is CSS pixels relative to the editor viewport's top-left.
 *
 * Nothing here touches a config value or a curve point; the view only decides
 * which part of display space is visible and at what scale.
 */
import { getCanvas, type PathEditorConfig } from './path-editor-shared';

export type Size = { width: number; height: number };
export type Point = { x: number; y: number };

/**
 * What an editor remembers. `zoom = 1` is "fit" at the editor's default size;
 * `center` is in display space. Changing `size` alone never changes the scale.
 */
export type PathEditorViewState = { size: Size; zoom: number; center: Point };

/**
 * The visible region, in display space, and `pxScale` = display units per screen
 * pixel. Overlays size constant-pixel marks with `N * pxScale`.
 */
export type PathEditorView = {
	left: number;
	top: number;
	width: number;
	height: number;
	pxScale: number;
};

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 50;
export const ZOOM_STEP = 1.25;
export const MIN_SIZE = 120;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Display units per pixel when the whole canvas is framed at the default size. */
export const baseScale = (config: PathEditorConfig): number => {
	const { viewBoxData } = getCanvas(config);
	return Math.max(viewBoxData.width / config.size.width, viewBoxData.height / config.size.height);
};

const viewBoxCenter = (config: PathEditorConfig): Point => {
	const { viewBoxData } = getCanvas(config);
	return {
		x: viewBoxData.left + viewBoxData.width / 2,
		y: viewBoxData.top + viewBoxData.height / 2
	};
};

export const defaultViewState = (config: PathEditorConfig): PathEditorViewState => ({
	size: { ...config.size },
	zoom: 1,
	center: viewBoxCenter(config)
});

/** Frames the whole canvas (contentBounds plus padding) at `size`. */
export const fitViewState = (config: PathEditorConfig, size: Size): PathEditorViewState => {
	const { viewBoxData } = getCanvas(config);
	const pxScale = Math.max(viewBoxData.width / size.width, viewBoxData.height / size.height);
	return {
		size: { ...size },
		zoom: clamp(baseScale(config) / pxScale, MIN_ZOOM, MAX_ZOOM),
		center: viewBoxCenter(config)
	};
};

export const resolveView = (
	config: PathEditorConfig,
	state: PathEditorViewState
): PathEditorView => {
	const pxScale = baseScale(config) / state.zoom;
	const width = state.size.width * pxScale;
	const height = state.size.height * pxScale;
	return {
		left: state.center.x - width / 2,
		top: state.center.y - height / 2,
		width,
		height,
		pxScale
	};
};

export const viewBoxString = (view: PathEditorView): string =>
	`${view.left} ${view.top} ${view.width} ${view.height}`;

export const displayToScreen = (view: PathEditorView, p: Point): Point => ({
	x: (p.x - view.left) / view.pxScale,
	y: (p.y - view.top) / view.pxScale
});

export const screenToDisplay = (view: PathEditorView, s: Point): Point => ({
	x: view.left + s.x * view.pxScale,
	y: view.top + s.y * view.pxScale
});

/** Zooms by `factor` keeping the display point under `screen` where it is. */
export const zoomAt = (
	config: PathEditorConfig,
	state: PathEditorViewState,
	factor: number,
	screen: Point
): PathEditorViewState => {
	const anchor = screenToDisplay(resolveView(config, state), screen);
	const zoom = clamp(state.zoom * factor, MIN_ZOOM, MAX_ZOOM);
	const pxScale = baseScale(config) / zoom;
	return {
		...state,
		zoom,
		center: {
			x: anchor.x - (screen.x - state.size.width / 2) * pxScale,
			y: anchor.y - (screen.y - state.size.height / 2) * pxScale
		}
	};
};

/** Moves the content by (dx, dy) screen pixels, as if dragged. */
export const panByPx = (
	config: PathEditorConfig,
	state: PathEditorViewState,
	dx: number,
	dy: number
): PathEditorViewState => {
	const pxScale = baseScale(config) / state.zoom;
	return {
		...state,
		center: { x: state.center.x - dx * pxScale, y: state.center.y - dy * pxScale }
	};
};

/** New size, same centre and scale: a bigger editor shows more canvas. */
export const resizeTo = (
	state: PathEditorViewState,
	size: Size,
	max: Size
): PathEditorViewState => ({
	...state,
	size: {
		width: Math.round(clamp(size.width, MIN_SIZE, Math.max(MIN_SIZE, max.width))),
		height: Math.round(clamp(size.height, MIN_SIZE, Math.max(MIN_SIZE, max.height)))
	}
});
