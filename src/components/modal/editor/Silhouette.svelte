<script lang="ts">
	import { get } from 'svelte/store';
	import { superConfigStore } from '#lib/stores/index.js';
	import { getCurvePoints } from '#lib/generate-level.js';
	import {
		buildPrototypeAt,
		generateSilhouette,
		validateGlobuleShapeConfigs
	} from '#lib/generate-shape.js';
	import { straightSpineFor } from '#lib/shades-config.js';
	import { buildSpineCurve, computeSpinePlacement } from '#lib/spine/spine-placement.js';
	import { spinePlacementInput } from '#lib/spine/spine-input.js';
	import { gcsMarkers } from '#lib/gcs/gcs-markers.js';
	import type {
		BezierConfig,
		CurveSampleMethod,
		NarrowRegionConfig,
		SuperGlobuleConfig
	} from '#lib/types.js';
	import { DEFAULT_MIN_INSIDE_GAP, isCurveSampleMethodMethod } from '#lib/types.js';
	import NumberInput from '../../controls/super-control/NumberInput.svelte';
	import Container from './Container.svelte';
	import Editor from './Editor.svelte';
	import LabeledControl from './LabeledControl.svelte';
	import PathEditor, { type PathEditorOverlayContext } from './PathEditor.svelte';
	import { closeLoop, neighborPointMatch } from './path-editor';
	import {
		appendTangentCurve,
		spineGuard,
		spineLevelLines,
		followSpineMethod,
		withSpineEdit,
		withSpineSeeded
	} from './spine-overlay';
	import { fillPathToAxis, mirrorCurvesAcrossY } from './curve-preview';
	import { silhouetteTab, type SilhouetteTab } from './silhouette-editor-store';

	// Derived from the store rather than read once into a `let`, so an externally
	// loaded config (or an edit made from another panel) shows up here.
	// Always the first sub-globule: the band-selection store that once chose it had no writers.
	const sgIndex = 0;
	let globuleConfig = $derived($superConfigStore.subGlobuleConfigs[sgIndex]?.globuleConfig);
	let silhouetteConfig = $derived(globuleConfig?.silhouetteConfig);
	let depthCurveConfig = $derived(globuleConfig?.depthCurveConfig);
	let levelConfig = $derived(globuleConfig?.levelConfig);

	const RADIANS_PER_DEGREE = Math.PI / 180;

	type GlobuleConfigOf = SuperGlobuleConfig['subGlobuleConfigs'][number]['globuleConfig'];

	/**
	 * Replace the globule config, rebuilding every object reference on the path
	 * down to it.
	 *
	 * The rest of the app mutates the config in place and re-sets the same object,
	 * which works only because `writable.set` notifies unconditionally. That is not
	 * enough here: this panel reads through a `$derived` chain, and `$derived`
	 * stops propagating when a step returns the reference it returned last time —
	 * so an in-place edit updated the store but left the overlay and the inputs
	 * showing stale values until the floater was closed and reopened.
	 */
	const updateGlobule = (mutate: (globule: GlobuleConfigOf) => GlobuleConfigOf) => {
		const config = get(superConfigStore);
		const subGlobule = config.subGlobuleConfigs[sgIndex];
		if (!subGlobule) return;
		config.subGlobuleConfigs = config.subGlobuleConfigs.map((sub, index) =>
			index === sgIndex ? { ...sub, globuleConfig: mutate(sub.globuleConfig) } : sub
		);
		superConfigStore.set(config);
	};

	const updateLevelConfig = (
		mutate: (level: GlobuleConfigOf['levelConfig']) => GlobuleConfigOf['levelConfig']
	) => updateGlobule((globule) => ({ ...globule, levelConfig: mutate(globule.levelConfig) }));

	const updateFirstOffset = (patch: Record<string, number>) =>
		updateLevelConfig((level) => ({
			...level,
			levelOffsets: level.levelOffsets.map((offset, index) =>
				index === 0 ? { ...offset, ...patch } : offset
			)
		}));

	const setSilhouetteCurves = (curves: BezierConfig[]) =>
		updateGlobule((globule) => ({
			...globule,
			silhouetteConfig: { ...globule.silhouetteConfig, curves }
		}));

	/** Turning the loop on snaps the last anchor onto the first; turning it off leaves them where they are. */
	const setLoopEnds = (loopEnds: boolean) =>
		updateGlobule((globule) => ({
			...globule,
			silhouetteConfig: {
				...globule.silhouetteConfig,
				loopEnds,
				curves: loopEnds
					? closeLoop(globule.silhouetteConfig.curves)
					: globule.silhouetteConfig.curves
			}
		}));

	const setDepthCurves = (curves: BezierConfig[]) =>
		updateGlobule((globule) => ({
			...globule,
			depthCurveConfig: { ...globule.depthCurveConfig, curves }
		}));

	const setDepthBaseline = (value: number) =>
		updateGlobule((globule) => ({
			...globule,
			depthCurveConfig: { ...globule.depthCurveConfig, depthCurveBaseline: value }
		}));

	const setLevelCount = (value: number) =>
		updateLevelConfig((level) => ({ ...level, levelCount: value }));

	const setSampleMethod = (event: Event) => {
		const value = (event.target as HTMLSelectElement).value;
		if (!isCurveSampleMethodMethod(value)) return;
		updateGlobule((globule) => {
			const next = {
				...globule,
				levelConfig: {
					...globule.levelConfig,
					silhouetteSampleMethod: {
						...globule.levelConfig.silhouetteSampleMethod,
						method: value
					} as CurveSampleMethod
				}
			};
			return value === 'spineCurve' ? withSpineSeeded(next) : next;
		});
	};

	const setDivisions = (value: number) =>
		updateLevelConfig((level) => ({
			...level,
			silhouetteSampleMethod: {
				...level.silhouetteSampleMethod,
				divisions: value
			} as CurveSampleMethod
		}));

	const DEFAULT_NARROW_REGION: NarrowRegionConfig = { width: 0, aspectRatio: 1 };

	/** The narrow-region limit, when preserveAspectRatio is on and it is set (width > 0). */
	let narrowRegion = $derived.by(() => {
		const sampleMethod = levelConfig?.silhouetteSampleMethod;
		if (sampleMethod?.method !== 'preserveAspectRatio') return undefined;
		return sampleMethod.narrowRegion;
	});
	let narrowWidth = $derived(narrowRegion && narrowRegion.width > 0 ? narrowRegion.width : 0);

	const setNarrowRegion = (patch: Partial<NarrowRegionConfig>) =>
		updateLevelConfig((level) => {
			const sampleMethod = level.silhouetteSampleMethod;
			if (sampleMethod.method !== 'preserveAspectRatio') return level;
			return {
				...level,
				silhouetteSampleMethod: {
					...sampleMethod,
					narrowRegion: { ...DEFAULT_NARROW_REGION, ...sampleMethod.narrowRegion, ...patch }
				}
			};
		});

	const setOffset = (axis: 'x' | 'y' | 'z', value: number) => updateFirstOffset({ [axis]: value });

	// Stored in radians, edited in degrees. The legacy panel wrote only rotZ and
	// silently dropped rotX and rotY.
	const setRotation = (axis: 'rotX' | 'rotY' | 'rotZ', degrees: number) =>
		updateFirstOffset({ [axis]: degrees * RADIANS_PER_DEGREE });

	const toDegrees = (radians: number | undefined) =>
		Math.round(((radians ?? 0) / RADIANS_PER_DEGREE) * 1000) / 1000;

	const editorConfig = {
		gutter: 300,
		padding: 100,
		contentBounds: { top: -100, left: -100, width: 200, height: 200 },
		size: { width: 300, height: 300 }
	};

	const allTabs: { id: SilhouetteTab; label: string }[] = [
		{ id: 'silhouette', label: 'Silhouette' },
		{ id: 'depth', label: 'Depth' },
		{ id: 'spine', label: 'Spine' }
	];

	let spineActive = $derived(levelConfig?.silhouetteSampleMethod.method === 'spineCurve');
	// Always offered: editing the spine switches sampling to Follow Spine (`withSpineEdit`).
	const tabs = allTabs;

	/** The stored spine, or the straight one it would be seeded with: shown, not written, until edited. */
	let spineConfig = $derived(
		globuleConfig?.spineCurveConfig ??
			(silhouetteConfig?.curves?.length ? straightSpineFor(silhouetteConfig) : undefined)
	);
	let minInsideGap = $derived.by(() => {
		const method = levelConfig?.silhouetteSampleMethod;
		return method?.method === 'spineCurve'
			? (method.minInsideGap ?? DEFAULT_MIN_INSIDE_GAP)
			: DEFAULT_MIN_INSIDE_GAP;
	});

	/**
	 * What the placement needs, built once per stored config (not per pointer move).
	 * `buildPrototypeAt` throws on an invalid shape config; then nothing is drawn.
	 */
	let spineInput = $derived.by(() => {
		if (!globuleConfig || !levelConfig || !silhouetteConfig || !spineConfig) return undefined;
		try {
			// The generator's own builder, so overlay and model agree.
			return spinePlacementInput(
				{ ...globuleConfig, spineCurveConfig: spineConfig },
				buildPrototypeAt(globuleConfig)
			);
		} catch {
			return undefined;
		}
	});

	let spineCurveGuard = $derived.by(() => {
		if (!spineInput) return undefined;
		const { spine, ...input } = spineInput;
		return spineGuard({ ...input, angle: spine.angle });
	});

	// Every spine edit also switches sampling to Follow Spine (`withSpineEdit`).
	const setSpineCurves = (curves: BezierConfig[]) =>
		updateGlobule((globule) => withSpineEdit(globule, (spine) => ({ ...spine, curves })));

	const setSpineAngle = (degrees: number) =>
		updateGlobule((globule) =>
			withSpineEdit(globule, (spine) => ({ ...spine, angle: degrees * RADIANS_PER_DEGREE }))
		);

	const straightenSpine = () =>
		updateGlobule((globule) =>
			withSpineEdit(globule, () => straightSpineFor(globule.silhouetteConfig))
		);

	/** Stored as a fraction, edited as a percentage. A spine setting, so it also follows the spine. */
	const setMinInsideGap = (percent: number) =>
		updateLevelConfig((level) => ({
			...level,
			silhouetteSampleMethod: {
				...followSpineMethod(level.silhouetteSampleMethod),
				minInsideGap: Math.min(1, Math.max(0.1, percent / 100))
			} as CurveSampleMethod
		}));

	const RED = '#c00';
	const VIOLATION_STEPS = 24;

	/** Model-space points to display space, through the editor's own mapping. */
	const toDisplayPoints = (
		points: { x: number; y: number }[],
		toDisplay: PathEditorOverlayContext['toDisplay']
	) =>
		toDisplay(
			points.map((p) => ({
				type: 'BezierConfig' as const,
				points: [p, p, p, p].map((q) => ({
					type: 'PointConfig2' as const,
					x: q.x,
					y: q.y
				})) as BezierConfig['points']
			}))
		).map((curve) => ({ x: curve.points[0].x, y: curve.points[0].y }));

	/** Level segments and too-tight stretches for the live spine, in display space. */
	const spineDrawing = ({ modelCurveDef, toDisplay }: PathEditorOverlayContext) => {
		if (!spineInput || !spineConfig) return { lines: [], violations: [] };
		const spine = { ...spineInput.spine, curves: modelCurveDef };
		const placement = computeSpinePlacement({ ...spineInput, spine });
		const ends = toDisplayPoints(
			spineLevelLines(placement, spineInput.reachAt).flatMap(({ a, b }) => [a, b]),
			toDisplay
		);
		const lines = Array.from({ length: ends.length / 2 }, (_, i) => ({
			a: ends[2 * i],
			b: ends[2 * i + 1]
		}));
		const curve = buildSpineCurve(spine);
		const violations = placement.violations.map(([from, to]) => {
			const samples = Array.from({ length: VIOLATION_STEPS + 1 }, (_, k) => {
				const point = curve.getPointAt(
					Math.min(1, (from + ((to - from) * k) / VIOLATION_STEPS) / placement.length)
				);
				return { x: point.x, y: point.y };
			});
			return toDisplayPoints(samples, toDisplay)
				.map((p) => `${p.x},${p.y}`)
				.join(' ');
		});
		return { lines, violations };
	};

	/**
	 * Under Follow Spine, the silhouette fractions the generator samples rings at: the
	 * stored spine's placement t values. Derived, so it isn't recomputed per redraw.
	 */
	let spineSampleTs = $derived.by(() => {
		if (!spineActive || !spineInput) return undefined;
		try {
			return computeSpinePlacement(spineInput).levels.map((level) => level.t);
		} catch {
			return undefined;
		}
	});

	/** Sampled level positions along the curve, in the editor's display space. */
	const sampledPoints = (canv: PathEditorOverlayContext['canv']) => {
		if (!silhouetteConfig || !levelConfig) return [];
		const flipAxis = canv.viewBoxData.top + canv.viewBoxData.height / 2;
		try {
			// Vector2s from three; mapped to plain objects here so none reaches a rune.
			if (spineActive) {
				if (!spineSampleTs) return [];
				const silhouette = generateSilhouette(silhouetteConfig);
				return spineSampleTs.map((t) => {
					const point = silhouette.getPointAt(t);
					return { x: point.x, y: 2 * flipAxis - point.y };
				});
			}
			return getCurvePoints(silhouetteConfig, levelConfig.silhouetteSampleMethod).points.map(
				(point) => ({ x: point.x, y: 2 * flipAxis - point.y })
			);
		} catch {
			return [];
		}
	};

	/** Cross-section positions in silhouette space; recomputed on config change, not on redraw. */
	let markers = $derived.by(() => {
		if (!globuleConfig) return [];
		try {
			return gcsMarkers(globuleConfig, validateGlobuleShapeConfigs(globuleConfig));
		} catch {
			return [];
		}
	});

	/** Markers in the editor's display space (the y-flip needs the canvas). */
	const markerPoints = (canv: PathEditorOverlayContext['canv']) => {
		const flipAxis = canv.viewBoxData.top + canv.viewBoxData.height / 2;
		return markers.map((marker) => ({
			...marker,
			point: { x: marker.point.x, y: 2 * flipAxis - marker.point.y }
		}));
	};
