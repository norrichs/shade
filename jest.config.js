export default {
	preset: 'ts-jest/presets/default-esm',
	extensionsToTreatAsEsm: ['.ts'],
	testEnvironment: 'node',
	roots: ['<rootDir>/src'],
	testMatch: ['**/__tests__/**/*.test.ts', '**/?(*.)+(spec|test).ts'],
	testPathIgnorePatterns: ['<rootDir>/tests/test.ts'],
	transform: {
		// Rune modules first: they also match the plain `.ts` rule below.
		'^.+\\.svelte\\.(ts|js)$': '<rootDir>/jest/svelte-module-transformer.cjs',
		'^.+\\.ts$': [
			'ts-jest',
			{
				useESM: true
			}
		],
		'^.+\\.js$': [
			'ts-jest',
			{
				useESM: true
			}
		]
	},
	transformIgnorePatterns: [
		'node_modules/(?!(svelte|three|d3-.*|delaunator|robust-predicates|internmap|esm-env|uuid|fake-indexeddb|meshoptimizer)/)'
	],
	collectCoverageFrom: ['src/**/*.ts', '!src/**/*.d.ts'],
	moduleNameMapper: {
		// Kit 3 `#lib/...` subpath imports carry a `.js` extension that points at `.ts` sources.
		'^#lib/(.*)\\.js$': '<rootDir>/src/lib/$1',
		'^#lib/(.*)$': '<rootDir>/src/lib/$1',
		'^\\$app/(.*)$': '<rootDir>/src/app/$1',
		'^svelte/store$': '<rootDir>/node_modules/svelte/src/store/index-server.js',
		'^svelte$': '<rootDir>/node_modules/svelte/src/index-server.js'
	}
};
