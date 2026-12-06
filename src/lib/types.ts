import type { Vector2, Vector3, Triangle as ThreeTriangle, Object3D, Box3 } from 'three';
// Type-only: `hole-drop-config.ts` imports BezierConfig from here, so a value
// import would close a runtime cycle. Type imports are erased and cannot.
import type { PostProcessConfig } from '#lib/cut-pattern/hole-drop-config.js';
import type {
	BaseProjectionConfig,
	Polyhedron,
	Projection,
	GlobuleAddress_Band,
	GlobuleAddress_BandPiece,
	GlobuleAddress_Facet,
	GlobuleAddress_FacetEdge,
	GlobuleAddress_Globule,
	GlobuleAddress_Tube,
	TriangleEdge,
	Tube,
	TransformConfig
} from './projection-geometry/types';
import type { VoronoiConfig } from './voronoi/types';
import type { PanelHoleConfig } from './cut-pattern/generate-panel-pattern';
import type { DistributionConfig } from '../components/cut-pattern/distribute-panels';
import type { ProjectionRange } from './projection-geometry/filters';
import type { EndCapConfig, EndCapGeometry } from './geometry/end-caps';
import type { TubeOpening } from './tube-openings';

export type PatternSource =
	'globule' | 'projection' | 'surfaceProjection' | 'voronoi' | 'voronoiSurface';
export type BandSortMode = 'tube-order' | 'end-connection-tube';

/** A band, or one piece of a split band (`piece` present). */
export type BandRef = GlobuleAddress_Band | GlobuleAddress_BandPiece;

export type BandSortGroup = {
	label: string;
	code?: string;
	bands: BandRef[];
};

export type BandSortIndex = {
	mode: BandSortMode;
	groups: BandSortGroup[];
};

export type PatternViewConfig = {
	showBands: boolean;
	showQuads: boolean;
	showTriangles: boolean;
	showLabels: boolean;
	width: number;
	height: number;
	zoom: number;
	centerOffset: {
		x: number;
		y: number;
	};
	range: ProjectionRange;
	/**
	 * Split sections (`split-sections.ts` keys) the Range hides. View-only:
	 * kept out of `range` so toggling one never regenerates the pattern.
	 * Absent means none hidden.
	 */
	hiddenSplitSections?: string[];
	patternSource: PatternSource;
	bandSortMode: BandSortMode;
	lineWrap?: boolean;
	wrapWidth?: number;
	/** Gap between adjacent bands in the layout (band-space units). */
	gap?: number;
	patternLayoutMode: PatternLayoutMode;
};
type PatternStyle = 'faceted' | 'outlined' | 'patterned' | 'none' | 'layered';

type PatternShowConfig = {
	[key: string]: PatternStyle;
	band: PatternStyle;
	strut: PatternStyle;
	level: PatternStyle;
};

type TilePattern =
	| { type: 'each-facet' }
	| { type: 'each-rectangle' }
	| {
			type: 'alternating-facet';
			nthBand: number;
			startBand: number;
			nthFacet: number;
			startFacet: number;
	  }
	| { type: 'mapped' }
	| {
			type: 'alternating-band';
			nthBand: number;
	  };

export type DynamicPathCollection = { [key: string]: DynamicPath };
export type DynamicPath = { width: number; path: PathSegment[]; svgPath: string }[];

export type PatternGenerator = UnitPatternGenerator | BandPatternGenerator;

/** A named edge of a quad, going from the first vertex to the second. */
type QuadEdgeName = 'ab' | 'bc' | 'cd' | 'da';

/**
 * How a tiled pattern's self-tag / label is anchored to the geometry.
 *
 * Precedence when several fields are set: `quadEdge` > `anchorUnitPoint` >
 * `segmentIndex`. When `quadEdge` is present, `segmentIndex` is ignored.
 */
export type TagAnchor = {
	/** Index of the facet (quad) within the band whose geometry anchors the label. */
	facetIndex: number;
	/**
	 * Anchor at a point of the facet's mapped pattern path. Indexes into the
	 * facet `path` array (negative wraps from the end). Ignored when `quadEdge`
	 * is set.
	 */
	segmentIndex?: number;
	/**
	 * Anchor on a named edge of the facet's quad, interpolating between the edge
	 * vertices. Takes precedence over `segmentIndex` and `anchorUnitPoint`.
	 */
	quadEdge?: {
		edge: QuadEdgeName;
		/**
		 * `'midPoint'` anchors halfway along the edge. A number is used as a
		 * ratio (clamped to [0, 1]) to interpolate between the edge vertices.
		 */
		position: 'midPoint' | number;
	};
	/**
	 * Anchor at a fixed point in unit-pattern space, mapped through the facet's
	 * quad. A function receives (rows, columns). Ignored when `quadEdge` is set.
	 */
	anchorUnitPoint?: Point | ((rows: number, columns: number) => Point);
	/** Relative angle offset applied on top of the auto-derived label angle. */
	angle?: number;
};

/**
 * Band-level pass run after tiling, with the whole (sparse, tube-indexed) tiling
 * for partner lookups. Must not mutate its inputs.
 */
type AdjustAfterTiling = (
	bands: BandCutPattern[],
	tiledPatternConfig: TiledPatternConfig,
	tubes: TubeCutPattern[]
) => BandCutPattern[];

export type UnitPatternGenerator = {
	getPattern: (
		rows: number,
		columns: number,
		quadBand?: Quadrilateral[],
		variant?: TiledPatternVariant,
		sideOrientation?: Band['sideOrientation']
	) => PathSegment[];
	tagAnchor?: TagAnchor;
	adjustAfterMapping?: (
		patternBand: PathSegment[][],
		quadBand: Quadrilateral[],
		tiledPatternConfig: TiledPatternConfig,
		bandContext?: { hasOuterPartner: boolean; bandIndex: number; leftPartnerBand?: number }
	) => PathSegment[][];
	adjustAfterTiling?: AdjustAfterTiling;
	/** Number of unit patterns cycled along a band, one per quad. Defaults to 1. */
	subunitCount?: number;
	/** One unit pattern per subunit, in quad-index order. Required when subunitCount > 1. */
	getSubunitPatterns?: (columns: number) => PathSegment[][];
	/** When false, adjustAfterTiling runs even if the tube has no tube-end partners. Defaults to true. */
	adjustAfterTilingNeedsEndPartners?: boolean;
};
export type BandPatternGenerator = {
	getPattern: (rows: number, columns: number, quadBand?: Quadrilateral[]) => DynamicPathCollection;
	tagAnchor?: TagAnchor;
	adjustAfterMapping?: UnitPatternGenerator['adjustAfterMapping'];
	adjustAfterTiling?: AdjustAfterTiling;
};

