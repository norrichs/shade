/**
 * Content-addressed store for shape-template files (SVG and raster images).
 *
 * Follows `mesh-import/asset-store.ts`, but in its own database: adding an
 * object store to `shades-assets` would mean bumping its version, and the
 * geometry worker opens that database too. Templates are a browser-local
 * editing aid, never referenced by configs, so they don't need to share it.
 *
 * Editor state only carries an `assetId`; this module is the one place that
 * knows where the bytes live.
 */

export type TemplateKind = 'svg' | 'raster';

export type TemplateAsset = {
	/** Lowercase hex SHA-256 of `bytes`. */
	id: string;
	kind: TemplateKind;
	mime: string;
	name: string;
	bytes: ArrayBuffer;
	createdAt: string;
};

export const MAX_TEMPLATE_BYTES = 10 * 1024 * 1024;

const DB_NAME = 'shades-template-assets';
const DB_VERSION = 1;
const STORE = 'templates';

const RASTER_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const RASTER_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

/** Decides by mime type, falling back to the file extension; undefined = unsupported. */
export const templateKindFor = (mime: string, name: string): TemplateKind | undefined => {
	if (mime === 'image/svg+xml') return 'svg';
	if (RASTER_MIMES.has(mime)) return 'raster';
	const extension = name.toLowerCase().split('.').pop() ?? '';
	if (extension === 'svg') return 'svg';
	if (RASTER_EXTENSIONS.has(extension)) return 'raster';
	return undefined;
};

const cache = new Map<string, TemplateAsset>();
let dbPromise: Promise<IDBDatabase> | null = null;

const openDb = (): Promise<IDBDatabase> | null => {
	if (typeof indexedDB === 'undefined') return null;
	if (!dbPromise) {
		dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open(DB_NAME, DB_VERSION);
			request.onupgradeneeded = () => {
				request.result.createObjectStore(STORE, { keyPath: 'id' });
			};
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		}).catch((error) => {
			dbPromise = null;
			throw error;
		});
	}
	return dbPromise;
};

const withStore = async <T>(
	mode: IDBTransactionMode,
	op: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | undefined> => {
	const pending = openDb();
	if (!pending) return undefined;
	const db = await pending;
	return new Promise<T>((resolve, reject) => {
		const tx = db.transaction(STORE, mode);
		const request = op(tx.objectStore(STORE));
		if (mode === 'readonly') {
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
			return;
		}
		// A write is durable only once its transaction commits.
		tx.oncomplete = () => resolve(request.result);
		const fail = () =>
			reject(tx.error ?? request.error ?? new Error('IndexedDB transaction aborted'));
		tx.onerror = fail;
		tx.onabort = fail;
	});
};

const sha256 = async (bytes: ArrayBuffer): Promise<string> => {
	const subtle = globalThis.crypto?.subtle;
	if (!subtle) throw new Error('Templates need a secure context (https or localhost)');
	const digest = await subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
};

/** Stores a template file and returns its record. Same bytes → same id, stored once. */
export async function putTemplateAsset(input: {
	bytes: ArrayBuffer;
	mime: string;
	name: string;
}): Promise<TemplateAsset> {
	const { bytes, mime, name } = input;
	if (bytes.byteLength > MAX_TEMPLATE_BYTES) {
		throw new Error(
			`That file is too large (${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB); the limit is ${MAX_TEMPLATE_BYTES / 1024 / 1024} MB.`
		);
	}
	const kind = templateKindFor(mime, name);
	if (!kind) throw new Error('Templates must be an SVG or an image (PNG, JPEG, WebP, GIF).');

	const id = await sha256(bytes);
	const existing = cache.get(id) ?? (await getTemplateAsset(id));
	if (existing) return existing;

	const asset: TemplateAsset = {
		id,
		kind,
		mime: mime || (kind === 'svg' ? 'image/svg+xml' : 'application/octet-stream'),
		name,
		bytes,
		createdAt: new Date().toISOString()
	};
	cache.set(id, asset);
	await withStore('readwrite', (store) => store.put(asset));
	return asset;
}

export async function getTemplateAsset(id: string): Promise<TemplateAsset | undefined> {
	const hit = cache.get(id);
	if (hit) return hit;
	const stored = await withStore<TemplateAsset | undefined>('readonly', (store) =>
		store.get(id)
	).catch((error) => {
		console.warn('[template-asset-store] IndexedDB read failed', error);
		return undefined;
	});
	if (stored) cache.set(id, stored);
	return stored;
}

/** Clears the in-memory cache. Without `keepDatabase` it also forgets the open connection. */
export function resetTemplateAssetStoreForTests({ keepDatabase = false } = {}): void {
	cache.clear();
	if (!keepDatabase) dbPromise = null;
}
