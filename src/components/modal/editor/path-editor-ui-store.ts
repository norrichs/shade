/**
 * Per-editor UI state for `PathEditor`.
 *
 * This lives at module scope rather than in component `$state` because `Floater`
 * fully remounts its panel content whenever a floater is closed or switched — a
 * component-local toggle would silently reset every time the user looked away.
 *
 * Keyed by `editorId`, and persisted to localStorage on its own key, so it
 * survives a reload. It is deliberately independent of `persistable.ts` (whose
 * restore is switched off by `OVERRIDE_PERSISTENCE`): this is view state, not
 * config. Add new per-editor UI fields to `PathEditorUiState` and teach
 * `parsePersistedUiState` to validate them; they persist with the rest.
 */
import { writable } from 'svelte/store';
import { MAX_ZOOM, MIN_SIZE, MIN_ZOOM, type PathEditorViewState } from './path-editor-view';
import { parseTemplates, type PathEditorTemplateState } from './template-state';

export type PointInputMode = 'inline' | 'outrigger';

export type PathEditorUiState = {
	showPointInputs: boolean;
	pointInputMode: PointInputMode;
	/** Zoom, pan and size. Absent means the default size, framed by Fit. */
	view?: PathEditorViewState;
	/** Shape templates under the curve, by template key (see `template-state.ts`). */
	templates?: Record<string, PathEditorTemplateState>;
};

export const PATH_EDITOR_UI_STORAGE_KEY = 'shades:path-editor-ui:v1';
const WRITE_DEBOUNCE_MS = 250;

export const defaultPathEditorUiState = (): PathEditorUiState => ({
	showPointInputs: false,
	pointInputMode: 'inline'
});

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
	typeof value === 'number' && Number.isFinite(value);

const parseView = (raw: unknown): PathEditorViewState | undefined => {
	if (!isObject(raw) || !isObject(raw.size) || !isObject(raw.center)) return undefined;
	const { width, height } = raw.size;
	const { x, y } = raw.center;
	const { zoom } = raw;
	if (![width, height, x, y, zoom].every(isFiniteNumber)) return undefined;
	if ((width as number) < MIN_SIZE || (height as number) < MIN_SIZE) return undefined;
	if ((zoom as number) <= 0) return undefined;
	return {
		size: { width: width as number, height: height as number },
		zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom as number)),
		center: { x: x as number, y: y as number }
	};
};

/** Reads what `persist` wrote. Never throws; anything invalid falls back to defaults. */
export const parsePersistedUiState = (raw: string | null): Record<string, PathEditorUiState> => {
	if (!raw) return {};
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch {
		return {};
	}
	if (!isObject(data)) return {};
	const result: Record<string, PathEditorUiState> = {};
	for (const [editorId, entry] of Object.entries(data)) {
		if (!isObject(entry)) continue;
		const state: PathEditorUiState = {
			showPointInputs: entry.showPointInputs === true,
			pointInputMode: entry.pointInputMode === 'outrigger' ? 'outrigger' : 'inline'
		};
		const view = parseView(entry.view);
		if (view) state.view = view;
		const templates = parseTemplates(entry.templates);
		if (templates) state.templates = templates;
		result[editorId] = state;
	}
	return result;
};

const hasStorage = () => typeof localStorage !== 'undefined';

const readStored = (): Record<string, PathEditorUiState> => {
	if (!hasStorage()) return {};
	try {
		return parsePersistedUiState(localStorage.getItem(PATH_EDITOR_UI_STORAGE_KEY));
	} catch {
		return {};
	}
};

export const pathEditorUiStore = writable<Record<string, PathEditorUiState>>(readStored());

let writeTimer: ReturnType<typeof setTimeout> | null = null;
if (hasStorage()) {
	let latest: Record<string, PathEditorUiState> = {};
	let first = true;
	pathEditorUiStore.subscribe((value) => {
		latest = value;
		// The initial value came from storage; don't write it straight back.
		if (first) {
			first = false;
			return;
		}
		if (writeTimer) clearTimeout(writeTimer);
		writeTimer = setTimeout(() => {
			writeTimer = null;
			try {
				localStorage.setItem(PATH_EDITOR_UI_STORAGE_KEY, JSON.stringify(latest));
			} catch {
				// Quota or privacy mode: view state is a convenience, never an error.
			}
		}, WRITE_DEBOUNCE_MS);
	});
}

export const setPathEditorUiState = (editorId: string, patch: Partial<PathEditorUiState>) => {
	pathEditorUiStore.update((state) => ({
		...state,
		[editorId]: { ...defaultPathEditorUiState(), ...state[editorId], ...patch }
	}));
};

/** Back to the default size and Fit. */
export const resetPathEditorView = (editorId: string) => {
	pathEditorUiStore.update((state) => {
		const current = state[editorId];
		if (!current?.view) return state;
		return { ...state, [editorId]: { ...current, view: undefined } };
	});
};

/**
 * Add, patch or (with `null`) remove one template. A patch for a template
 * that doesn't exist is ignored; add it whole first.
 */
export const setTemplateState = (
	editorId: string,
	templateKey: string,
	patch: Partial<PathEditorTemplateState> | PathEditorTemplateState | null
) => {
	pathEditorUiStore.update((state) => {
		const entry = { ...defaultPathEditorUiState(), ...state[editorId] };
		const templates = { ...entry.templates };
		if (patch === null) {
			if (!(templateKey in templates)) return state;
			delete templates[templateKey];
		} else if (templates[templateKey]) {
			templates[templateKey] = { ...templates[templateKey], ...patch };
		} else if ('assetId' in patch && 'transform' in patch && 'kind' in patch) {
			templates[templateKey] = patch as PathEditorTemplateState;
		} else {
			return state;
		}
		const next = { ...entry };
		if (Object.keys(templates).length) next.templates = templates;
		else delete next.templates;
		return { ...state, [editorId]: next };
	});
};
