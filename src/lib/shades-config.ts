import { LABEL_MM_DEFAULTS } from '#lib/cut-pattern/label-units.js';
import type {
	CutoutConfig,
	PatternConfig,
	PatternViewConfig,
	TiledPatternConfig,
	BandConfig,
	CurveSampleMethod,
	DepthCurveConfig,
	LevelConfig,
	RenderConfig,
	GlobuleConfig,
	ShapeConfig,
	SilhouetteConfig,
	SpineCurveConfig,
	StrutConfig,
	TabStyle,
	SuperGlobuleConfig,
	SubGlobuleConfig,
	GlobulePatternConfig,
	CircleHolesFillConfig,
	OutlinedPatternConfig,
	RecombinatoryRecurrence,
	TiledPattern,
	PatternScale
} from '#lib/types.js';
import { DEFAULT_DEPTH_CURVE_BASELINE } from './types';
import type { EndCapConfig } from './geometry/end-caps';
import { rad } from './util';
import { generateTempId, GLOBULE_CONFIG, SUPER_GLOBULE_CONFIG } from './id-handler';
import { degToRad, mmFromInches } from './patterns/utils';
import { defaultProjectionConfig } from './projection-geometry/configs';
import { radialUnitAngle } from './geometry/radial-shape';
import type { PanelHoleConfig } from './cut-pattern/generate-panel-pattern';
import type { DistributionConfig } from '../components/cut-pattern/distribute-panels';
import type { VoronoiConfig } from './voronoi/types';
import { defaultCrossSection } from './projection-geometry/curve-definitions';

const defaultEndCapConfig = (): EndCapConfig => ({
	enabled: true,
	topCap: true,
	bottomCap: true,
	capOffset: 0
});

const defaultSilhouetteConfig = (): SilhouetteConfig => ({
	type: 'SilhouetteConfig',
	curves: [
		{
			type: 'BezierConfig',
			points: [
				{ type: 'PointConfig2', x: 0, y: 65 },
				{ type: 'PointConfig2', x: 85, y: 65 },
				{ type: 'PointConfig2', x: 20, y: -100 },
				{ type: 'PointConfig2', x: 0, y: -65 }
			]
		}
	]
});

const defaultDepthCurveConfig = (): DepthCurveConfig => ({
	type: 'DepthCurveConfig',
	depthCurveBaseline: DEFAULT_DEPTH_CURVE_BASELINE,
	curves: [
		{
			type: 'BezierConfig',
			points: [
				{ type: 'PointConfig2', x: 100, y: -100 },
				{ type: 'PointConfig2', x: 100, y: -75 },
				{ type: 'PointConfig2', x: 100, y: 75 },
				{ type: 'PointConfig2', x: 100, y: 100 }
			]
		}
	]
});

/** A straight spine (u = 0) running the silhouette's height, handles at 1/3 and 2/3. */
export const straightSpineFor = (silhouette: SilhouetteConfig): SpineCurveConfig => {
	const first = silhouette.curves[0].points[0].y;
	const lastCurve = silhouette.curves[silhouette.curves.length - 1];
	const last = lastCurve.points[3].y;
	const at = (t: number) => first + (last - first) * t;
	return {
		type: 'SpineCurveConfig',
		id: generateTempId('cfg'),
		angle: 0,
		curves: [
			{
				type: 'BezierConfig',
				points: [
					{ type: 'PointConfig2', x: 0, y: first },
					{ type: 'PointConfig2', x: 0, y: at(1 / 3) },
					{ type: 'PointConfig2', x: 0, y: at(2 / 3) },
					{ type: 'PointConfig2', x: 0, y: last }
				]
			}
		]
	};
};

export const generateDefaultAsymmetricShapeConfig = (
	sampleMethod: CurveSampleMethod
): ShapeConfig => {
	return {
		type: 'ShapeConfig',
		symmetry: 'asymmetric',
		symmetryNumber: 1,
		sampleMethod,
		curves: [
			{
				type: 'BezierConfig',
				points: [
					{ type: 'PointConfig2', x: 100, y: 100 },
					{ type: 'PointConfig2', x: 100, y: 50 },
					{ type: 'PointConfig2', x: 100, y: -50 },
					{ type: 'PointConfig2', x: 100, y: -100 }
				]
			},
			{
				type: 'BezierConfig',
				points: [
					{ type: 'PointConfig2', x: 100, y: -100 },
					{ type: 'PointConfig2', x: 50, y: -100 },
					{ type: 'PointConfig2', x: -50, y: -100 },
					{ type: 'PointConfig2', x: -100, y: -100 }
				]
			},
			{
				type: 'BezierConfig',
				points: [
					{ type: 'PointConfig2', x: -100, y: -100 },
					{ type: 'PointConfig2', x: -100, y: -50 },
					{ type: 'PointConfig2', x: -100, y: 50 },
					{ type: 'PointConfig2', x: -100, y: 100 }
				]
			},
			{
				type: 'BezierConfig',
				points: [
					{ type: 'PointConfig2', x: -100, y: 100 },
					{ type: 'PointConfig2', x: -50, y: 100 },
					{ type: 'PointConfig2', x: 50, y: 100 },
					{ type: 'PointConfig2', x: 100, y: 100 }
				]
			}
		]
	};
};

