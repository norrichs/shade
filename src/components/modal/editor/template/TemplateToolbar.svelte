<script lang="ts">
	/**
	 * Template controls for one PathEditor: Load… · opacity · show/hide · lock ·
	 * Automatch · Revert · ✕, plus a details row with exact placement, Fit and
	 * Reset. In a narrow editor everything folds into a "Template ▾" menu.
	 */
	import type { TemplateTransform } from '#lib/shape-templates/template-transform.js';
	import type { PathEditorTemplateState } from '../template-state';
	import type { LoadedTemplate } from './load-template';

	let {
		template,
		loaded,
		compact = false,
		width = undefined,
		canRevert = false,
		message = undefined,
		onLoad,
		onPatch,
		onTransform,
		onAutomatch,
		onRevert,
		onRemove,
		onFit,
		onReset,
		onSelectPath
	}: {
		template: PathEditorTemplateState | undefined;
		loaded: LoadedTemplate | undefined;
		compact?: boolean;
		/** The editor's width in px; the toolbar wraps inside it instead of widening the panel. */
		width?: number;
		canRevert?: boolean;
		/** An error or result line shown under the controls. */
		message?: { text: string; tone: 'error' | 'info' };
		onLoad: (file: File) => void;
		onPatch: (patch: Partial<PathEditorTemplateState>) => void;
		onTransform: (transform: TemplateTransform) => void;
		onAutomatch: () => void;
		onRevert: () => void;
		onRemove: () => void;
		onFit: () => void;
		onReset: () => void;
		onSelectPath: (id: string) => void;
	} = $props();

	let fileInput: HTMLInputElement | undefined = $state();
	let showDetails = $state(false);
	let linkScale = $state(true);

	const ACCEPT = '.svg,image/svg+xml,image/png,image/jpeg,image/webp,image/gif';

	const onFile = (event: Event) => {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (file) onLoad(file);
	};

	let paths = $derived(loaded?.kind === 'svg' ? loaded.paths : []);
	let automatchBlocked = $derived(
		!template
			? 'Load a template first'
			: template.kind === 'raster'
				? 'Automatch needs an SVG template'
				: !loaded
					? 'Loading…'
					: !template.selectedPathId
						? 'Click a path in the template to choose which one to match'
						: undefined
	);

	const setNumber = (key: keyof TemplateTransform, event: Event) => {
		if (!template) return;
		const value = parseFloat((event.currentTarget as HTMLInputElement).value);
		if (!Number.isFinite(value)) return;
		const next = { ...template.transform, [key]: value };
		if (linkScale && (key === 'scaleX' || key === 'scaleY')) {
			const ratio = value / (template.transform[key] || 1);
			const other = key === 'scaleX' ? 'scaleY' : 'scaleX';
			next[other] = template.transform[other] * ratio;
		}
		onTransform(next);
	};

	const round = (v: number) => Math.round(v * 1000) / 1000;
</script>

{#snippet controls()}
	<div class="row">
		<button
			type="button"
			onclick={() => fileInput?.click()}
			title="Load an SVG or image as a template">{template ? 'Replace…' : 'Template…'}</button
		>
		{#if template}
			<input
				type="range"
				min="0.05"
				max="1"
				step="0.05"
				value={template.opacity}
				title="Template opacity"
				aria-label="Template opacity"
				oninput={(event) =>
					onPatch({ opacity: parseFloat((event.currentTarget as HTMLInputElement).value) })}
			/>
			<button
				type="button"
				class:on={template.visible}
				title={template.visible ? 'Hide template' : 'Show template'}
				aria-label={template.visible ? 'Hide template' : 'Show template'}
				onclick={() => onPatch({ visible: !template.visible })}>👁</button
			>
			<button
				type="button"
				class:on={template.locked}
				title={template.locked
					? 'Locked: the template ignores the mouse. Click to unlock and move it.'
					: 'Unlocked: drag the template to place it. Click to lock.'}
				aria-label={template.locked ? 'Unlock template' : 'Lock template'}
				onclick={() => onPatch({ locked: !template.locked })}
				>{template.locked ? '🔒' : '🔓'}</button
			>
			<button
				type="button"
				disabled={!!automatchBlocked}
				title={automatchBlocked ?? 'Fit the curve to the chosen template path'}
				onclick={onAutomatch}>Automatch</button
			>
			{#if canRevert}
				<button
					type="button"
					title="Put the curve back as it was before Automatch"
					onclick={onRevert}>Revert</button
				>
			{/if}
			<button
				type="button"
				class:on={showDetails}
				title="Placement"
				aria-label="Template placement"
				onclick={() => (showDetails = !showDetails)}>⋯</button
			>
			<button type="button" title="Remove template" aria-label="Remove template" onclick={onRemove}
				>✕</button
			>
		{/if}
	</div>

	{#if template && showDetails}
		<div class="details">
			<label
				>x <input
					type="number"
					step="any"
					value={round(template.transform.x)}
					onchange={(e) => setNumber('x', e)}
				/></label
			>
			<label
				>y <input
					type="number"
					step="any"
					value={round(template.transform.y)}
					onchange={(e) => setNumber('y', e)}
				/></label
			>
			<label
				>scale x <input
					type="number"
					step="any"
					value={round(template.transform.scaleX)}
					onchange={(e) => setNumber('scaleX', e)}
				/></label
			>
			<label
				>scale y <input
					type="number"
					step="any"
					value={round(template.transform.scaleY)}
					onchange={(e) => setNumber('scaleY', e)}
				/></label
			>
			<label class="link" title="Change both scales together"
				><input type="checkbox" bind:checked={linkScale} /> link</label
			>
			<label
				>rotation <input
					type="number"
					step="any"
					value={round(template.transform.rotation)}
					onchange={(e) => setNumber('rotation', e)}
				/></label
			>
			<button
				type="button"
				title="Centre the template and scale it to the canvas, keeping its rotation and proportions"
				onclick={onFit}>Fit to canvas</button
			>
			<button type="button" title="Back to how it was placed when loaded" onclick={onReset}
				>Reset</button
			>
			{#if paths.length > 1}
				<label
					>path
					<select
						value={template.selectedPathId ?? ''}
						onchange={(e) => onSelectPath((e.currentTarget as HTMLSelectElement).value)}
					>
						<option value="" disabled>choose…</option>
						{#each paths as path (path.id)}
							<option value={path.id}>{path.id}</option>
						{/each}
					</select>
				</label>
			{/if}
		</div>
	{/if}

	{#if message}
		<div class="message" class:error={message.tone === 'error'} role="status">{message.text}</div>
	{/if}
{/snippet}

<input
	bind:this={fileInput}
	type="file"
	accept={ACCEPT}
	hidden
	onchange={onFile}
	data-testid="template-file"
/>

{#if compact}
	<details class="compact" style:max-width={width ? `${width}px` : undefined}>
		<summary>Template ▾</summary>
		{@render controls()}
	</details>
{:else}
	<div class="toolbar" style:max-width={width ? `${width}px` : undefined}>
		{@render controls()}
	</div>
{/if}

<style>
	.toolbar,
	.compact {
		font-size: 0.85em;
	}
	.row,
	.details {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
	}
	.details {
		margin-top: 4px;
	}
	.details input[type='number'] {
		width: 5em;
	}
	button.on {
		background: rgba(21, 101, 192, 0.15);
	}
	input[type='range'] {
		width: 60px;
	}
	.message {
		margin-top: 2px;
		color: rgba(0, 0, 0, 0.65);
	}
	.message.error {
		color: #b00020;
	}
</style>
