/**
 * Least-squares handles for one cubic segment, with its end points and end
 * tangent directions fixed (Schneider, "An Algorithm for Automatically Fitting
 * Digitized Curves", Graphics Gems 1990). Only the two handle lengths are
 * solved for, so the result keeps whatever tangents the caller chose, which is
 * how automatch keeps smooth joints collinear.
 */
import type { Vec } from '../outline';

const EPS = 1e-12;

export const bezierPoint = (p0: Vec, p1: Vec, p2: Vec, p3: Vec, u: number): Vec => {
	const v = 1 - u;
	const b0 = v * v * v;
	const b1 = 3 * v * v * u;
	const b2 = 3 * v * u * u;
	const b3 = u * u * u;
	return {
		x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
		y: b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y
	};
};

/** `n` points evenly spaced in the curve parameter, both ends included. */
export const sampleBezier = (p: [Vec, Vec, Vec, Vec], n: number): Vec[] => {
	if (n <= 1) return [{ ...p[0] }];
	return Array.from({ length: n }, (_, i) => bezierPoint(...p, i / (n - 1)));
};

const derivative = (p0: Vec, p1: Vec, p2: Vec, p3: Vec, u: number): Vec => {
	const v = 1 - u;
	return {
		x: 3 * (v * v * (p1.x - p0.x) + 2 * v * u * (p2.x - p1.x) + u * u * (p3.x - p2.x)),
		y: 3 * (v * v * (p1.y - p0.y) + 2 * v * u * (p2.y - p1.y) + u * u * (p3.y - p2.y))
	};
};

const secondDerivative = (p0: Vec, p1: Vec, p2: Vec, p3: Vec, u: number): Vec => ({
	x: 6 * ((1 - u) * (p2.x - 2 * p1.x + p0.x) + u * (p3.x - 2 * p2.x + p1.x)),
	y: 6 * ((1 - u) * (p2.y - 2 * p1.y + p0.y) + u * (p3.y - 2 * p2.y + p1.y))
});

const normalize = (v: Vec): Vec => {
	const l = Math.hypot(v.x, v.y);
	return l > EPS ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
};

const chordParams = (samples: Vec[]): number[] => {
	const u = [0];
	for (let i = 1; i < samples.length; i++) {
		const dx = samples[i].x - samples[i - 1].x;
		const dy = samples[i].y - samples[i - 1].y;
		u.push(u[i - 1] + Math.sqrt(dx * dx + dy * dy));
	}
	const total = u[u.length - 1];
	return total > EPS ? u.map((v) => v / total) : u.map((_, i) => i / Math.max(1, u.length - 1));
};

const solveAlphas = (
	samples: Vec[],
	u: number[],
	p0: Vec,
	p3: Vec,
	t1: Vec,
	t2: Vec
): [number, number] => {
	const chord = Math.hypot(p3.x - p0.x, p3.y - p0.y);
	const fallback: [number, number] = [chord / 3, chord / 3];
	let c00 = 0;
	let c01 = 0;
	let c11 = 0;
	let x0 = 0;
	let x1 = 0;
	for (let i = 0; i < samples.length; i++) {
		const v = 1 - u[i];
		const b0 = v * v * v;
		const b1 = 3 * v * v * u[i];
		const b2 = 3 * v * u[i] * u[i];
		const b3 = u[i] * u[i] * u[i];
		const a1 = { x: t1.x * b1, y: t1.y * b1 };
		const a2 = { x: t2.x * b2, y: t2.y * b2 };
		c00 += a1.x * a1.x + a1.y * a1.y;
		c01 += a1.x * a2.x + a1.y * a2.y;
		c11 += a2.x * a2.x + a2.y * a2.y;
		// The residual with both handles collapsed onto their anchors.
		const rx = samples[i].x - (p0.x * (b0 + b1) + p3.x * (b2 + b3));
		const ry = samples[i].y - (p0.y * (b0 + b1) + p3.y * (b2 + b3));
		x0 += rx * a1.x + ry * a1.y;
		x1 += rx * a2.x + ry * a2.y;
	}
	const det = c00 * c11 - c01 * c01;
	if (Math.abs(det) < EPS) return fallback;
	const alpha1 = (x0 * c11 - x1 * c01) / det;
	const alpha2 = (c00 * x1 - c01 * x0) / det;
	// A handle pointing backwards (or vanishing) means the tangents don't suit
	// these samples; a third of the chord is the safe, conventional length.
	const floor = chord * 1e-6;
	if (!(alpha1 > floor) || !(alpha2 > floor)) return fallback;
	return [alpha1, alpha2];
};