export const generateDefaultRadialShapeConfig = (
	symmetryNumber: number,
	sampleMethod: CurveSampleMethod,
	symmetry: ShapeConfig['symmetry'] = 'radial'
): ShapeConfig => {
	// A reflected shape pairs the authored run with its mirror, so the run spans
	// half a wedge. Authoring a full wedge there would overshoot and never close.
	const segmentAngle = radialUnitAngle({ symmetry, symmetryNumber });
	return {
		type: 'ShapeConfig',
		symmetry,
		symmetryNumber,
		sampleMethod,
		curves: [
			{
				type: 'BezierConfig',
				points: [
					{ type: 'PointConfig2', x: 0, y: 100 },
					{
						type: 'PointConfig2',
						x: -Math.sin(segmentAngle / 6) * 100 * 1.5,
						y: Math.cos(segmentAngle / 6) * 100 * 1.5
					},
					{
						type: 'PointConfig2',
						x: -Math.sin((segmentAngle * 5) / 6) * 100 * 1.5,
						y: Math.cos((segmentAngle * 5) / 6) * 100 * 1.5
					},
					{
						type: 'PointConfig2',
						x: -Math.sin(segmentAngle) * 100,
						y: Math.cos(segmentAngle) * 100
					}
				]
			}
		]
	};
};

const defaultLevelConfig = (): LevelConfig => ({
	type: 'LevelConfig',
	// id: generateTempId(GENERAL_CONFIG),
	silhouetteSampleMethod: { method: 'divideCurve', divisions: 10 },
	levelPrototypeSampleMethod: 'curve',
	levelCount: 30,
	levelOffsets: [
		{
			x: 0,
			y: 0,
			z: 0,
			rotX: rad(0),
			rotY: rad(0),
			rotZ: rad(0),
			scaleX: 1,
			scaleY: 1,
			depth: 1
		}
	]
});

const initTabStyle = (style: TabStyle['style']): TabStyle => {
	const defaultTabStyles: { [key: string]: TabStyle } = {
		full: { style: 'full', direction: 'lesser' },
		trapezoid: { style: 'trapezoid', direction: 'lesser', width: { style: 'fixed', value: 5 } },
		'multi-facet-full': {
			style: 'multi-facet-full',
			direction: 'both',
			directionMulti: 1,
			footprint: 'strut'
		},
		'multi-facet-trapezoid': {
			style: 'multi-facet-trapezoid',
			direction: 'both',
			directionMulti: 1,
			footprint: 'strut',
			width: { style: 'fixed', value: 5 }
		}
	};
	return defaultTabStyles[style];
};

const defaultBandConfig = (): BandConfig => ({
	type: 'BandConfig',
	bandStyle: 'helical-right',
	offsetBy: 0,
	tabStyle: initTabStyle('trapezoid')
});

const defaultStrutConfig = (): StrutConfig => ({
	type: 'StrutConfig',
	tiling: 'helical-right',
	orientation: 'inside',
	radiate: 'hybrid',
	width: 5
});

const defaultRenderConfig = (): RenderConfig => ({
	type: 'RenderConfig',
	ranges: {
		rangeStyle: 'slice',
		bandStart: 0,
		bandCount: 0,
		facetStart: 0,
		facetCount: 0,
		levelStart: 0,
		levelCount: 1,
		strutStart: 0,
		strutCount: 0
	},
	show: {
		tabs: false,
		levels: false,
		bands: true,
		edges: false,
		patterns: true,
		struts: true
	}
});

const defaultScaleConfig: PatternScale = {
	unit: 'mm',
	unitPerSvgUnit: mmFromInches(1) / 20,
	quantity: Math.round(mmFromInches(24) * 10) / 10,
	secondary: {
		quantity: 24,
		unit: 'in'
	}
};

