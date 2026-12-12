<script lang="ts">
	/**
	 * A shape template drawn under the curve, inside the editor's SVG (display
	 * space). Locked, it ignores the pointer. Unlocked, its body drags to move,
	 * corner squares scale (X and Y independently; Shift keeps proportions) and
	 * the circle above it rotates (Shift snaps to 15°). Clicking a faint path of
	 * a multi-path SVG picks it as the one Automatch fits to.
	 */
	import type { PathEditorView } from '../path-editor-view';
	import type { PathEditorTemplateState } from '../template-state';
	import type { LoadedTemplate } from './load-template';
	import {
		boundsCentre,
		displayToTemplate,
		templateToDisplay,
		type TemplateTransform
	} from '#lib/shape-templates/template-transform.js';
	import type { Vec } from '#lib/shape-templates/outline.js';

	let {
		template,
		loaded,
		view,
		guides = undefined,
		part,
		onTransform,
		onSelectPath
	}: {
		template: PathEditorTemplateState;
		loaded: LoadedTemplate;
		view: PathEditorView;
		/** Origin and wedge-ray end points in display space, shown while unlocked. */
		guides?: { origin: Vec; rays: Vec[] };
		/**
		 * `graphic` is the template itself, drawn beneath the curve. `controls` is
		 * the move area, pick strokes, handles and guides, drawn on top of the
		 * editor's SVG while unlocked so consumer overlays can't swallow them.
		 */
		part: 'graphic' | 'controls';
		onTransform: (transform: TemplateTransform) => void;
		onSelectPath: (id: string) => void;
	} = $props();

	const HANDLE_PX = 5;
	const ROTATE_OFFSET_PX = 24;
	const CLICK_SLOP_PX = 3;

	let t = $derived(template.transform);
	let bounds = $derived(loaded.bounds);
	let centre = $derived(boundsCentre(bounds));
	let matrix = $derived(
		`translate(${t.x} ${t.y}) rotate(${t.rotation}) scale(${t.scaleX} ${t.scaleY}) ` +
			`translate(${-centre.x} ${-centre.y})`
	);
	let toDisplay = $derived(templateToDisplay(t, centre));
	let unlocked = $derived(!template.locked);

	/** Bounds corners in display space, with which way they point in template space. */
	let corners = $derived(
		(
			[
				[-1, -1],
				[1, -1],
				[1, 1],
				[-1, 1]
			] as const
		).map(([sx, sy]) => ({
			sx,
			sy,
			p: toDisplay({
				x: centre.x + (sx * bounds.width) / 2,
				y: centre.y + (sy * bounds.height) / 2
			})
		}))
	);
	let outline = $derived(corners.map(({ p }) => `${p.x},${p.y}`).join(' '));
	let topMid = $derived(toDisplay({ x: centre.x, y: bounds.y }));
	/** The rotate handle sits a constant pixel distance "above" the rotated top edge. */
	let rotateHandle = $derived.by(() => {
		const up = toDisplay({ x: centre.x, y: bounds.y - 1 });
		const dx = up.x - topMid.x;
		const dy = up.y - topMid.y;
		const length = Math.hypot(dx, dy) || 1;
		const reach = ROTATE_OFFSET_PX * view.pxScale;
		// A flipped scale turns "up" round; follow the template's own top edge.
		const sign = t.scaleY < 0 ? -1 : 1;
		return {
			x: topMid.x + (dx / length) * reach * sign,
			y: topMid.y + (dy / length) * reach * sign
		};
	});

	// ---- pointer

	type Drag =
		| { mode: 'move'; start: Vec; transform: TemplateTransform; pathId?: string; screen: Vec }
		| { mode: 'scale'; corner: Vec; transform: TemplateTransform }
		| { mode: 'rotate'; startAngle: number; transform: TemplateTransform };
	let drag: (Drag & { pointerId: number }) | null = null;

	const toSvg = (event: PointerEvent): Vec => {
		const element = event.currentTarget as SVGGraphicsElement;
		const ctm = element.ownerSVGElement?.getScreenCTM() ?? element.getScreenCTM();
		if (!ctm) return { x: 0, y: 0 };
		const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
		return { x, y };
	};

	const begin = (event: PointerEvent, state: Drag) => {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		(event.currentTarget as Element).setPointerCapture(event.pointerId);
		drag = { ...state, pointerId: event.pointerId };
	};

	const startMove = (event: PointerEvent, pathId?: string) =>
		begin(event, {
			mode: 'move',
			start: toSvg(event),
			transform: { ...t },
			pathId,
			screen: { x: event.clientX, y: event.clientY }
		});

	const startScale = (event: PointerEvent, sx: number, sy: number) =>
		begin(event, {
			mode: 'scale',
			corner: { x: (sx * bounds.width) / 2, y: (sy * bounds.height) / 2 },
			transform: { ...t }
		});

	const startRotate = (event: PointerEvent) => {
		const p = toSvg(event);
		begin(event, {
			mode: 'rotate',
			startAngle: Math.atan2(p.y - t.y, p.x - t.x),
			transform: { ...t }
		});
	};

	const onMove = (event: PointerEvent) => {
		if (!drag || event.pointerId !== drag.pointerId) return;
		const p = toSvg(event);
		const start = drag.transform;
		if (drag.mode === 'move') {
			onTransform({ ...start, x: start.x + p.x - drag.start.x, y: start.y + p.y - drag.start.y });
			return;
		}
		if (drag.mode === 'rotate') {
			const angle = Math.atan2(p.y - start.y, p.x - start.x);
			let rotation = start.rotation + ((angle - drag.startAngle) * 180) / Math.PI;
			if (event.shiftKey) rotation = Math.round(rotation / 15) * 15;
			rotation = ((((rotation + 180) % 360) + 360) % 360) - 180;
			onTransform({ ...start, rotation });
			return;
		}
		// Scale about the centre: where the pointer sits in the template's own
		// (rotated, unscaled) axes, relative to the corner it started from.
		const local = displayToTemplate({ ...start, scaleX: 1, scaleY: 1 }, { x: 0, y: 0 })(p);
		const { corner } = drag;
		const ratio = (pointer: number, cornerAxis: number, scale: number) =>
			Math.abs(cornerAxis) > 1e-12 ? pointer / cornerAxis : scale;
		let scaleX = ratio(local.x, corner.x, start.scaleX);
		let scaleY = ratio(local.y, corner.y, start.scaleY);
		if (event.shiftKey) {
			// Keep the starting proportions: project onto the starting corner direction.
			const cx = corner.x * start.scaleX;
			const cy = corner.y * start.scaleY;
			const f = (local.x * cx + local.y * cy) / (cx * cx + cy * cy || 1);
			scaleX = start.scaleX * f;
			scaleY = start.scaleY * f;
		}
		const tiny = 1e-6;
		onTransform({
			...start,
			scaleX: Math.abs(scaleX) < tiny ? tiny : scaleX,
			scaleY: Math.abs(scaleY) < tiny ? tiny : scaleY
		});
	};

	const onUp = (event: PointerEvent) => {
		if (!drag || event.pointerId !== drag.pointerId) return;
		if (drag.mode === 'move' && drag.pathId) {
			const moved = Math.hypot(event.clientX - drag.screen.x, event.clientY - drag.screen.y);
			if (moved <= CLICK_SLOP_PX) {
				// A click, not a drag: undo any tiny move and pick the path.
				onTransform(drag.transform);
				onSelectPath(drag.pathId);
			}
		}
		drag = null;
	};

	let handle = $derived(HANDLE_PX * view.pxScale);
	let multiPath = $derived(loaded.kind === 'svg' && loaded.paths.length > 1);
