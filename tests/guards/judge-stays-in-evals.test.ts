/**
 * The judge is an EVALUATION-TIME grader (Phase 2.H; issue #36, item 5): its
 * verdicts come from the Evals workflow, never from a product path. No module
 * the product runs — a route, a page, a usecase, a job, a component, the
 * proxy — may import it; only the evaluation runner and its script may.
 *
 * The runner and both judges are also REACHED by nothing but the evaluation script (audit A-104): the walk is the
 * bundler's import graph from every other module under src/ and scripts/, so an edge through a folder the product does
 * import from (the pack mount gate reaches `src/lib/interview/evals/structural-generator.ts`, every record gate its
 * `evals/evaluation`) is followed, not skipped.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { reachFrom } from '../helpers/client-import-graph';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

/** The evaluation-time modules: the runner and the two judges. */
const EVALUATION_ONLY = ['src/lib/interview/evals/run-evaluations.ts', 'src/lib/evals/judge.ts', 'src/lib/evals/prose-judge.ts'];
/** The one script that runs them (the Evals workflow's). */
const EVALUATION_SCRIPTS = ['scripts/evaluate-packs.ts'];

const ALLOWED = new Set(['src/lib/evals/judge.ts', 'src/lib/interview/evals/run-evaluations.ts', 'scripts/evaluate-packs.ts']);

it('only the evaluation runner and its script import the judge', () => {
    const importers = repoRelativeFiles()
        .filter((rel) => /^(src|scripts)\/.*\.(ts|tsx|js|mjs)$/.test(rel))
        .filter((rel) => /from ['"](@\/lib\/evals\/judge|[./]+(lib\/)?evals\/judge)['"]|import\(['"][^'"]*evals\/judge['"]\)/.test(fs.readFileSync(rel, 'utf8')))
        .filter((rel) => !ALLOWED.has(rel));
    expect(importers).toEqual([]);
});

it('only the evaluation script imports the prose-usefulness judge (5.H-b)', () => {
    const importers = repoRelativeFiles()
        .filter((rel) => /^(src|scripts)\/.*\.(ts|tsx|js|mjs)$/.test(rel))
        .filter((rel) => /evals\/prose-judge['"]/.test(fs.readFileSync(rel, 'utf8')))
        .filter((rel) => rel !== 'scripts/evaluate-packs.ts' && rel !== 'src/lib/evals/prose-judge.ts');
    expect(importers).toEqual([]);
});

it('and the runner and the judges are reached by no module but the evaluation script, however many modules away', () => {
    const roots = repoRelativeFiles()
        .filter((rel) => /^(src|scripts)\/.*\.(ts|tsx|mts)$/.test(rel))
        .filter((rel) => !EVALUATION_ONLY.includes(rel) && !EVALUATION_SCRIPTS.includes(rel))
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