</script>

<!-- The x = 0 axis, drawn across whatever part of the canvas is in view. -->
{#snippet axisLine(view: PathEditorOverlayContext['view'])}
	<line x1="0" y1={view.top} x2="0" y2={view.top + view.height} stroke="black" stroke-width="0.5" />
{/snippet}

<Editor>
	<section>
		<header>Silhouette</header>
		<div class="tabs">
			{#each tabs as tab (tab.id)}
				<button class:active={$silhouetteTab === tab.id} onclick={() => silhouetteTab.set(tab.id)}>
					{tab.label}
				</button>
			{/each}
		</div>

		<Container direction="row">
			<Container direction="column">
				{#if $silhouetteTab === 'silhouette' && silhouetteConfig}
					{#snippet silhouetteOverlay({ curveDef, canv, view }: PathEditorOverlayContext)}
						<path d={fillPathToAxis(curveDef)} fill="rgba(255,0,0,0.35)" stroke="none" />
						<path
							d={fillPathToAxis(mirrorCurvesAcrossY(curveDef))}
							fill="rgba(255,0,0,0.35)"
							stroke="none"
						/>
						{#each sampledPoints(canv) as point, pointIdx (pointIdx)}
							<circle cx={point.x} cy={point.y} r={2 * view.pxScale} fill="rgba(0,0,0,0.5)" />
						{/each}
						{#each markerPoints(canv) as marker (marker.label)}
							{@const color = marker.invalid ? '#c00' : '#06c'}
							<circle
								cx={marker.point.x}
								cy={marker.point.y}
								r={(marker.isPrimary ? 6 : 4.5) * view.pxScale}
								fill={marker.isPrimary ? color : 'rgba(255,255,255,0.7)'}
								stroke={color}
								stroke-width={marker.isPrimary ? 2 : 1.5}
							/>
							<text
								x={marker.point.x + 8 * view.pxScale}
								y={marker.point.y - 8 * view.pxScale}
								font-size={12 * view.pxScale}
								font-weight={marker.isPrimary ? 'bold' : 'normal'}
								fill={color}>{marker.label}</text
							>
						{/each}
					{/snippet}
					<PathEditor
						flipY
						curveDef={silhouetteConfig.curves}
						onChangeCurveDef={setSilhouetteCurves}
						config={editorConfig}
						limits={[neighborPointMatch]}
						coupling="full"
						enablePointTypeToggle
						showCurveTools
						showPointInputsToggle
						editorId="silhouette"
						overlay={silhouetteOverlay}
						closed={silhouetteConfig.loopEnds ?? false}
					>
						{#snippet children({ view }: PathEditorOverlayContext)}
							{@render axisLine(view)}
							<!-- Silhouette x below this is a narrow span: see NarrowRegionConfig -->
							{#if narrowWidth}
								{#each [narrowWidth, -narrowWidth] as x (x)}
									<line
										x1={x}
										y1={view.top}
										x2={x}
										y2={view.top + view.height}
										stroke="rgba(0,120,0,0.6)"
										stroke-width="1"
										stroke-dasharray="3 3"
									/>
								{/each}
							{/if}
						{/snippet}
					</PathEditor>
				{:else if $silhouetteTab === 'depth' && depthCurveConfig}
					<PathEditor
						flipY
						curveDef={depthCurveConfig.curves}
						onChangeCurveDef={setDepthCurves}
						config={editorConfig}
						limits={[neighborPointMatch]}
						coupling="full"
						enablePointTypeToggle
						showCurveTools
						showPointInputsToggle
						editorId="depth"
					>
						{#snippet children({ view }: PathEditorOverlayContext)}
							{@render axisLine(view)}
							<!-- x = baseline means depth 1: the level's own cross-section, unmodified -->
							<line
								x1={depthCurveConfig.depthCurveBaseline}
								y1={view.top}
								x2={depthCurveConfig.depthCurveBaseline}
								y2={view.top + view.height}
								stroke="rgba(0,0,200,0.5)"
								stroke-width="1"
								stroke-dasharray="3 3"
							/>
						{/snippet}
					</PathEditor>
				{:else if $silhouetteTab === 'spine' && spineConfig}
					{#snippet spineOverlay(context: PathEditorOverlayContext)}
						{@const drawing = spineDrawing(context)}
						{#each drawing.lines as line, lineIdx (lineIdx)}
							<line
								x1={line.a.x}
								y1={line.a.y}
								x2={line.b.x}
								y2={line.b.y}
								stroke="rgba(0,0,0,0.5)"
								stroke-width={1}
							/>
						{/each}
						{#each drawing.violations as polyline, violationIdx (violationIdx)}
							<polyline points={polyline} fill="none" stroke={RED} stroke-width={4} />
						{/each}
					{/snippet}
					<PathEditor
						flipY
						curveDef={spineConfig.curves}
						onChangeCurveDef={setSpineCurves}
						config={editorConfig}
						coupling="full"
						enablePointTypeToggle
						showCurveTools
						showPointInputsToggle
						editorId="spine"
						overlay={spineOverlay}
						guard={spineCurveGuard}
						appendCurve={appendTangentCurve}
					>
						{#snippet children({ view }: PathEditorOverlayContext)}
							{@render axisLine(view)}
						{/snippet}
					</PathEditor>
				{/if}
			</Container>

			<Container direction="column">
				{#if $silhouetteTab === 'spine' && spineConfig}
					<LabeledControl label="Min inside gap %">
						<NumberInput
							value={Math.round(minInsideGap * 100)}
							onChange={setMinInsideGap}
							min={10}
							max={100}
							hasButtons
						/>
					</LabeledControl>
					<LabeledControl label="Spine angle">
						<NumberInput
							value={toDegrees(spineConfig.angle)}
							onChange={setSpineAngle}
							min={-360}
							max={360}
							hasButtons
						/>
					</LabeledControl>
					<button onclick={straightenSpine}>Straighten</button>
				{/if}
				{#if $silhouetteTab === 'silhouette' && silhouetteConfig}
					<LabeledControl label="Loop ends">
						<input
							type="checkbox"
							checked={silhouetteConfig.loopEnds ?? false}
							onchange={(event) => setLoopEnds((event.currentTarget as HTMLInputElement).checked)}
						/>
					</LabeledControl>
				{/if}
				{#if $silhouetteTab === 'depth' && depthCurveConfig}
					<LabeledControl label="Baseline">
						<NumberInput
							value={depthCurveConfig.depthCurveBaseline}
							onChange={setDepthBaseline}
							hasButtons
						/>
					</LabeledControl>
				{/if}
				{#if levelConfig}
					<LabeledControl label="Levels">
						{#if levelConfig.levelCount !== undefined}
							<NumberInput value={levelConfig.levelCount} onChange={setLevelCount} hasButtons />
						{/if}
					</LabeledControl>
					<LabeledControl label="Sampling">
						<select value={levelConfig.silhouetteSampleMethod.method} onchange={setSampleMethod}>
							<option value="divideCurvePath">By Whole Curve</option>
							<option value="divideCurve">By Sub-curve</option>
							<option value="preserveAspectRatio">Preserve Aspect Ratio</option>
							<option value="spineCurve">Follow Spine</option>
						</select>
					</LabeledControl>
					<LabeledControl label="Divisions">
						<NumberInput
							value={levelConfig.silhouetteSampleMethod.divisions}
							onChange={setDivisions}
							min={1}
							hasButtons
						/>
					</LabeledControl>
					{#if levelConfig.silhouetteSampleMethod.method === 'preserveAspectRatio'}
						<!-- Width 0 turns the limit off. -->
						<LabeledControl label="Narrow below">
							<NumberInput
								value={narrowRegion?.width ?? DEFAULT_NARROW_REGION.width}
								onChange={(width) => setNarrowRegion({ width })}
								min={0}
								max={1000}
								hasButtons
							/>
						</LabeledControl>
						<LabeledControl label="Narrow aspect">
							<NumberInput
								value={narrowRegion?.aspectRatio ?? DEFAULT_NARROW_REGION.aspectRatio}
								onChange={(aspectRatio) => setNarrowRegion({ aspectRatio })}
								step={0.1}
								min={0.1}
								max={10}
								hasButtons
							/>
						</LabeledControl>
					{/if}

					{#if levelConfig.levelOffsets[0]}
						<header class="group">Level offset</header>
						{#each ['x', 'y', 'z'] as const as axis (axis)}
							<LabeledControl label={axis.toUpperCase()}>
								<NumberInput
									value={levelConfig.levelOffsets[0][axis]}
									onChange={(value) => setOffset(axis, value)}
									hasButtons
								/>
							</LabeledControl>
						{/each}
						{#each [['rotX', 'Rotate X'], ['rotY', 'Rotate Y'], ['rotZ', 'Rotate Z']] as const as [axis, label] (axis)}
							<LabeledControl {label}>
								<NumberInput
									value={toDegrees(levelConfig.levelOffsets[0][axis])}
									onChange={(value) => setRotation(axis, value)}
									min={-360}
									max={360}
									hasButtons
								/>
							</LabeledControl>
						{/each}
					{/if}
				{/if}
			</Container>
		</Container>
	</section>
</Editor>

<style>
	.tabs {
		display: flex;
		flex-direction: row;
		gap: 4px;
		padding: 4px;
	}
	.tabs button.active {
		font-weight: bold;
		text-decoration: underline;
	}
	header.group {
		background-color: rgba(0, 0, 0, 0.06);
		padding: 2px 4px;
		font-size: 0.85em;
		margin-top: 6px;
	}
</style>
