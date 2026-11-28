import { normalizeSuperGlobuleConfig } from '#lib/saved-config.js';
import { applyBlocks, backfillBlocked, gcsBlockedPipelines } from '#lib/gcs/gcs-gates.js';
import { validateGlobuleShapeConfigs } from '#lib/generate-shape.js';
import { AUTO_PERSIST_KEY, bootstrapShouldUsePersisted } from '#lib/persistable.js';
import { configStore } from '#lib/stores/config-store.svelte.js';
import { generateDefaultSuperGlobuleConfig } from '#lib/shades-config.js';
import type {
	Id,
	ProjectionPanelPattern,
	SuperGlobule,
	SuperGlobuleConfig,
	ProjectionCutPattern,
	SuperGlobuleMesh,
	AxisExtremes,
	PipelineGates,
	PatternSource,
	TubeSplitRejection
} from '#lib/types.js';
import { collectRenderedPoints } from '#lib/collect-rendered-points.js';
import { computeTubeOpenings, type TubeOpening } from '#lib/tube-openings.js';
import type { GlobuleAddress_Facet } from '#lib/projection-geometry/types.js';
import { derived, writable, get } from 'svelte/store';
import { loadPersistedOrDefault } from './stores';
import { generateSuperGlobule } from '#lib/generate-superglobule.js';
import {
	EMPTY_PATTERN_RESULT,
	runPatternGeneration,
	type PatternGenerationResult
} from '#lib/cut-pattern/run-pattern-generation.js';
import {
	patternConfigStore,
	patternGenerationConfig,
	type PatternGenerationConfig
} from './globulePatternStores';

import { computationMode, pausePatternUpdates, isManualMode, hasPendingChanges } from './uiStores';

import {
	generateSuperGlobuleAsync,
	generatePatternAsync,
	geometryRequestIds,
	isPatternWorking,
	isWorking as workerIsWorking,
	StalePatternError,
	workerError
} from './workerStore';
import { browser } from '$app/env';
import { toastStore } from './toastStore';
import { createDroppedSplitsNotifier } from '#lib/cut-pattern/dropped-splits-notice.js';
import {
	DEFAULT_SEAM_DEVIATION_THRESHOLD,
	collectSeamDeviations,
	createSeamDeviationNotifier
} from '#lib/cut-pattern/seam-deviation-notice.js';
import { collectBandNotices, createBandNoticeNotifier } from '#lib/cut-pattern/band-notice.js';
import { viewControlStore, type ViewControls } from './viewControlStore';
import { geometryKey, patternSuperConfigKey } from './config-dependencies';
import { deepClone } from '#lib/deep-clone.js';
import { Box3, Vector3 } from 'three';

// True while either the 3D geometry or the 2D patterns are being generated in the worker.
export const isGenerating = derived(
	[workerIsWorking, isPatternWorking],
	([$geometry, $pattern]) => $geometry || $pattern
);

/**
 * Map the viewControl `any` flags to pipeline gates. A pipeline is only generated
 * when its output is wanted, so a hidden pipeline (e.g. projection on an open
 * surface) can't run — and can't crash the others.
 */
function pipelineGatesFromViewControls(vc: ViewControls): PipelineGates {
	return {
		globuleTube: vc.showGlobuleTubeGeometry.any,
		projection: vc.showProjectionGeometry.any,
		voronoi: vc.showVoronoiGeometry.any
	};
}

/**
 * The pipeline gates alone, deduped. Pattern generation depends on these but not
 * on the render-only sub-flags, so toggling e.g. `facets` must not re-run it.
 */
let lastPatternGateKey = '';
const patternGates = derived<typeof viewControlStore, PipelineGates>(
	viewControlStore,
	($viewControlStore, set) => {
		const gates = pipelineGatesFromViewControls($viewControlStore);
		const key = `${gates.globuleTube}|${gates.projection}|${gates.voronoi}`;
		if (key !== lastPatternGateKey) {
			lastPatternGateKey = key;
			set(gates);
		}
	},
	pipelineGatesFromViewControls(get(viewControlStore))
);

/**
 * Manual trigger for regenerating geometry/patterns when in manual mode
 * Checks worker state and respects current computation mode
 */
