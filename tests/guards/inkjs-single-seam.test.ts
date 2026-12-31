/**
 * THE INK COMPILER IS LOADED IN ONE PLACE (12.9, D75). `inkjs` is a compiler fed the author's own text, so it runs in a
 * worker thread the EXPORTER starts, under a deadline and a memory bound, and nowhere else. Held here:
 *
 *   - `src/lib/game/ink/check-thread.ts` is the one module of ours that names the package, by any import, a type's too;
 *   - only the thread's entry point, `scripts/ink-check-worker.ts`, bundles that module (`check.ts` and the export build
 *     take its TYPES and start the thread by its file), so no web page, route, worker job or other script holds the
 *     compiler, and the browser never does;
 *   - never `PosixFileHandler`, inkjs's reader of the disk: the compiler is handed our own files, from memory;
 *   - no model module is reached from `src/lib/game/ink` (D3, D75: the words are the author's, and nothing is filled in).
 *
 * It is written for honest mistakes: a computed `import()` is an edge it cannot see (another guard refuses those).
 */
import path from 'node:path';
import { bundledSpecifiers, namedSpecifiers, reachFrom, resolveSpecifier } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { codeModuleFiles, firstPartyModules, REPO_ROOT, repoRelative } from '../helpers/repo-files';

const SEAM = 'src/lib/game/ink/check-thread.ts';
const ENTRY = 'scripts/ink-check-worker.ts';
const isInkjs = (spec: string): boolean => spec === 'inkjs' || spec.startsWith('inkjs/');

/** Every module of ours, tests aside, as repository paths. */
const modules = (p: Population): string[] => codeModuleFiles({ tests: false }, p.files).map(repoRelative);

/** The modules that name the package at all. */
function namingInkjs(p: Population): string[] {
    return modules(p).filter((rel) => namedSpecifiers(p.textOf(rel)).some(isInkjs) || bundledSpecifiers(p.textOf(rel), rel).some(isInkjs));
}

/** The modules that bundle the seam (a value import, a re-export, a require or an import()). */
function bundlingTheSeam(p: Population): string[] {
    const files = new Set(p.files);
    return modules(p).filter((rel) =>
        bundledSpecifiers(p.textOf(rel), rel).some((spec) => {
            const at = resolveSpecifier(spec, path.join(REPO_ROOT, rel), (f) => files.has(repoRelative(f)));
            return at !== null && repoRelative(at) === SEAM;
        }),
    );
}

describe('inkjs', () => {
    it('is named by the check thread and by nothing else of ours', () => {
        expect(namingInkjs(GIT_POPULATION)).toEqual([SEAM]);
    });

    it('the check thread is bundled by its worker’s entry point alone', () => {
        expect(bundlingTheSeam(GIT_POPULATION)).toEqual([ENTRY]);
    });

    it('a module planted anywhere that names the package, or bundles the seam, is found', () => {
        const planted = withPlants({
            'src/app/api/planted/route.ts': "import { Story } from 'inkjs';\nexport const GET = () => new Response(String(Story));\n",
            'src/components/planted/Ink.tsx': "import type { Story } from 'inkjs/engine/Story';\nexport type S = Story;\n",
            'desktop/planted.ts': "const ink = require('inkjs/full');\nexport default ink;\n",
            'scripts/planted.ts': "export { checkInkSource } from '../src/lib/game/ink/check-thread';\n",
            'src/app-layer/usecases/planted.ts': "export const load = () => import('@/lib/game/ink/check-thread');\n",
        });
        expect(namingInkjs(planted)).toEqual(['desktop/planted.ts', 'src/app/api/planted/route.ts', 'src/components/planted/Ink.tsx', SEAM].sort());
        expect(bundlingTheSeam(planted)).toEqual([ENTRY, 'scripts/planted.ts', 'src/app-layer/usecases/planted.ts'].sort());
    });

    it('never reads the disk: nothing of ours names inkjs’s own file handlers', () => {
        const naming = modules(GIT_POPULATION).filter((rel) => /PosixFileHandler|JsonFileHandler/.test(GIT_POPULATION.textOf(rel).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
        expect(naming).toEqual([]);
    });
});

describe('no model takes part (D3, D75)', () => {
    const abs = (rel: string) => path.join(REPO_ROOT, rel);
    const CORE = ['src/lib/ai/providers/anthropic.ts', 'src/lib/ai/providers/registry.ts', 'src/lib/ai/call-structured.ts', 'src/lib/ai/server-tool-loop.ts', 'src/lib/ai/model-stub.ts', 'src/app-layer/usecases/model-calls.ts'].map(abs);

    it('nothing under src/lib/game/ink, nor the thread’s entry point, reaches a model module', () => {
        const core = new Set(CORE);
        const models = new Set([
            ...CORE,
            ...firstPartyModules(GIT_POPULATION.files).filter((f) => bundledSpecifiers(GIT_POPULATION.textOf(f), f).some((spec) => { const t = resolveSpecifier(spec, f); return t !== null && core.has(t); })),
        ]);
        const roots = [...GIT_POPULATION.files.filter((f) => f.startsWith('src/lib/game/ink/') && /\.tsx?$/.test(f)), ENTRY].map(abs);
        expect(roots.length).toBeGreaterThanOrEqual(7);
        const reach = reachFrom(roots);
        expect([...reach.reached.keys()].filter((f) => models.has(f)).map((f) => reach.via(f))).toEqual([]);
        // The check can fail: the question engine's seam is a model module, and is found from its own root.
        expect([...reachFrom([abs('src/lib/interview/model-seam.ts')]).reached.keys()].some((f) => models.has(f))).toBe(true);
    });
});