type CircleConfig = {
	[key: string]: 'CircleConfig' | PointConfig2 | number;
	type: 'CircleConfig';
	center: PointConfig2;
	radius: number;
};

type PathConfig = {
	[key: string]: 'PathConfig' | BezierConfig[];
	type: 'PathConfig';
	curves: BezierConfig[];
};

type HoleGeometryConfig = CircleConfig | PathConfig;

type HoleConfigTriangle = {
	type: 'HoleConfigTriangle';
	corners: [PointConfig2, PointConfig2, PointConfig2];
	geometry: HoleGeometryConfig[];
};

type HoleConfigSquare = {
	type: 'HoleConfigSquare';
	corners: [PointConfig2, PointConfig2, PointConfig2, PointConfig2];
	geometry: HoleGeometryConfig[];
};

type HoleConfigBand = {
	type: 'HoleConfigBand';
	locate: {
		[key: string]:
			| 0
			| 1
			| 2
			| 3
			| 4
			| 5
			| 6
			| 7
			| 8
			| 9
			| number
			| 'relative-width'
			| 'absolute'
			| 'relative-length';
		skipEnds: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
		everyNth: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
		centered: number;
		scale: 'relative-width' | 'absolute' | 'relative-length';
	};
	geometry: HoleGeometryConfig[];
};

export type CutoutConfig = {
	tilePattern: TilePattern;
	holeConfigs: HoleConfigTriangle[][] | HoleConfigSquare[][] | HoleConfigBand[][];
};

export type EdgeConfig = { lead: TrianglePoint; follow: TrianglePoint };

export type PixelScale = { value: number; unit: 'cm' | 'inch' | 'mm' };
type PageSize = { height: number; width: number; unit: 'cm' | 'inch' | 'mm' };

export type PatternLayoutMode = 'linear' | 'line-wrap' | 'page';

export type PageLayoutConfig = {
	pageSize: { width: number; height: number }; // millimetres
	pageScale: number; // pattern-units per millimetre
	margin: number; // millimetres
	gap: number; // pattern units, spacing between patterns
	displayUnit: 'mm' | 'inch'; // editor display only
	algorithm: 'flex-wrap' | 'skyline' | 'nest';
	reorderWindow: number; // skyline only: lookahead window (>= 1); 1 = strict order
	allowRotation: boolean; // skyline only: permit 90° rotation
	keepConnected: number; // px-wide uncut bridge left in each prepared cut path (0 = off)
	rotationStep: number; // nest only: rotation step in degrees (0 = none)
	registrationMark: boolean; // "+" at every page's top-right content corner; layout keeps it clear
};

/**
 * Splits for one tube, as absolute quad indices. Every band in the tube is cut
 * at these indices; a band with fewer quads than a given index is simply not
 * cut there.
 *
 * An array rather than Record<number, number[]> so it round-trips through JSON
 * and Drizzle without integer keys becoming strings.
 */
export type TubeSplits = {
	tube: number;
	quads: number[]; // sorted ascending, deduplicated
};

export type SplitConfig = {
	tubeSplits: TubeSplits[];
};

/**
 * A persisted split that generation dropped (illegal position or out of range
 * for the tube). Reported to the page; the persisted `splits` list is never
 * pruned (spec amendment "Dropped splits are reported, data is untouched").
 */
export type TubeSplitRejection = {
	tube: number;
	quad: number;
	reason: string;
};

export type PatternConfig = {
	[key: string]:
		| PatternShowConfig
		| CutoutConfig
		| Axis
		| PointConfig2
		| boolean
		| undefined
		| PixelScale
		| PageSize
		| PageLayoutConfig
		| SplitConfig
		| PostProcessConfig
		| PostProcessConfig[];
	showPattern: PatternShowConfig;
	axis: Axis;
	origin: PointConfig2;
	direction: PointConfig2;
	offset: PointConfig2;
	showTabs: boolean;
	pixelScale: PixelScale;
	page: PageSize;
	pageLayout: PageLayoutConfig;
	// Optional is load-bearing: absent means "no splits", which is what every
	// saved config predating this field decodes to — no migration is needed
	// in validators.ts. Making this required would require one.
	splits?: SplitConfig;
	// Optional for the same reason `splits?` is: absent means "drop nothing",
	// which is what every saved config predating this field decodes to. The
	// backfill in validators.ts is a convenience for the editor panel, not a
	// correctness fix.
	postProcess?: PostProcessConfig;
	// Further post-process configs, each rendered and exported as its own group
	// of pages after the first's. Absent means just `postProcess`.
	additionalPostProcesses?: PostProcessConfig[];
	// patternedConfig: CutPatternConfig;
};

type TabPattern =
	FullTabPattern | TrapTabPattern | MultiFacetFullTabPattern | MultiFacetTrapTabPattern;

export type CutPattern = {
	path: PathSegment[];
	svgPath?: string;
	strokeWidth?: number;
	quadWidth?: number;
	svgTransform?: string;
	triangle?: ThreeTriangle;
	triangles?: [ThreeTriangle, ThreeTriangle];
	quad?: Quadrilateral;
	tab?: TabPattern;
	addenda?: Omit<CutPattern, 'addenda'>[];
	label: string;
	meta?: {
		originalPath?: PathSegment[];
		prevBandPath?: PathSegment[];
	};
};

type FullTabPattern = {
	style: 'full';
	svgPath: string;
	triangle: ThreeTriangle;
};

type TrapTabPattern = {
	style: 'trapezoid';
	svgPath: string;
	triangle: ThreeTriangle;
};

type MultiFacetTrapTabPattern = {
	style: 'multi-facet-trapezoid';
	svgPath: string;
	triangle1: ThreeTriangle;
	triangle2: ThreeTriangle;
};
type MultiFacetFullTabPattern = {
	style: 'multi-facet-full';
	svgPath: string;
	triangle1: ThreeTriangle;
	triangle2: ThreeTriangle;
};

type Flag = 0 | 1;

export type PathSegment =
	| MovePathSegment
	| LinePathSegment
	| ArcPathSegment
	| ReturnPathSegment
	| CubicBezierPathSegment
	| QuadraticBezierPathSegment;

