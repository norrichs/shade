import { AUTO_PERSIST_KEY, bootstrapShouldUsePersisted } from '#lib/persistable.js';
import { configStore } from '#lib/stores/config-store.svelte.js';
import { loadPersistedOrDefault } from './stores';

export type ShowProjectionGeometries = {
	[key: string]: boolean;
	any: boolean;
	surface: boolean;
	polygons: boolean;
	projection: boolean;
	surfaceProjection: boolean;
	sections: boolean;
	bands: boolean;
};

export type ShowGlobuleTubeGeometries = {
	[key: string]: boolean;
	any: boolean;
	bands: boolean;
	facets: boolean;
	sections: boolean;
};

export type ShowVoronoiGeometries = {
	[key: string]: boolean;
	any: boolean;
	bands: boolean;
	facets: boolean;
	sections: boolean;
	surfaceProjection: boolean;
};

export type ViewControls = {
	showProjectionGeometry: ShowProjectionGeometries;
	showGlobuleTubeGeometry: ShowGlobuleTubeGeometries;
	showVoronoiGeometry: ShowVoronoiGeometries;
};

const defaultViewControls = (): ViewControls => ({
	showProjectionGeometry: {
		any: false,
		surface: false,
		polygons: false,
		projection: false,
		surfaceProjection: true,
		sections: false,
		bands: false,
		facets: false
	},
	showGlobuleTubeGeometry: {
		any: false,
		bands: true,
		facets: false,
		sections: false
	},
	showVoronoiGeometry: {
		any: true,
		bands: false,
		facets: false,
		sections: false,
		surfaceProjection: true
	}
});

export const viewControlStore = configStore<ViewControls>(
	((): ViewControls => {
		const config = loadPersistedOrDefault(bootstrapShouldUsePersisted(), defaultViewControls);
		return config;
	})(),
	'ViewControlConfig',
	AUTO_PERSIST_KEY,
	bootstrapShouldUsePersisted()
);
