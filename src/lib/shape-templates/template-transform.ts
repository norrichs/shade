/**
 * Where a template sits in an editor.
 *
 * The transform lives in the editor's DISPLAY space (what's on screen, y down),
 * about the template's own bounds centre: scale along the template's axes,
 * then rotate, then move the centre to (x, y). Automatch works in MODEL space,
 * so `outlineToModel` takes the editor's display→model conversion (the flipY
 * reflection, or identity).
 */
import { mapOutline, type Outline, type Rect, type Vec } from './outline';

export type TemplateTransform = {
	x: number;
	y: number;
	scaleX: number;
	scaleY: number;
	/** Degrees, clockwise on screen (SVG convention). */
	rotation: number;
};

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export const templateToDisplay = (t: TemplateTransform, centre: Vec) => {
	const cos = Math.cos(radians(t.rotation));
	const sin = Math.sin(radians(t.rotation));
	return (p: Vec): Vec => {
		const sx = (p.x - centre.x) * t.scaleX;
		const sy = (p.y - centre.y) * t.scaleY;
		return { x: cos * sx - sin * sy + t.x, y: sin * sx + cos * sy + t.y };
	};
};

export const displayToTemplate = (t: TemplateTransform, centre: Vec) => {
	const cos = Math.cos(radians(t.rotation));
	const sin = Math.sin(radians(t.rotation));
	const safe = (s: number) => (Math.abs(s) > 1e-12 ? s : 1e-12);
	return (p: Vec): Vec => {
		const dx = p.x - t.x;
		const dy = p.y - t.y;
		return {
			x: (cos * dx + sin * dy) / safe(t.scaleX) + centre.x,
			y: (-sin * dx + cos * dy) / safe(t.scaleY) + centre.y
		};
	};
};

export const boundsCentre = (bounds: Rect): Vec => ({
	x: bounds.x + bounds.width / 2,
	y: bounds.y + bounds.height / 2
});

/** Centred in the content, proportionally scaled to `margin` of the tighter axis, unrotated. */
export const fitTemplateTransform = (
	bounds: Rect,
	contentBounds: { left: number; top: number; width: number; height: number },
	margin = 0.9
): TemplateTransform => {
	const ratios = [
		bounds.width > 0 ? contentBounds.width / bounds.width : Infinity,
		bounds.height > 0 ? contentBounds.height / bounds.height : Infinity
	];
	const fit = Math.min(...ratios);
	const scale = Number.isFinite(fit) ? fit * margin : 1;
	return {
		x: contentBounds.left + contentBounds.width / 2,
		y: contentBounds.top + contentBounds.height / 2,
		scaleX: scale,
		scaleY: scale,
		rotation: 0
	};
};

/** A template-space outline, as placed on screen, in the editor's model coordinates. */
export const outlineToModel = (
	o: Outline,
	t: TemplateTransform,
	centre: Vec,
	displayToModel: (p: Vec) => Vec
): Outline => {
	const toDisplay = templateToDisplay(t, centre);
	return mapOutline(o, (p) => displayToModel(toDisplay(p)));
};

/**
 * Centres the template in the content and rescales it to fit, keeping its
 * rotation and its X:Y scale ratio (Reset is `fitTemplateTransform`).
 */
export const fitKeepingShape = (
	t: TemplateTransform,
	bounds: Rect,
	contentBounds: { left: number; top: number; width: number; height: number },
	margin = 0.9
): TemplateTransform => {
	const centre = boundsCentre(bounds);
	const place = templateToDisplay({ ...t, x: 0, y: 0 }, centre);
	const corners = [
		{ x: bounds.x, y: bounds.y },
		{ x: bounds.x + bounds.width, y: bounds.y },
		{ x: bounds.x + bounds.width, y: bounds.y + bounds.height },
		{ x: bounds.x, y: bounds.y + bounds.height }
	].map(place);
	const width = Math.max(...corners.map((p) => p.x)) - Math.min(...corners.map((p) => p.x));
	const height = Math.max(...corners.map((p) => p.y)) - Math.min(...corners.map((p) => p.y));
	const ratios = [
		width > 0 ? contentBounds.width / width : Infinity,
		height > 0 ? contentBounds.height / height : Infinity
	];
	const fit = Math.min(...ratios);
	const factor = Number.isFinite(fit) ? fit * margin : 1;
	return {
		...t,
		x: contentBounds.left + contentBounds.width / 2,
		y: contentBounds.top + contentBounds.height / 2,
		scaleX: t.scaleX * factor,
		scaleY: t.scaleY * factor
	};
};
