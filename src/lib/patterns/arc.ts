import type { ArcPathSegment, LinePathSegment, Point } from '#lib/types.js';

/**
 * SVG elliptical-arc helpers, so arcs (`A` segments) can be mapped, sampled and
 * measured instead of being treated as a straight chord.
 */

export type ArcCenterParams = {
	cx: number;
	cy: number;
	rx: number;
	ry: number;
	phi: number;
	/** Start angle, radians, in the ellipse's own frame. */
	theta1: number;
	/** Signed sweep, radians: positive is the SVG sweep-flag 1 direction. */
	dTheta: number;
};

const vectorAngle = (ux: number, uy: number, vx: number, vy: number): number => {
	const sign = ux * vy - uy * vx < 0 ? -1 : 1;
	const dot = ux * vx + uy * vy;
	const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
	return sign * Math.acos(Math.max(-1, Math.min(1, dot / len)));
};

/**
 * SVG endpoint parametrisation → centre parametrisation (SVG 1.1 F.6.5).
 * Returns null for a degenerate arc (coincident endpoints or a zero radius),
 * which SVG draws as nothing or as a straight line.
 */
export const arcCenterParams = (from: Point, seg: ArcPathSegment): ArcCenterParams | null => {
	const [, rxIn, ryIn, rotationDeg, largeArc, sweep, x2, y2] = seg;
	const { x: x1, y: y1 } = from;
	if (x1 === x2 && y1 === y2) return null;
	let rx = Math.abs(rxIn);
	let ry = Math.abs(ryIn);
	if (rx === 0 || ry === 0) return null;
	const phi = (rotationDeg * Math.PI) / 180;
	const cos = Math.cos(phi);
	const sin = Math.sin(phi);
	const dx = (x1 - x2) / 2;
	const dy = (y1 - y2) / 2;
	const x1p = cos * dx + sin * dy;
	const y1p = -sin * dx + cos * dy;
	const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
	if (lambda > 1) {
		const s = Math.sqrt(lambda);
		rx *= s;
		ry *= s;
	}
	const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
	const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
	const coef = (largeArc !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, num / den));
	const cxp = (coef * rx * y1p) / ry;
	const cyp = (-coef * ry * x1p) / rx;
	const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
	const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
	const ux = (x1p - cxp) / rx;
	const uy = (y1p - cyp) / ry;
	const vx = (-x1p - cxp) / rx;
	const vy = (-y1p - cyp) / ry;
	const theta1 = vectorAngle(1, 0, ux, uy);
	let dTheta = vectorAngle(ux, uy, vx, vy);
	if (!sweep && dTheta > 0) dTheta -= 2 * Math.PI;
	if (sweep && dTheta < 0) dTheta += 2 * Math.PI;
	return { cx, cy, rx, ry, phi, theta1, dTheta };
};

/** The point at fraction `t` (0..1) of an arc's sweep. */
export const arcPointAt = (params: ArcCenterParams, t: number): Point => {
	const { cx, cy, rx, ry, phi, theta1, dTheta } = params;
	const theta = theta1 + dTheta * t;
	const cos = Math.cos(phi);
	const sin = Math.sin(phi);
	return {
		x: cx + rx * cos * Math.cos(theta) - ry * sin * Math.sin(theta),
		y: cy + rx * sin * Math.cos(theta) + ry * cos * Math.sin(theta)
	};
};

/**
 * `samples` points along an arc, excluding its start and including its end.
 * A degenerate arc yields just its endpoint.
 */
export const sampleArc = (from: Point, seg: ArcPathSegment, samples: number): Point[] => {
	const end = { x: seg[6], y: seg[7] };
	const params = arcCenterParams(from, seg);
	if (!params) return [end];
	const points: Point[] = [];
	for (let i = 1; i < samples; i += 1) points.push(arcPointAt(params, i / samples));
	points.push(end);
	return points;
};

/**
 * The circular arc from `p0` through `pm` to `p1`, as an SVG `A` segment
 * (drawn from the current point `p0`). Collinear points give a straight `L`.
 */
export const arcThroughPoints = (
	p0: Point,
	pm: Point,
	p1: Point
): ArcPathSegment | LinePathSegment => {
	const ax = pm.x - p0.x;
	const ay = pm.y - p0.y;
	const bx = p1.x - p0.x;
	const by = p1.y - p0.y;
	const d = 2 * (ax * by - ay * bx);
	const scale = Math.max(Math.hypot(ax, ay), Math.hypot(bx, by));
	if (scale === 0 || Math.abs(d) < 1e-12 * scale * scale) return ['L', p1.x, p1.y];
	const a2 = ax * ax + ay * ay;
	const b2 = bx * bx + by * by;
	// Centre relative to p0.
	const ux = (by * a2 - ay * b2) / d;
	const uy = (ax * b2 - bx * a2) / d;
	const r = Math.hypot(ux, uy);
	// Turning direction p0 → pm → p1: a positive cross is SVG sweep-flag 1.
	const sweep = d > 0 ? 1 : 0;
	// Major arc when pm and the centre lie on the same side of the chord.
	const sidePm = bx * ay - by * ax;
	const sideC = bx * uy - by * ux;
	const large = sidePm * sideC > 0 ? 1 : 0;
	return ['A', r, r, 0, large, sweep, p1.x, p1.y];
};