export type MovePathSegment = ['M', number, number];
export type LinePathSegment = ['L', number, number];
export type ArcPathSegment = ['A', number, number, number, Flag, Flag, number, number];
type ReturnPathSegment = ['Z'];
export type CubicBezierPathSegment = ['C', number, number, number, number, number, number];
export type QuadraticBezierPathSegment = ['Q', number, number, number, number];

export const isMovePathSegment = (seg: PathSegment): seg is MovePathSegment =>
	seg[0] === 'M' && seg.length === 3;
export const isLinePathSegment = (seg: PathSegment): seg is LinePathSegment =>
	seg[0] === 'L' && seg.length === 3;
export const isArcPathSegment = (seg: PathSegment): seg is ArcPathSegment =>
	seg[0] === 'A' && seg.length === 8;
export const isCubicBezierPathSegment = (seg: PathSegment): seg is CubicBezierPathSegment =>
	seg[0] === 'C' && seg.length === 7;
export const isQuadraticBezierPathSegment = (seg: PathSegment): seg is QuadraticBezierPathSegment =>
	seg[0] === 'Q' && seg.length === 5;

export type BandCutPattern = {
	sideOrientation?: 'inside' | 'outside' | 'mixed';
	facets: CutPattern[];
	svgPath?: string;
	id: string;
	tagAnchorPoint: Point;
	tagAngle?: number;
	/**
	 * For outlined bands: the auto-computed perpendicular-outward angle (radians)
	 * derived from the start-cap edge orientation. The configured `tagAngle` (or
	 * `labels.selfTag.angle`) is treated as a relative offset added to this base.
	 * Undefined for tiled bands and any band where no auto-positioning has been
	 * computed; PatternLabel falls back to the previous absolute-angle behavior.
	 */
	tagAnchorAutoAngle?: number;
	/** Set when the band could not be patterned (e.g. quad count not divisible by subunitCount). */
	error?: string;
	/**
	 * HexParquet2: per facet, how far gained seam nodes are off when the band is
	 * laid flat, as a fraction of the quad's size (√area). 0 where nothing is off.
	 */
	seamDeviation?: number[];
	/**
	 * A non-fatal note on how the band was patterned (e.g. Antalya's straight seam
	 * around an odd tube), shown as a warning toast.
	 */
	notice?: string;
	/** Band index (same space as address.band) of the band on this band's left (unit x = 0) side. */
	leftPartnerBand?: number;
	projectionType: 'patterned';
	address: GlobuleAddress_Band | GlobuleAddress_BandPiece;
	/**
	 * Pieces only: this piece's first quad in parent coordinates (copied from the
	 * split `Band`). Tiled output has one facet per quad, so facet `f` of a piece
	 * is parent facet `parentQuadOffset + f`. Absent on unsplit bands.
	 */
	parentQuadOffset?: number;
	/**
	 * Every band of a split tube (pieces and uncut bands): its own quad count as
	 * generated. Absent in unsplit tubes. Label and CSV piece ranges read this
	 * because a facet-range view slices `facets`.
	 */
	quadCount?: number;
	bounds?: {
		left: number;
		top: number;
		width: number;
		height: number;
		center: Vector3;
	};
	meta?: {
		// Optional because a split piece can have a resolvable seam at one end and
		// an unpartnered outer end at the other. Previously both were required and
		// meta was dropped entirely unless both resolved, which would have
		// disabled seam matching for such a piece.
		// The union covers two distinct kinds of partner: a cross-band partner is
		// a plain band address (the partner tube/band as a whole, resolved to a
		// specific piece at read time via `fromPiece`), while a seam partner —
		// the sibling piece across a split cut — is itself piece-bearing, since
		// it names one specific piece of the same band, not the band as a whole.
		// Both are stored in the same field.
		startPartnerBand?: GlobuleAddress_Band | GlobuleAddress_BandPiece;
		endPartnerBand?: GlobuleAddress_Band | GlobuleAddress_BandPiece;
		startPartnerTransform?: TransformConfig;
		endPartnerTransform?: TransformConfig;
		translatedStartPartnerFacet?: CutPattern;
		translatedEndPartnerFacet?: CutPattern;
	};
	tabs?: Array<{
		outer: Point[]; // 2D points in pattern-flatten space
		base: [Point, Point]; // the edge attached to the band (used for rotation)
		position: 'start' | 'end' | 'mid';
		midIndex?: number; // 0..midCount-1 for mid tabs
		midCount?: number; // total mid tabs on this band
		/**
		 * Mid tabs of outlined bands: the band-local quad whose side edge the tab
		 * sits on. Parent quad is `parentQuadOffset + quad`; the tab label names
		 * the neighbour piece covering it.
		 */
		quad?: number;
		/**
		 * Mid tabs of outlined bands: the side edge the tab sits on. A before edge
		 * borders parent band - 1, an after edge parent band + 1; the tab label
		 * names that band.
		 */
		side?: 'before' | 'after';
		/**
		 * Mid tabs of outlined bands: 0..n-1 in walk order among this side's tabs.
		 * Before edges are walked from low quad to high, after edges from high
		 * quad to low.
		 */
		sideIndex?: number;
		/**
		 * Mid tabs of outlined bands with `sideIndex` > 0: the `quad` of the
		 * previous same-side tab (sideIndex - 1), whenever that previous tab has
		 * one, whether or not this tab does. The label resolver compares the two
		 * neighbour pieces to label boundaries, and reads this only when this
		 * tab's own `quad` is also set.
		 */
		prevSideQuad?: number;
	}>;
};

export type TubeCutPattern = {
	projectionType: 'patterned';
	address: GlobuleAddress_Tube;
	bands: BandCutPattern[];
};

export type ProjectionCutPattern = {
	address: GlobuleAddress_Globule;
	tubes: TubeCutPattern[];
};

export type ProjectionPanelPattern = {
	tubes: TubePanelPattern[];
	address: GlobuleAddress_Globule;
};
export type TubePanelPattern = {
	address: GlobuleAddress_Tube;
	bands: BandPanelPattern[];
};
export type BandPanelPattern = {
	address: GlobuleAddress_Band;
	orientation: FacetOrientation;
	panels: PanelPattern[];
	bounds?: {
		left: number;
		top: number;
		width: number;
		height: number;
		center: Vector3;
	};
};

export type Crease = 'valley' | 'mountain';
export type PanelEdgeMeta = {
	cutAngle: number;
	crease: Crease;
	partner: GlobuleAddress_FacetEdge;
	label?: string;
	holes?: { location: Vector3; holeDiameter: number; headDiameter: number }[];
};

export type BoundingBox = {
	left: number;
	top: number;
	width: number;
	height: number;
};

