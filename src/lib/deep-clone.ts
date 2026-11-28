/**
 * `structuredClone` that also accepts Svelte 5 `$state` proxies.
 *
 * The config stores hold deep `$state` proxies (see
 * `stores/config-store.svelte.ts`), and `structuredClone` throws
 * `DataCloneError` on any Proxy, including one nested inside a plain object.
 * Anything that may be handed config data clones with this instead.
 *
 * Plain data takes the native fast path, with identical semantics. Only when
 * that throws do we walk arrays and plain objects by hand, reading through the
 * proxies, and hand every other value (class instances, Maps, typed arrays…)
 * back to `structuredClone`, so prototypes are stripped exactly as before.
 */
export const deepClone = <T>(value: T): T => {
	try {
		return structuredClone(value);
	} catch (error) {
		// A DOMException, which isn't always `instanceof Error` (e.g. across realms).
		if ((error as { name?: string } | null)?.name !== 'DataCloneError') throw error;
		return cloneThroughProxies(value, new Map()) as T;
	}
};

const cloneThroughProxies = (value: unknown, seen: Map<unknown, unknown>): unknown => {
	if (value === null || typeof value !== 'object') return value;
	const existing = seen.get(value);
	if (existing !== undefined) return existing;

	if (Array.isArray(value)) {
		const copy: unknown[] = [];
		seen.set(value, copy);
		for (let i = 0; i < value.length; i++) copy[i] = cloneThroughProxies(value[i], seen);
		return copy;
	}

	const prototype = Object.getPrototypeOf(value);
	if (prototype === Object.prototype || prototype === null) {
		const copy: Record<string, unknown> = {};
		seen.set(value, copy);
		for (const key of Object.keys(value)) {
			copy[key] = cloneThroughProxies((value as Record<string, unknown>)[key], seen);
		}
		return copy;
	}

	const copy = structuredClone(value);
	seen.set(value, copy);
	return copy;
};