export function triggerManualRegeneration(): void {
	const config = get(superConfigStore);
	const mode = get(computationMode);
	const manual = get(isManualMode);
	const working = get(workerIsWorking);

	if (!manual) {
		console.warn('triggerManualRegeneration called but not in manual mode');
		return;
	}

	// Don't trigger if worker is already busy
	if (working) {
		console.warn('triggerManualRegeneration: Worker already busy, skipping');
		toastStore.add({
			type: 'warning',
			message: 'Generation already in progress, please wait...',
			duration: 3000
		});
		return;
	}

	// Clear pending changes flag
	hasPendingChanges.set(false);

	// Reset pause flag (for 2d-only mode)
	pausePatternUpdates.set(false);

	// Trigger 3D regeneration (unless in 2d-only mode)
	if (mode !== '2d-only') {
		console.log('MANUAL TRIGGER: Regenerating 3D geometry');
		triggerAsyncGeneration(config);
	} else {
		// In 2d-only mode, unsetting pausePatternUpdates triggers pattern update
		console.log('MANUAL TRIGGER: Regenerating patterns only');
	}
}

/**
 * Extracts minimal mesh data from SuperGlobule for lightweight 3D rendering
 * Used in 2d-only mode to preserve 3D visualization while freeing memory
 */
function extractMeshData(
	superGlobule: SuperGlobule,
	patternSource: PatternSource = 'projection'
): SuperGlobuleMesh {
	// Extract projection addresses for selection mapping
	const projectionAddresses: GlobuleAddress_Facet[] = [];
	superGlobule.projections.forEach((proj, globuleIdx) => {
		proj.tubes.forEach((tube, tubeIdx) => {
			tube.bands.forEach((band, bandIdx) => {
				band.facets.forEach((facet, facetIdx) => {
					projectionAddresses.push({
						globule: globuleIdx,
						tube: tubeIdx,
						band: bandIdx,
						facet: facetIdx
					});
				});
			});
		});
	});

	// Compute bounds from the geometry actually rendered for the active pattern
	// source (projection/voronoi/globule-tube facet triangles). Track the actual
	// extreme point on each axis so the measured extents can be visualised.
	const points: Vector3[] = collectRenderedPoints(superGlobule, patternSource);

	const bounds = new Box3();
	let extremes: AxisExtremes | null = null;
	points.forEach((point) => {
		bounds.expandByPoint(point);
		if (!extremes) {
			extremes = { x: [point, point], y: [point, point], z: [point, point] };
			return;
		}
		if (point.x < extremes.x[0].x) extremes.x[0] = point;
		if (point.x > extremes.x[1].x) extremes.x[1] = point;
		if (point.y < extremes.y[0].y) extremes.y[0] = point;
		if (point.y > extremes.y[1].y) extremes.y[1] = point;
		if (point.z < extremes.z[0].z) extremes.z[0] = point;
		if (point.z > extremes.z[1].z) extremes.z[1] = point;
	});

	return {
		type: 'SuperGlobuleMesh',
		superGlobuleConfigId: superGlobule.superGlobuleConfigId,
		projectionAddresses,
		bounds,
		extremes,
		// Taken from the globule tubes whatever the pattern source: a projection or
		// voronoi model draped on a globule surface keeps that surface's openings.
		openings: computeTubeOpenings(superGlobule.globuleTubes)
	};
}

// SUPER CONFIGS
export const superConfigStore = configStore<SuperGlobuleConfig>(
	((): SuperGlobuleConfig => {
		const config = normalizeSuperGlobuleConfig(
			loadPersistedOrDefault(
				bootstrapShouldUsePersisted(),
				generateDefaultSuperGlobuleConfig
			) as SuperGlobuleConfig
		);
		console.log('SUPER GLOBULE CONFIG STORE', { config });
		return config;
	})(),
	'SuperGlobuleConfig',
	AUTO_PERSIST_KEY,
	bootstrapShouldUsePersisted()
);

// Internal writable store for the SuperGlobule result
const superGlobuleInternal = writable<SuperGlobule | null>(null);

// Track whether we've done the initial generation
let isInitialized = false;

// Track last valid result for error recovery
let lastValidResult: SuperGlobule | null = null;

