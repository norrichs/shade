import { generateDepthCurve, generateSilhouette } from '../generate-shape';
import { generateLevel, resolveDepthBaseline } from '../generate-level';
import type { PrototypeAt } from '../gcs/gcs-blend';
import type { DepthCurveConfig, LevelConfig, LevelOffset, SilhouetteConfig } from '../types';
import type { ReachAt } from './spine-placement';

/**
 * How far the globule's ring at silhouette fraction t reaches along the bend axis
 * d = (cos angle, sin angle, 0): `plus` toward +d, `minus` toward -d.
 *
 * The ring is built like `divideCurvePath` builds it, centred on the axis (z = 0).
 * Level offset scales are applied at their largest, which is conservative; offset
 * rotations are ignored.
 */
export const makeReachAt = ({
	silhouetteConfig,
	depthCurveConfig,
	prototypeAt,
	levelConfig,
	angle
}: {
	silhouetteConfig: SilhouetteConfig;
	depthCurveConfig: DepthCurveConfig;
	prototypeAt: PrototypeAt;
	levelConfig: LevelConfig;
	angle: number;
}): ReachAt => {
	const silhouette = generateSilhouette(silhouetteConfig);
	const depthCurve = generateDepthCurve(depthCurveConfig);
	const depthBaseline = resolveDepthBaseline(depthCurveConfig);
	const offsetScale = Math.max(
		...levelConfig.levelOffsets.map((o) => Math.max(o.scaleX, o.scaleY))
	);
	const dx = Math.cos(angle);
	const dy = Math.sin(angle);

	return (t) => {
		const silhouetteValue = silhouette.getPointAt(t);
		const offset: LevelOffset = {
			x: 0,
			y: 0,
			z: 0,
			rotX: 0,
			rotY: 0,
			rotZ: 0,
			scaleX: silhouetteValue.x * 2 * offsetScale,
			scaleY: silhouetteValue.x * 2 * offsetScale,
			depth: depthCurve.getPointAt(t).x / depthBaseline
		};
		const level = generateLevel(offset, prototypeAt(t), 0);
		let plus = 0;
		let minus = 0;
		for (const v of level.vertices) {
			const along = v.x * dx + v.y * dy;
			plus = Math.max(plus, along);
			minus = Math.max(minus, -along);
		}
		return { plus, minus };
	};
};
