import { expect, test, type Page } from '@playwright/test';

/**
 * Config edits regenerate exactly what they affect, however the editor writes
 * them. Before config-store.svelte.ts, the Translate / Scale / Rotate controls
 * (TransformControls, bound into a store member) mutated the config in place
 * and never regenerated, and the Surface end-cap controls went stale.
 *
 * Every geometry request the page posts to the worker is counted by wrapping
 * `Worker.postMessage` before the app loads.
 */

declare global {
	interface Window {
		__generate: { poly?: { z: number }; surf?: { z: number } }[];
	}
}

const generateCount = (page: Page) => page.evaluate(() => window.__generate.length);
const lastGenerate = (page: Page) => page.evaluate(() => window.__generate.at(-1));

/** Runs `action`, waits past the 50 ms generation debounce, returns how many generate requests it caused. */
const generatesFrom = async (page: Page, action: () => Promise<unknown>): Promise<number> => {
	const before = await generateCount(page);
	await action();
	await page.waitForTimeout(1500);
	return (await generateCount(page)) - before;
};

const viewEntry = (page: Page, header: string, label: string) =>
	page
		.locator('#view-control-menu header', { hasText: header })
		.locator(
			`xpath=following-sibling::div[contains(@class,'entry')][span[normalize-space()='${label}']][1]/input`
		);

const setViewFlag = async (page: Page, header: string, label: string) => {
	await page.locator('button', { hasText: /^View$/ }).click();
	await viewEntry(page, header, label).check();
	await page.keyboard.press('Escape');
};

const translateZ = (page: Page) =>
	page
		.locator('.labeled-control', { hasText: /^\s*Translate/ })
		.first()
		.locator('input[type=number]')
		.nth(2);

const setTranslateZ = async (page: Page, value: number) => {
	await translateZ(page).fill(String(value));
	await translateZ(page).dispatchEvent('change');
};

const openPanel = (page: Page, name: RegExp) => page.locator('button', { hasText: name }).click();

test.describe('config reactivity', () => {
	// The sidebar rail's lower panel buttons are off-screen at the default 1280x720.
	test.use({ viewport: { width: 1600, height: 1000 } });
	test.setTimeout(90_000);
	const warnings: string[] = [];

	test.beforeEach(async ({ page }) => {
		warnings.length = 0;
		page.on('console', (m) => {
			if (/binding_property_non_reactive|state_unsafe_mutation|DataCloneError/.test(m.text())) {
				warnings.push(m.text());
			}
		});
		await page.addInitScript(() => {
			type GenerateMessage = {
				type?: string;
				payload?: {
					projectionConfigs?: {
						projectorConfig?: { polyhedron?: { transform?: { translate?: { z: number } } } };
						surfaceConfig?: { transform?: { translate?: { z: number } } };
					}[];
				};
			};
			window.__generate = [];
			const nativePostMessage = Worker.prototype.postMessage as (...args: unknown[]) => void;
			Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
				const m = args[0] as GenerateMessage;
				if (m?.type === 'generate') {
					const pc = m.payload?.projectionConfigs?.[0];
					window.__generate.push({
						poly: pc?.projectorConfig?.polyhedron?.transform?.translate,
						surf: pc?.surfaceConfig?.transform?.translate
					});
				}
				return nativePostMessage.apply(this, args);
			};
		});
		await page.goto('/designer2');
		await expect.poll(() => generateCount(page), { timeout: 60_000 }).toBeGreaterThan(0);
		// The projection pipeline only runs with Show Projection: any.
		expect(await generatesFrom(page, () => setViewFlag(page, 'Show Projection', 'any'))).toBe(1);
	});

	test('polyhedron transform edits regenerate the projection; opening the panel does not', async ({
		page
	}) => {
		expect(await generatesFrom(page, () => openPanel(page, /olyhedra/))).toBe(0);
		expect(await generatesFrom(page, () => setTranslateZ(page, 40))).toBe(1);
		expect((await lastGenerate(page))?.poly?.z).toBe(40);
		expect(warnings).toEqual([]);
	});

	test('surface transform edits regenerate', async ({ page }) => {
		await openPanel(page, /^\s*S\s*urface\s*$/);
		expect(await generatesFrom(page, () => setTranslateZ(page, 15))).toBe(1);
		expect((await lastGenerate(page))?.surf?.z).toBe(15);
		expect(warnings).toEqual([]);
	});

	test('render-only view flags do not regenerate', async ({ page }) => {
		expect(await generatesFrom(page, () => setViewFlag(page, 'Show Projection', 'facets'))).toBe(0);
	});

	test('end-cap sub-controls follow the End Caps toggle', async ({ page }) => {
		await openPanel(page, /^\s*S\s*urface\s*$/);
		await page
			.locator('select')
			.filter({ has: page.locator('option[value="globule"]') })
			.first()
			.selectOption('globule');
		const toggle = page
			.locator('.labeled-control', { hasText: /^\s*End Caps/ })
			.locator('input[type=checkbox]');
		const topCap = page.locator('.labeled-control', { hasText: /^\s*Top Cap/ });
		const enabled = await toggle.isChecked();
		await expect(topCap).toHaveCount(enabled ? 1 : 0);
		expect(await generatesFrom(page, () => toggle.click())).toBe(1);
		await expect(topCap).toHaveCount(enabled ? 0 : 1);
	});
});
