<script lang="ts">
	let {
		onZoomIn,
		onZoomOut,
		onFit,
		onReset
	}: {
		onZoomIn: () => void;
		onZoomOut: () => void;
		onFit: () => void;
		onReset: () => void;
	} = $props();
</script>

<div class="view-controls">
	<button type="button" title="Zoom in (pinch, or Ctrl/⌘ + wheel)" onclick={onZoomIn}>+</button>
	<button type="button" title="Zoom out" onclick={onZoomOut}>−</button>
	<button type="button" title="Fit the canvas in view" onclick={onFit}>Fit</button>
	<button type="button" title="Default size, zoom and pan" onclick={onReset}>⟲</button>
</div>

<style>
	.view-controls {
		position: absolute;
		top: 4px;
		right: 4px;
		display: flex;
		gap: 2px;
		opacity: 0.55;
		transition: opacity 0.1s;
	}
	.view-controls:hover {
		opacity: 1;
	}
	button {
		min-width: 22px;
		height: 20px;
		padding: 0 4px;
		font: inherit;
		font-size: 11px;
		line-height: 1;
		border: 1px solid rgba(0, 0, 0, 0.35);
		border-radius: 3px;
		background: rgba(255, 255, 255, 0.85);
		cursor: pointer;
	}
</style>
