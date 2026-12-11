/**
 * Reads a user-supplied SVG into plain path data plus the transform that places
 * each path in the root's user space.
 *
 * Why not paper's `importSVG`: paper-core needs a canvas 2D context to import,
 * which neither Node nor jsdom provides, so it can't be unit tested. This walker
 * only does structure and transforms; paper does the geometry afterwards
 * (`outline.ts`).
 *
 * Safety: nothing here renders or inserts the file. We only read attributes,
 * follow local `#id` references, and skip scripts, foreign content, images,
 * styles and external references. The editor redraws the extracted path data as
 * its own `<path>` elements, so the user's markup never reaches the page.
 */

/** SVG `matrix(a b c d e f)` order: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix2D = [a: number, b: number, c: number, d: number, e: number, f: number];

export type RawSvgPath = {
	/** The element's `id`, or `el<N>`; unique within one extraction. */
	id: string;
	/** Path data in the element's own units. */
	d: string;
	/** Places `d` in the root's user space (viewBox applied). */
	matrix: Matrix2D;
};

export class TemplateParseError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'TemplateParseError';
	}
}

const IDENTITY: Matrix2D = [1, 0, 0, 1, 0, 0];

/** `m1 · m2`: apply m2 first, then m1. */
export const multiply = (m1: Matrix2D, m2: Matrix2D): Matrix2D => {
	const [a1, b1, c1, d1, e1, f1] = m1;
	const [a2, b2, c2, d2, e2, f2] = m2;
	return [
		a1 * a2 + c1 * b2,
		b1 * a2 + d1 * b2,
		a1 * c2 + c1 * d2,
		b1 * c2 + d1 * d2,
		a1 * e2 + c1 * f2 + e1,
		b1 * e2 + d1 * f2 + f1
	];
};

const deg = (v: number) => (v * Math.PI) / 180;

const transformFunction = (name: string, args: number[]): Matrix2D => {
	switch (name) {
		case 'matrix':
			return args.length >= 6 ? (args.slice(0, 6) as Matrix2D) : IDENTITY;
		case 'translate':
			return [1, 0, 0, 1, args[0] ?? 0, args[1] ?? 0];
		case 'scale': {
			const sx = args[0] ?? 1;
			return [sx, 0, 0, args[1] ?? sx, 0, 0];
		}
		case 'rotate': {
			const a = deg(args[0] ?? 0);
			const cos = Math.cos(a);
			const sin = Math.sin(a);
			const rotation: Matrix2D = [cos, sin, -sin, cos, 0, 0];
			if (args.length < 3) return rotation;
			const [, cx, cy] = args;
			return multiply(multiply([1, 0, 0, 1, cx, cy], rotation), [1, 0, 0, 1, -cx, -cy]);
		}
		case 'skewx':
			return [1, 0, Math.tan(deg(args[0] ?? 0)), 1, 0, 0];
		case 'skewy':
			return [1, Math.tan(deg(args[0] ?? 0)), 0, 1, 0, 0];
		default:
			return IDENTITY;
	}
};