export type HingePattern = {
	address: GlobuleAddress_FacetEdge;
	partnerAddress: GlobuleAddress_FacetEdge;
	edge: TriangleEdge;
	bounds: BoundingBox;
	pattern: {
		partnerBackFaceTriangle: ThreeTriangle;
		backfFaceTriangle: ThreeTriangle;
		registrationPoint: Vector3;
		outline: Vector3[];
		hinge: [Vector3, Vector3];
		holes: { location: Vector3; holeDiameter: number; headDiameter: number; nutDiameter: number }[];
	};
};

export type PanelPattern = {
	path: PathSegment[];
	tiling: 'triangle';
	svgPath: string;
	triangle: ThreeTriangle;
	address: GlobuleAddress_Facet;
	meta: {
		insetTriangle?: ThreeTriangle;
		backFaceTriangle?: ThreeTriangle;
		frontFaceRegistrationPoints?: { ab: Vector3; bc: Vector3; ac: Vector3 };
		backFaceRegistrationPoints?: { ab: Vector3; bc: Vector3; ac: Vector3 };
		hingePatterns?: HingePattern[];
		edges: { ab: PanelEdgeMeta; bc: PanelEdgeMeta; ac: PanelEdgeMeta };
	};
};

export type PanelBase = { p0: TrianglePoint; p1: TrianglePoint; v0: Vector3; v1: Vector3 };

type Axis = 'z' | 'x' | 'y';

export type TrianglePoint = 'a' | 'b' | 'c';
export type TriangleSide = 'ab' | 'ac' | 'bc';

export type AlignTrianglesConfig = {
	isEven: boolean;
	isTabOnGreaterSide: boolean;
	lead: {
		vec: Vector3;
		p: TrianglePoint;
	}; // front point of prevTriangle to be aligned against
	follow: {
		vec: Vector3;
		p: TrianglePoint;
	}; // back point of prevTriangle to be aligned against
};
export type FlatStripConfig = {
	bandStyle: BandStyle;
	origin?: Vector3;
	direction?: Vector3;
	pixelScale?: PixelScale;
};

// type TiledPatternSubconfigType = 'rowCount' | 'columnCount';

// export type TiledPatternSubConfig =
// 	| { type: 'width'; valueType: 'number'; value: number; min: number; max: number; step: number }
// 	| {
// 			type: 'insetWidth';
// 			valueType: 'number';
// 			value: number;
// 			min: number;
// 			max: number;
// 			step: number;
// 	  }
// 	| {
// 			type: 'appendTab';
// 			valueType: 'named';
// 			value: string;
// 			options: [{ none: false }, 'left', 'right', 'both'];
// 	  }
// 	| { type: 'adjustBandBoundary'; valueType: 'boolean'; value: boolean }
// 	| {
// 			type: 'tabVariant';
// 			valueType: 'named';
// 			value: string;
// 			options: [{ none: false }, 'extend', 'inset'];
// 	  }
// 	| {
// 			type: 'filledEndSize';
// 			valueType: 'number';
// 			value: number;
// 			min: number;
// 			max: number;
// 			step: number;
// 	  }
// 	| {
// 			type: TiledPatternSubconfigType;
// 			valueType: 'number';
// 			value: number;
// 			min: number;
// 			max: number;
// 			step: number;
// 	  }
// 	| {
// 			type: TiledPatternSubconfigType;
// 			valueType: 'number';
// 			value: number;
// 			min: number;
// 			max: number;
// 			step: number;
// 	  }
// 	| {
// 			type: 'dynamicStroke';
// 			valueType: 'named';
// 			value: string;
// 			options: ['quadWidth', 'quadHeight'];
// 	  }
// 	| {
// 			type: 'dynamicStrokeEasing';
// 			valueType: 'named';
// 			value: string;
// 			options: ['linear', 'bezier'];
// 	  }
// 	| {
// 			type: 'dynamicStrokeMin';
// 			valueType: 'number';
// 			value: number;
// 			min: number;
// 			max: number;
// 			step: number;
// 	  }
// 	| {
// 			type: 'dynamicStrokeMax';
// 			valueType: 'number';
// 			value: number;
// 			min: number;
// 			max: number;
// 			step: number;
// 	  }
// 	| { type: 'doAddenda'; valueType: 'boolean'; value: boolean };

export type TiledPattern = string;

export type TilingBasis = 'quadrilateral' | 'band' | 'triangle';
type DynamicStrokeBasis = 'quadWidth' | 'quadHeight' | 'ranked';
export type SkipEdges = 'all' | 'not-both' | 'not-first' | 'not-last' | 'none';

export type PatternLabelsConfig = {
	/**
	 * Lengths below are in mm, resolved to pattern units through
	 * `pageLayout.pageScale` (see `label-units.ts`). Absent only on configs saved
	 * before the switch, when they were pattern units; the load migration
	 * converts those and sets this.
	 */
	units?: 'mm';
	onTab?: { enabled: boolean; padding: number; color?: string };
	// `height` is the font height (mm) for the rendered LabelText glyphs.
	// `padding` is the margin (mm) between the SvgText bbox and the outline rect.
	// `stemLength` and `stemWidth` (mm) control the callout stem dims.
	selfTag?: {
		enabled: boolean;
		externalTag?: boolean;
		height: number;
		angle: number;
		padding?: number;
		stemLength?: number;
		stemWidth?: number;
	};
};

export type DynamicStrokeConfig = Pick<
	TiledPatternConfig['config'],
	'dynamicStroke' | 'dynamicStrokeMin' | 'dynamicStrokeMax'
>;

/** HexParquet2's handling of gained seam flaps; see `TiledPatternConfig.config.seamFlaps`. */
export type SeamFlaps = 'mapped' | 'stitched' | 'voids';

/** SimpleHex's band-end style; see `TiledPatternConfig.config.endTermination`. */
export type EndTermination = 'smoothed' | 'natural' | 'extended';

