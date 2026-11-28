import { generateTempId } from '#lib/id-handler.js';
import {
	defaultCrossSection,
	secondEdgeCurveConfig,
	defaultEdgeConfig
} from '../curve-definitions';

import type { VerticesConfig, PolyhedronConfig, VertexIndex, CurveIndex } from '../types';

// Regular pentagon, radius 50, in the XY plane (z = 0), first vertex on +Y.
const pPentagon: VerticesConfig = [
	{ x: 0, y: 50, z: 0 },
	{ x: -47.55283, y: 15.45085, z: 0 },
	{ x: -29.38926, y: -40.45085, z: 0 },
	{ x: 29.38926, y: -40.45085, z: 0 },
	{ x: 47.55283, y: 15.45085, z: 0 }
];

const pentagon: PolyhedronConfig<undefined, VertexIndex, CurveIndex, CurveIndex> = {
	name: 'Regular Pentagon',
	id: generateTempId('cfg'),
	crossSectionCurves: [defaultCrossSection],
	edgeCurves: [secondEdgeCurveConfig],
	vertices: pPentagon,
	transform: 'inherit',
	polygons: [
		{
			name: 'pentagon0',
			id: generateTempId('cfg'),
			edges: [
				{ ...defaultEdgeConfig, vertex1: 0 },
				{ ...defaultEdgeConfig, vertex1: 1 },
				{ ...defaultEdgeConfig, vertex1: 2 },
				{ ...defaultEdgeConfig, vertex1: 3 },
				{ ...defaultEdgeConfig, vertex1: 4 }
			]
		}
	]
};

export default pentagon;
