<script lang="ts">
	import type { BezierConfig } from '#lib/types.js';
	import { addControlPoint } from './path-editor';

	let {
		curveDef,
		onChangeCurveDef,
		id = undefined,
		insertEnabled = true
	}: {
		curveDef: BezierConfig[];
		onChangeCurveDef: (curveDef: BezierConfig[]) => void;
		id?: string | undefined;
		/** Off while a template is being placed, so clicks reach the template instead. */
		insertEnabled?: boolean;
	} = $props();

	let hover = $state(false);

	/** Maps the click through the SVG's own transform, so it's right at any zoom. */
	const handleCurveOnClick = (event: MouseEvent) => {
		const target = event.currentTarget as SVGGraphicsElement;
		const matrix = target.getScreenCTM();
		if (!matrix) return;
		const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
		onChangeCurveDef(addControlPoint(curveDef, x, y));
	};

	const getPathString = (curveDef: BezierConfig[]) => {
		return curveDef.reduce((pathString, curve) => {
			return (
				pathString +
				`C ${curve.points[1].x} ${curve.points[1].y} ${curve.points[2].x} ${curve.points[2].y} ${curve.points[3].x} ${curve.points[3].y}`
			);
		}, `M ${curveDef[0].points[0].x} ${curveDef[0].points[0].y}`);
	};
	let pathString = $derived(getPathString(curveDef));
</script>

<g fill="none" style:pointer-events={insertEnabled ? undefined : 'none'}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<path
		class="hover-path"
		d={pathString}
		stroke-width={10}
		stroke="transparent"
		onclick={handleCurveOnClick}
		onmouseenter={() => (hover = true)}
		onmouseleave={() => (hover = false)}
	/>
	<path {id} d={pathString} stroke-width={1} stroke="black" />
</g>

<style>
	.hover-path {
		cursor: crosshair;
	}
</style>
