<script lang="ts" module>
	// @ts-expect-error -- package "exports" has no "types" condition, so its d.ts is not resolved
	import { asDraggable } from 'svelte-drag-and-drop-actions';
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { deepClone } from '#lib/deep-clone.js';
	import type { BezierConfig, PointConfig2 } from '#lib/types.js';
	import Button from '../../design-system/Button.svelte';
	import CurveDefPath from './CurveDefPath.svelte';
	import {
		addCurve,
		anchorDragsHandles,
		applyLimits,
		getCanvas,
		guardAccepts,
		guardedMove,
		mirrorSmoothHandles,
		removeCurve,
		splitCurves,
		togglePointType,
		type CurveGuard,
		type LimitFunction,
		type PathEditorCanvas,
		type PathEditorConfig
	} from './path-editor';
	import CurveToolbar from './CurveToolbar.svelte';
	import PointInputs from './PointInputs.svelte';
	import {
		defaultPathEditorUiState,
		pathEditorUiStore,
		resetPathEditorView,
		setPathEditorUiState,
		type PointInputMode
	} from './path-editor-ui-store';
	import {
		ZOOM_STEP,
		defaultViewState,
		fitViewState,
		panByPx,
		resizeTo,
		resolveView,
		viewBoxString,
		zoomAt,
		type PathEditorView,
		type PathEditorViewState
	} from './path-editor-view';
	import { viewportGestures } from './path-editor-gestures';
	import ViewControls from './ViewControls.svelte';
	import DirectionLines from './DirectionLines.svelte';
	import DraggablePoint from './DraggablePoint.svelte';
	import TemplateLayer from './template/TemplateLayer.svelte';
	import TemplateToolbar from './template/TemplateToolbar.svelte';
	import { loadTemplate, preloadTemplate, type LoadedTemplate } from './template/load-template';
	import {
		clearRevert,
		newTemplateState,
		revertAvailable,
		stashForRevert,
		takeRevert,
		type PathEditorTemplateState
	} from './template-state';
	import { setTemplateState } from './path-editor-ui-store';
	import { pointOnRay } from './path-editor';
	import { putTemplateAsset } from '#lib/shape-templates/template-asset-store.js';
	import { sampleOutline, type Vec } from '#lib/shape-templates/outline.js';
	import {
		boundsCentre,
		fitKeepingShape,
		fitTemplateTransform,
		outlineToModel,
		type TemplateTransform
	} from '#lib/shape-templates/template-transform.js';
	import { automatch, type AutomatchFailure } from '#lib/shape-templates/automatch/automatch.js';

	/**
	 * What an overlay snippet is handed.
	 *
	 * `curveDef` is the DISPLAY-space run and is live, so fills track a drag.
	 * `modelCurveDef` is the same run in model space — use it for any geometry you
	 * compose (rotation, reflection, radial repetition), because display space may
	 * be mirrored and mirroring reverses the direction of rotation. Convert the
	 * result back with `toDisplay` before emitting it as a path.
	 *
	 * `canv` is the fixed model frame and never moves with zoom or pan (derive the
	 * flipY axis from it). `view` is what's on screen now: the visible region in
	 * display space and `pxScale`, display units per screen pixel. Size marks that
	 * should stay a constant pixel size as `N * view.pxScale`. Strokes need no
	 * scaling: the editor's SVG draws every stroke non-scaling, so stroke widths
	 * are screen pixels.
	 */
	export type PathEditorOverlayContext = {
		curveDef: BezierConfig[];
		modelCurveDef: BezierConfig[];
		toDisplay: (curves: BezierConfig[]) => BezierConfig[];
		canv: PathEditorCanvas;
		view: PathEditorView;
		config: PathEditorConfig;
	};

	/**
	 * How a drag propagates to neighbouring points.
	 * - `none` — only the dragged point moves (the historical behaviour).
	 * - `anchorDragsHandles` — anchors carry their handles and joined partners.
	 * - `full` — the above, plus smooth joints keep their handles colinear.
	 */
	export type PointCoupling = 'none' | 'anchorDragsHandles' | 'full';

	let {
		curveDef,
		config,
		onChangeCurveDef,
		manualUpdate = false,
		limits = [],
		guard = undefined,
		children,
		flipY = false,
		showCurveTools = false,
		curveStep = undefined,
		appendCurve = addCurve,
		minCurves = 1,
		coupling = 'none',
		enablePointTypeToggle = false,
		showPointInputsToggle = false,
		pointInputMode = 'inline',
		editorId,
		overlay = undefined,
		overlayAbove = undefined,
		closed = false,
		templateKey = undefined,
		templateWedge = undefined
	}: {
		curveDef: BezierConfig[];
		config: PathEditorConfig;
		onChangeCurveDef: (curveDef: BezierConfig[]) => void;
		manualUpdate?: boolean;
		limits?: LimitFunction[];
		/**
		 * Stops a drag at the last acceptable position (the point slides along the
		 * boundary) and drops toolbar edits that make the curve worse.
		 */
		guard?: CurveGuard;
		/** Rendered above the curve, inside the SVG; gets the same context as overlays. */
		children?: Snippet<[PathEditorOverlayContext]>;
		/**
		 * Render with y increasing upward, the convention the curve configs were
		 * authored in: a silhouette's y becomes the model's z (`generate-level.ts`),
		 * so dragging a point up must make the model taller. SVG is y-down, so
		 * editors on those configs opt in here. Editors whose data is natively
		 * y-down (Cross Section, Edge Curve) leave it off.
		 */
		flipY?: boolean;
		showCurveTools?: boolean;
		/** How far an appended curve reaches, in model units. Defaults to a tenth of the viewBox. */
		curveStep?: number;
		/** What the toolbar's add does on an open run; defaults to `addCurve`. */
		appendCurve?: (curveDef: BezierConfig[], step: number) => BezierConfig[];
		minCurves?: number;
		coupling?: PointCoupling;
		enablePointTypeToggle?: boolean;
		showPointInputsToggle?: boolean;
		/** Starting layout for the numeric inputs; the user can switch it. */
		pointInputMode?: PointInputMode;
		/**
		 * Keys this editor's UI state (zoom, pan, size, point inputs) in a
		 * module-level store persisted to localStorage. Floater remounts its panel
		 * content on every close, so the state can't live in the component. Must be
		 * stable across reloads and unique per editor.
		 */
		editorId: string;
		overlay?: Snippet<[PathEditorOverlayContext]>;
		overlayAbove?: Snippet<[PathEditorOverlayContext]>;
		/**
		 * The run is a loop: the last end anchor is held on the first start anchor
		 * and that pair behaves as an ordinary joint — dragged together, coupled
		 * handles, double-click toggles. The caller closes the curves when it turns
		 * this on (`closeLoop`); the editor keeps them closed from there.
		 */
		closed?: boolean;
		/**
		 * Which shape template this editor shows; defaults to `editorId`. An
		 * editor that edits several shapes in turn (GCS) passes a per-shape key.
		 */
		templateKey?: string;
		/**
		 * The symmetry wedge the run authors, in model radians from +y toward −x.
		 * Automatch fits only that wedge of the template, and the wedge rays are
		 * drawn while the template is unlocked so it can be lined up.
		 */
		templateWedge?: number;
	} = $props();

	let canv = $derived(getCanvas(config));

	// Everything below the props boundary renders in "display" space. When flipY is
	// set that is the model reflected about the viewBox's horizontal midline; the
	// reflection is its own inverse, so one helper converts in both directions.
	let flipAxis = $derived(canv.viewBoxData.top + canv.viewBoxData.height / 2);
	const reflectPoint = (point: PointConfig2): PointConfig2 => ({
		...point,
		y: 2 * flipAxis - point.y
	});
	const reflectCurves = (curves: BezierConfig[]): BezierConfig[] =>
		!flipY
			? curves
			: curves.map((curve) => ({
					...curve,
					points: curve.points.map(reflectPoint) as BezierConfig['points']
				}));

	let displayCurveDef = $derived(reflectCurves(curveDef));

	// Coupling runs after the consumer's limits so it sees the clamped position.
	let effectiveLimits = $derived([
		...limits,
		...(coupling === 'none'
			? []
			: coupling === 'anchorDragsHandles'
				? [anchorDragsHandles]
				: [anchorDragsHandles, mirrorSmoothHandles])
	] as LimitFunction[]);

	const handleDragEnd = () => {
		if (onChangeCurveDef && !manualUpdate) {
			onChangeCurveDef(curveDef);
		}
	};

	/** Without a guard everything is accepted; with one, the shared `guardAccepts` rule. */
	const accepts = (candidate: BezierConfig[]) => !guard || guardAccepts(guard, curveDef)(candidate);

	/** Takes display-space curves (from click-to-insert) back to model space. */
	const handleUpdateDisplayCurveDef = (displayed: BezierConfig[]) => {
		const next = reflectCurves(displayed);
		if (!accepts(next)) return;
		clearRevert(tKey);
		curveDef = next;
		onChangeCurveDef(curveDef);
	};

	const handleUpdateCurveDef = (newCurveDef: BezierConfig[]) => {
		if (!accepts(newCurveDef)) return;
		clearRevert(tKey);
		curveDef = newCurveDef;
		onChangeCurveDef(curveDef);
	};

	/**
	 * The single write path for a point, in stored coordinates. Dragging and typing
	 * both come through here, so a typed value is clamped by exactly the same
	 * limits as a dragged one.
	 */
	const commitPoint = (newPoint: PointConfig2, curveIndex: number, pointIndex: number) => {
		// A double-click arrives as two zero-distance drags. Bailing out here keeps
		// them from emitting a spurious change between the two clicks.
		const current = curveDef[curveIndex].points[pointIndex];
		if (current.x === newPoint.x && current.y === newPoint.y) return false;
		// Any hand edit ends the chance to revert the last automatch.
		clearRevert(tKey);

		if (guard) {
			const before = curveDef;
			const apply = (point: PointConfig2) => {
				if (effectiveLimits.length === 0) {
					const copy = deepClone(before);
					copy[curveIndex].points[pointIndex] = point;
					return copy;
				}
				return applyLimits({
					limits: effectiveLimits,
					curveDef: before,
					curveIndex,
					pointIndex,
					newPoint: point,
					oldPoint: { ...current },
					closed
				});
			};
			curveDef = guardedMove({
				apply,
				oldPoint: { ...current },
				newPoint,
				current: before,
				guard
			});
			return true;
		}

		if (effectiveLimits.length === 0) {
			curveDef[curveIndex].points[pointIndex] = newPoint;
			curveDef = curveDef;
			return true;
		}
		curveDef = applyLimits({
			limits: effectiveLimits,
			curveDef,
			curveIndex,
			pointIndex,
			newPoint,
			oldPoint: { ...current },
			closed
		});
		return true;
	};

	const handleDrag = (newX: number, newY: number, curveIndex: number, pointIndex: number) => {
		const displayPoint = {
			type: 'PointConfig2',
			x: newX * view.pxScale,
			y: newY * view.pxScale
		} as PointConfig2;
		// Limits operate on stored data, so convert before applying them.
		commitPoint(flipY ? reflectPoint(displayPoint) : displayPoint, curveIndex, pointIndex);
	};

	/** Typed coordinates are already in stored space and commit immediately. */
	const handlePointInput = (x: number, y: number, curveIndex: number, pointIndex: number) => {
		const existing = curveDef[curveIndex].points[pointIndex];
		if (commitPoint({ ...existing, x, y }, curveIndex, pointIndex)) {
			onChangeCurveDef(curveDef);
		}
	};

	const handleDoubleClick = (curveIndex: number, pointIndex: number) => {
		if (!enablePointTypeToggle) return;
		const toggled = togglePointType(curveDef, curveIndex, pointIndex, closed);
		if (toggled === curveDef) return;
		handleUpdateCurveDef(toggled);
	};

	let ui = $derived(
		$pathEditorUiStore[editorId] ?? { ...defaultPathEditorUiState(), pointInputMode }
	);
	const updateUi = (patch: Parameters<typeof setPathEditorUiState>[1]) =>
		setPathEditorUiState(editorId, patch);

	// Zoom, pan and size are view state only: nothing here touches a curve or limit.
	let viewState = $derived(ui.view ?? defaultViewState(config));
	let view = $derived(resolveView(config, viewState));
	const setView = (next: PathEditorViewState) => updateUi({ view: next });
	const zoomAboutCentre = (factor: number) =>
		setView(
			zoomAt(config, viewState, factor, {
				x: viewState.size.width / 2,
				y: viewState.size.height / 2
			})
		);

	let panMode = $state(false);
	const gestures = {
		onZoomAt: (factor: number, screen: { x: number; y: number }) =>
			setView(zoomAt(config, viewState, factor, screen)),
		onPanBy: (dx: number, dy: number) => setView(panByPx(config, viewState, dx, dy)),
		onPanModeChange: (panning: boolean) => (panMode = panning)
	};

	// The floater is pinned top-right, so the editor grows leftward: the grip sits
	// bottom-left, where it stays under the cursor.
	let viewportEl: HTMLDivElement | undefined = $state();
	let resizing: {
		pointerId: number;
		x: number;
		y: number;
		size: { width: number; height: number };
		max: { width: number; height: number };
	} | null = null;
	const onGripDown = (event: PointerEvent) => {
		if (event.button !== 0 || !viewportEl) return;
		event.preventDefault();
		event.stopPropagation();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		const rect = viewportEl.getBoundingClientRect();
		resizing = {
			pointerId: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			size: { ...viewState.size },
			// Keep the whole editor on screen.
			max: {
				width: viewState.size.width + rect.left - 8,
				height: window.innerHeight - rect.top - 8
			}
		};
	};
	const onGripMove = (event: PointerEvent) => {
		if (!resizing || event.pointerId !== resizing.pointerId) return;
		setView(
			resizeTo(
				viewState,
				{
					width: resizing.size.width + (resizing.x - event.clientX),
					height: resizing.size.height + (event.clientY - resizing.y)
				},
				resizing.max
			)
		);
	};
	const onGripUp = (event: PointerEvent) => {
		if (resizing?.pointerId === event.pointerId) resizing = null;
	};

	// ---- Shape template

	let tKey = $derived(templateKey ?? editorId);
	let template = $derived<PathEditorTemplateState | undefined>(ui.templates?.[tKey]);
	let loaded = $state<LoadedTemplate | undefined>();
	let templateMessage = $state<{ text: string; tone: 'error' | 'info' } | undefined>();
	let canRevert = $derived(!!$revertAvailable[tKey]);

	// A primitive, so dragging the template (a new state object) doesn't reload it.
	let templateAssetId = $derived(template?.assetId);
	$effect(() => {
		const assetId = templateAssetId;
		loaded = undefined;
		if (!assetId) return;
		let current = true;
		loadTemplate(assetId).then(
			(result) => {
				if (current) loaded = result;
			},
			(error: Error) => {
				if (current) templateMessage = { text: error.message, tone: 'error' };
			}
		);
		return () => {
			current = false;
		};
	});

	// Messages belong to one template; switching shape or file clears them.
	$effect(() => {
		void tKey;
		templateMessage = undefined;
	});

	const toDisplayPoint = (p: Vec): Vec => (flipY ? { x: p.x, y: 2 * flipAxis - p.y } : p);
	/** The content bounds as they appear on screen (flipY reflects them). */
	let displayContent = $derived(
		flipY
			? {
					...config.contentBounds,
					top: 2 * flipAxis - config.contentBounds.top - config.contentBounds.height
				}
			: config.contentBounds
	);

	let templateGuides = $derived.by(() => {
		if (templateWedge === undefined) return undefined;
		const reach = 10 * Math.max(canv.viewBoxData.width, canv.viewBoxData.height);
		return {
			origin: toDisplayPoint({ x: 0, y: 0 }),
			rays: [0, templateWedge].map((angle) => toDisplayPoint(pointOnRay(reach, angle)))
		};
	});

	const patchTemplate = (patch: Partial<PathEditorTemplateState>) =>
		setTemplateState(editorId, tKey, patch);
	const setTemplateTransform = (transform: TemplateTransform) => patchTemplate({ transform });

	const loadTemplateFile = async (file: File) => {
		templateMessage = undefined;
		try {
			const asset = await putTemplateAsset({
				bytes: await file.arrayBuffer(),
				mime: file.type,
				name: file.name
			});
			const geometry = await preloadTemplate(asset);
			const state = newTemplateState(
				asset.id,
				asset.kind,
				fitTemplateTransform(geometry.bounds, displayContent)
			);
			if (geometry.kind === 'svg' && geometry.paths.length === 1) {
				state.selectedPathId = geometry.paths[0].id;
			}
			setTemplateState(editorId, tKey, null);
			setTemplateState(editorId, tKey, state);
			if (geometry.kind === 'svg' && geometry.paths.length > 1) {
				templateMessage = {
					text: `${geometry.paths.length} paths: click the one to match.`,
					tone: 'info'
				};
			}
		} catch (error) {
			templateMessage = { text: (error as Error).message, tone: 'error' };
		}
	};

	const AUTOMATCH_FAILURES: Record<AutomatchFailure, string> = {
		'outline-too-short': 'That template path is too small to match.',
		'wedge-not-spanned':
			"The template doesn't cross both symmetry rays. Unlock it and line its centre up with the red crosshair.",
		'guard-rejected-all': "Automatch couldn't find a fit this editor allows."
	};

	const runAutomatch = () => {
		if (!template || loaded?.kind !== 'svg') return;
		const path = loaded.paths.find((p) => p.id === template!.selectedPathId);
		if (!path) return;
		const extent = Math.max(loaded.bounds.width, loaded.bounds.height) || 1;
		const outline = outlineToModel(
			sampleOutline(path.d, extent / 400),
			template.transform,
			boundsCentre(loaded.bounds),
			toDisplayPoint
		);
		const result = automatch({
			curves: curveDef,
			outline,
			closed,
			wedgeAngle: templateWedge,
			limits,
			guard
		});
		if (!result.ok) {
			templateMessage = { text: AUTOMATCH_FAILURES[result.reason], tone: 'error' };
			return;
		}
		const before = curveDef;
		curveDef = result.curves;
		onChangeCurveDef(curveDef);
		stashForRevert(tKey, before);
		const corners = result.corners.filter(Boolean).length;
		templateMessage = {
			text: `Matched${corners ? `, ${corners} corner${corners === 1 ? '' : 's'}` : ''}.`,
			tone: 'info'
		};
	};

	const revertAutomatch = () => {
		const previous = takeRevert(tKey);
		if (!previous) return;
		curveDef = previous;
		onChangeCurveDef(curveDef);
		templateMessage = undefined;
	};

	const step = $derived(curveStep ?? canv.viewBoxData.width / 10);
	const overlayContext = $derived({
		curveDef: displayCurveDef,
		modelCurveDef: curveDef,
		toDisplay: reflectCurves,
		canv,
		view,
		config
	} as PathEditorOverlayContext);