export type TiledPatternConfig = {
	type: TiledPattern;
	tiling: TilingBasis;
	labels?: PatternLabelsConfig;
	config: {
		rowCount?: number;
		columnCount?: number;
		dynamicStroke: DynamicStrokeBasis;
		dynamicStrokeEasing: 'linear';
		dynamicStrokeMin: number;
		dynamicStrokeMax: number;
		endsMatched: boolean;
		endsTrimmed: boolean;
		endLooped: number;
		variant?: GridVariant;
		/**
		 * Grid pattern only. When true, bands whose outer long edge borders another
		 * band drop a regular subset of their outer-edge verticals, so the seam
		 * between adjacent bands is not drawn twice. See
		 * `adjustGridPatternAfterMapping`.
		 */
		dropEdgeSegments?: boolean;
		/**
		 * Hexparquet, HexParquet2, HexParquet2b, SimpleHex and Asanoha. (Antalya: when
		 * true, lines reaching into a partner band are mapped through the partner's
		 * quad; otherwise they are extrapolated through the band's own quad.) By default a band that has a left partner
		 * drops its seam segments (hexparquet: `partnerDrop`; Asanoha: the
		 * column-0 left edge), because the partner's edge already draws that
		 * line and the seam would otherwise be cut twice. When true the band keeps
		 * them, so every band is self-contained. Absent or false is the historical
		 * behaviour, so no saved config changes meaning.
		 */
		keepPartnerSeam?: boolean;
		/**
		 * HexParquet2. How gained seam flaps, which cross the partner band's quad
		 * boundaries and come apart when laid flat, are drawn: 'mapped' (as laid),
		 * 'stitched' (joints moved to their midpoint) or 'voids' (only the short
		 * vertical and its diagonals; the hexagon is left open). Absent is
		 * 'mapped'. See `SeamFlaps` in tiled-hexparquet2-pattern.ts.
		 */
		seamFlaps?: SeamFlaps;
		/**
		 * SimpleHex. How a physical band end (not a split) closes beside the lone
		 * right-outline spur: 'smoothed' (a line along the end edge closes the
		 * half hexagon), 'natural' (the spur is removed) or 'extended' (with an
		 * end partner in another tube, one band of the pair extends the half
		 * hexagon into the other's territory and the other drops its spur; an end
		 * with no partner is smoothed). Absent is 'smoothed'.
		 */
		endTermination?: EndTermination;
		/**
		 * Flower of Life. When true, both band ends are trimmed to a straight line
		 * through their end lenses; otherwise the ends are whole lenses. Absent is
		 * false. (Flower of Life reads an absent `keepPartnerSeam` as true.)
		 */
		endCaps?: boolean;
		/**
		 * HexParquet2. A facet whose `seamDeviation` exceeds this fraction of its
		 * quad size is reported in a warning. Default 0.1.
		 */
		seamDeviationThreshold?: number;
		aspectRatio?: number;
		skipEdges?: SkipEdges;
		distributePanels?: boolean;
		distributionOffset?: number;
		scaleConfig: PatternScale;
		panelHoleConfig?: PanelHoleConfig;
		distributionConfig?: DistributionConfig;
	};
};

export type TabShape = 'partner' | 'partner-inset' | 'rectangle' | 'rounded' | 'inset';
export type TabEdgeOption = 'before' | 'after' | 'beforeAndAfter';

export type OutlinedTabConfig = {
	bandEdge?: TabEdgeOption;
	bandEnd?: TabEdgeOption;
	/**
	 * Tab at a split seam. Unlike `bandEnd`, which allocates by comparing tube
	 * indices, this compares piece indices — sibling pieces share a tube, so the
	 * tube comparison is degenerate for them. 'after' gives the tab to the
	 * lower-indexed piece.
	 *
	 * Unset by default, so enabling splits never changes outlined output on its
	 * own.
	 */
	splitEnd?: TabEdgeOption;
	tabLayout?: 'inner' | 'outer';
	shape: TabShape;
	tabWidth: number;
	inset?: number;
};

/**
 * A procedurally generated interior fill layered onto an outlined band pattern.
 *
 * The outlined pipeline already produces a band outline with tab geometry
 * appended; a fill adds internal geometry inside that outline. `kind` is the
 * registry key — adding a fill means a new module plus one registry entry, with
 * no change here beyond a union member.
 *
 * All lengths are raw SVG user units (px), matching `OutlinedTabConfig`.
 */
export type CircleHolesFillConfig = {
	kind: 'circle-holes';
	/** Reroll handle. Combined with the band index so each band differs. */
	seed: number;
	/** Holes per square px. `count = round(bandArea * density)`. */
	density: number;
	/** Target clearance between a hole and the band outline. */
	margin: number;
	minRadius: number;
	maxRadius: number;
	/** Target gap between the edges of two holes. */
	spacing: number;
};

export type ProceduralFillConfig = CircleHolesFillConfig;

export const isCircleHolesFillConfig = (
	config: ProceduralFillConfig
): config is CircleHolesFillConfig => config.kind === 'circle-holes';

export type OutlinedPatternConfig = {
	type: 'outlined';
	tabConfig?: OutlinedTabConfig;
	labels?: PatternLabelsConfig;
	/**
	 * Optional procedural interior geometry. Absent means a bare outline, which
	 * is what every saved config predating this field decodes to — no migration
	 * is needed. (Same reasoning as `splits?` on PatternConfig: the optionality
	 * itself is load-bearing, not incidental.)
	 */
	fill?: ProceduralFillConfig;
};

export type PatternTypeConfig = TiledPatternConfig | OutlinedPatternConfig;

export const isTiledPatternConfig = (c: PatternTypeConfig): c is TiledPatternConfig =>
	c.type !== 'outlined';
export const isOutlinedPatternConfig = (c: PatternTypeConfig): c is OutlinedPatternConfig =>
	c.type === 'outlined';

export type GridVariant = 'rect' | 'triangle-0' | 'triangle-1';
export type PanelVariant = 'triangle-0' | 'triangle-1';
type ShieldTesselationVariant = 'rect';

export type TiledPatternVariant = undefined | GridVariant | ShieldTesselationVariant;

export type Level = {
	center: Vector3;
	level: number;
	vertices: Vector3[];
};

export type LevelPrototype = {
	center: Vector2;
	vertices: Vector2[];
};

export type LevelOffset = {
	id?: number;
	x: number;
	y: number;
	z: number;
	rotX: number;
	rotY: number;
	rotZ: number;
	scaleX: number;
	scaleY: number;
	depth: number;
};

export type LevelConfig = {
	// silhouetteConfig: SilhouetteConfig,
	type: 'LevelConfig';
	id?: number;
	silhouetteSampleMethod: CurveSampleMethod;
	levelPrototypeSampleMethod: 'shape' | 'curve';
	levelCount?: number;
	baseRadius?: number;
	levelOffsets: LevelOffset[];
	height?: number;
};

type FacetTab = FullTab | TrapTab | MultiFacetFullTab | MultiFacetTrapTab;

