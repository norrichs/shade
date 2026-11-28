/**
 * A config store whose value is ONE deep `$state` proxy: the single source of
 * truth for that config.
 *
 * Why: the configs used to be plain objects in a writable store. Svelte 5
 * can't see a nested mutation of a plain object, and there were many ways to
 * make one: a child component mutating a field of a bound prop
 * (`bind:transform={$superConfigStore.….transform}` into TransformControls,
 * which never emitted, so the geometry never regenerated), `get()` + mutate,
 * `{#each}` items. When the store did emit, it was with the same reference, so
 * runes `$derived` consumers (`===`) went stale. Each editor had its own
 * workaround. See ~/.claude-b/docs/shades/config-reactivity-audit.md.
 *
 * With a proxy, every mutation, however it is made, is observable:
 * - Components get the proxy itself from `$store` / `get(store)`, so `bind:`
 *   chains, `$store.a.b = v` and in-place edits all signal fine-grained, and
 *   templates and `$derived` reading through the proxy update.
 * - Store subscribers (svelte/store `derived`, the generation triggers) are
 *   notified synchronously on `set` / `update`, as before, and within a
 *   microtask for any other mutation. One effect watches the whole config and
 *   compares its JSON against what subscribers last saw, so a change is never
 *   missed and never reported twice.
 *
 * Deciding WHAT a change should regenerate is not this module's job; see
 * `config-dependencies.ts`.
 *
 * Callers must keep the config plain data (no class instances; Three.js
 * objects in particular must never go in) and clone it with `deepClone`, not
 * `structuredClone`, which throws on proxies.
 */
import { getPersistedConfig } from '#lib/storage.js';
import { schedulePersist } from '#lib/persistable.js';

type Subscriber<T> = (value: T) => void;

export type ConfigStore<T> = {
	subscribe: (run: Subscriber<T>, invalidate?: () => void) => () => void;
	set: (value: T) => void;
	update: (updater: (value: T) => T) => void;
	reset: () => void;
};

export const configStore = <T extends object>(
	defaultInit: T,
	name: string,
	key: string,
	doPersistData: boolean
): ConfigStore<T> => {
	const persisted = doPersistData
		? (getPersistedConfig(key, name as 'GlobuleConfig') as T)
		: undefined;
	let root = $state(persisted || defaultInit);

	// Plain store bookkeeping, deliberately not reactive.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const subscribers = new Set<Subscriber<T>>();
	// JSON of the value subscribers were last notified with.
	let notifiedJson = JSON.stringify(root);

	const notify = () => {
		notifiedJson = JSON.stringify(root);
		schedulePersist(key, name, root);
		for (const run of [...subscribers]) run(root);
	};

	// Mutations that bypass set/update (bind chains, in-place edits).
	// JSON.stringify reads every property through the proxy, so the effect
	// depends on the whole config.
	$effect.root(() => {
		$effect(() => {
			const json = JSON.stringify(root);
			// Notify outside the effect, so subscribers' own reads and writes don't
			// become this effect's dependencies. Re-check then: a set() in between
			// has already notified.
			if (json !== notifiedJson) {
				queueMicrotask(() => {
					if (JSON.stringify(root) !== notifiedJson) notify();
				});
			}
		});
	});

	const set = (value: T) => {
		// The same proxy back (`get()` + mutate + `set`, or `$store.a.b = v`): the
		// mutation is already in place, so just notify.
		if (value !== root) root = value;
		notify();
	};

	return {
		subscribe(run) {
			subscribers.add(run);
			run(root);
			return () => {
				subscribers.delete(run);
			};
		},
		set,
		update: (updater) => set(updater(root)),
		reset: () => set(defaultInit)
	};
};
