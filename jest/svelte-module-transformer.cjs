/**
 * Compiles `.svelte.ts` / `.svelte.js` rune modules for Jest: strip types with
 * TypeScript, then compile runes with Svelte's `compileModule` (client build,
 * so `$state` / `$effect` are really reactive under test), then down to
 * CommonJS, which is what this Jest setup runs.
 */
const ts = require('typescript');
const { compileModule } = require('svelte/compiler');

module.exports = {
	process(source, filename) {
		const js = filename.endsWith('.ts')
			? ts.transpileModule(source, {
					fileName: filename,
					compilerOptions: {
						module: ts.ModuleKind.ESNext,
						target: ts.ScriptTarget.ES2022,
						verbatimModuleSyntax: false,
						sourceMap: false
					}
				}).outputText
			: source;
		const { js: out } = compileModule(js, { filename, generate: 'client', dev: false });
		const cjs = ts.transpileModule(out.code, {
			fileName: filename.replace(/\.ts$/, '.js'),
			compilerOptions: {
				module: ts.ModuleKind.CommonJS,
				target: ts.ScriptTarget.ES2022,
				esModuleInterop: true
			}
		}).outputText;
		return { code: cjs };
	}
};