const reparameterize = (samples: Vec[], u: number[], p: [Vec, Vec, Vec, Vec]): number[] =>
	u.map((ui, i) => {
		const q = bezierPoint(...p, ui);
		const d1 = derivative(...p, ui);
		const d2 = secondDerivative(...p, ui);
		const dx = q.x - samples[i].x;
		const dy = q.y - samples[i].y;
		const numerator = dx * d1.x + dy * d1.y;
		const denominator = d1.x * d1.x + d1.y * d1.y + dx * d2.x + dy * d2.y;
		if (Math.abs(denominator) < EPS) return ui;
		const next = ui - numerator / denominator;
		return Number.isFinite(next) ? Math.min(Math.max(next, 0), 1) : ui;
	});

const errors = (samples: Vec[], u: number[], p: [Vec, Vec, Vec, Vec]) => {
	let max = 0;
	let sum = 0;
	samples.forEach((s, i) => {
		const q = bezierPoint(...p, u[i]);
		const d2 = (q.x - s.x) * (q.x - s.x) + (q.y - s.y) * (q.y - s.y);
		max = Math.max(max, d2);
		sum += d2;
	});
	return {
		maxError: Math.sqrt(max),
		rmsError: samples.length ? Math.sqrt(sum / samples.length) : 0
	};
};

/**
 * Handles for the cubic from `p0` to `p3` that best fit `samples` (ordered
 * from p0 to p3). `tan0` points from p0 into the segment, `tan3` from p3 back
 * into it. Never returns NaN.
 */
export const fitHandles = (
	samples: Vec[],
	p0: Vec,
	p3: Vec,
	tan0: Vec,
	tan3: Vec,
	opts: { reparamIterations?: number } = {}
): { p1: Vec; p2: Vec; maxError: number; rmsError: number } => {
	const chord = Math.hypot(p3.x - p0.x, p3.y - p0.y);
	let t1 = normalize(tan0);
	let t2 = normalize(tan3);
	// Without a usable tangent, aim the handle along the chord.
	const along = normalize({ x: p3.x - p0.x, y: p3.y - p0.y });
	if (t1.x === 0 && t1.y === 0) t1 = along;
	if (t2.x === 0 && t2.y === 0) t2 = { x: -along.x, y: -along.y };

	const build = ([a1, a2]: [number, number]): [Vec, Vec, Vec, Vec] => [
		p0,
		{ x: p0.x + t1.x * a1, y: p0.y + t1.y * a1 },
		{ x: p3.x + t2.x * a2, y: p3.y + t2.y * a2 },
		p3
	];

	if (samples.length < 3 || chord < EPS) {
		const p = build([chord / 3, chord / 3]);
		const u = chordParams(samples);
		return { p1: p[1], p2: p[2], ...errors(samples, u, p) };
	}

	let u = chordParams(samples);
	let p = build(solveAlphas(samples, u, p0, p3, t1, t2));
	let best = { p, ...errors(samples, u, p) };
	for (let k = 0; k < (opts.reparamIterations ?? 4); k++) {
		u = reparameterize(samples, u, p);
		p = build(solveAlphas(samples, u, p0, p3, t1, t2));
		const e = errors(samples, u, p);
		if (e.rmsError <= best.rmsError) best = { p, ...e };
	}
	return { p1: best.p[1], p2: best.p[2], maxError: best.maxError, rmsError: best.rmsError };
};