export type TabFootprint = { triangle: ThreeTriangle; free: 'a' | 'b' | 'c' };
export type TabFootprintInvert = { triangle: ThreeTriangle; free: 'ab' | 'ac' | 'bc' };

export type FullTab = {
	style: 'full';
	footprint: TabFootprint;
	direction: TabDirection;
	outer: { a: Vector3; b: Vector3; c: Vector3 };
	scored?: { a: Vector3; b: Vector3 };
};
export type TrapTab = {
	style: 'trapezoid';
	footprint: TabFootprint;
	direction: TabDirection;
	outer: { a: Vector3; b: Vector3; c: Vector3; d: Vector3 };
	scored?: { a: Vector3; b: Vector3 };
};

export type MultiFacetFullTab = {
	style: 'multi-facet-full';
	footprint: [TabFootprint, TabFootprintInvert];
	direction: TabDirection;
	outer: { a: Vector3; b: Vector3; c: Vector3; d: Vector3 };
	scored?: { a: Vector3; b: Vector3 };
};

type MultiFacetTrapTab = {
	style: 'multi-facet-trapezoid';
	footprint: [TabFootprint, TabFootprintInvert];
	direction: TabDirection;
	outer: { a: Vector3; b: Vector3; c: Vector3; d: Vector3 };
	scored?: { a: Vector3; b: Vector3 };
	width: number;
	inset?: number;
};

// TODO - remove all FacetTab[] = a facet can only have a single attached tab

export type FacetEdgeMeta = {
	// address: GlobuleAddress_FacetEdge;
	partner: GlobuleAddress_FacetEdge;
};

export type Facet = {
	// firstFacet: { [key: string]: FacetEdgeMeta };
	triangle: ThreeTriangle;
	address?: GlobuleAddress_Facet;
	/**
	 * Partner data per triangle edge. A key is ABSENT when that edge has no
	 * partner — the open end of a tube, or the free outer edge of an open
	 * profile's last band. Absence is meaningful: `bandHasFreeSide` reads it as
	 * "this edge borders open space", which keeps the edge solid in cut output.
	 */
	meta?: {
		ab?: FacetEdgeMeta;
		bc?: FacetEdgeMeta;
		ac?: FacetEdgeMeta;
	};
	orientation: FacetOrientation;
	tab?: FacetTab; // | FacetTab[];
	/**
	 * True for the synthetic zero-area facets in interior fill bands (fillAll).
	 * Set explicitly at construction; read by the flatten path and partner matchers
	 * to skip them. NOT inferred from geometry.
	 */
	isDegenerate?: boolean;
};

export type FacetOrientation = 'circumferential' | 'axial-right' | 'axial-left';

/* 
Triangle layout diagram
orientation 'circumferential' (0)
        _________ _________
			/c\b     a/c\b     a/
		/		 \	  /    \    /
	/a     b\c/a     b\c/
	--------- ---------

orientation 'axial-right' (1)

								_________ 
							/c\b     a/
						/		 \	  /
					/a     b\c/
        _________ 
			/c\b     a/
		/		 \	  /
	/a     b\c/
	--------- 
orientation 'axial-left' (-1)
	_________ 
	\b     a/c\
		\	  /    \
		\c/a     b\
				_________
			\b     a/c\
				\	  /    \
				\c/a     b\
					---------

*/

type BandSelection = string;

export type Band = {
	facets: Facet[];
	orientation: FacetOrientation;

	sideOrientation?: 'inside' | 'outside' | 'mixed';
	endTab?: FacetTab;
	selected?: BandSelection;
	visible?: boolean;
	address?: GeometryAddress<BandAddressed> | GlobuleAddress_Band;
	/** True for synthetic interior fill bands (fillAll). Drives outlined-only gating. */
	isFill?: boolean;
	/** Set only on pieces of a split band. Parent bands leave these undefined. */
	parentQuadOffset?: number;
	seamAt?: { start?: true; end?: true };
	/** Flat-layout bounding box, set by `alignBands` / `normalizeBand` after flattening. */
	bounds?: {
		left: number;
		top: number;
		width: number;
		height: number;
		center: Vector3;
	};
	/**
	 * Index of this piece's parent within the band array that was split, i.e.
	 * the same index space `generateTiling` already works in (`selectedBands`,
	 * the post-range slice of visible bands). This is what keeps `address.band`,
	 * `bandContext.bandIndex` and `leftPartnerBand` in the
	 * space they use today — see Task 9 Step 4.
	 *
	 * NOT an address component: two of the three band-construction branches in
	 * generate-projection.ts push bands with no `address` at all (`:714`, `:732`;
	 * only `:696` sets one), so a piece cannot rely on inheriting one.
	 */
	parentIndex?: number;
	/** This piece's ordinal within its parent, 0-based. */
	pieceIndex?: number;
	/**
	 * The parent's reAlignBand flip decision, inherited so every piece of one
	 * band comes off the page in the same orientation. Not a correctness
	 * requirement — a pi rotation is rigid and seam matching derives its
	 * transform from live geometry — but pieces matched up by hand should agree.
	 * Set by the caller of splitFlatBands (Task 9 Step 5), not by splitFlatBands.
	 */
	parentAscending?: boolean;
};
export type BezierConfig = {
	[key: string]: PointConfig2[] | string;
	type: 'BezierConfig';
	points: [PointConfig2, PointConfig2, PointConfig2, PointConfig2];
};

export type PointConfig2 = {
	type: 'PointConfig2';
	x: number;
	y: number;
	pointType?: 'smooth' | 'angled';
};

export type SilhouetteConfig = {
	type: 'SilhouetteConfig';
	id?: number;
	curves: BezierConfig[];
	/**
	 * The last anchor is held on the first, and that pair edits as an ordinary
	 * joint (dragged together, smooth/angled toggle). Absent means open.
	 */
	loopEnds?: boolean;
};

/**
 * The depth-curve x value that means "full shape" — depth 1, the level's own
 * cross-section unmodified. Below the baseline a level relaxes toward its
 * inscribed circle; above it, the lobes are exaggerated.
 */
export const DEFAULT_DEPTH_CURVE_BASELINE = 100;

export type DepthCurveConfig = {
	type: 'DepthCurveConfig';
	id?: number;
	/** x value mapped to depth 1. See DEFAULT_DEPTH_CURVE_BASELINE. */
	depthCurveBaseline: number;
	curves: BezierConfig[];
};

export type SpineCurveConfig = {
	type: 'SpineCurveConfig';
	id?: Id;
	angle: number;
	curves: BezierConfig[];
};

