import { describe, it, expect } from '@jest/globals';
import { DOMParser as XmlDomParser } from '@xmldom/xmldom';
import {
	extractSvgPaths as extractWithParser,
	multiply,
	parseTransform,
	TemplateParseError,
	type Matrix2D
} from '../svg-extract';

// Node has no DOMParser; xmldom stands in for the browser's.
const extractSvgPaths = (text: string) =>
	extractWithParser(text, new XmlDomParser() as unknown as DOMParser);

const svg = (body: string, attrs = '') =>
	`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${body}</svg>`;

const expectMatrix = (actual: Matrix2D, expected: Matrix2D) =>
	actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 10));

/** Every coordinate pair in a path's data, in order. */
const coords = (d: string): number[] => (d.match(/-?\d*\.?\d+(e-?\d+)?/gi) ?? []).map(Number);

describe('parseTransform', () => {
	it('is the identity for a missing attribute', () => {
		expectMatrix(parseTransform(null), [1, 0, 0, 1, 0, 0]);
	});
	it('parses rotate about the origin and about a point', () => {
		expectMatrix(parseTransform('rotate(90)'), [0, 1, -1, 0, 0, 0]);
		// rotate(90 5 5) = translate(5,5) rotate(90) translate(-5,-5)
		expectMatrix(parseTransform('rotate(90 5 5)'), [0, 1, -1, 0, 10, 0]);
	});
	it('parses matrix and skewX', () => {
		expectMatrix(parseTransform('matrix(1 2 3 4 5 6)'), [1, 2, 3, 4, 5, 6]);
		expectMatrix(parseTransform('skewX(45)'), [1, 0, 1, 1, 0, 0]);
	});
	it('applies a mixed comma/space list left to right', () => {
		// translate then scale: a point p maps to T(S(p))
		expectMatrix(parseTransform('translate(10,20)  scale(2 , 3)'), [2, 0, 0, 3, 10, 20]);
		expectMatrix(parseTransform('scale(2) translate(10)'), [2, 0, 0, 2, 20, 0]);
	});
	it('multiply composes like SVG (outer first)', () => {
		expectMatrix(multiply([1, 0, 0, 1, 10, 0], [2, 0, 0, 2, 0, 0]), [2, 0, 0, 2, 10, 0]);
	});
});

