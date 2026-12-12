/**
 * Turns a stored template asset into what the editor draws: placed SVG
 * subpaths, or a raster image URL with its pixel size. Cached per asset for the
 * session, so switching panels or shapes doesn't re-parse.
 */
import {
	getTemplateAsset,
	type TemplateAsset,
	type TemplateKind
} from '#lib/shape-templates/template-asset-store.js';
import { extractSvgPaths, TemplateParseError } from '#lib/shape-templates/svg-extract.js';
import { buildTemplatePaths, type Rect, type TemplatePath } from '#lib/shape-templates/outline.js';

export type LoadedTemplate =
	| { kind: 'svg'; paths: TemplatePath[]; bounds: Rect; name: string }
	| { kind: 'raster'; url: string; bounds: Rect; name: string };

const cache = new Map<string, Promise<LoadedTemplate>>();

const imageSize = (url: string) =>
	new Promise<{ width: number; height: number }>((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
		image.onerror = () => reject(new TemplateParseError("That image couldn't be read."));
		image.src = url;
	});

const decode = async (asset: TemplateAsset): Promise<LoadedTemplate> => {
	if (asset.kind === 'svg') {
		const text = new TextDecoder().decode(asset.bytes);
		const { paths, bounds } = buildTemplatePaths(extractSvgPaths(text));
		if (paths.length === 0) {
			throw new TemplateParseError('This SVG has no shapes to trace.');
		}
		return { kind: 'svg', paths, bounds, name: asset.name };
	}
	const url = URL.createObjectURL(new Blob([asset.bytes], { type: asset.mime }));
	const { width, height } = await imageSize(url);
	return { kind: 'raster', url, bounds: { x: 0, y: 0, width, height }, name: asset.name };
};

/** Rejects with a user-readable message when the asset is missing or unreadable. */
export const loadTemplate = (assetId: string): Promise<LoadedTemplate> => {
	let pending = cache.get(assetId);
	if (!pending) {
		pending = getTemplateAsset(assetId).then((asset) => {
			if (!asset) {
				throw new Error(
					"This template's file isn't stored in this browser any more. Load it again."
				);
			}
			return decode(asset);
		});
		pending.catch(() => cache.delete(assetId));
		cache.set(assetId, pending);
	}
	return pending;
};

/** Parses before storing state, so a bad file fails at Load, not later. */
export const preloadTemplate = (asset: TemplateAsset): Promise<LoadedTemplate> => {
	const pending = decode(asset);
	cache.set(asset.id, pending);
	pending.catch(() => cache.delete(asset.id));
	return pending;
};

export type { TemplateKind };