</script>

{#if part === 'graphic'}
	<g class="template" style:pointer-events="none" data-testid="template-layer">
		<g transform={matrix} style:opacity={template.opacity}>
			{#if loaded.kind === 'raster'}
				<image
					href={loaded.url}
					x={loaded.bounds.x}
					y={loaded.bounds.y}
					width={loaded.bounds.width}
					height={loaded.bounds.height}
					preserveAspectRatio="none"
				/>
			{:else}
				{#each loaded.paths as path (path.id)}
					<path
						d={path.d}
						fill="none"
						class="template-path"
						class:selected={path.id === template.selectedPathId}
						data-path-id={path.id}
					/>
				{/each}
			{/if}
		</g>
	</g>
{:else if unlocked}
	<g class="template-controls" data-testid="template-controls">
		<!-- Body: drag anywhere inside the bounds to move. -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<polygon
			points={outline}
			class="body"
			onpointerdown={(event) => startMove(event)}
			onpointermove={onMove}
			onpointerup={onUp}
			onpointercancel={onUp}
		/>
		{#if multiPath && loaded.kind === 'svg'}
			<!-- Wide invisible strokes so a path is easy to click to pick it. -->
			<g transform={matrix}>
				{#each loaded.paths as path (path.id)}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<path
						d={path.d}
						class="pick"
						data-pick-id={path.id}
						onpointerdown={(event) => startMove(event, path.id)}
						onpointermove={onMove}
						onpointerup={onUp}
						onpointercancel={onUp}
					/>
				{/each}
			</g>
		{/if}
		<line x1={topMid.x} y1={topMid.y} x2={rotateHandle.x} y2={rotateHandle.y} class="frame" />
		{#each corners as corner, index (index)}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<rect
				x={corner.p.x - handle}
				y={corner.p.y - handle}
				width={handle * 2}
				height={handle * 2}
				class="handle scale"
				data-testid={`template-scale-${index}`}
				onpointerdown={(event) => startScale(event, corner.sx, corner.sy)}
				onpointermove={onMove}
				onpointerup={onUp}
				onpointercancel={onUp}
			/>
		{/each}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<circle
			cx={rotateHandle.x}
			cy={rotateHandle.y}
			r={handle * 1.2}
			class="handle rotate"
			data-testid="template-rotate"
			onpointerdown={startRotate}
			onpointermove={onMove}
			onpointerup={onUp}
			onpointercancel={onUp}
		/>
	</g>
{/if}

{#if part === 'controls' && unlocked && guides}
	<g class="guides">
		{#each guides.rays as ray, index (index)}
			<line x1={guides.origin.x} y1={guides.origin.y} x2={ray.x} y2={ray.y} />
		{/each}
		<line
			x1={guides.origin.x - 10 * view.pxScale}
			y1={guides.origin.y}
			x2={guides.origin.x + 10 * view.pxScale}
			y2={guides.origin.y}
		/>
		<line
			x1={guides.origin.x}
			y1={guides.origin.y - 10 * view.pxScale}
			x2={guides.origin.x}
			y2={guides.origin.y + 10 * view.pxScale}
		/>
	</g>
{/if}

<style>
	.template-path {
		stroke: rgba(0, 0, 0, 0.35);
		stroke-width: 1px;
	}
	.template-path.selected {
		stroke: #1565c0;
		stroke-width: 1.5px;
	}
	.pick {
		fill: none;
		stroke: transparent;
		stroke-width: 10px;
		cursor: pointer;
	}
	.body {
		fill: transparent;
		stroke: rgba(21, 101, 192, 0.6);
		stroke-width: 1px;
		stroke-dasharray: 4 3;
		cursor: move;
	}
	.frame {
		stroke: rgba(21, 101, 192, 0.6);
		stroke-width: 1px;
	}
	.handle {
		fill: white;
		stroke: #1565c0;
		stroke-width: 1px;
	}
	.handle.scale {
		cursor: nwse-resize;
	}
	.handle.rotate {
		cursor: grab;
	}
	.guides line {
		stroke: rgba(200, 40, 40, 0.7);
		stroke-width: 1px;
		stroke-dasharray: 3 3;
		pointer-events: none;
	}
</style>