export type CurveSampleMethod =
	| { method: 'divideCurvePath'; divisions: number }
	| { method: 'divideCurve'; divisions: number }
	| { method: 'divideSide'; divisions: number }
	| { method: 'preserveAspectRatio'; divisions: number; narrowRegion?: NarrowRegionConfig }
	| { method: 'spineCurve'; divisions: number; minInsideGap?: number };

/** Default `minInsideGap` for the spineCurve sample method. */
export const DEFAULT_MIN_INSIDE_GAP = 0.6;

/**
 * Caps how many levels preserveAspectRatio spends where the silhouette is narrow.
 * Spans of the silhouette with x below `width` hold their quads at `aspectRatio`
 * instead of the globule-wide average; the rest of `divisions` is then shared out
 * by the usual aspect-ratio search over the wider spans.
 */
export type NarrowRegionConfig = {
	/** Silhouette x (editor units) below which a span counts as narrow. 0 disables. */
	width: number;
	/** Quad height / width held inside narrow spans. Larger = fewer, taller quads. */
	aspectRatio: number;
};

export type CurveSampleMethodMethod = CurveSampleMethod['method'];

export const isCurveSampleMethodMethod = (m: string): m is CurveSampleMethodMethod =>
	['divideCurvePath', 'divideCurve', 'divideSide', 'preserveAspectRatio', 'spineCurve'].includes(m);

/**
 * How a cross section blends toward the next one. `u` (0..1, the position between
 * the two) is mapped through the blend before the shapes are interpolated.
 *
 * - `linear` — constant-rate morph. The rate jumps at each cross section, which
 *   shows as a crease in the surface there.
 * - `bezier` — `curve` read like CSS `cubic-bezier`: x is u, y is the morph
 *   fraction. Only the two handles count; the ends are always (0,0) and (1,1).
 *   Handles with y = 0 and y = 1 (the default) start and stop the morph at rest,
 *   so it is smooth through every cross section.
 *
 * Absent means the default smooth bezier (see DEFAULT_GCS_EASE).
 */
export type GcsBlend = { mode: 'linear' } | { mode: 'bezier'; curve: BezierConfig };

export type ShapeConfig = {
	type: 'ShapeConfig';
	id?: number;
	/** Marks the primary GCS of a globule (the one legacy single-GCS readers use). */
	isPrimary?: boolean;
	/** Silhouette level (integer 0..divisions) this GCS sits at; null/undefined = auto-spread. */
	level?: number;
	/** How this GCS blends toward the next one in the list. */
	blend?: GcsBlend;
	// divisions: number;
	sampleMethod: CurveSampleMethod;
	symmetry: 'asymmetric' | 'radial' | 'lateral' | 'radial-lateral';
	symmetryNumber: number;
	curves: BezierConfig[];
};

export type Validation = {
	isValid: boolean;
	msg: string[];
};

export type Strut = {
	tiling: Tiling;
	orientation: StrutOrientation;
	radiate: RadiateOrientation;
	facets: Facet[];
};

export type StrutConfig = {
	type: 'StrutConfig';
	id?: number;
	tiling: Tiling;
	orientation: StrutOrientation;
	radiate: RadiateOrientation;
	width: number;
};

type Tiling = BandStyle;
export type StrutOrientation = 'inside' | 'outside' | 'half';
export type RadiateOrientation = 'level' | 'orthogonal' | 'hybrid';

export type Id = TempId | number;
// SUPER
export type SuperGlobuleConfig = {
	type: 'SuperGlobuleConfig';
	id: Id;
	name?: string;
	subGlobuleConfigs: SubGlobuleConfig[];
	projectionConfigs: BaseProjectionConfig[];
	voronoiConfig?: VoronoiConfig;
};

// Sentinel cell index for the "opening" side of a rim (boundary-tracing) Voronoi
// edge: such an edge borders a real cell on one side and an opening on the other.
export const OPENING = -1;

// Which generation pipelines to run. Wired to the viewControl `any` flags so a
// pipeline only runs when its output is wanted (see superGlobuleStores).
export type PipelineGates = {
	globuleTube: boolean;
	projection: boolean;
	voronoi: boolean;
};

// A non-fatal failure from one pipeline. Collected (not thrown) so a single
// pipeline's failure can't abort the others; surfaced to the user as a warning.
export type PipelineError = {
	pipeline: keyof PipelineGates;
	message: string;
};

export type SuperGlobule = {
	type: 'SuperGlobule';
	superGlobuleConfigId: Id;
	name?: string;
	globuleTubes: Tube[];
	projections: {
		projection: Projection;
		polyhedron: Polyhedron;
		tubes: Tube[];
		surfaceProjectionTubes: Tube[];
		surface: Object3D;
	}[];
	voronoiResult?: {
		tubes: Tube[];
		surfaceProjectionTubes: Tube[];
		surface: Object3D;
		// Per-edge surface-Voronoi geometry (length + edge->offset width) for
		// auto-deriving edge divisions. Empty for the geodesic method.
		voronoiEdgeMetrics?: { length: number; width: number }[];
	};
	// Non-fatal per-pipeline failures from this generation pass, if any.
	pipelineErrors?: PipelineError[];
};

/**
 * The matched pair of mesh points that define each axis extent of the model
 * bounding box: `[minPoint, maxPoint]` per axis. The extent along an axis is the
 * distance between the two points' coordinates on that axis. Used to render
 * measurement indicators so the derived model size can be visually verified.
 */
export type AxisExtremes = {
	x: [Vector3, Vector3];
	y: [Vector3, Vector3];
	z: [Vector3, Vector3];
};

export type SuperGlobuleMesh = {
	type: 'SuperGlobuleMesh';
	superGlobuleConfigId: Id;
	projectionAddresses: GlobuleAddress_Facet[];
	bounds: Box3;
	/** Null when the model has no geometry points. */
	extremes: AxisExtremes | null;
	/** The open ends of the globule tubes, each measured across X. */
	openings: TubeOpening[];
};

// SUB
export type SubGlobuleConfig = {
	type: 'SubGlobuleConfig';
	id: Id;
	name?: string;
	globuleConfig: GlobuleConfig;
	transforms: ChainableTransform[];
};

// GLOBULE
export type GlobuleData = {
	levels: Level[];
	bands: Band[];
	struts?: Strut[];
	endCaps?: {
		topCap: EndCapGeometry | null;
		bottomCap: EndCapGeometry | null;
	};
};

