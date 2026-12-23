/**
 * NO JAVASCRIPT SOURCE UNDER src/ (fs review, tests-3 and the D3 guard's own gap). tsconfig sets `allowJs`, so a `.js`
 * module under src/ type-checks and is bundled by webpack (the app) and esbuild (the worker and the exporter), and its
 * `any` parameters are written without an `any` for no-explicit-any to refuse. Several structural guards read only
 * `.ts` / `.tsx`: the D3 guard's populations (which modules are model modules, which take the scene-text writer) and the
 * dials guard's (which modules take a bible writer). Measured: `src/app-layer/usecases/zz-draft-writer.js` importing
 * `callStructured` and `restoreSceneText` side by side, a model module taking the scene-text writer, left the D3 guard
 * green with ESLint clean. The comments guard's rule 4 and the body-read scan read every extension, but each says
 * less about a JavaScript module than about a TypeScript one, since its types are inferred.
 *
 * None exists, and none has a reason to: so the source trees the bundlers resolve `@/` and `@inkquisitor/ui/` into hold
 * none, which closes `allowJs` for every guard that reads those trees at once. A file of an output extension
 * (`.js`, `.jsx`, `.mjs`, `.cjs`, any case) there is refused by its path, whatever it holds. Scripts that run as plain
 * Node modules (`scripts/*.mjs`, the parse workers) are outside both trees, and are no part of either bundle.
 */
import { repoRelativeFiles } from '../helpers/repo-files';

/** The source trees `@/` and `@inkquisitor/ui/` name (tsconfig `paths`). */
const SOURCE_TREES = ['src/', 'packages/ui/src/'];
/** The extensions of a JavaScript module, which `allowJs` lets tsc and the bundlers read. */
const JAVASCRIPT = /\.(?:js|jsx|mjs|cjs)$/i;

/** The files of `files` (repository paths) that are JavaScript modules under a source tree. */
function javascriptUnderSource(files: readonly string[]): string[] {
    return files.filter((f) => SOURCE_TREES.some((tree) => f.startsWith(tree)) && JAVASCRIPT.test(f)).sort();
}

it('holds no JavaScript module under the source trees, from git’s population (tracked and untracked, not ignored)', () => {
    const files = repoRelativeFiles();
    // zero is never complete: the population is the trees' real files
    expect(files.filter((f) => f.startsWith('src/')).length).toBeGreaterThan(1000);
    expect(files.filter((f) => f.startsWith('packages/ui/src/')).length).toBeGreaterThan(10);
    expect(javascriptUnderSource(files)).toEqual([]);
});

it('refuses a JavaScript module by its path, the review’s model module that takes the scene-text writer first', () => {
    const tree = [...repoRelativeFiles()];
    const planted = [
        // the review's plant: `import { callStructured } from './model-calls'; import { restoreSceneText } from './manuscript-text';`
        'src/app-layer/usecases/zz-draft-writer.js',
        'src/lib/http/zz-same.js',
        'src/components/zz-panel.jsx',
        'src/lib/zz-module.mjs',
        'src/lib/zz-common.cjs',
        'src/lib/zz-upper.JS',
        'packages/ui/src/zz-primitive.js',
    ];
    for (const file of planted) expect([file, javascriptUnderSource([...tree, file])]).toEqual([file, [file]]);
    // what is not a JavaScript module under a source tree is left alone
    expect(javascriptUnderSource(['scripts/pdf-text-worker.mjs', 'src/lib/x.ts', 'src/lib/x.tsx', 'src/lib/x.mts', 'src/lib/x.json', 'srcx/y.js', 'tests/helpers/incoming-body-scan.mjs'])).toEqual([]);
});