</script>

<div class="container">
	<div
		class="viewport"
		class:panning={panMode}
		style={`width:${viewState.size.width}px; height:${viewState.size.height}px`}
		bind:this={viewportEl}
		use:viewportGestures={gestures}
	>
		<svg
			width={viewState.size.width}
			height={viewState.size.height}
			viewBox={viewBoxString(view)}
			preserveAspectRatio="none"
			class="canvas"
		>
			{#if template?.visible && loaded}
				<TemplateLayer
					part="graphic"
					{template}
					{loaded}
					{view}
					guides={templateGuides}
					onTransform={setTemplateTransform}
					onSelectPath={(selectedPathId) => patchTemplate({ selectedPathId })}
				/>
			{/if}
			{@render overlay?.(overlayContext)}
			<CurveDefPath
				curveDef={displayCurveDef}
				onChangeCurveDef={handleUpdateDisplayCurveDef}
				insertEnabled={!template?.visible || template.locked}
			/>
			<DirectionLines curveDef={displayCurveDef} />
			{@render overlayAbove?.(overlayContext)}
			{@render children?.(overlayContext)}
			{#if template?.visible && loaded}
				<TemplateLayer
					part="controls"
					{template}
					{loaded}
					{view}
					guides={templateGuides}
					onTransform={setTemplateTransform}
					onSelectPath={(selectedPathId) => patchTemplate({ selectedPathId })}
				/>
			{/if}
		</svg>
		{#each displayCurveDef as curve, curveIndex (curveIndex)}
			{#each curve.points as point, pointIndex (pointIndex)}
				<DraggablePoint
					{config}
					{canv}
					{view}
					{curveIndex}
					{pointIndex}
					{point}
					pointType={point.pointType}
					{handleDragEnd}
					handleDoubleClick={() => handleDoubleClick(curveIndex, pointIndex)}
					handleDrag={(x, y) => handleDrag(x, y, curveIndex, pointIndex)}
				/>
			{/each}
		{/each}
		<ViewControls
			onZoomIn={() => zoomAboutCentre(ZOOM_STEP)}
			onZoomOut={() => zoomAboutCentre(1 / ZOOM_STEP)}
			onFit={() => setView(fitViewState(config, viewState.size))}
			onReset={() => resetPathEditorView(editorId)}
		/>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="resize-grip"
			title="Drag to resize"
			onpointerdown={onGripDown}
			onpointermove={onGripMove}
			onpointerup={onGripUp}
			onpointercancel={onGripUp}
		></div>
	</div>

	{#if showPointInputsToggle && ui.showPointInputs}
		<PointInputs
			{curveDef}
			{displayCurveDef}
			{view}
			mode={ui.pointInputMode}
			onChangeMode={(pointInputMode) => updateUi({ pointInputMode })}
			onChangePoint={handlePointInput}
		/>
	{/if}

	<div class="controls">
		{#if showPointInputsToggle}
			<label class="points-toggle">
				<input
					type="checkbox"
					checked={ui.showPointInputs}
					onchange={(event) =>
						updateUi({ showPointInputs: (event.currentTarget as HTMLInputElement).checked })}
				/>
				points
			</label>
		{/if}
		{#if showCurveTools}
			<CurveToolbar
				onAdd={() =>
					handleUpdateCurveDef(
						closed ? splitCurves(curveDef, curveDef.length - 1) : appendCurve(curveDef, step)
					)}
				onSplit={() => handleUpdateCurveDef(splitCurves(curveDef))}
				onRemove={() => handleUpdateCurveDef(removeCurve(curveDef, minCurves, closed))}
				canRemove={curveDef.length > minCurves}
			/>
		{/if}
		{#if manualUpdate && onChangeCurveDef}
			<Button onclick={() => onChangeCurveDef(curveDef)}>Update</Button>
		{/if}
	</div>
	<TemplateToolbar
		{template}
		{loaded}
		compact={viewState.size.width < 240}
		width={viewState.size.width}
		{canRevert}
		message={templateMessage}
		onLoad={loadTemplateFile}
		onPatch={patchTemplate}
		onTransform={setTemplateTransform}
		onAutomatch={runAutomatch}
		onRevert={revertAutomatch}
		onRemove={() => {
			setTemplateState(editorId, tKey, null);
			templateMessage = undefined;
		}}
		onFit={() =>
			template &&
			loaded &&
			setTemplateTransform(fitKeepingShape(template.transform, loaded.bounds, displayContent))}
		onReset={() =>
			loaded && setTemplateTransform(fitTemplateTransform(loaded.bounds, displayContent))}
		onSelectPath={(selectedPathId) => patchTemplate({ selectedPathId })}
	/>
</div>

<style>
	.canvas {
		display: block;
		background-color: beige;
	}
	/* Strokes stay a constant pixel width at any zoom, so every stroke-width
	   inside the editor (curve, overlays, children) is in screen pixels. */
	.canvas :global(*) {
		vector-effect: non-scaling-stroke;
	}
	.viewport {
		position: relative;
		overflow: hidden;
	}
	.viewport.panning {
		cursor: grab;
	}
	.viewport.panning :global(svg),
	.viewport.panning :global(.point) {
		pointer-events: none;
	}
	.resize-grip {
		position: absolute;
		left: 0;
		bottom: 0;
		width: 12px;
		height: 12px;
		cursor: nesw-resize;
		background: linear-gradient(
			45deg,
			transparent 0 30%,
			rgba(0, 0, 0, 0.35) 30% 38%,
			transparent 38% 55%,
			rgba(0, 0, 0, 0.35) 55% 63%,
			transparent 63%
		);
		transform: scaleX(-1);
		touch-action: none;
	}

	.container {
		border: 1px dotted black;
		padding: 0;
		position: relative;
	}
	.points-toggle {
		display: flex;
		align-items: center;
		gap: 2px;
		font-size: 0.85em;
		color: rgba(0, 0, 0, 0.6);
	}
	.controls {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 8px;
	}
</style>
