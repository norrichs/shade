import { deepClone } from '#lib/deep-clone.js';
/** Pure list operations for the multi-GCS editor. Each returns a new array. */
import type { GcsBlend, ShapeConfig } from '#lib/types.js';
import { isReflectedSymmetry, radialUnitAngle } from '#lib/geometry/radial-shape.js';
import {
	generateDefaultAsymmetricShapeConfig,
	generateDefaultRadialShapeConfig
} from '#lib/shades-config.js';
import { neighborPointMatch, radialEndLock, type LimitFunction } from './path-editor';

/** Insert a copy of `list[index]` right after it, as a non-primary, unpinned GCS. */
export const addGcs = (list: ShapeConfig[], index: number): ShapeConfig[] => {
	const source = list[index];
	if (!source) return list;
	const maxId = list.reduce((max, s) => Math.max(max, s.id ?? 0), 0);
	const copy: ShapeConfig = {
		...deepClone(source),
		isPrimary: false,
		level: undefined,
		id: maxId + 1
	};
	return [...list.slice(0, index + 1), copy, ...list.slice(index + 1)];
};

/** Remove `list[index]`; the last remaining GCS can't be deleted. */
export const deleteGcs = (list: ShapeConfig[], index: number): ShapeConfig[] => {
	if (list.length <= 1 || !list[index]) return list;
	const wasPrimary = !!list[index].isPrimary;
	const out = list.filter((_, i) => i !== index);
	if (!wasPrimary || out.some((s) => s.isPrimary)) return out;
	return out.map((s, i) => (i === 0 ? { ...s, isPrimary: true } : s));
};

/** Swap with the neighbour in direction `dir`; no-op at the ends. */
export const moveGcs = (list: ShapeConfig[], index: number, dir: -1 | 1): ShapeConfig[] => {
	const target = index + dir;
	if (!list[index] || target < 0 || target >= list.length) return list;
	const out = [...list];
	[out[index], out[target]] = [out[target], out[index]];
	return out;
};

export const setPrimary = (list: ShapeConfig[], index: number): ShapeConfig[] =>
	list.map((s, i) => ({ ...s, isPrimary: i === index }));

/** `undefined` clears the pin so the level is auto-placed again. */
export const setGcsLevel = (
	list: ShapeConfig[],
	index: number,
	level: number | undefined
): ShapeConfig[] => list.map((s, i) => (i === index ? { ...s, level } : s));

/** Set how `list[index]` blends toward the next GCS. */
export const setGcsBlend = (list: ShapeConfig[], index: number, blend: GcsBlend): ShapeConfig[] =>
	list.map((s, i) => (i === index ? { ...s, blend: deepClone(blend) } : s));

/** Give every transition the same blend (each GCS gets its own copy). */
export const setAllGcsBlends = (list: ShapeConfig[], blend: GcsBlend): ShapeConfig[] =>
	list.map((s) => ({ ...s, blend: deepClone(blend) }));

type Symmetry = ShapeConfig['symmetry'];

/**
 * Every symmetry but `asymmetric` authors one wedge between two rays: the run
 * starts on the +y ray and ends on the ray at the unit angle (toward −x).
 * `lateral` is the n = 1 reflected case, so its wedge is π and both ends sit
 * on the mirror axis (y).
 */
const isWedgeSymmetry = (symmetry: Symmetry) => symmetry !== 'asymmetric';

/** The angle the authored run spans, or undefined for an asymmetric loop. */
export const gcsSymmetryWedge = (
	shape: Pick<ShapeConfig, 'symmetry' | 'symmetryNumber'>
): number | undefined => (isWedgeSymmetry(shape.symmetry) ? radialUnitAngle(shape) : undefined);

/**
 * The GCS editor's limits. Wedge symmetries pin their end anchors to the wedge
 * rays; reflected ones (`lateral`, `radial-lateral`) leave the two radii free.
 */
export const gcsEndLimits = (
	shape: Pick<ShapeConfig, 'symmetry' | 'symmetryNumber'>
): LimitFunction[] => {
	const wedge = gcsSymmetryWedge(shape);
	if (wedge === undefined) return [neighborPointMatch];
	return [
		radialEndLock(wedge, { coupleRadius: !isReflectedSymmetry(shape.symmetry) }),
		neighborPointMatch
	];
};

/**
 * Switch a shape's symmetry. Moving between a wedge run and an asymmetric
 * loop, or across reflected/unreflected (half wedge vs whole), needs a rebuild
 * from the matching default; anything else is a relabel. Lateral rebuilds as
 * a half circle (n = 1); radial and radial-lateral need at least 3 repeats.
 */
export const changeGcsSymmetry = (shape: ShapeConfig, symmetry: Symmetry): ShapeConfig => {
	if (symmetry === shape.symmetry) return shape;
	const wasWedge = isWedgeSymmetry(shape.symmetry);
	const isWedge = isWedgeSymmetry(symmetry);
	const reflectionChanged = isReflectedSymmetry(shape.symmetry) !== isReflectedSymmetry(symmetry);
	const lateralChanged = (shape.symmetry === 'lateral') !== (symmetry === 'lateral');
	if (wasWedge === isWedge && !reflectionChanged && !lateralChanged) {
		return { ...shape, symmetry };
	}
	// A rebuild replaces the curves, not the shape's identity or placement.
	const { id, isPrimary, level, blend } = shape;
	const kept = { id, isPrimary, level, blend };
	if (!isWedge) {
		return { ...generateDefaultAsymmetricShapeConfig(shape.sampleMethod), ...kept, symmetry };
	}
	const repeats = symmetry === 'lateral' ? 1 : Math.max(3, shape.symmetryNumber);
	return { ...generateDefaultRadialShapeConfig(repeats, shape.sampleMethod, symmetry), ...kept };
};
