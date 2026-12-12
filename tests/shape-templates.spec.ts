import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/**
 * Shape templates in PathEditor: load an SVG under the silhouette curve,
 * automatch the curve to it, revert, and check a locked template stays out of
 * the pointer's way.
 */

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

const openSilhouetteEditor = async (page: Page): Promise<Locator> => {
	await page.goto('/designer2');
	// Template state persists per editor; start each test from none.
	await page.evaluate(() => localStorage.removeItem('shades:path-editor-ui:v1'));
	await page.reload();
	await page
		.locator('button', { hasText: /ilhouette/ })
		.first()
		.click();
	const editor = page
		.locator('.container')
		.filter({ has: page.locator('[data-testid=template-file]') })
		.first();
	await editor.waitFor();
	return editor;
};

const loadTemplate = async (editor: Locator, file: string) => {
	await editor.locator('[data-testid=template-file]').setInputFiles(fixture(file));
	await editor.locator('[data-testid=template-layer]').waitFor({ timeout: 10_000 });
};

const curvePath = (editor: Locator) => editor.locator('svg.canvas path[stroke="black"]').first();

/** Anchors of a `M x y C … x y` path, in display units. */
const anchors = (d: string) => {
	const numbers = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
	const result = [{ x: numbers[0], y: numbers[1] }];
	for (let i = 2; i + 5 < numbers.length + 1; i += 6) {
		result.push({ x: numbers[i + 4], y: numbers[i + 5] });
	}
	return result;
};

test.describe('shape templates', () => {
	test('loads an SVG circle into the silhouette editor, automatches and reverts', async ({
		page
	}) => {
		const editor = await openSilhouetteEditor(page);
		const before = await curvePath(editor).getAttribute('d');
		await loadTemplate(editor, 'template-circle.svg');

		// The unlocked frame is the circle's bounding square in display units.
		const frame = await editor.locator('.template-controls polygon.body').getAttribute('points');
		const corners = (frame ?? '').split(' ').map((pair) => pair.split(',').map(Number));
		const xs = corners.map(([x]) => x);
		const ys = corners.map(([, y]) => y);
		const centre = {
			x: (Math.min(...xs) + Math.max(...xs)) / 2,
			y: (Math.min(...ys) + Math.max(...ys)) / 2
		};
		const radius = (Math.max(...xs) - Math.min(...xs)) / 2;

		await editor.getByRole('button', { name: 'Lock template' }).click();
		await editor.getByRole('button', { name: 'Automatch' }).click();
		await expect(editor.locator('.message')).toHaveText(/Matched/);

		const after = (await curvePath(editor).getAttribute('d')) ?? '';
		expect(after).not.toBe(before);
		const viewBox = ((await editor.locator('svg.canvas').getAttribute('viewBox')) ?? '')
			.split(' ')
			.map(Number);
		const svgWidth = Number(await editor.locator('svg.canvas').getAttribute('width'));
		const pxScale = viewBox[2] / svgWidth;
		for (const p of anchors(after)) {
			const off = Math.abs(Math.hypot(p.x - centre.x, p.y - centre.y) - radius);
			expect(off / pxScale).toBeLessThan(2);
		}

		await editor.getByRole('button', { name: 'Revert' }).click();
		await expect(curvePath(editor)).toHaveAttribute('d', before ?? '');
		await expect(editor.getByRole('button', { name: 'Revert' })).toHaveCount(0);
	});

	test('a locked template stays out of the pointer’s way', async ({ page }) => {
		const editor = await openSilhouetteEditor(page);
		await loadTemplate(editor, 'template-circle.svg');
		const box = await editor.locator('.template-controls polygon.body').boundingBox();
		if (!box) throw new Error('no template frame');
		// Off the curve, inside the template's frame.
		const probe = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.5 };
		const hit = () =>
			page.evaluate(
				({ x, y }) => document.elementFromPoint(x, y)?.closest('.template-controls') !== null,
				probe
			);
		expect(await hit()).toBe(true);
		await editor.getByRole('button', { name: 'Lock template' }).click();
		expect(await hit()).toBe(false);
	});

	test('clicking a path of a multi-path SVG picks it for automatch', async ({ page }) => {
		const editor = await openSilhouetteEditor(page);
		await loadTemplate(editor, 'template-two-paths.svg');
		await expect(editor.getByRole('button', { name: 'Automatch' })).toBeDisabled();
		// The circle's left edge, from its geometry: Chrome pads a non-scaling
		// stroke's client rect at the wrong scale, so boundingBox() is off.
		const edge = await editor.locator('[data-pick-id="dot"]').evaluate((element) => {
			const path = element as SVGGraphicsElement;
			const box = path.getBBox();
			const ctm = path.getScreenCTM();
			if (!ctm) throw new Error('no CTM');
			const point = new DOMPoint(box.x, box.y + box.height / 2).matrixTransform(ctm);
			return { x: point.x, y: point.y };
		});
		await page.mouse.click(edge.x, edge.y);
		await expect(editor.locator('path.template-path.selected')).toHaveAttribute(
			'data-path-id',
			'dot'
		);
		await expect(editor.getByRole('button', { name: 'Automatch' })).toBeEnabled();
	});
});