describe('extractSvgPaths', () => {
	it('extracts a path with nested group transforms', () => {
		const paths = extractSvgPaths(
			svg(
				'<g transform="translate(10,0)"><g transform="scale(2)"><path id="p" d="M0 0 L1 0"/></g></g>'
			)
		);
		expect(paths).toHaveLength(1);
		expect(paths[0].id).toBe('p');
		expect(paths[0].d).toBe('M0 0 L1 0');
		expectMatrix(paths[0].matrix, [2, 0, 0, 2, 10, 0]);
	});

	it('converts primitives to path data', () => {
		const paths = extractSvgPaths(
			svg(
				'<rect id="r" x="0" y="0" width="10" height="5"/>' +
					'<circle id="c" cx="0" cy="0" r="5"/>' +
					'<ellipse id="e" cx="0" cy="0" rx="5" ry="2"/>' +
					'<line id="l" x1="0" y1="0" x2="3" y2="4"/>' +
					'<polyline id="pl" points="0,0 1,1 2,0"/>' +
					'<polygon id="pg" points="0 0 1 1 2 0"/>'
			)
		);
		const byId = Object.fromEntries(paths.map((p) => [p.id, p.d]));
		expect(coords(byId.r)).toEqual([0, 0, 10, 0, 10, 5, 0, 5]);
		expect(byId.r).toMatch(/Z\s*$/i);
		expect(byId.c).toMatch(/A/);
		expect(byId.c).toMatch(/Z\s*$/i);
		expect(byId.e).toMatch(/A/);
		expect(coords(byId.l)).toEqual([0, 0, 3, 4]);
		expect(byId.pl).not.toMatch(/Z/i);
		expect(coords(byId.pl)).toEqual([0, 0, 1, 1, 2, 0]);
		expect(byId.pg).toMatch(/Z\s*$/i);
	});

	it('draws rounded rects with arcs', () => {
		const [rect] = extractSvgPaths(svg('<rect width="10" height="10" rx="2"/>'));
		expect(rect.d.match(/A/g)).toHaveLength(4);
	});

	it('applies the root viewBox scale', () => {
		const [path] = extractSvgPaths(
			svg('<path d="M0 0 L1 1"/>', 'width="200" height="100" viewBox="0 0 100 50"')
		);
		expectMatrix(path.matrix, [2, 0, 0, 2, 0, 0]);
	});

	it('offsets by a non-zero viewBox origin', () => {
		const [path] = extractSvgPaths(svg('<path d="M0 0 L1 1"/>', 'viewBox="10 20 100 50"'));
		expectMatrix(path.matrix, [1, 0, 0, 1, -10, -20]);
	});

	it('resolves a local use and ignores an external one', () => {
		const paths = extractSvgPaths(
			svg(
				'<defs><path id="shape" d="M0 0 L5 0"/></defs>' +
					'<use href="#shape" x="3" y="4" transform="scale(2)"/>' +
					'<use href="https://evil.example/x.svg#shape"/>' +
					'<use xlink:href="#shape"/>'
			)
		);
		expect(paths).toHaveLength(2);
		// scale(2) then translate(3,4) inside it
		expectMatrix(paths[0].matrix, [2, 0, 0, 2, 6, 8]);
		expectMatrix(paths[1].matrix, [1, 0, 0, 1, 0, 0]);
		expect(new Set(paths.map((p) => p.id)).size).toBe(2);
	});

	it('ignores script, foreignObject, image, style, defs and hidden content', () => {
		const paths = extractSvgPaths(
			svg(
				'<script>alert(1)</script>' +
					'<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>' +
					'<image href="https://evil.example/a.png" width="10" height="10"/>' +
					'<style>path{}</style>' +
					'<defs><path d="M0 0 L9 9"/></defs>' +
					'<clipPath><rect width="3" height="3"/></clipPath>' +
					'<path d="M0 0 L1 1" display="none"/>' +
					'<g style="display: none"><path d="M0 0 L2 2"/></g>' +
					'<path id="keep" d="M0 0 L1 0" onload="alert(1)"/>'
			)
		);
		expect(paths.map((p) => p.id)).toEqual(['keep']);
	});

	it('gives every path a unique id, even with duplicate or missing ids', () => {
		const paths = extractSvgPaths(
			svg('<path id="a" d="M0 0 L1 0"/><path id="a" d="M0 0 L2 0"/><path d="M0 0 L3 0"/>')
		);
		const ids = paths.map((p) => p.id);
		expect(new Set(ids).size).toBe(3);
		expect(ids[0]).toBe('a');
	});

	it('does not loop forever on a self-referencing use', () => {
		const paths = extractSvgPaths(svg('<g id="g"><path d="M0 0 L1 0"/><use href="#g"/></g>'));
		expect(paths.length).toBeGreaterThanOrEqual(1);
		expect(paths.length).toBeLessThan(10);
	});

	it('throws TemplateParseError for malformed XML', () => {
		expect(() => extractSvgPaths('<svg><path d="M0 0"</svg>')).toThrow(TemplateParseError);
	});

	it('throws TemplateParseError for a non-SVG root', () => {
		expect(() => extractSvgPaths('<html xmlns="http://www.w3.org/1999/xhtml"/>')).toThrow(
			TemplateParseError
		);
	});

	it('throws TemplateParseError for an SVG with no drawable paths', () => {
		expect(() => extractSvgPaths(svg('<text>hi</text>'))).toThrow(TemplateParseError);
		expect(() => extractSvgPaths(svg('<path d=""/>'))).toThrow(TemplateParseError);
	});
});