// Last cross-section validation message surfaced as a toast; an unchanged message is
// not re-raised on every regeneration (e.g. while dragging an unrelated slider).
let lastGcsToastMessage: string | null = null;

/**
 * Triggers async generation of the SuperGlobule
 * Debounces rapid changes to avoid unnecessary work
 */
let debounceTimeout: ReturnType<typeof setTimeout> | null = null;

function triggerAsyncGeneration(config: SuperGlobuleConfig): void {
	// Check if we're in 2d-only mode - if so, skip generation
	const currentMode = get(computationMode);

	if (currentMode === '2d-only') {
		console.log('SUPER GLOBULE STORE - Skipping generation in 2d-only mode');
		return;
	}

	// Clear any pending debounced generation
	if (debounceTimeout) {
		clearTimeout(debounceTimeout);
	}

	// Debounce rapid config changes (e.g., while dragging sliders)
	debounceTimeout = setTimeout(async () => {
		// Generate from a snapshot: the live config is a proxy that later edits
		// change in place, and this request's result handling reads it again.
		config = deepClone(config);
		// Clear previous error when attempting new generation
		workerError.set(null);

		console.log('SUPER GLOBULE STORE - Starting async generation');

		try {
			const userGates = pipelineGatesFromViewControls(get(viewControlStore));
			const { blocked, message } = gcsBlockedPipelines(config, (g) => {
				try {
					return validateGlobuleShapeConfigs(g);
				} catch (error) {
					// A throwing validator must block the pipelines, not kill generation.
					return {
						isValid: false,
						errors: [
							{ index: null, message: error instanceof Error ? error.message : String(error) }
						],
						levels: [],
						bandCount: 0
					};
				}
			});
			const raw = await generateSuperGlobuleAsync(config, applyBlocks(userGates, blocked));
			// Blocked pipelines keep their previous output instead of going empty.
			const result = backfillBlocked(raw, lastValidResult, blocked, userGates);
			lastValidResult = result; // Store successful result
			superGlobuleInternal.set(result);
			// Set after the worker result: the worker clears workerError on every result.
			if (message === null) {
				lastGcsToastMessage = null;
			} else if (message !== lastGcsToastMessage) {
				lastGcsToastMessage = message;
				workerError.set(message);
			}
			console.log('SUPER GLOBULE STORE - Async generation complete');
		} catch (error) {
			console.error('SUPER GLOBULE STORE - Async generation failed:', error);
			// Keep last valid result displayed
			if (lastValidResult) {
				console.log('SUPER GLOBULE STORE - Using last valid result');
				// Don't update superGlobuleInternal - keep showing last valid state
			} else {
				console.warn('SUPER GLOBULE STORE - No valid result available');
				// No previous valid result - error will be shown via toast
			}
		}
	}, 50); // 50ms debounce
}

// Generation is driven by one structural key (config-dependencies.ts): what the
// gated-on pipelines read, plus the gates. Config stores report every change,
// however it was made; only a change to that key regenerates. This replaces
// separate config and gate subscriptions, and drops no-op regenerations such as
// a rename-free re-set, an edit to a gated-off pipeline, or a render-only view
// flag.
let lastGeometryKey: string | null = null;

const currentGeometryKey = (): string =>
	geometryKey(get(superConfigStore), pipelineGatesFromViewControls(get(viewControlStore)));

