import { describe, it, expect } from '@jest/globals';
import { get } from 'svelte/store';
import { configStore } from '../config-store.svelte';
import { deepClone } from '../../deep-clone';

type Cfg = {
	id: string;
	projectionConfigs: {
		polyhedron: { transform: { translate: { x: number; y: number; z: number } } };
	}[];
};

const make = (): Cfg => ({
	id: 'a',
	projectionConfigs: [{ polyhedron: { transform: { translate: { x: 0, y: 0, z: 0 } } } }]
});

// The watcher effect runs in a microtask.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const counted = () => {
	const store = configStore<Cfg>(make(), 'Test', 'test-key', false);
	const seen: number[] = [];
	store.subscribe((v) => seen.push(v.projectionConfigs[0].polyhedron.transform.translate.z));
	seen.length = 0; // drop the initial call
	return { store, seen };
};

describe('configStore', () => {
	it('notifies once for a nested in-place mutation that never calls set', async () => {
		// The TransformControls bug: a child mutates a field of an object it got
		// through a bind, and the store is never told.
		const { store, seen } = counted();
		const transform = get(store).projectionConfigs[0].polyhedron.transform;
		transform.translate = { x: 0, y: 0, z: 40 };
		await settle();
		expect(seen).toEqual([40]);
	});

	it('notifies synchronously on set, without a second effect echo', async () => {
		const { store, seen } = counted();
		const config = get(store);
		config.projectionConfigs[0].polyhedron.transform.translate.z = 7;
		store.set(config); // same proxy back
		expect(seen).toEqual([7]);
		await settle();
		expect(seen).toEqual([7]);
	});

	it('replaces the root on set(newObject) and keeps watching the new one', async () => {
		const { store, seen } = counted();
		const next = make();
		next.projectionConfigs[0].polyhedron.transform.translate.z = 3;
		store.set(next);
		expect(seen).toEqual([3]);
		get(store).projectionConfigs[0].polyhedron.transform.translate.z = 9;
		await settle();
		expect(seen).toEqual([3, 9]);
	});

	it('update() passes the live value and notifies', () => {
		const { store, seen } = counted();
		store.update((c) => ({ ...c, id: 'b' }));
		expect(get(store).id).toBe('b');
		expect(seen).toEqual([0]);
	});

	it('does not notify when nothing changed', async () => {
		const { store, seen } = counted();
		const config = get(store);
		config.projectionConfigs[0].polyhedron.transform.translate.z = 0;
		await settle();
		expect(seen).toEqual([]);
		void store;
	});

	it('hands out a value deepClone can copy (structuredClone throws on proxies)', () => {
		const { store } = counted();
		const config = get(store);
		expect(() => structuredClone(config)).toThrow();
		const copy = deepClone(config);
		expect(copy).toEqual(make());
		copy.projectionConfigs[0].polyhedron.transform.translate.z = 5;
		expect(get(store).projectionConfigs[0].polyhedron.transform.translate.z).toBe(0);
	});
});
