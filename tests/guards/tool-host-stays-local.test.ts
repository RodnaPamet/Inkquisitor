/**
 * ONLY THE TOOL HOST STARTS A TOOL (Phase 13.2, D77). An editor runs with the author's rights on the author's computer,
 * so the code that starts one, that writes in a project folder and that moves a run on is reachable from ONE process,
 * `scripts/tool-host.ts`, which the local edition alone may run. Held here:
 *
 *   - nothing the web server serves (every module under `src/app`, the proxy, the instrumentation), nothing the worker or
 *     the exporter runs, and no other script reaches any of it, at any depth, by any import a bundler follows;
 *   - a page and a route may know the fake tool's NAME, never its adapter: `@/lib/tools/fake` is the host's too;
 *   - no Dockerfile, compose file or workflow that makes an image asks for the bundle (`BUILD_TOOL_HOST`), and a plain
 *     `npm run build:worker` makes none (`tests/unit/platform/worker-bundle-imports.test.ts` builds one and looks).
 *
 * It is written for honest mistakes: a computed `import()` is an edge it cannot see (another guard refuses those).
 */
import path from 'node:path';
import { bundledSpecifiers, resolveSpecifier } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { codeModuleFiles, REPO_ROOT, repoRelative } from '../helpers/repo-files';