export type GlobuleGeometry = {
	type: 'GlobuleGeometry';
	globuleConfigId: Id;
	subGlobuleConfigId?: Id;
	subGlobuleRecurrence?: number;
	name?: string;
	points: Vector3[];
};

// number array allows for arbitrary, and repeating application of transforms
type Recurrence = RecombinatoryRecurrence[];

type GlobuleAddressed = undefined;
export type BandAddressed = number;

export type GeometryAddress<T extends GlobuleAddressed | BandAddressed> = {
	s: number;
	g: GlobuleAddress;
	b: T;
};

type GlobuleAddress = number[]; // where array position indicates transform index and arrayitem value indicates recurrence index

export type GlobuleConfigCoordinates = { s: number; t: number; r: number };
export type BandConfigCoordinates = GlobuleConfigCoordinates & { b: number };
type BandEnd = 'start' | 'end';
type BandMapping = {
	originJoin: BandEnd;
	partnerJoin: BandEnd;
	originIndex: number;
	partnerAddress: GeometryAddress<number>;
};

type Recombination = {
	bandMap: BandMapping[];
};

export type RecombinatoryRecurrence = {
	multiplier: number;
	ghost?: boolean;
	recombines?: Recombination;
};

type GlobuleTransformTranslate = { translate: Point3 };
type GlobuleTransformRotate = { rotate: GlobuleRotate };
type GlobuleTransformReflect = { reflect: GlobuleReflect };
type GlobuleTransformScale = { scale: GlobuleScale };

type GlobuleTransform =
	| GlobuleTransformTranslate
	| GlobuleTransformRotate
	| GlobuleTransformReflect
	| GlobuleTransformScale;

type ChainableTransform = {
	recurs: Recurrence;
} & GlobuleTransform;

type GlobuleReflect = { anchor: Point3; normal: Point3 };
type GlobuleScale = { anchor: Point3; scaleValue: number };
type GlobuleRotate = { angle: number; anchor: Point3; axis: Point3 };

export type GlobuleConfig = {
	[key: string]:
		| ShapeConfig
		| ShapeConfig[]
		| LevelConfig
		| SilhouetteConfig
		| DepthCurveConfig
		| SpineCurveConfig
		| BandConfig
		| StrutConfig
		| RenderConfig
		| EndCapConfig
		| string
		| number
		| boolean
		| undefined;

	type: 'GlobuleConfig';
	id: Id;
	name?: string;
	isModified?: boolean;
	shapeConfigs: ShapeConfig[];
	/**
	 * Scales every GCS's sampling `divisions` (positive integer, default 1), so
	 * the configs' band counts can be raised together without editing each one.
	 */
	gcsMultiplier?: number;
	levelConfig: LevelConfig;
	silhouetteConfig: SilhouetteConfig;
	depthCurveConfig: DepthCurveConfig;
	spineCurveConfig: SpineCurveConfig;
	bandConfig: BandConfig;
	strutConfig: StrutConfig;
	renderConfig: RenderConfig;
	endCaps?: EndCapConfig;
};

export type GlobulePatternConfig = {
	type: 'GlobulePatternConfig';
	id: Id;
	name?: string;
	cutoutConfig: CutoutConfig;
	patternConfig: PatternConfig;
	patternViewConfig: PatternViewConfig;
	patternTypeConfig: PatternTypeConfig;
};

export type TabConfig = {
	lead: TrianglePoint;
	follow: TrianglePoint;
};
export type TabWidth = { style: 'fixed'; value: number } | { style: 'fraction'; value: number };
export type BandStyle = 'circumference' | 'helical-left' | 'helical-right';
type TabScore = 0.5 | 0.75 | 0.9;
export type StripSide = 'greater' | 'lesser';
export type TabDirection = StripSide | 'both';
// TODO - add a direction setting which will result in tabs on both sides
export type TabStyle =
	| { style: 'full'; direction: TabDirection; scored?: TabScore } // for circumference bands, left and right are relative to rotation direction
	| {
			style: 'trapezoid';
			direction: TabDirection;
			width: TabWidth;
			inset?: number;
			scored?: TabScore;
	  }
	| {
			style: 'multi-facet-full';
			direction: TabDirection;
			directionMulti: -1 | 1;
			footprint: 'strut' | 'band';
			scored?: TabScore;
	  }
	| {
			style: 'multi-facet-trapezoid';
			direction: TabDirection;
			directionMulti: -1 | 1;
			footprint: 'strut' | 'band';
			width: TabWidth;
			inset?: number;
			scored?: TabScore;
	  };

export type BandConfig = {
	type: 'BandConfig';
	id?: number;
	bandStyle: BandStyle;
	offsetBy: -2 | -1 | 0 | 1 | 2;
	tabStyle: TabStyle;
};

type RenderRange = {
	[key: string]: number | string | undefined;
	rangeStyle: 'slice';
	bandStart: number;
	bandCount?: number;
	facetStart: number;
	facetCount?: number;
	levelStart: number;
	levelCount?: number;
	strutStart: number;
	strutCount?: number;
};

export type RenderConfig = {
	type: 'RenderConfig';
	id?: number;
	ranges: RenderRange;
	show: {
		[key: string]: boolean;
		tabs: boolean;
		levels: boolean;
		bands: boolean;
		patterns: boolean;
		edges: boolean;
	};
};

export type Strip = Band | Strut;

export type Point = {
	x: number;
	y: number;
};

export type Point3 = {
	x: number;
	y: number;
	z: number;
};

// interface FlowerOfLifeBand {
// 	mode: PatternMode;
// 	facets: FlowerOfLifeTriangle[];
// 	svgBand: string;
// }

// Quadrilaterals

export type Quadrilateral = {
	a: Vector3;
	b: Vector3;
	c: Vector3;
	d: Vector3;
};

/*
	Quadrilateral diagram:
	
	d ------- c
	|         |
	|         |
	|         |
	a ------- b

*/

/* 
Triangle layout diagram:
    	    d________c
				/c\b     a/
			/		 \	  /
		/a     b\c/
	a---------b
*/
export type QuadrilateralTransformMatrix = {
	u: Vector3;
	v: Vector3;
	w: Vector3;
};

export type TempIdPrefix = 'sup' | 'sub' | 'glb' | 'cfg';
type TempId = string;

/////////////////////////////////

export type ScaleUnit = 'in' | 'mm' | 'px';
export type PatternScale = {
	unit: ScaleUnit;
	secondary?: {
		unit: ScaleUnit;
		quantity: number;
	};
	unitPerSvgUnit: number;
	quantity: number;
};
