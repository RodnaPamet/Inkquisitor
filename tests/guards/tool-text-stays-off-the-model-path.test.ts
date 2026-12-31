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

const MODEL_CORE = ['src/lib/ai/providers/anthropic.ts', 'src/lib/ai/providers/registry.ts', 'src/lib/ai/call-structured.ts', 'src/lib/ai/server-tool-loop.ts', 'src/lib/ai/model-stub.ts', 'src/app-layer/usecases/model-calls.ts'];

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
 * The purges of a book and a workspace, which every worker loads, remove a game's folders by the paths the app made.
 */
const HOLDS_NO_TOOL_TEXT: Readonly<Record<string, string>> = {
    'src/lib/tools/run-vocabulary.ts': 'the states, reasons and bounds of a run: codes and numbers, client-safe',
    'src/lib/tools/app-data.ts': 'where the app keeps a game’s files (`<app data>/projects/<bookId>/`), and their removal by the purges: paths the app made',
    'src/lib/tools/root-path.ts': 'a folder as the AUTHOR typed it, and our own folder’s name: nothing a tool wrote',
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

/**
 * THE OTHER WAY ROUND (14.H, second review). A model is handed its data by the module ABOVE its seam: a usecase gathers what
 * a round shows and calls the seam with it. So the honest import is as likely to be a gatherer reaching a tool's reader
 * (`interview-generators.ts` importing `game-layouts.ts` for a level's names) as a seam reaching one, and the first test,
 * which walks down from the model modules, never sees it. This one asks of EVERY module: may it reach a model call AND a
 * module that reads a tool's text? Then a value of the one may be handed to the other. None may, but through the import
 * edges below, each a crossing that carries no text of a tool, with why. A new one is named with its two chains.
 */
const CROSSINGS: ReadonlyArray<readonly [from: string, to: string, why: string]> = [
    ['scripts/tool-host.ts', 'src/app-layer/jobs/worker.ts', '`createJobWorker`, the queue loop; the host hands it its own executors (`TOOL_HOST_JOBS`), none of which calls a model'],
    ['src/app/w/[workspaceSlug]/books/[bookId]/page.tsx', 'src/app-layer/usecases/agent-run-common.ts', '`toolsAreOffered`, a boolean of the edition and the release'],
    ['scripts/tool-host.ts', 'src/lib/startup-checks.ts', 'the start-up rules of the environment; the tool host starts no model call'],
    ['src/app-layer/tool-host/jobs.ts', 'src/app-layer/jobs/executor-registry.ts', 'the worker’s job names, so the host refuses one; it runs none of them'],
];

type Graph = ReadonlyMap<string, readonly string[]>;
function graphOf(files: readonly string[]): Map<string, string[]> {
    const g = new Map<string, string[]>();
    for (const f of files) g.set(f, [...new Set(specifiersOf(f).map((s) => resolveSpecifier(s, f)).filter((t): t is string => t !== null))]);
    return g;
}

/** Every module that may reach both a model call and a tool's reader, with a chain to each, the crossings left out. */
function bothWays(g: Graph, crossings: ReadonlyArray<readonly [string, string, string]>, isModel: (f: string) => boolean): string[] {
    const cut = new Set(crossings.map(([from, to]) => `${path.join(REPO_ROOT, from)}\0${path.join(REPO_ROOT, to)}`));
    const into = new Map<string, string[]>();
    for (const [from, tos] of g) for (const to of tos) if (!cut.has(`${from}\0${to}`)) (into.get(to) ?? into.set(to, []).get(to)!).push(from);
    /** For each module that reaches one of `ends`, the next step towards it. */
    const towards = (ends: readonly string[]): Map<string, string | null> => {
        const next = new Map<string, string | null>(ends.map((e) => [e, null]));
        for (let q = [...ends], i = 0; i < q.length; i++) {
            for (const from of into.get(q[i]!) ?? []) {
                if (next.has(from)) continue;
                next.set(from, q[i]!);
                q.push(from);
            }
        }
        return next;
    };
    const chain = (f: string, next: Map<string, string | null>): string => {
        const steps: string[] = [];
        for (let at: string | null | undefined = f; at; at = next.get(at)) steps.push(repoRelative(at));
        return steps.join(' → ');
    };
    const nodes = [...new Set([...g.keys(), ...[...g.values()].flat()])];
    const toModel = towards(nodes.filter(isModel));
    const toTool = towards(nodes.filter((f) => readsToolText(repoRelative(f))));
    return nodes.filter((f) => toModel.has(f) && toTool.has(f)).map((f) => `${chain(f, toModel)} | ${chain(f, toTool)}`).sort();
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

    it('no module may reach both a model call and a module that reads what a tool says, but through a named crossing', () => {
        const files = codeModuleFiles({ tests: false });
        const core = new Set(MODEL_CORE.map((f) => path.join(REPO_ROOT, f)));
        const g = graphOf(files);
        for (const [from, to] of CROSSINGS) expect([from, g.get(path.join(REPO_ROOT, from))?.includes(path.join(REPO_ROOT, to))]).toEqual([from, true]);
        expect(bothWays(g, CROSSINGS, (f) => core.has(f))).toEqual([]);
    });

    it('a gatherer above a seam that imported a level’s reader would be named, with both chains', () => {
        const at = (rel: string) => path.join(REPO_ROOT, rel);
        const g = new Map<string, string[]>([
            [at('src/app-layer/usecases/interview-rounds.ts'), [at('src/app-layer/usecases/interview-generators.ts'), at('src/lib/interview/model-seam.ts')]],
            [at('src/app-layer/usecases/interview-generators.ts'), [at('src/app-layer/usecases/game-layouts.ts')]],
            [at('src/lib/interview/model-seam.ts'), [at('src/app-layer/usecases/model-calls.ts')]],
        ]);
        const model = (f: string) => f === at('src/app-layer/usecases/model-calls.ts');
        expect(bothWays(g, [], model)).toEqual([
            'src/app-layer/usecases/interview-rounds.ts → src/lib/interview/model-seam.ts → src/app-layer/usecases/model-calls.ts | src/app-layer/usecases/interview-rounds.ts → src/app-layer/usecases/interview-generators.ts → src/app-layer/usecases/game-layouts.ts',
        ]);
        // the first test, walking down from the model modules, does not see it
        const reach: typeof reachFrom = (roots) => {
            const reached = new Map<string, string | null>(roots.map((r) => [r, null]));
            for (let q = [...roots], i = 0; i < q.length; i++) {
                for (const to of g.get(q[i]!) ?? []) {
                    if (reached.has(to)) continue;
                    reached.set(to, q[i]!);
                    q.push(to);
                }
            }
            return { reached, unresolved: [], via: (f) => repoRelative(f) };
        };
        expect(offences([at('src/lib/interview/model-seam.ts'), at('src/app-layer/usecases/model-calls.ts')], reach)).toEqual([]);
        // and a crossing, named, carries it no more
        expect(bothWays(g, [['src/app-layer/usecases/interview-generators.ts', 'src/app-layer/usecases/game-layouts.ts', 'planted']], model)).toEqual([]);
    });
});