/** The host's own modules. */
const isTheHosts = (rel: string): boolean =>
    /^src\/app-layer\/tool-host\/|^src\/lib\/tools\/(host|fake|discovery)\//.test(rel) ||
    // 14.2: a real tool's adapter; a page reads which versions are taken, and nothing more of it
    (/^src\/lib\/tools\/adapters\//.test(rel) && !rel.endsWith('/version.ts')) ||
    /^src\/lib\/tools\/checkpoint\//.test(rel) || // 13.3: what copies a project and moves its files; a page takes its types alone
    ['scripts/tool-host.ts', 'src/lib/tools/channel.ts', 'src/lib/tools/launch.ts', 'src/lib/tools/project-folder.ts', 'src/app-layer/usecases/tool-call-steps.ts', 'src/app-layer/usecases/checkpoint-steps.ts', 'src/app-layer/usecases/asset-file-steps.ts', 'src/app-layer/usecases/asset-prepare-steps.ts', 'src/lib/game/asset/blobs.ts', 'src/lib/game/asset/preview-keep.ts'].includes(rel) ||
    // What starts `git` and what speaks to another tool's server (13.6). `detect.ts` and `perforce.ts` only look at files.
    /^src\/lib\/tools\/(mcp-client|local-fetch|vcs\/(git|objects|lfs|read))\.ts$/.test(rel);

/** The one process that may, what builds the by-hand records of a tool (13.1), and the desktop application, which starts the host as a process. */
const MAY = ['scripts/tool-host.ts', 'scripts/engine-record.ts'];
const isRoot = (rel: string): boolean => (rel.startsWith('src/app/') || /^src\/(proxy|instrumentation[^/]*)\.ts$/.test(rel) || /^(scripts|desktop)\//.test(rel)) && !MAY.includes(rel);

const abs = (rel: string): string => path.join(REPO_ROOT, rel);
const edges = new Map<string, string[]>();
function importsOf(p: Population, rel: string, files: ReadonlySet<string>): string[] {
    const known = edges.get(rel);
    if (known && p === GIT_POPULATION) return known;
    const out = bundledSpecifiers(p.textOf(rel), rel).flatMap((spec) => {
        const at = resolveSpecifier(spec, abs(rel), (f) => files.has(repoRelative(f)));
        return at && /\.[cm]?[jt]sx?$/.test(at) ? [repoRelative(at)] : [];
    });
    if (p === GIT_POPULATION) edges.set(rel, out);
    return out;
}

/** `a → b → c` for every root that reaches one of the host's modules, by its first such path. */
function reaching(p: Population): string[] {
    const files = new Set(p.files);
    const from = new Map<string, string | null>();
    const queue = codeModuleFiles({}, p.files).map((f) => (path.isAbsolute(f) ? repoRelative(f) : f)).filter(isRoot);
    for (const r of queue) from.set(r, null);
    const found: string[] = [];
    for (let i = 0; i < queue.length; i++) {
        for (const next of importsOf(p, queue[i], files)) {
            if (isTheHosts(next)) {
                const chain = [next];
                for (let at: string | null = queue[i]; at; at = from.get(at) ?? null) chain.unshift(at);
                found.push(chain.join(' → '));
            } else if (!from.has(next)) {
                from.set(next, queue[i]);
                queue.push(next);
            }
        }
    }
    return found;
}

it('nothing but the tool host reaches what starts a tool, writes in a project folder or moves a run on', () => {
    expect(reaching(GIT_POPULATION)).toEqual([]);
});

it('the host itself does, so the names above are the ones that exist', () => {
    const files = new Set(GIT_POPULATION.files);
    const seen = new Set<string>(['scripts/tool-host.ts']);
    for (const rel of seen) for (const next of importsOf(GIT_POPULATION, rel, files)) seen.add(next);
    for (const rel of ['src/app-layer/tool-host/run.ts', 'src/app-layer/tool-host/folder.ts', 'src/lib/tools/host/machine-lock.ts', 'src/lib/tools/project-folder.ts', 'src/lib/tools/fake/index.ts', 'src/lib/tools/launch.ts', 'src/lib/tools/discovery/host.ts', 'src/app-layer/usecases/tool-call-steps.ts', 'src/app-layer/tool-host/rollback.ts', 'src/app-layer/usecases/checkpoint-steps.ts', 'src/lib/tools/checkpoint/store.ts', 'src/lib/tools/checkpoint/rollback.ts', 'src/lib/game/asset/blobs.ts', 'src/lib/game/asset/preview-keep.ts']) {
        expect([rel, seen.has(rel), isTheHosts(rel)]).toEqual([rel, true, true]);
    }
    // 13.6's: the reader is the host's now, the client is once the first server is (15.x).
    for (const rel of ['src/lib/tools/vcs/git.ts', 'src/lib/tools/vcs/read.ts']) expect([rel, seen.has(rel), isTheHosts(rel)]).toEqual([rel, true, true]);
    for (const rel of ['src/lib/tools/mcp-client.ts', 'src/lib/tools/local-fetch.ts']) expect([rel, files.has(rel), isTheHosts(rel)]).toEqual([rel, true, true]);
});

it.each([
    ['a route', 'src/app/api/planted/route.ts', "import { launchTool } from '@/lib/tools/launch';"],
    ['a page, through a module between', 'src/app/planted/page.tsx', "import '@/lib/planted';"],
    ['a page that copies a project', 'src/app/planted/page.tsx', "import { rollBack } from '@/lib/tools/checkpoint/rollback';"],
    ['the desktop application', 'desktop/planted.ts', "import '../src/app-layer/tool-host/run';"],
    ['another script, late', 'scripts/planted.ts', "void import('../src/lib/tools/host/machine-lock');"],
    ['a route that would look for a tool itself', 'src/app/api/planted/route.ts', "import { lookForTools } from '@/lib/tools/discovery';"],
    ['the worker', 'scripts/worker.ts', "import '../src/app-layer/usecases/tool-call-steps.js';"],
])('%s that reached it would be named', (_what, file, text) => {
    const found = reaching(withPlants({ [file]: text, 'src/lib/planted.ts': "export * from './tools/project-folder';" }));
    expect(found).toHaveLength(1);
    expect(found[0].startsWith(`${file} → `)).toBe(true);
});

it('no image is asked to hold the host', () => {
    const makes = GIT_POPULATION.files.filter((f) => /(^|\/)Dockerfile[^/]*$|^deploy\/|^\.github\/workflows\/|(^|\/)docker-compose[^/]*\.yml$/.test(f));
    expect(makes).toEqual(expect.arrayContaining(['Dockerfile', 'deploy/exporter/Dockerfile', '.github/workflows/app-images.yml', '.github/workflows/ci.yml']));
    // The Local workflow tests the host from source and makes no image of it, so it may name the host's files, not its build.
    const named = (f: string) => (f === '.github/workflows/local-edition.yml' ? /BUILD_TOOL_HOST/ : /BUILD_TOOL_HOST|tool-host/);
    expect(makes.filter((f) => named(f).test(GIT_POPULATION.textOf(f)))).toEqual([]);
});
