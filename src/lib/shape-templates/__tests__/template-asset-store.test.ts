import { describe, it, expect, beforeEach } from '@jest/globals';
import { IDBFactory } from 'fake-indexeddb';
import { webcrypto } from 'node:crypto';
import {
	getTemplateAsset,
	MAX_TEMPLATE_BYTES,
	putTemplateAsset,
	resetTemplateAssetStoreForTests,
	templateKindFor
} from '../template-asset-store';

if (!globalThis.crypto?.subtle) {
	(globalThis as { crypto: unknown }).crypto = webcrypto;
}

const bytesOf = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const textOf = (bytes: ArrayBuffer) => new TextDecoder().decode(bytes);

const circle = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>';

beforeEach(() => {
	globalThis.indexedDB = new IDBFactory();
	resetTemplateAssetStoreForTests();
});

describe('templateKindFor', () => {
	it('classifies by mime type', () => {
		expect(templateKindFor('image/svg+xml', 'x')).toBe('svg');
		expect(templateKindFor('image/png', 'x')).toBe('raster');
		expect(templateKindFor('image/jpeg', 'x')).toBe('raster');
		expect(templateKindFor('image/webp', 'x')).toBe('raster');
		expect(templateKindFor('image/gif', 'x')).toBe('raster');
	});
	it('falls back to the extension when the mime type is missing', () => {
		expect(templateKindFor('', 'a.SVG')).toBe('svg');
		expect(templateKindFor('', 'photo.jpg')).toBe('raster');
		expect(templateKindFor('application/octet-stream', 'b.png')).toBe('raster');
	});
	it('rejects anything else', () => {
		expect(templateKindFor('application/pdf', 'doc.pdf')).toBeUndefined();
		expect(templateKindFor('', 'notes.txt')).toBeUndefined();
	});
});

describe('putTemplateAsset / getTemplateAsset', () => {
	it('round-trips bytes through IndexedDB after the cache is reset', async () => {
		const stored = await putTemplateAsset({
			bytes: bytesOf(circle),
			mime: 'image/svg+xml',
			name: 'circle.svg'
		});
		expect(stored.id).toMatch(/^[0-9a-f]{64}$/);
		expect(stored.kind).toBe('svg');

		resetTemplateAssetStoreForTests({ keepDatabase: true });
		const loaded = await getTemplateAsset(stored.id);
		expect(loaded).toBeDefined();
		expect(loaded!.name).toBe('circle.svg');
		expect(loaded!.kind).toBe('svg');
		expect(textOf(loaded!.bytes)).toBe(circle);
	});

	it('gives the same bytes the same id', async () => {
		const a = await putTemplateAsset({
			bytes: bytesOf(circle),
			mime: 'image/svg+xml',
			name: 'a.svg'
		});
		const b = await putTemplateAsset({
			bytes: bytesOf(circle),
			mime: 'image/svg+xml',
			name: 'b.svg'
		});
		expect(b.id).toBe(a.id);
		const c = await putTemplateAsset({
			bytes: bytesOf(circle + ' '),
			mime: 'image/svg+xml',
			name: 'c.svg'
		});
		expect(c.id).not.toBe(a.id);
	});

	it('rejects files over MAX_TEMPLATE_BYTES', async () => {
		await expect(
			putTemplateAsset({
				bytes: new ArrayBuffer(MAX_TEMPLATE_BYTES + 1),
				mime: 'image/png',
				name: 'big.png'
			})
		).rejects.toThrow(/too large/i);
	});

	it('rejects unsupported file types', async () => {
		await expect(
			putTemplateAsset({ bytes: bytesOf('%PDF'), mime: 'application/pdf', name: 'a.pdf' })
		).rejects.toThrow(/svg|image/i);
	});

	it('returns undefined for an unknown id', async () => {
		expect(await getTemplateAsset('0'.repeat(64))).toBeUndefined();
	});
});