/** Parses a `transform` attribute; functions apply left to right as in SVG. */
export const parseTransform = (attr: string | null): Matrix2D => {
	if (!attr) return IDENTITY;
	let result = IDENTITY;
	for (const match of attr.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
		const args = (match[2].match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
		result = multiply(result, transformFunction(match[1].toLowerCase(), args));
	}
	return result;
};

const num = (el: Element, name: string, fallback = 0): number => {
	const value = parseFloat(el.getAttribute(name) ?? '');
	return Number.isFinite(value) ? value : fallback;
};

const fmt = (v: number) => String(Math.round(v * 1e9) / 1e9);

const pointsToPath = (attr: string | null, close: boolean): string => {
	const values = (attr?.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
	if (values.length < 4) return '';
	const pairs: string[] = [];
	for (let i = 0; i + 1 < values.length; i += 2)
		pairs.push(`${fmt(values[i])} ${fmt(values[i + 1])}`);
	return `M${pairs[0]} L${pairs.slice(1).join(' L')}${close ? ' Z' : ''}`;
};

const ellipsePath = (cx: number, cy: number, rx: number, ry: number): string => {
	if (rx <= 0 || ry <= 0) return '';
	const arc = (x: number, y: number) => `A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x)} ${fmt(y)}`;
	return (
		`M${fmt(cx + rx)} ${fmt(cy)} ` +
		`${arc(cx, cy + ry)} ${arc(cx - rx, cy)} ${arc(cx, cy - ry)} ${arc(cx + rx, cy)} Z`
	);
};

const rectPath = (el: Element): string => {
	const x = num(el, 'x');
	const y = num(el, 'y');
	const w = num(el, 'width');
	const h = num(el, 'height');
	if (w <= 0 || h <= 0) return '';
	// A missing rx/ry takes the other's value (SVG 1.1 §9.2).
	const rxAttr = el.getAttribute('rx');
	const ryAttr = el.getAttribute('ry');
	let rx = rxAttr !== null ? num(el, 'rx') : ryAttr !== null ? num(el, 'ry') : 0;
	let ry = ryAttr !== null ? num(el, 'ry') : rx;
	rx = Math.min(Math.max(rx, 0), w / 2);
	ry = Math.min(Math.max(ry, 0), h / 2);
	if (rx === 0 || ry === 0) {
		return `M${fmt(x)} ${fmt(y)} L${fmt(x + w)} ${fmt(y)} L${fmt(x + w)} ${fmt(y + h)} L${fmt(x)} ${fmt(y + h)} Z`;
	}
	const arc = (ex: number, ey: number) => `A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(ex)} ${fmt(ey)}`;
	return [
		`M${fmt(x + rx)} ${fmt(y)}`,
		`L${fmt(x + w - rx)} ${fmt(y)}`,
		arc(x + w, y + ry),
		`L${fmt(x + w)} ${fmt(y + h - ry)}`,
		arc(x + w - rx, y + h),
		`L${fmt(x + rx)} ${fmt(y + h)}`,
		arc(x, y + h - ry),
		`L${fmt(x)} ${fmt(y + ry)}`,
		arc(x + rx, y),
		'Z'
	].join(' ');
};

const shapeToPath = (el: Element): string => {
	switch (el.localName) {
		case 'path':
			return (el.getAttribute('d') ?? '').trim();
		case 'rect':
			return rectPath(el);
		case 'circle': {
			const r = num(el, 'r');
			return ellipsePath(num(el, 'cx'), num(el, 'cy'), r, r);
		}
		case 'ellipse':
			return ellipsePath(num(el, 'cx'), num(el, 'cy'), num(el, 'rx'), num(el, 'ry'));
		case 'line':
			return `M${fmt(num(el, 'x1'))} ${fmt(num(el, 'y1'))} L${fmt(num(el, 'x2'))} ${fmt(num(el, 'y2'))}`;
		case 'polyline':
			return pointsToPath(el.getAttribute('points'), false);
		case 'polygon':
			return pointsToPath(el.getAttribute('points'), true);
		default:
			return '';
	}
};

const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const CONTAINERS = new Set(['svg', 'g', 'a', 'switch']);
// Reached only through `use`, never drawn in place.
const REFERENCE_ONLY = new Set(['defs', 'symbol', 'clippath', 'mask', 'pattern', 'marker']);

const isHidden = (el: Element) => {
	if (el.getAttribute('display') === 'none' || el.getAttribute('visibility') === 'hidden') {
		return true;
	}
	return /(^|;)\s*display\s*:\s*none/i.test(el.getAttribute('style') ?? '');
};

const localHref = (el: Element): string | undefined => {
	const href = el.getAttribute('href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
	return href && href.startsWith('#') ? href.slice(1) : undefined;
};

/** The root's viewBox → viewport mapping (preserveAspectRatio xMidYMid meet). */
const viewBoxMatrix = (root: Element): Matrix2D => {
	const values = (root.getAttribute('viewBox') ?? '')
		.split(/[\s,]+/)
		.filter(Boolean)
		.map(Number);
	if (values.length !== 4 || values.some((v) => !Number.isFinite(v))) return IDENTITY;
	const [minX, minY, vbWidth, vbHeight] = values;
	if (vbWidth <= 0 || vbHeight <= 0) return IDENTITY;
	// Percent or missing sizes mean "fill the viewBox", i.e. user units = viewBox units.
	const width = /%/.test(root.getAttribute('width') ?? '')
		? NaN
		: parseFloat(root.getAttribute('width') ?? '');
	const height = /%/.test(root.getAttribute('height') ?? '')
		? NaN
		: parseFloat(root.getAttribute('height') ?? '');
	const sx = Number.isFinite(width) && width > 0 ? width / vbWidth : undefined;
	const sy = Number.isFinite(height) && height > 0 ? height / vbHeight : undefined;
	const scale = Math.min(sx ?? sy ?? 1, sy ?? sx ?? 1);
	const tx = sx !== undefined ? (width - vbWidth * scale) / 2 : 0;
	const ty = sy !== undefined ? (height - vbHeight * scale) / 2 : 0;
	return [scale, 0, 0, scale, tx - minX * scale, ty - minY * scale];
};

/** Cap on `use` nesting, against reference cycles and billion-laughs style files. */
const MAX_USE_DEPTH = 8;
const MAX_PATHS = 5000;

/**
 * Child elements, via `childNodes` rather than `children`: only core DOM calls
 * are used, so tests can run on a plain XML parser (`@xmldom/xmldom`). jsdom
 * can't be installed here — paper-core finds it and demands a canvas.
 */
const elementChildren = (el: Element): Element[] =>
	Array.from(el.childNodes).filter((node): node is Element => node.nodeType === 1);

const NOT_XML = "This SVG file couldn't be read: it isn't well-formed XML.";

export const extractSvgPaths = (text: string, parser?: DOMParser): RawSvgPath[] => {
	let doc: Document;
	try {
		doc = (parser ?? new DOMParser()).parseFromString(text, 'image/svg+xml');
	} catch {
		throw new TemplateParseError(NOT_XML);
	}
	if (!doc || doc.getElementsByTagName('parsererror').length > 0) {
		throw new TemplateParseError(NOT_XML);
	}
	const root = doc.documentElement;
	if (!root || root.localName !== 'svg') {
		throw new TemplateParseError("This file isn't an SVG.");
	}

	const byId = new Map<string, Element>();
	const index = (el: Element) => {
		const id = el.getAttribute('id');
		if (id && !byId.has(id)) byId.set(id, el);
		elementChildren(el).forEach(index);
	};
	index(root);

	const paths: RawSvgPath[] = [];
	const usedIds = new Set<string>();
	let counter = 0;
	const uniqueId = (el: Element) => {
		const own = el.getAttribute('id');
		let id = own && !usedIds.has(own) ? own : `el${counter++}`;
		while (usedIds.has(id)) id = `el${counter++}`;
		usedIds.add(id);
		return id;
	};

	const visit = (el: Element, parent: Matrix2D, useStack: string[]) => {
		if (paths.length >= MAX_PATHS || isHidden(el)) return;
		const name = el.localName.toLowerCase();
		const matrix = multiply(parent, parseTransform(el.getAttribute('transform')));

		if (SHAPES.has(name)) {
			const d = shapeToPath(el);
			if (/[\d]/.test(d)) paths.push({ id: uniqueId(el), d, matrix });
			return;
		}
		if (name === 'use') {
			const ref = localHref(el);
			if (!ref || useStack.includes(ref) || useStack.length >= MAX_USE_DEPTH) return;
			const target = byId.get(ref);
			if (!target) return;
			const placed = multiply(matrix, [1, 0, 0, 1, num(el, 'x'), num(el, 'y')]);
			const stack = [...useStack, ref];
			if (target.localName.toLowerCase() === 'symbol') {
				for (const child of elementChildren(target)) visit(child, placed, stack);
			} else {
				visit(target, placed, stack);
			}
			return;
		}
		if (CONTAINERS.has(name) && !REFERENCE_ONLY.has(name)) {
			for (const child of elementChildren(el)) visit(child, matrix, useStack);
		}
		// Everything else (script, style, image, foreignObject, text, defs…) is skipped.
	};

	const rootMatrix = viewBoxMatrix(root);
	for (const child of elementChildren(root)) visit(child, rootMatrix, []);

	if (paths.length === 0) {
		throw new TemplateParseError(
			'This SVG has no shapes to trace (text and embedded images are not supported).'
		);
	}
	return paths;
};