const defaultPanelHoleConfig: PanelHoleConfig = {
	holeDistribution: 'vertex',
	units: 'in',
	thickness: 0.47,
	count: 1,
	minimumInset: 5 / 16,
	vertexInset: 1 / 2,
	holeDiameter: 0.173,
	headDiameter: 0.361,
	nutDiameter: 5 / 16
};

const defaultDistributionConfig: DistributionConfig = {
	type: 'contiguous',
	panelOffset: 0,
	reAlignBands: true
};

export const tiledPatternConfigs: { [key: string]: TiledPatternConfig } = {
	'tiledHexPattern-1': {
		type: 'tiledHexPattern-1',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: true,
			endLooped: 0,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledGridPattern-0': {
		type: 'tiledGridPattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: true,
			endLooped: 0,
			variant: 'rect',
			dropEdgeSegments: false,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledPanelPattern-0': {
		type: 'tiledPanelPattern-0',
		tiling: 'triangle',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: true,
			endLooped: 0,
			variant: 'triangle-0',
			distributePanels: false,
			distributionOffset: -10,
			scaleConfig: defaultScaleConfig,
			panelHoleConfig: defaultPanelHoleConfig,
			distributionConfig: defaultDistributionConfig
		}
	},
	tiledShieldTesselationPattern: {
		type: 'tiledShieldTesselationPattern',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 1,
			endsMatched: true,
			endsTrimmed: true,
			endLooped: 0,
			variant: 'rect',
			aspectRatio: 4582.575695 / 7937.253933,
			skipEdges: 'not-last',
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledAsanohaPattern-1': {
		type: 'tiledAsanohaPattern-1',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			keepPartnerSeam: false,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledHexparquetPattern-0': {
		type: 'tiledHexparquetPattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			keepPartnerSeam: false,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledHexparquet2Pattern-0': {
		type: 'tiledHexparquet2Pattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			// Bands interlock along a zigzag seam and are cut apart, so each draws its whole outline.
			keepPartnerSeam: true,
			seamFlaps: 'stitched',
			seamDeviationThreshold: 0.1,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledHexparquet2bPattern-0': {
		type: 'tiledHexparquet2bPattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			// Bands interlock along a zigzag seam and are cut apart, so each draws its whole outline.
			keepPartnerSeam: true,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledAntalyaPattern-0': {
		type: 'tiledAntalyaPattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			// Bands interlock (A reaches into the neighbouring B) and are cut apart,
			// so each draws its whole outline through the partner's quads.
			keepPartnerSeam: true,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledFlowerOfLifePattern-0': {
		type: 'tiledFlowerOfLifePattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			endCaps: false,
			// Bands are cut apart, so each draws its whole outline, left seam included.
			keepPartnerSeam: true,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledSimpleHexPattern-0': {
		type: 'tiledSimpleHexPattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			// Bands interlock along a zigzag seam and are cut apart, so each draws its whole outline.
			keepPartnerSeam: true,
			endTermination: 'smoothed',
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledBoxPattern-0': {
		type: 'tiledBoxPattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledBowtiePattern-0': {
		type: 'tiledBowtiePattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledCarnationPattern-0': {
		type: 'tiledCarnationPattern-0',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			scaleConfig: defaultScaleConfig
		}
	},
	'tiledCarnationPattern-1': {
		type: 'tiledCarnationPattern-1',
		tiling: 'quadrilateral',
		config: {
			rowCount: 1,
			columnCount: 1,
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 3,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			scaleConfig: defaultScaleConfig
		}
	},
	'bandedBranchedPattern-0': {
		type: 'bandedBranchedPattern-0',
		tiling: 'band',
		config: {
			dynamicStroke: 'quadWidth',
			dynamicStrokeEasing: 'linear',
			dynamicStrokeMin: 1,
			dynamicStrokeMax: 5,
			endsMatched: false,
			endsTrimmed: false,
			endLooped: 0,
			scaleConfig: defaultScaleConfig
		}
	}
};

const defaultTiledPatternConfig = (): TiledPatternConfig => {
	const pattern: TiledPattern = 'tiledShieldTesselationPattern';
	return {
		...tiledPatternConfigs[pattern],
		labels: {
			units: 'mm',
			onTab: { enabled: false, padding: LABEL_MM_DEFAULTS.onTabPadding },
			selfTag: {
				enabled: false,
				externalTag: true,
				height: LABEL_MM_DEFAULTS.height,
				angle: 0,
				padding: LABEL_MM_DEFAULTS.padding,
				stemLength: LABEL_MM_DEFAULTS.stemLength,
				stemWidth: LABEL_MM_DEFAULTS.stemWidth
			}
		}
	};
};

export const defaultCircleHolesFillConfig = (): CircleHolesFillConfig => ({
	kind: 'circle-holes',
	seed: 1,
	density: 0.002,
	margin: 6,
	minRadius: 3,
	maxRadius: 14,
	spacing: 4
});

export const defaultOutlinedPatternConfig = (): OutlinedPatternConfig => ({
	type: 'outlined',
	tabConfig: {
		tabWidth: 20,
		shape: 'partner',
		bandEdge: 'after'
	},
	labels: {
		units: 'mm',
		onTab: { enabled: false, padding: LABEL_MM_DEFAULTS.onTabPadding },
		selfTag: {
			enabled: true,
			externalTag: true,
			height: LABEL_MM_DEFAULTS.height,
			angle: 0,
			padding: LABEL_MM_DEFAULTS.padding,
			stemLength: LABEL_MM_DEFAULTS.stemLength,
			stemWidth: LABEL_MM_DEFAULTS.stemWidth
		}
	}
});

const defaultCutoutConfig = (): CutoutConfig[] => [
	{
		tilePattern: { type: 'each-facet' },
		holeConfigs: [
			[
				{
					type: 'HoleConfigTriangle',
					corners: [
						{ type: 'PointConfig2', x: 0, y: 0 },
						{ type: 'PointConfig2', x: 10, y: 0 },
						{ type: 'PointConfig2', x: 5, y: 8.66 }
					],
					geometry: [
						{ type: 'CircleConfig', center: { type: 'PointConfig2', x: 5, y: 2.89 }, radius: 2 }
					]
				}
			]
		]
	},
	{
		tilePattern: { type: 'alternating-band', nthBand: 1 },
		holeConfigs: [
			[
				{
					type: 'HoleConfigBand',
					locate: {
						skipEnds: 3,
						everyNth: 1,
						centered: 0,
						scale: 'absolute'
					},
					geometry: [
						{ type: 'CircleConfig', center: { type: 'PointConfig2', x: 0, y: 0 }, radius: 6 }
					]
				}
			]
		]
	}
];

export const defaultPatternConfig = (): PatternConfig => ({
	showPattern: { band: 'patterned', strut: 'none', level: 'none' },
	cutouts: defaultCutoutConfig()[1],
	axis: 'z',
	pixelScale: { value: 1, unit: 'mm' },
	pageLayout: {
		pageSize: { width: 304.8, height: 304.8 }, // 12in × 12in
		pageScale: 0.6562, // ~200 pattern-units per 12in
		margin: 12.7, // 0.5in
		gap: 20,
		displayUnit: 'inch',
		algorithm: 'flex-wrap',
		reorderWindow: 8,
		allowRotation: false,
		keepConnected: 0,
		rotationStep: 15,
		registrationMark: true
	},
	splits: { tubeSplits: [] },
	postProcess: { dropHoles: { mode: 'none' }, runSeed: 0 },
	page: { height: 300, width: 300, unit: 'mm' },
	origin: { type: 'PointConfig2', x: 0, y: 0 },
	direction: { type: 'PointConfig2', x: 0, y: 1 },
	offset: { type: 'PointConfig2', x: 0, y: 0 },
	showTabs: true
});

const defaultPatternViewConfig = (): PatternViewConfig => ({
	showBands: true,
	showQuads: false,
	showTriangles: false,
	showLabels: false,
	range: { tubes: [0, 30], bands: [0, 2] },
	width: 800,
	height: 600,
	zoom: -1.2,
	centerOffset: { x: 0, y: 0 },
	patternSource: 'surfaceProjection',
	bandSortMode: 'tube-order',
	lineWrap: false,
	wrapWidth: 800,
	gap: 20,
	patternLayoutMode: 'linear'
});

const getLevels = (sampleMethod: CurveSampleMethod, curveCount: number) => {
	if (sampleMethod.method === 'divideCurve') {
		return sampleMethod.divisions * curveCount + 1;
	}
	return sampleMethod.divisions + 1;
};

export const generateDefaultGlobuleConfig = (): GlobuleConfig => {
	const config: GlobuleConfig = {
		type: 'GlobuleConfig',
		id: generateTempId(GLOBULE_CONFIG),
		name: 'New Globule',
		shapeConfigs: [
			{
				...generateDefaultRadialShapeConfig(5, { method: 'divideCurve', divisions: 30 }),
				isPrimary: true
			}
		], // generateDefaultAsymmetricShapeConfig({ method: 'divideCurve', divisions: 1 }),
		levelConfig: defaultLevelConfig(),
		silhouetteConfig: defaultSilhouetteConfig(),
		depthCurveConfig: defaultDepthCurveConfig(),
		spineCurveConfig: straightSpineFor(defaultSilhouetteConfig()),
		bandConfig: defaultBandConfig(),
		strutConfig: defaultStrutConfig(),
		renderConfig: defaultRenderConfig(),
		endCaps: defaultEndCapConfig()
	};
	config.levelConfig.levelCount = getLevels(
		config.levelConfig.silhouetteSampleMethod,
		config.silhouetteConfig.curves.length
	);
	return config;
};

const defaultSubGlobuleConfig = (cfg?: Partial<SubGlobuleConfig>): SubGlobuleConfig => {
	const subglob: SubGlobuleConfig = {
		type: 'SubGlobuleConfig',
		id: generateTempId('sub'),
		name: 'Default Sub Globule',
		transforms: [],
		globuleConfig: generateDefaultGlobuleConfig()
	};
	return { ...subglob, ...cfg };
};

export const generateDefaultSuperGlobuleConfig = (): SuperGlobuleConfig => {
	const base = defaultSubGlobuleConfig();
	const defaultRecurrence: RecombinatoryRecurrence[] = [
		{ multiplier: 0, ghost: false, recombines: undefined },
		{ multiplier: 1, ghost: false, recombines: undefined }
	];

	const superGlobuleConfig: SuperGlobuleConfig = {
		type: 'SuperGlobuleConfig',
		id: generateTempId(SUPER_GLOBULE_CONFIG),
		name: 'Default Super Globule',
		subGlobuleConfigs: [
			base,
			defaultSubGlobuleConfig({
				globuleConfig: base.globuleConfig,
				transforms: [
					{
						recurs: [{ multiplier: 1 }],
						rotate: {
							axis: { x: 0, y: 0, z: 1 },
							anchor: { x: 0, y: 0, z: 0 },
							angle: degToRad(60)
						}
					},
					{
						recurs: [{ multiplier: 1 }],
						translate: { x: 0, y: -150, z: 0 }
					},
					{
						recurs: [{ multiplier: 1 }],
						rotate: {
							axis: { x: 1, y: 0, z: 0 },
							anchor: { x: 0, y: 75, z: 0 },
							angle: degToRad(-109.5)
						}
					},
					{
						recurs: defaultRecurrence,
						rotate: {
							axis: { x: 0, y: 0, z: 1 },
							anchor: { x: 0, y: 0, z: 0 },
							angle: degToRad(120)
						}
					}
				]
			})
		],
		projectionConfigs: [defaultProjectionConfig]
	};

	return superGlobuleConfig;
};

export const generateDefaultGlobulePatternConfig = (): GlobulePatternConfig => {
	const globulePatternConfig: GlobulePatternConfig = {
		type: 'GlobulePatternConfig',
		id: generateTempId('cfg'),
		name: 'Default Globule Pattern Config',
		cutoutConfig: defaultCutoutConfig()[1],
		patternConfig: defaultPatternConfig(),
		patternViewConfig: defaultPatternViewConfig(),
		patternTypeConfig: defaultTiledPatternConfig()
	};
	return globulePatternConfig;
};

export const defaultVoronoiConfig: VoronoiConfig = {
	type: 'VoronoiConfig',
	meta: {
		transform: {
			translate: { x: 0, y: 0, z: 0 },
			scale: { x: 1, y: 1, z: 1 },
			rotate: { x: 0, y: 0, z: 0 }
		}
	},
	seedConfig: {
		type: 'VoronoiSeedConfig',
		seedMethod: {
			type: 'areaWeighted',
			pointCount: 12,
			seed: 42
		},
		relaxationIterations: 5
	},
	crossSectionConfig: defaultCrossSection,
	bandConfig: {
		orientation: 'axial-right',
		tubeSymmetry: 'lateral'
	},
	edgeDivisions: [6, 6],
	edgeDivisionsMultiplier: 1,
	curveOffsetFactor: 0.3,
	surfaceProjectionDivisions: 0,
	voronoiMethod: 'spherical',
	geodesicEdgeStyle: 'bisector',
	geodesicSmoothing: 0,
	geodesicStraightenCap: 60,
	insetMethod: 'centerOut',
	curvedInset: false
};
