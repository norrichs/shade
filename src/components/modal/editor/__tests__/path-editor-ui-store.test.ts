import { describe, it, expect } from '@jest/globals';
import { parsePersistedUiState } from '../path-editor-ui-store';
import { MAX_ZOOM } from '../path-editor-view';

const goodView = { size: { width: 400, height: 250 }, zoom: 2, center: { x: 1, y: -3 } };

describe('parsePersistedUiState', () => {
	it('returns an empty record for nothing or junk', () => {
		expect(parsePersistedUiState(null)).toEqual({});
		expect(parsePersistedUiState('not json')).toEqual({});
		expect(parsePersistedUiState('[1,2]')).toEqual({});
	});

	it('round-trips a valid entry', () => {
		const entry = { showPointInputs: true, pointInputMode: 'outrigger', view: goodView };
		expect(parsePersistedUiState(JSON.stringify({ silhouette: entry }))).toEqual({
			silhouette: entry
		});
	});

	it('drops an invalid view but keeps the other fields', () => {
		const bad = [
			{ ...goodView, zoom: 'two' },
			{ ...goodView, zoom: 0 },
			{ ...goodView, size: { width: 10, height: 250 } },
			{ ...goodView, center: { x: 'a', y: 0 } },
			'nope'
		];
		for (const view of bad) {
			const parsed = parsePersistedUiState(
				JSON.stringify({ depth: { showPointInputs: true, pointInputMode: 'inline', view } })
			);
			expect(parsed).toEqual({ depth: { showPointInputs: true, pointInputMode: 'inline' } });
		}
	});

	it('clamps an out-of-range zoom rather than rejecting it', () => {
		const parsed = parsePersistedUiState(
			JSON.stringify({ spine: { view: { ...goodView, zoom: 1e9 } } })
		);
		expect(parsed.spine.view?.zoom).toBe(MAX_ZOOM);
	});

	it('drops non-object entries and repairs unknown fields', () => {
		const parsed = parsePersistedUiState(
			JSON.stringify({ a: 5, b: { pointInputMode: 'sideways', showPointInputs: 'yes' } })
		);
		expect(parsed).toEqual({ b: { showPointInputs: false, pointInputMode: 'inline' } });
	});
});
