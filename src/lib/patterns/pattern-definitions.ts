import type {
	PathSegment,
	Quadrilateral,
	PatternGenerator,
	TiledPatternConfig,
	GridVariant,
	PanelVariant,
	BandCutPattern,
	TiledPatternVariant,
	TubeCutPattern
} from '#lib/types.js';
import { adjustCarnation, generateCarnation } from './tiled-carnation-pattern';
import { generateAuxetic } from './tiled-bowtie-pattern';
import { generateBranched } from './banded-branched-pattern';
import {
	HEXPARQUET_SUBUNIT_COUNT,
	adjustHexparquetAfterMapping,
	adjustHexparquetAfterTiling,
	generateHexparquetPreview,
	generateHexparquetSubunits
} from './tiled-hexparquet-pattern';
import {
	HEXPARQUET2_SUBUNIT_COUNT,
	adjustHexparquet2AfterTiling,
	generateHexparquet2Preview,
	generateHexparquet2Subunits
} from './tiled-hexparquet2-pattern';
import {
	HEXPARQUET2B_SUBUNIT_COUNT,
	adjustHexparquet2bAfterTiling,
	generateHexparquet2bPreview,
	generateHexparquet2bSubunits
} from './tiled-hexparquet2b-pattern';
import {
	ANTALYA_SUBUNIT_COUNT,
	adjustAntalyaAfterTiling,
	generateAntalyaPreview,
	generateAntalyaSubunits
} from './tiled-antalya-pattern';
import {
	SIMPLE_HEX_SUBUNIT_COUNT,
	adjustSimpleHexAfterTiling,
	generateSimpleHexPreview,
	generateSimpleHexSubunits,
	simpleHexAnchorUnitPoint
} from './tiled-simple-hex-pattern';
import {
	ASANOHA_SUBUNIT_COUNT,
	adjustAsanohaAfterTiling,
	generateAsanohaPreview,
	generateAsanohaSubunits
} from './tiled-asanoha-pattern';
import {
	FLOWER_OF_LIFE_SUBUNIT_COUNT,
	adjustFlowerOfLifeAfterMapping,
	adjustFlowerOfLifeAfterTiling,
	flowerOfLifeAnchorUnitPoint,
	generateFlowerOfLifePreview,
	generateFlowerOfLifeSubunits
} from './tiled-flower-of-life-pattern';
import { generateGridPattern, adjustGridPatternAfterMapping } from './tiled-grid-pattern';
import { algorithms } from './pattern-registry';
import {
	adjustPanelPatternAfterTiling,
	generatePanelPattern
} from './tiled-triangle-panel-pattern';

const builtInPatternsEntries: { [key: string]: PatternGenerator } = {};
for (const algorithm of algorithms) {
	builtInPatternsEntries[algorithm.defaultSpec.id] = algorithm.createPatternsEntry(
		algorithm.defaultSpec
	);
}

/**
 * Pattern dispatch map. Built-in entries are populated at module load via the registry.
 * User-defined variants are registered/unregistered at runtime by `tilePatternSpecStore`.
 * Look up by id at call-time — do NOT snapshot Object.keys at module init.
 */