if (browser) {
	const onGenerationInputs = () => {
		const key = currentGeometryKey();
		if (key === lastGeometryKey) return;
		lastGeometryKey = key;

		// The first generation used to run synchronously "for fast first render"; on a
		// large model that is a ~45 s freeze on every page load. Every generation now
		// goes through the worker; `superGlobuleStore` serves an empty model until the
		// first result lands and the header shows the working indicator meanwhile.
		if (!isInitialized) {
			isInitialized = true;
			triggerAsyncGeneration(get(superConfigStore));
			return;
		}

		// Geometry inputs changed in 2d-only mode: switch back to continuous; the
		// mode transition handler below regenerates.
		if (get(computationMode) === '2d-only') {
			console.log(
				'MODE TRANSITION: Geometry inputs changed in 2d-only mode, switching to continuous'
			);
			computationMode.set('continuous');
			return;
		}

		// MANUAL MODE: Don't auto-generate, just mark pending
		if (get(isManualMode)) {
			console.log('MANUAL MODE: Geometry inputs changed, marking pending (not auto-generating)');
			hasPendingChanges.set(true);
			return;
		}

		triggerAsyncGeneration(get(superConfigStore));
	};

	superConfigStore.subscribe(onGenerationInputs);
	viewControlStore.subscribe(onGenerationInputs);

	// Subscribe to worker errors and show toast notifications
	workerError.subscribe((error) => {
		if (error) {
			toastStore.add({
				type: 'error',
				message: `Geometry generation issue — ${error}. Adjust your geometry (or turn off that pipeline) and the system will retry automatically.`,
				duration: 10000, // 10 seconds
				dismissible: true
			});
		}
	});

	// Handle computation mode transitions
	let previousMode: string | null = null;
	computationMode.subscribe(($mode) => {
		// Skip initial subscription call
		if (previousMode === null) {
			previousMode = $mode;
			return;
		}

		const manual = get(isManualMode);
		const enteringTwoDOnly = $mode === '2d-only' && previousMode !== '2d-only';
		const leavingTwoDOnly = $mode !== '2d-only' && previousMode === '2d-only';

		if (enteringTwoDOnly) {
			// Entering 2d-only mode: geometry stays frozen, pattern generation continues
			console.log('MODE TRANSITION: Entering 2d-only mode (3D frozen, pattern updates enabled)');
		}

		if (leavingTwoDOnly) {
			// Leaving 2d-only mode: trigger regeneration
			console.log('MODE TRANSITION: Leaving 2d-only mode, triggering regeneration');

			// MANUAL MODE: Don't auto-trigger, just mark pending
			if (manual) {
				console.log('MODE TRANSITION: Manual mode active, marking pending instead');
				hasPendingChanges.set(true);
			} else {
				// Trigger regeneration with current config
				const config = get(superConfigStore);
				triggerAsyncGeneration(config);
			}
		}

		previousMode = $mode;
	});

	// Handle manual mode transitions
	let previousManualMode: boolean | null = null;
	isManualMode.subscribe(($isManual) => {
		// Skip initial subscription
		if (previousManualMode === null) {
			previousManualMode = $isManual;
			return;
		}

		const turningOffManual = !$isManual && previousManualMode;

		if (turningOffManual) {
			// Turning off manual mode: auto-regenerate if there are pending changes
			const pending = get(hasPendingChanges);
			if (pending) {
				console.log('MANUAL MODE: Disabled with pending changes, auto-regenerating');
				const config = get(superConfigStore);
				const mode = get(computationMode);

				hasPendingChanges.set(false);

				if (mode !== '2d-only') {
					triggerAsyncGeneration(config);
				}

				// Pattern will update automatically via derived store
				pausePatternUpdates.set(false);
			}
		}

		previousManualMode = $isManual;
	});
}

const emptySuperGlobule = (superGlobuleConfigId: Id): SuperGlobule => ({
	type: 'SuperGlobule',
	superGlobuleConfigId,
	globuleTubes: [],
	projections: [],
	voronoiResult: undefined
});

// The super config, re-emitted only when a path that pattern generation or the
// placeholder model reads changes (PATTERN_SUPER_CONFIG_DEPENDENCIES: the id).
// Geometry edits reach those consumers through a new worker result instead, so
// an edit no longer re-emits the outgoing geometry, which used to queue a
// throwaway pattern build for it.
let lastSuperConfigIdKey: string | null = null;
const superConfigById = derived<typeof superConfigStore, SuperGlobuleConfig>(
	superConfigStore,
	($config, set) => {
		const key = patternSuperConfigKey($config);
		if (key !== lastSuperConfigIdKey) {
			lastSuperConfigIdKey = key;
			set($config);
		}
	}
);

// Derived store that provides the SuperGlobule (with fallback for SSR)
export const superGlobuleStore = derived(
	// Outside the browser the model is generated synchronously from the whole
	// config, so it must follow every config change.
	[superGlobuleInternal, browser ? superConfigById : superConfigStore],
	([$superGlobuleInternal, $superConfigStore]) => {
		// If we have a result from the worker, use it
		if ($superGlobuleInternal) {
			return $superGlobuleInternal;
		}

		// Before the first worker result lands, serve an empty model rather than
		// blocking the main thread with a synchronous generation. Outside the browser
		// (SSR, tests) keep the synchronous path so consumers see real geometry.
		if (browser) return emptySuperGlobule($superConfigStore.id);
		return generateSuperGlobule(
			$superConfigStore,
			pipelineGatesFromViewControls(get(viewControlStore))
		);
	}
);

