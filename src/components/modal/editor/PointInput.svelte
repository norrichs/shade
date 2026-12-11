<script lang="ts">
	import type { PointConfig2 } from '#lib/types.js';
	import { displayToScreen, type PathEditorView } from './path-editor-view';

	let {
		point,
		displayPoint,
		view,
		inline = false,
		label = undefined,
		onChange
	}: {
		/** Stored coordinates — what the user types and reads. */
		point: PointConfig2;
		/** Rendered coordinates, used only to place the inputs over the canvas. */
		displayPoint: PointConfig2;
		/** The editor's current view; inline inputs sit on their point through it. */
		view: PathEditorView;
		inline?: boolean;
		label?: string;
		onChange: (x: number, y: number) => void;
	} = $props();

	// Same mapping as DraggablePoint, so an inline input sits on its point.
	let screen = $derived(displayToScreen(view, displayPoint));
	// Inline inputs for points panned out of the editor would float over other UI.
	let offscreen = $derived(
		inline &&
			(screen.x < 0 ||
				screen.y < 0 ||
				screen.x > view.width / view.pxScale ||
				screen.y > view.height / view.pxScale)
	);

	const commit = (event: Event, axis: 'x' | 'y') => {
		const value = (event.currentTarget as HTMLInputElement).valueAsNumber;
		if (Number.isNaN(value)) return;
		onChange(axis === 'x' ? value : point.x, axis === 'y' ? value : point.y);
	};
</script>

{#if !offscreen}
	<div
		class="point-input"
		class:inline
		style={inline ? `left:${screen.x}px; top:${screen.y}px` : ''}
	>
		{#if label && !inline}<span class="label">{label}</span>{/if}
		<input type="number" value={point.x} onchange={(event) => commit(event, 'x')} />
		<input type="number" value={point.y} onchange={(event) => commit(event, 'y')} />
	</div>
{/if}

<style>
	.point-input {
		display: flex;
		flex-direction: row;
		gap: 2px;
		align-items: center;
	}
	.point-input.inline {
		position: absolute;
		transform: translate(-50%, -50%);
		background-color: rgba(255, 255, 255, 0.85);
		z-index: 1;
	}
	.point-input input {
		width: 60px;
	}
	.point-input.inline input {
		width: 44px;
	}
	.label {
		color: rgba(0, 0, 0, 0.5);
		font-size: 0.85em;
		min-width: 34px;
	}
</style>
