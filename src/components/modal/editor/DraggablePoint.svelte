<script lang="ts" module>
	// @ts-expect-error -- package "exports" has no "types" condition, so its d.ts is not resolved
	import { asDraggable } from 'svelte-drag-and-drop-actions';
	import { getPointClass, type PathEditorCanvas, type PathEditorConfig } from './path-editor';
	import type { PointConfig2 } from '#lib/types.js';
	import { transparentDragImage } from '#lib/drag-image.js';
	import { displayToScreen, type PathEditorView } from './path-editor-view';
</script>

<script lang="ts">
	let {
		config,
		canv,
		curveIndex,
		pointIndex,
		point,
		handleDragEnd,
		handleDoubleClick,
		handleDrag,
		pointType = undefined,
		view = undefined
	}: {
		config: PathEditorConfig;
		canv: PathEditorCanvas;
		curveIndex: number;
		pointIndex: number;
		point: PointConfig2;
		handleDragEnd: () => void;
		handleDoubleClick: () => void;
		handleDrag: (x: number, y: number) => void;
		/** 'angled' or 'smooth' joints get distinct styling so the state is visible. */
		pointType?: 'smooth' | 'angled';
		/**
		 * Zoomable editors place the point through the current view and leave drags
		 * unclamped (only the editor's limits constrain it). Without a view the
		 * point uses the fixed canvas and its min/max clamp (SegmentPathEditor).
		 */
		view?: PathEditorView;
	} = $props();

	let screen = $derived(
		view
			? displayToScreen(view, point)
			: {
					x: (-canv.minX - config.gutter + point.x) / canv.scale,
					y: (-canv.minY - config.gutter + point.y) / canv.scale
				}
	);
	let dragOptions = $derived(
		view
			? {
					onDragStart: { x: point.x / view.pxScale, y: point.y / view.pxScale },
					Dummy: transparentDragImage(),
					onDragMove: handleDrag
				}
			: {
					onDragStart: { x: point.x / canv.scale, y: point.y / canv.scale },
					Dummy: transparentDragImage(),
					onDragMove: handleDrag,
					minX: canv.minX / canv.scale,
					minY: canv.minY / canv.scale,
					maxX: canv.maxX / canv.scale,
					maxY: canv.maxY / canv.scale
				}
	);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={`point ${getPointClass(curveIndex, pointIndex)}`}
	class:angled={pointType === 'angled'}
	style={`left:${screen.x}px; top:${screen.y}px`}
	ondragend={handleDragEnd}
	ondblclick={handleDoubleClick}
	use:asDraggable={dragOptions}
></div>

<style>
	:root {
		--point-size: 8px;
	}
	.point {
		padding: 0;
		position: absolute;
		width: var(--point-size);
		height: var(--point-size);
		transform: translate(-50%, -50%);
		cursor: move;
	}
	.anchor {
		background-color: transparent;
		border: 1px solid rgba(0, 0, 0, 0.7);
	}
	.anchor.angled {
		border-color: rgba(200, 0, 0, 0.9);
		border-width: 2px;
		transform: translate(-50%, -50%) rotate(45deg);
	}
	.direction {
		background-color: rgba(200, 200, 255, 1);
		border-radius: 50%;
	}
</style>