// Active pattern source, isolated so the mesh store below and the pattern viewer
// only recompute when the source changes — not on every view-only patternConfig
// change (zoom/pan). Exported for PatternViewer, which otherwise re-collated every
// tube (and so re-rendered every band) on each zoom/pan write.
export const patternSourceStore = derived(
	patternConfigStore,
	($c): PatternSource => $c.patternViewConfig.patternSource ?? 'projection'
);

// Mesh data (bounds + extreme points) of the current model, computed once and
// shared by the bounds and extremes stores below. Measured from the geometry
// actually rendered for the active pattern source so the extents match the
// on-screen model (e.g. voronoi tubes, not the globule surface).
const superGlobuleMeshStore = derived(
	[superGlobuleStore, patternSourceStore],
	([$superGlobuleStore, $patternSource]) =>
		$superGlobuleStore ? extractMeshData($superGlobuleStore, $patternSource) : null
);

// Live 3D bounding box of the current model, for deriving real-world page units.
export const model3dBoundsStore = derived(superGlobuleMeshStore, ($mesh) => $mesh?.bounds ?? null);

// The matched point pairs that define each axis extent of `model3dBoundsStore`,
// for rendering measurement indicators in the 3D scene.
export const model3dExtremesStore = derived(
	superGlobuleMeshStore,
	($mesh): AxisExtremes | null => $mesh?.extremes ?? null
);

// The tube openings, preset measurements alongside the axis extents above.
export const model3dOpeningsStore = derived(
	superGlobuleMeshStore,
	($mesh): TubeOpening[] => $mesh?.openings ?? []
);

// ---------------------------------------------------------------------------
// 2D pattern generation
//
// Runs in the geometry worker against the SuperGlobule it already holds, so a
// pattern parameter change never blocks the main thread. Requests are debounced
// and latest-wins; a request that names geometry the worker has since replaced
// is dropped (the new geometry triggers its own request).
//
// Uses patternGenerationConfig instead of patternConfigStore so view-only
// changes (zoom, pan, display toggles) do not re-trigger generation.
// ---------------------------------------------------------------------------

export const PATTERN_DEBOUNCE_MS = 150;

export const superGlobulePatternStore = writable<PatternGenerationResult>(EMPTY_PATTERN_RESULT);

type PatternInputs = [
	SuperGlobule,
	SuperGlobuleConfig,
	PatternGenerationConfig,
	PipelineGates,
	string,
	boolean,
	boolean,
	boolean
];

const patternInputs = derived(
	[
		superGlobuleStore,
		superConfigById,
		patternGenerationConfig,
		patternGates,
		computationMode,
		pausePatternUpdates,
		isManualMode,
		hasPendingChanges
	],
	(values) => values as PatternInputs
);

let patternRequestSeq = 0;
let patternDebounceTimeout: ReturnType<typeof setTimeout> | null = null;

const requestPattern = async (
	superGlobule: SuperGlobule,
	superConfig: SuperGlobuleConfig,
	genConfig: PatternGenerationConfig,
	gates: PipelineGates
) => {
	const seq = ++patternRequestSeq;
	const input = { superGlobule, superConfig, genConfig, gates };

	// Geometry that did not come from the worker (SSR fallback, tests) is
	// patterned here; it is small by construction.
	if (!browser || geometryRequestIds.get(superGlobule) === undefined) {
		const result = runPatternGeneration(input);
		if (seq === patternRequestSeq) superGlobulePatternStore.set(result);
		return;
	}

	try {
		const result = await generatePatternAsync(superGlobule, superConfig, genConfig, gates);
		if (seq === patternRequestSeq) superGlobulePatternStore.set(result);
	} catch (error) {
		if (error instanceof StalePatternError) return;
		console.error('PATTERN STORE - generation failed:', error);
		workerError.set(error instanceof Error ? error.message : 'Pattern generation failed');
	}
};

