/**
 * NO MODULE UNDER src/ BUT A `.ts` OR A `.tsx` (fs review, tests-3 and the D3 guard's own gap; its repair review for
 * `.mts` and `.cts`). tsconfig sets `allowJs`, so a `.js` module under src/ type-checks and is bundled by webpack (the
 * app) and esbuild (the worker and the exporter), and its `any` parameters are written without an `any` for
 * no-explicit-any to refuse; and a `.mts` / `.cts` module is TypeScript that tsc type-checks when it is imported
 * (`./x.mjs` names `x.mts`) and esbuild bundles (measured: `src/app-layer/usecases/zz-draft-writer.mts`, importing
 * `callStructured` and `restoreSceneText` side by side and imported as `./zz-draft-writer.mjs`, passed tsc and ESLint
 * and esbuild bundled the writer through it). Measured before that: the `.js` spelling of the same module left the D3
 * guard green with ESLint clean.
 *
 * The D3 and dials guards now judge every code module git lists, in every tree and of every extension
 * (`codeModuleFiles` in tests/helpers/repo-files.ts), and the comments guard's rule 4 and the body-read scan read every
 * extension too; but each says less about a JavaScript module than about a TypeScript one, since its types are
 * inferred, and none of them has a reason to meet one. So the source trees the bundlers resolve `@/` and
 * `@inkquisitor/ui/` into hold no module of any code extension but `.ts` / `.tsx`: a file ending `.js`, `.jsx`,
 * `.mjs`, `.cjs`, `.mts` or `.cts` (any case) there is refused by its path, whatever it holds. Code outside those trees
 * (scripts/, eslint-rules/, the root's configurations) is not refused here: a module there that src/ imports is in the
 * D3 and dials populations, and a route that imports one is in the cross-origin census.
 *
 * WHAT THIS GUARD DEFENDS AGAINST (owner decision 14, 2026-12-23): honest mistakes, the ordinary code an honest
 * contributor or an assistant might write. A deliberate author with commit access, who could as well edit this guard,
 * is caught by review and the merge rules, not here: the shapes the audit's reviews built to get past it are listed in
 * issue #194, and the guard is not tightened against them. A form ordinary code takes that slips past it is a gap to
 * close.
 */
import { repoRelativeFiles } from '../helpers/repo-files';

/** The source trees `@/` and `@inkquisitor/ui/` name (tsconfig `paths`). */
const SOURCE_TREES = ['src/', 'packages/ui/src/'];
/** The code extensions other than `.ts` / `.tsx` that `allowJs`, tsc's module resolution or the bundlers read. */
const NOT_TS_OR_TSX = /\.(?:js|jsx|mjs|cjs|mts|cts)$/i;

/** The files of `files` (repository paths) that are modules of another code extension under a source tree. */
function otherModulesUnderSource(files: readonly string[]): string[] {
    return files.filter((f) => SOURCE_TREES.some((tree) => f.startsWith(tree)) && NOT_TS_OR_TSX.test(f)).sort();
}

it('holds no module but a .ts or a .tsx under the source trees, from git’s population (tracked and untracked, not ignored)', () => {
    const files = repoRelativeFiles();
    // zero is never complete: the population is the trees' real files
    expect(files.filter((f) => f.startsWith('src/')).length).toBeGreaterThan(1000);
    expect(files.filter((f) => f.startsWith('packages/ui/src/')).length).toBeGreaterThan(10);
    expect(otherModulesUnderSource(files)).toEqual([]);
});

it('refuses a module of another code extension by its path, the reviews’ model module that takes the scene-text writer first', () => {
    const tree = [...repoRelativeFiles()];
    const planted = [
        // the review's plant: `import { callStructured } from './model-calls'; import { restoreSceneText } from './manuscript-text';`
        'src/app-layer/usecases/zz-draft-writer.js',
        // the repair review's plant: the same model module as a `.mts`, imported as `./zz-draft-writer.mjs`
        'src/app-layer/usecases/zz-draft-writer.mts',
        'src/lib/zz-common.cts',
        'packages/ui/src/zz-primitive.MTS',
        'src/lib/http/zz-same.js',
        'src/components/zz-panel.jsx',
        'src/lib/zz-module.mjs',
        'src/lib/zz-common.cjs',
        'src/lib/zz-upper.JS',
        'packages/ui/src/zz-primitive.js',
    ];
    for (const file of planted) expect([file, otherModulesUnderSource([...tree, file])]).toEqual([file, [file]]);
    // what is not a module of another code extension under a source tree is left alone
    expect(otherModulesUnderSource(['scripts/pdf-text-worker.mjs', 'scripts/zz.mts', 'src/lib/x.ts', 'src/lib/x.tsx', 'src/lib/x.d.ts', 'src/lib/x.json', 'srcx/y.js', 'tests/helpers/incoming-body-scan.mjs'])).toEqual([]);
});
