/**
 * WHAT A TOOL SAYS NEVER REACHES A MODEL (Phase 14.H, item 7, H10; rule 4). A name in a model's file, an object's or a
 * material's in Blender, a custom property, a line of the runner's: each is untrusted text, and none of Phase 14 is shown
 * to a model at all. So no module that calls a model (the core, and every module that imports one directly, derived as
 * the D3 guard derives them) may reach, at any depth, a module that reads what a tool or a file of a game holds: the
 * tools, their adapters, the asset and layout readers, the tool host and the usecases about them. The one shape in which
 * a tool's text is meant to go towards a model, an outside server's `forModel` block (13.6), is fenced by the prompt
 * builder; it, too, is reached by no model module today, so the day one does, this guard names it and the change is
 * judged.
 *
 * What this guard defends against is the honest import, the one an assistant writes to put a scene's names in a
 * question; a deliberate author with commit access is review's (owner decision 14). Its population is every code module
 * git lists (`codeModuleFiles`), and it proves itself on a planted chain.
 */
import path from 'node:path';
import { reachFrom, resolveSpecifier, specifiersOf } from '../helpers/client-import-graph';
import { codeModuleFiles, REPO_ROOT, repoRelative } from '../helpers/repo-files';

const MODEL_CORE = ['src/lib/ai/client.ts', 'src/lib/ai/call-structured.ts', 'src/lib/ai/server-tool-loop.ts', 'src/lib/ai/model-stub.ts', 'src/app-layer/usecases/model-calls.ts'];

/** What reads a tool's text or a game file's own: a path of the repository that starts with one of these. */
const TOOL_TEXT = [
    'src/lib/tools/',
    'src/lib/game/asset/',
    'src/lib/game/layout/',
    'src/app-layer/tool-host/',
    'src/app-layer/usecases/agent-run',
    'src/app-layer/usecases/tool-call-steps',
    'src/app-layer/usecases/checkpoint-steps',
    'src/app-layer/usecases/asset-',
    'src/app-layer/usecases/game-assets',
    'src/app-layer/usecases/game-layouts',
    'src/app-layer/usecases/level-build',
    'src/app-layer/usecases/run-rollback',
    'src/app-layer/usecases/tools',
    'scripts/tool-host',
    'scripts/asset-check-worker',
    'bridges/',
];
/**
 * Modules under those paths that hold no text of a tool, each with why. The research brief's quote check reads the goals an
 * author gave their runs (`research-common.ts`, its index of the author's own words, which is never sent), and the
 * repository it reads them through brings the run's vocabulary: states, reasons and bounds, codes only.
 */
const HOLDS_NO_TOOL_TEXT: Readonly<Record<string, string>> = {
    'src/lib/tools/run-vocabulary.ts': 'the states, reasons and bounds of a run: codes and numbers, client-safe',
};
const readsToolText = (rel: string): boolean => TOOL_TEXT.some((p) => rel.startsWith(p)) && !(rel in HOLDS_NO_TOOL_TEXT);

function modelModules(files: readonly string[]): string[] {
    const core = new Set(MODEL_CORE.map((f) => path.join(REPO_ROOT, f)));
    const importers = files.filter((f) => specifiersOf(f).some((spec) => core.has(resolveSpecifier(spec, f) ?? '')));
    return [...new Set([...core, ...importers])];
}

/** Every tool-text module a model module reaches, with the chain that reaches it. */
function offences(roots: readonly string[], reach: typeof reachFrom = reachFrom): string[] {
    const { reached, via } = reach(roots);
    return [...reached.keys()].filter((f) => readsToolText(repoRelative(f))).map(via).sort();
}

describe('a tool’s text stays off the model path', () => {
    it('no module that calls a model reaches one that reads what a tool or a game’s file says', () => {
        const models = modelModules(codeModuleFiles({ tests: false }));
        // the derivation found the seams, so an empty answer below is not an empty population
        expect(models.map(repoRelative)).toEqual(expect.arrayContaining(['src/lib/interview/model-seam.ts', 'src/lib/enrichment/model-seam.ts']));
        expect(offences(models)).toEqual([]);
    });

    it('a model seam that imported a scene’s names would be named, with its chain', () => {
        const seam = path.join(REPO_ROOT, 'src/lib/interview/model-seam.ts');
        const planted = path.join(REPO_ROOT, 'src/lib/interview/scene-names.ts');
        const reader = path.join(REPO_ROOT, 'src/lib/tools/adapters/blender/side.ts');
        const graph = new Map<string, string[]>([
            [seam, [planted]],
            [planted, [reader]],
        ]);
        const plantedReach: typeof reachFrom = (roots) => {
            const reached = new Map<string, string | null>(roots.map((r) => [r, null]));
            for (const [from, tos] of graph) for (const to of tos) if (reached.has(from) && !reached.has(to)) reached.set(to, from);
            const via = (f: string): string => {
                const chain: string[] = [];
                for (let at: string | null | undefined = f; at; at = reached.get(at)) chain.unshift(repoRelative(at));
                return chain.join(' → ');
            };
            return { reached, unresolved: [], via };
        };
        expect(offences([seam], plantedReach)).toEqual(['src/lib/interview/model-seam.ts → src/lib/interview/scene-names.ts → src/lib/tools/adapters/blender/side.ts']);
    });
});
