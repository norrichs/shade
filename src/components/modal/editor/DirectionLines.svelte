<script lang="ts">
	import type { BezierConfig } from '#lib/types.js';

	// Widths are screen px: the editor's SVG uses non-scaling strokes.
	let { curveDef }: { curveDef: BezierConfig[] } = $props();
</script>

{#each curveDef as curve, curveIdx (curveIdx)}
	<line
		x1={curve.points[0].x}
		y1={curve.points[0].y}
		x2={curve.points[1].x}
		y2={curve.points[1].y}
		stroke="rgba(0,0,0,0.2)"
		stroke-width={2}
	/>

	<line
		x1={curve.points[2].x}
		y1={curve.points[2].y}
		x2={curve.points[3].x}
		y2={curve.points[3].y}
		stroke="rgba(0,0,0,0.2)"
		stroke-width={2}
	/>
{/each}
