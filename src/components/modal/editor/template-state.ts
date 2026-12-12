/**
 * Shape-template state for `PathEditor`.
 *
 * Per-template placement and display settings live in the editor's persisted
 * UI state (`path-editor-ui-store.ts`, field `templates`, keyed by template
 * key: the editor id, or a per-shape key for GCS). The template bytes live in
 * IndexedDB (`#lib/shape-templates/template-asset-store`).
 *
 * The Revert-automatch stash is in memory only: it holds the curve from
 * before the last automatch and is cleared by the next manual edit.
 */
import { writable } from 'svelte/store';
import { deepClone } from '#lib/deep-clone.js';
import type { BezierConfig } from '#lib/types.js';
import type { TemplateKind } from '#lib/shape-templates/template-asset-store.js';
import type { TemplateTransform } from '#lib/shape-templates/template-transform.js';

export type PathEditorTemplateState = {
	assetId: string;
	kind: TemplateKind;
	/** The SVG subpath automatch fits to; others are faint reference. */
	selectedPathId?: string;
	transform: TemplateTransform;
	/** 0..1 */
	opacity: number;
	visible: boolean;
	/** Locked templates ignore the pointer entirely. */
	locked: boolean;
};

/** A freshly loaded template: unlocked so it can be placed straight away. */
export const newTemplateState = (
	assetId: string,
	kind: TemplateKind,
	transform: TemplateTransform
): PathEditorTemplateState => ({
	assetId,
	kind,
	transform,
	opacity: 0.5,
	visible: true,
	locked: false
});

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
	typeof value === 'number' && Number.isFinite(value);

const parseTransform = (raw: unknown): TemplateTransform | undefined => {
	if (!isObject(raw)) return undefined;
	const { x, y, scaleX, scaleY, rotation } = raw;
	if (![x, y, scaleX, scaleY, rotation].every(isFiniteNumber)) return undefined;
	return {
		x: x as number,
		y: y as number,
		scaleX: scaleX as number,
		scaleY: scaleY as number,
		rotation: rotation as number
	};
};

const parseTemplate = (raw: unknown): PathEditorTemplateState | undefined => {
	if (!isObject(raw)) return undefined;
	const { assetId, kind, selectedPathId, opacity, visible, locked } = raw;
	const transform = parseTransform(raw.transform);
	if (typeof assetId !== 'string' || !assetId) return undefined;
	if (kind !== 'svg' && kind !== 'raster') return undefined;
	if (!transform) return undefined;
	if (!isFiniteNumber(opacity) || opacity < 0 || opacity > 1) return undefined;
	const state: PathEditorTemplateState = {
		assetId,
		kind,
		transform,
		opacity,
		visible: visible !== false,
		locked: locked === true
	};
	if (typeof selectedPathId === 'string') state.selectedPathId = selectedPathId;
	return state;
};

/** Validates persisted templates; invalid ones are dropped, none valid → undefined. */
export const parseTemplates = (
	raw: unknown
): Record<string, PathEditorTemplateState> | undefined => {
	if (!isObject(raw)) return undefined;
	const result: Record<string, PathEditorTemplateState> = {};
	for (const [key, value] of Object.entries(raw)) {
		const template = parseTemplate(value);
		if (template) result[key] = template;
	}
	return Object.keys(result).length ? result : undefined;
};

// ---- Revert automatch

const stash = new Map<string, BezierConfig[]>();

/** Which template keys can currently revert an automatch. */
export const revertAvailable = writable<Record<string, true>>({});

const setAvailable = (key: string, available: boolean) =>
	revertAvailable.update((state) => {
		if (!!state[key] === available) return state;
		const next = { ...state };
		if (available) next[key] = true;
		else delete next[key];
		return next;
	});

export const stashForRevert = (key: string, curves: BezierConfig[]) => {
	stash.set(key, deepClone(curves));
	setAvailable(key, true);
};

/** The stashed curve (a copy), removing it. */
export const takeRevert = (key: string): BezierConfig[] | undefined => {
	const curves = stash.get(key);
	stash.delete(key);
	setAvailable(key, false);
	return curves ? deepClone(curves) : undefined;
};

export const clearRevert = (key: string) => {
	if (!stash.has(key)) return;
	stash.delete(key);
	setAvailable(key, false);
};