export const patterns: { [key: string]: PatternGenerator } = {
	...builtInPatternsEntries,
	'tiledBowtiePattern-0': {
		getPattern: (rows: number, columns: number) => generateAuxetic({ size: 1, rows, columns }),
		tagAnchor: { facetIndex: 0, segmentIndex: 7, angle: 0 }
	},
	'tiledCarnationPattern-0': {
		getPattern: (rows: number, columns: number) =>
			generateCarnation({ size: 1, rows, columns, variant: 0 }),
		tagAnchor: { facetIndex: 0, segmentIndex: 0 },
		adjustAfterTiling: (tiledBands: BandCutPattern[]) => {
			return adjustCarnation(tiledBands, 0);
		}
	},
	'tiledCarnationPattern-1': {
		getPattern: (rows: number, columns: number) =>
			generateCarnation({ size: 1, rows, columns, variant: 1 }),
		tagAnchor: { facetIndex: 0, segmentIndex: 0 },
		adjustAfterTiling: (tiledBands: BandCutPattern[]) => {
			return adjustCarnation(tiledBands, 1);
		}
	},
	'tiledAsanohaPattern-1': {
		subunitCount: ASANOHA_SUBUNIT_COUNT,
		// The single-unit form is the preview (A, B, A, B stacked into one quad).
		getPattern: (_rows: number, columns: number) => generateAsanohaPreview(columns),
		getSubunitPatterns: (columns: number) => generateAsanohaSubunits(columns),
		tagAnchor: { facetIndex: 0, quadEdge: { edge: 'ab', position: 'midPoint' } },
		adjustAfterTiling: (bands: BandCutPattern[], tiledPatternConfig: TiledPatternConfig) =>
			adjustAsanohaAfterTiling(bands, tiledPatternConfig),
		adjustAfterTilingNeedsEndPartners: false
	},
	'tiledHexparquetPattern-0': {
		subunitCount: HEXPARQUET_SUBUNIT_COUNT,
		// The single-unit form is the preview (all subunits stacked into one quad).
		getPattern: (_rows: number, columns: number) => generateHexparquetPreview(columns),
		getSubunitPatterns: (columns: number) => generateHexparquetSubunits(columns),
		tagAnchor: { facetIndex: 0, quadEdge: { edge: 'ab', position: 'midPoint' } },
		adjustAfterMapping: (
			patternBand: PathSegment[][],
			quadBand: Quadrilateral[],
			tiledPatternConfig: TiledPatternConfig
		) => adjustHexparquetAfterMapping(patternBand, quadBand, tiledPatternConfig),
		adjustAfterTiling: (bands: BandCutPattern[], tiledPatternConfig: TiledPatternConfig) =>
			adjustHexparquetAfterTiling(bands, tiledPatternConfig),
		adjustAfterTilingNeedsEndPartners: false
	},
	'tiledHexparquet2Pattern-0': {
		subunitCount: HEXPARQUET2_SUBUNIT_COUNT,
		// The single-unit form is the preview (all subunits stacked into one quad).
		getPattern: (_rows: number, columns: number) => generateHexparquet2Preview(columns),
		getSubunitPatterns: (columns: number) => generateHexparquet2Subunits(columns),
		tagAnchor: { facetIndex: 0, quadEdge: { edge: 'ab', position: 'midPoint' } },
		adjustAfterTiling: (bands: BandCutPattern[], tiledPatternConfig: TiledPatternConfig) =>
			adjustHexparquet2AfterTiling(bands, tiledPatternConfig),
		adjustAfterTilingNeedsEndPartners: false
	},
	'tiledHexparquet2bPattern-0': {
		subunitCount: HEXPARQUET2B_SUBUNIT_COUNT,
		// The single-unit form is the preview (both subunits stacked into one quad).
		getPattern: (_rows: number, columns: number) => generateHexparquet2bPreview(columns),
		getSubunitPatterns: (columns: number) => generateHexparquet2bSubunits(columns),
		tagAnchor: { facetIndex: 0, quadEdge: { edge: 'ab', position: 'midPoint' } },
		adjustAfterTiling: (bands: BandCutPattern[], tiledPatternConfig: TiledPatternConfig) =>
			adjustHexparquet2bAfterTiling(bands, tiledPatternConfig),
		adjustAfterTilingNeedsEndPartners: false
	},
	'tiledAntalyaPattern-0': {
		subunitCount: ANTALYA_SUBUNIT_COUNT,
		// The single-unit form is the preview (A and B stacked into one quad).
		getPattern: (_rows: number, columns: number) => generateAntalyaPreview(columns),
		// Cycles a unit's two halves; the adjuster rebuilds each facet as A or B by band parity.
		getSubunitPatterns: (columns: number) => generateAntalyaSubunits(columns),
		tagAnchor: { facetIndex: 0, quadEdge: { edge: 'ab', position: 'midPoint' } },
		adjustAfterTiling: (bands: BandCutPattern[], tiledPatternConfig: TiledPatternConfig) =>
			adjustAntalyaAfterTiling(bands, tiledPatternConfig),
		adjustAfterTilingNeedsEndPartners: false
	},
	'tiledSimpleHexPattern-0': {
		subunitCount: SIMPLE_HEX_SUBUNIT_COUNT,
		// The single-unit form is the preview (both subunits stacked into one quad).
		getPattern: (_rows: number, columns: number) => generateSimpleHexPreview(columns),
		getSubunitPatterns: (columns: number) => generateSimpleHexSubunits(columns),
		// The adjuster moves the anchor to a real post-adjustment node (see `startLabelAnchor`).
		tagAnchor: { facetIndex: 0, anchorUnitPoint: simpleHexAnchorUnitPoint },
		adjustAfterTiling: (
			bands: BandCutPattern[],
			tiledPatternConfig: TiledPatternConfig,
			tubes: TubeCutPattern[]
		) => adjustSimpleHexAfterTiling(bands, tiledPatternConfig, tubes),
		adjustAfterTilingNeedsEndPartners: false
	},
	'tiledFlowerOfLifePattern-0': {
		subunitCount: FLOWER_OF_LIFE_SUBUNIT_COUNT,
		// Every quad is the same; the adjuster rebuilds the band's first and last quads.
		getPattern: (_rows: number, columns: number) => generateFlowerOfLifePreview(columns),
		getSubunitPatterns: (columns: number) => generateFlowerOfLifeSubunits(columns),
		// On the start cap arc, not the start/split edge; the tiling pass moves it
		// onto the straight cap when `endCaps` is on.
		tagAnchor: {
			facetIndex: 0,
			anchorUnitPoint: (_rows: number, columns: number) => flowerOfLifeAnchorUnitPoint(columns)
		},
		adjustAfterMapping: (
			patternBand: PathSegment[][],
			quadBand: Quadrilateral[],
			tiledPatternConfig: TiledPatternConfig,
			bandContext?: { leftPartnerBand?: number }
		) => adjustFlowerOfLifeAfterMapping(patternBand, quadBand, tiledPatternConfig, bandContext),
		adjustAfterTiling: (bands: BandCutPattern[], tiledPatternConfig: TiledPatternConfig) =>
			adjustFlowerOfLifeAfterTiling(bands, tiledPatternConfig),
		adjustAfterTilingNeedsEndPartners: false
	},
	'tiledGridPattern-0': {
		getPattern: (
			rows: number,
			columns: number,
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			quadBand: Quadrilateral[] | undefined = undefined,
			variant: GridVariant | undefined = 'rect'
		) => {
			return generateGridPattern({ size: 1, rows, columns, variant });
		},
		tagAnchor: { facetIndex: 0, segmentIndex: 1 },
		adjustAfterMapping: (
			patternBand: PathSegment[][],
			quadBand: Quadrilateral[],
			tiledPatternConfig: TiledPatternConfig,
			bandContext?: { hasOuterPartner: boolean; bandIndex: number }
		) => adjustGridPatternAfterMapping(patternBand, quadBand, tiledPatternConfig, bandContext)
	},
	'tiledPanelPattern-0': {
		getPattern: (
			rows: number,
			columns: number,
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			quadBand: Quadrilateral[] | undefined = undefined,
			variant: TiledPatternVariant = 'triangle-0'
		) => {
			// The registry hands any tiled variant; generatePanelPattern already treats
			// everything but 'triangle-1' as 'triangle-0', so narrowing here is identical.
			const panelVariant: PanelVariant = variant === 'triangle-1' ? 'triangle-1' : 'triangle-0';
			return generatePanelPattern({ size: 1, variant: panelVariant });
		},
		tagAnchor: { facetIndex: 0, segmentIndex: 1 },
		adjustAfterMapping: (patternBand: PathSegment[][]) => adjustPanelPatternAfterTiling(patternBand)
	},
	'bandedBranchedPattern-0': {
		getPattern: (rows: number, columns: number, quadBand?: Quadrilateral[]) => {
			if (!quadBand) {
				throw new Error('quadBand Required for bandedBranchPattern-0');
			}
			return generateBranched(quadBand, { rows, columns, variant: 0 });
		},
		tagAnchor: { facetIndex: 0, segmentIndex: 5 },
		adjustAfterTiling: (tiledBands: BandCutPattern[]) => {
			// variant was omitted before; generateCarnation defaults an undefined variant to 0
			return adjustCarnation(tiledBands, 0);
		}
	}
};

// The id Asanoha had while it shipped beside the legacy version; designs saved
// then still resolve. Not in `tiledPatternConfigs`, so the picker shows Asanoha once.
patterns['tiledAsanohaSplitPattern-0'] = patterns['tiledAsanohaPattern-1'];