if (browser) {
	// Splits that generation dropped are reported in the page (spec amendment
	// "Dropped splits are reported, data is untouched"); the persisted splits
	// list is never pruned.
	const notifyDroppedSplits = createDroppedSplitsNotifier(toastStore);
	superGlobulePatternStore.subscribe(($result) => notifyDroppedSplits($result.rejectedSplits));

	// HexParquet2 scores how far its gained seam flaps are off when laid flat;
	// quads over the pattern's threshold are flagged.
	const notifySeamDeviation = createSeamDeviationNotifier(toastStore);
	superGlobulePatternStore.subscribe(($result) => {
		const { patternTypeConfig } = get(patternConfigStore);
		const threshold =
			(patternTypeConfig as { config?: { seamDeviationThreshold?: number } }).config
				?.seamDeviationThreshold ?? DEFAULT_SEAM_DEVIATION_THRESHOLD;
		const flagged = collectSeamDeviations(
			[
				$result.globuleTubePattern,
				$result.projectionPattern,
				$result.surfaceProjectionPattern,
				$result.voronoiPattern,
				$result.voronoiSurfacePattern
			],
			threshold
		);
		notifySeamDeviation(flagged, threshold);
	});

	// Non-fatal notes adjusters leave on bands (e.g. Antalya's straight seam).
	const notifyBandNotices = createBandNoticeNotifier(toastStore);
	superGlobulePatternStore.subscribe(($result) =>
		notifyBandNotices(
			collectBandNotices([
				$result.globuleTubePattern,
				$result.projectionPattern,
				$result.surfaceProjectionPattern,
				$result.voronoiPattern,
				$result.voronoiSurfacePattern
			])
		)
	);

	patternInputs.subscribe(
		([
			$superGlobule,
			$superConfig,
			$genConfig,
			$gates,
			$computationMode,
			$pausePatternUpdates,
			$isManualMode,
			$hasPendingChanges
		]) => {
			if (patternDebounceTimeout) clearTimeout(patternDebounceTimeout);

			// Paused, or manual mode with pending changes: keep showing the last result.
			if ($pausePatternUpdates) return;
			if ($isManualMode && $hasPendingChanges) return;

			if ($computationMode === '3d-only') {
				superGlobulePatternStore.set(EMPTY_PATTERN_RESULT);
				return;
			}

			patternDebounceTimeout = setTimeout(() => {
				void requestPattern($superGlobule, $superConfig, $genConfig, $gates);
			}, PATTERN_DEBOUNCE_MS);
		}
	);
} else {
	// Server / test environments: synchronous, undebounced.
	patternInputs.subscribe(([$superGlobule, $superConfig, $genConfig, $gates, $computationMode]) => {
		if ($computationMode === '3d-only') {
			superGlobulePatternStore.set(EMPTY_PATTERN_RESULT);
			return;
		}
		superGlobulePatternStore.set(
			runPatternGeneration({
				superGlobule: $superGlobule,
				superConfig: $superConfig,
				genConfig: $genConfig,
				gates: $gates
			})
		);
	});
}

export type SuperGlobulePattern = SuperGlobuleProjectionPattern;

export function isSuperGlobuleProjectionPanelPattern(
	pattern: SuperGlobulePattern | undefined
): pattern is SuperGlobuleProjectionPanelPattern {
	return (
		!!pattern &&
		(pattern as SuperGlobuleProjectionPanelPattern).type === 'SuperGlobuleProjectionPanelPattern'
	);
}

export type SuperGlobuleProjectionPattern =
	SuperGlobuleProjectionPanelPattern | SuperGlobuleProjectionCutPattern;

export type SuperGlobuleProjectionPanelPattern = {
	type: 'SuperGlobuleProjectionPanelPattern';
	superGlobuleConfigId: Id;
	projectionPanelPattern: ProjectionPanelPattern;
};

export type SuperGlobuleProjectionCutPattern = {
	type: 'SuperGlobuleProjectionCutPattern';
	superGlobuleConfigId: Id;
	projectionCutPattern: ProjectionCutPattern;
	// Persisted splits this projection's generation drops, over ALL configured
	// tubes (not only the rendered range). Set only when non-empty, so output
	// without rejections is byte-identical to before.
	rejectedSplits?: TubeSplitRejection[];
};
