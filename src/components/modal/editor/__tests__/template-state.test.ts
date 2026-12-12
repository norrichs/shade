import { describe, it, expect, beforeEach } from '@jest/globals';
import { get } from 'svelte/store';
import type { BezierConfig } from '#lib/types.js';
import {
	parsePersistedUiState,
	pathEditorUiStore,
	setPathEditorUiState,
	setTemplateState
} from '../path-editor-ui-store';
import {
	clearRevert,
	newTemplateState,
	revertAvailable,
	stashForRevert,
	takeRevert
} from '../template-state';

const transform = { x: 1, y: 2, scaleX: 3, scaleY: 0.5, rotation: 15 };
const good = {
	assetId: 'a'.repeat(64),
	kind: 'svg',
	selectedPathId: 'p1',
	transform,
	opacity: 0.4,
	visible: true,
	locked: true
};
const curves: BezierConfig[] = [
	{
		type: 'BezierConfig',
		points: [
			{ type: 'PointConfig2', x: 0, y: 0 },
			{ type: 'PointConfig2', x: 1, y: 0 },
			{ type: 'PointConfig2', x: 2, y: 0 },
			{ type: 'PointConfig2', x: 3, y: 0 }
		]
	}
];

beforeEach(() => pathEditorUiStore.set({}));

describe('newTemplateState', () => {
	it('starts unlocked, visible, half opaque, with nothing picked', () => {
		expect(newTemplateState('id', 'raster', transform)).toEqual({
			assetId: 'id',
			kind: 'raster',
			transform,
			opacity: 0.5,
			visible: true,
			locked: false
		});
	});
});

describe('persisted templates', () => {
	it('round-trip through parsePersistedUiState', () => {
		const raw = JSON.stringify({
			silhouette: {
				showPointInputs: false,
				pointInputMode: 'inline',
				templates: { silhouette: good }
			}
		});
		expect(parsePersistedUiState(raw).silhouette.templates).toEqual({ silhouette: good });
	});

	it('drop an invalid template but keep the valid ones and the rest of the entry', () => {
		const bad = [
			{ ...good, kind: 'pdf' },
			{ ...good, assetId: 42 },
			{ ...good, transform: { ...transform, scaleX: 'big' } },
			{ ...good, opacity: 2 },
			'nope'
		];
		bad.forEach((template) => {
			const raw = JSON.stringify({
				gcs: {
					showPointInputs: true,
					pointInputMode: 'inline',
					templates: { keep: good, drop: template }
				}
			});
			const parsed = parsePersistedUiState(raw).gcs;
			expect(parsed.showPointInputs).toBe(true);
			expect(parsed.templates).toEqual({ keep: good });
		});
	});

	it('omit templates when none are valid', () => {
		const raw = JSON.stringify({ depth: { templates: { x: 'junk' } } });
		expect(parsePersistedUiState(raw).depth.templates).toBeUndefined();
	});
});

describe('setTemplateState', () => {
	it('adds, patches and removes one template without touching the others', () => {
		setPathEditorUiState('gcs', { showPointInputs: true });
		setTemplateState('gcs', 'shape-a', newTemplateState('id-a', 'svg', transform));
		setTemplateState('gcs', 'shape-b', newTemplateState('id-b', 'svg', transform));
		setTemplateState('gcs', 'shape-a', { locked: true, opacity: 0.8 });
		let gcs = get(pathEditorUiStore).gcs;
		expect(gcs.showPointInputs).toBe(true);
		expect(gcs.templates?.['shape-a']).toMatchObject({
			assetId: 'id-a',
			locked: true,
			opacity: 0.8
		});
		expect(gcs.templates?.['shape-b']?.locked).toBe(false);

		setTemplateState('gcs', 'shape-a', null);
		gcs = get(pathEditorUiStore).gcs;
		expect(gcs.templates).toEqual({ 'shape-b': expect.anything() });
	});

	it('ignores a patch for a template that does not exist', () => {
		setTemplateState('spine', 'spine', { locked: true });
		expect(get(pathEditorUiStore).spine?.templates?.spine).toBeUndefined();
	});
});

describe('revert stash', () => {
	it('keeps the curve until taken or cleared, and reports availability', () => {
		stashForRevert('silhouette', curves);
		expect(get(revertAvailable).silhouette).toBe(true);
		const taken = takeRevert('silhouette');
		expect(taken).toEqual(curves);
		expect(taken).not.toBe(curves);
		expect(takeRevert('silhouette')).toBeUndefined();
		expect(get(revertAvailable).silhouette).toBeUndefined();

		stashForRevert('depth', curves);
		clearRevert('depth');
		expect(takeRevert('depth')).toBeUndefined();
		expect(get(revertAvailable).depth).toBeUndefined();
	});

	it('is not changed by edits to the stashed array', () => {
		const copy = JSON.parse(JSON.stringify(curves)) as BezierConfig[];
		stashForRevert('k', copy);
		copy[0].points[0].x = 99;
		expect(takeRevert('k')?.[0].points[0].x).toBe(0);
	});
});
