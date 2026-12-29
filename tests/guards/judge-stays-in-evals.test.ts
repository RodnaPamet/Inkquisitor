/**
 * The judge is an EVALUATION-TIME grader (Phase 2.H; issue #36, item 5): its
 * verdicts come from the Evals workflow, never from a product path. No module
 * the product runs — a route, a page, a usecase, a job, a component, the
 * proxy — may import it; only the evaluation runner and its script may.
 *
 * The runner and both judges are also REACHED by nothing but the evaluation script (audit A-104): the walk is the
 * bundler's import graph from every other first-party module (`FIRST_PARTY_ROOTS`, the desktop application's included), so an edge through a folder the product does
 * import from (the pack mount gate reaches `src/lib/interview/evals/structural-generator.ts`, every record gate its
 * `evals/evaluation`) is followed, not skipped.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { bundledSpecifiers, reachFrom, resolveSpecifier } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyModules, REPO_ROOT, repoRelative } from '../helpers/repo-files';

/** Every first-party module the bundlers read, whatever its extension (a `.js` file is a module too: `allowJs`). */
const modulesOf = (p: Population): string[] => firstPartyModules(p.files).map(repoRelative);
const MODULES = modulesOf(GIT_POPULATION);
/** The modules of a population that import one of the evaluation-time modules. */
const importersOf = (p: Population, target: string): string[] => modulesOf(p).filter((rel) => imports(rel, p.textOf(rel), target));

/**
 * The modules `source` (at `rel`) bundles that resolve to `target`, by what each specifier NAMES, however it is spelt:
 * the alias, a relative path, a bare `src/…` under baseUrl, an output extension (`@/lib/evals/judge.js`, final review,
 * tests-2), an `import()`, a `require`. A regex over the text missed every spelling it did not list.
 */
function imports(rel: string, source: string, target: string): boolean {
    return bundledSpecifiers(source, rel).some((spec) => resolveSpecifier(spec, path.join(REPO_ROOT, rel)) === path.join(REPO_ROOT, target));
}

/** The evaluation-time modules: the runner and the two judges. */
const EVALUATION_ONLY = ['src/lib/interview/evals/run-evaluations.ts', 'src/lib/evals/judge.ts', 'src/lib/evals/prose-judge.ts'];
/** The one script that runs them (the Evals workflow's). */
const EVALUATION_SCRIPTS = ['scripts/evaluate-packs.ts'];

const ALLOWED = new Set(['src/lib/evals/judge.ts', 'src/lib/interview/evals/run-evaluations.ts', 'scripts/evaluate-packs.ts']);

it('only the evaluation runner and its script import the judge', () => {
    const importers = importersOf(GIT_POPULATION, 'src/lib/evals/judge.ts');
    expect(importers.filter((rel) => !ALLOWED.has(rel))).toEqual([]);
    // the real importers are found, so the check reads the tree
    expect(importers).toEqual(expect.arrayContaining(['scripts/evaluate-packs.ts']));
});

it('a desktop module that imports a judge, or the runner that reaches both, fails by its file name (Phase 10.1)', () => {
    const planted = withPlants({
        'desktop/x.ts': "import { judge } from '../src/lib/evals/judge';\nvoid judge;",
        'bridges/unity/y.mjs': "await import('../../src/lib/evals/prose-judge.js');",
        'desktop/z.ts': "import { run } from '@/lib/interview/evals/run-evaluations';\nvoid run;",
    });
    expect(importersOf(planted, 'src/lib/evals/judge.ts').filter((rel) => !ALLOWED.has(rel))).toEqual(['desktop/x.ts']);
    expect(importersOf(planted, 'src/lib/evals/prose-judge.ts').filter((rel) => rel !== 'scripts/evaluate-packs.ts')).toEqual(['bridges/unity/y.mjs']);
    expect(importersOf(planted, 'src/lib/interview/evals/run-evaluations.ts').filter((rel) => !EVALUATION_SCRIPTS.includes(rel) && !EVALUATION_ONLY.includes(rel))).toEqual(['desktop/z.ts']);
});

it('only the evaluation script imports the prose-usefulness judge (5.H-b)', () => {
    expect(importersOf(GIT_POPULATION, 'src/lib/evals/prose-judge.ts').filter((rel) => rel !== 'scripts/evaluate-packs.ts')).toEqual([]);
    expect(imports('scripts/evaluate-packs.ts', fs.readFileSync('scripts/evaluate-packs.ts', 'utf8'), 'src/lib/evals/prose-judge.ts')).toBe(true);
});

it('reads an import of a judge however it is spelt (final review, tests-2)', () => {
    const spellings = [
        "import { judge } from '@/lib/evals/judge';",
        "import { judge } from '@/lib/evals/judge.js';",
        "import { judge } from '../../lib/evals/judge.js';",
        "import { judge } from 'src/lib/evals/judge';",
        "const m = await import('@/lib/evals/judge.ts');",
        "const m = require('../../lib/evals/judge.js');",
        "export { judge } from '@/lib/evals/judge.js';",
        "import { judge } from '@/lib/evals/judge.jsx';",
        "import { judge } from '../../lib/evals/judge.jsx';",
    ];
    for (const source of spellings) expect([source, imports('src/app-layer/usecases/planted.ts', source, 'src/lib/evals/judge.ts')]).toEqual([source, true]);
    expect(imports('src/app-layer/usecases/planted.ts', "import { score } from '@/lib/evals/prose-judge.js';", 'src/lib/evals/prose-judge.ts')).toBe(true);
    // a type-only import is erased, and a module of another name is no import of the judge
    expect(imports('src/app-layer/usecases/planted.ts', "import type { Verdict } from '@/lib/evals/judge.js';", 'src/lib/evals/judge.ts')).toBe(false);
    expect(imports('src/app-layer/usecases/planted.ts', "import { x } from '@/lib/evals/judge-notes';", 'src/lib/evals/judge.ts')).toBe(false);
});

it('and the runner and the judges are reached by no module but the evaluation script, however many modules away', () => {
    const roots = MODULES.filter((rel) => !EVALUATION_ONLY.includes(rel) && !EVALUATION_SCRIPTS.includes(rel))
        .map((rel) => path.join(REPO_ROOT, rel));
    const reach = reachFrom(roots);
    const reached = EVALUATION_ONLY.map((rel) => path.join(REPO_ROOT, rel)).filter((f) => reach.reached.has(f));
    expect(reached.map((f) => reach.via(f))).toEqual([]);
    // The walk is real: every root is walked from, and an edge into the evals folders is followed (the pack mount gate's
    // structural generator, from the product's pack evaluation) — the edge the old direct-importer scan skipped.
    for (const rel of EVALUATION_ONLY) expect([rel, fs.existsSync(path.join(REPO_ROOT, rel))]).toEqual([rel, true]);
    expect(roots.length).toBeGreaterThan(500);
    const fromPackEvaluation = reachFrom([path.join(REPO_ROOT, 'src/lib/interview/pack-evaluation.ts')]);
    expect(fromPackEvaluation.via(path.join(REPO_ROOT, 'src/lib/interview/evals/structural-generator.ts'))).toBe(
        'src/lib/interview/pack-evaluation.ts → src/lib/interview/evals/structural-generator.ts',
    );
});
