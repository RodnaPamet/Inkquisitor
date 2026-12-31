/**
 * The `Evals` workflow keeps its shape (Phase 2.3; owner decisions of
 * 2026-11-19): real-model evaluation records are made in GitHub Actions, on
 * the repository secret ANTHROPIC_API_KEY, by a person's dispatch only; with
 * no key it skips with a notice and never falls back to the structural
 * generator; it holds read-only permissions, pushes and commits nothing,
 * uploads the records as an artifact, and runs under a hard budget the runner
 * also enforces. It is no CI check, and no CI job is renamed for it.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';
import { DETECTION_SAMPLES } from '@/lib/continuity/evals/selection/detection';
import { THIRD_BUDGET_USD } from '@/lib/continuity/evals/selection/third-rule';
import { armFreeCostBound, detectionCost } from '@/lib/continuity/evals/selection/detection-cost';
import { EVAL_RUN_BUDGET_MAX_USD, modelRunBudgetRefusal, parseEvalArgs } from '@/lib/interview/evals/run-evaluations';
import { dissectUnitsAtMost } from '@/lib/patterns/dissect/cost';
import { PATTERN_EVAL_DEADLINE_MINUTES, PATTERN_EVAL_DISPATCH_BUDGET_USD, PATTERN_EVAL_JOB_TIMEOUT_MINUTES, PATTERN_EVAL_SETUP_MINUTES, patternEvalCost } from '@/lib/patterns/evals/run-cost';
import { catalogueWorkUnits } from '@/lib/patterns/input-shape';
import { gameReconcileSets } from '@/lib/game/reconcile/evals/eval-set';
import { gameReconcileCallsPerRound } from '@/lib/game/reconcile/evals/evaluation';
import { GAME_RECONCILE_CALL_COST_BUDGET_MICRO_USD } from '@/lib/game/reconcile/prompt';

const file = path.resolve(__dirname, '../../.github/workflows/evals.yml');
const text = fs.readFileSync(file, 'utf8');

interface Step {
    name?: string;
    id?: string;
    if?: string;
    uses?: string;
    run?: string;
    env?: Record<string, string>;
    'continue-on-error'?: boolean;
    with?: Record<string, unknown>;
}
interface Workflow {
    name: string;
    on: Record<string, { inputs?: Record<string, { default?: unknown; type?: string; description?: string; options?: string[] }> }>;
    permissions: Record<string, string>;
    jobs: Record<string, { name: string; permissions?: unknown; 'timeout-minutes'?: number; steps: Step[]; env?: Record<string, string> }>;
}

const wf = parse(text) as Workflow;

/** D88: each catalogue work is read on one dispatch of at most this. */
const CATALOGUE_DISPATCH_BUDGET_USD = 20;

/**
 * A catalogue work's units as the reading cuts them (`scripts/patterns-dissect.ts`: a canto's lines joined by one line
 * break, a book's paragraphs by a blank line), read from the committed catalogue texts
 * (`src/lib/patterns/catalogue/works/<work>/text/<unit>.txt`, Phase 8.2), which are those units written out.
 */
function committedCatalogueUnits(name: string, work: 'COMMEDIA' | 'ODYSSEY'): { readonly key: string; readonly text: string }[] {
    const dir = path.join(path.resolve(__dirname, '../../src/lib/patterns/catalogue/works'), name, 'text');
    return catalogueWorkUnits(work).map((key) => ({ key, text: fs.readFileSync(path.join(dir, `${key}.txt`), 'utf8').replace(/\n$/, '') }));
}
const job = wf.jobs.evals;

describe('.github/workflows/evals.yml', () => {
    it('parses, and is named Evals with one job', () => {
        expect(wf.name).toBe('Evals');
        expect(Object.keys(wf.jobs)).toEqual(['evals']);
    });

    it('runs only when a person dispatches it, with packs, coverage, reconcile, research, rephrase, sources, bible facts, continuity, book-level, materials, game, patterns, catalogue-work, selection-detection and budget inputs (at most 25: GitHub’s limit)', () => {
        expect(Object.keys(wf.on)).toEqual(['workflow_dispatch']);
        expect(Object.keys(wf.on.workflow_dispatch.inputs ?? {})).toEqual(['packs', 'coverage', 'reconcile', 'research', 'rephrase', 'sources', 'bible_facts', 'continuity', 'book_level', 'materials', 'game', 'patterns', 'catalogue_work', 'selection_detection', 'budget_usd']);
        // GitHub's dispatch form takes at most 25 inputs (it took ten until December 2025).
        expect(Object.keys(wf.on.workflow_dispatch.inputs ?? {}).length).toBeLessThanOrEqual(25);
        expect(wf.on.workflow_dispatch.inputs!.research.type).toBe('boolean');
        expect(wf.on.workflow_dispatch.inputs!.coverage.type).toBe('boolean');
        expect(wf.on.workflow_dispatch.inputs!.reconcile.type).toBe('boolean');
    });

    it('runs the reconcile sets (Phase 2.5) on the same model path, its record uploaded with the packs’ (evals-out/**)', () => {
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ RECONCILE: '${{ inputs.reconcile }}' });
        expect(run.run).toMatch(/if \[ "\$RECONCILE" = "true" \]; then extra="\$extra --reconcile"; fi/);
        const upload = job.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
        expect(String(upload.with!.path)).toContain('evals-out/**/evaluation-record.json');
    });

    it('runs the rephrase set (Phase 2.H) on the same model path, its record uploaded with the others', () => {
        expect(wf.on.workflow_dispatch.inputs!.rephrase.type).toBe('boolean');
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ REPHRASE: '${{ inputs.rephrase }}' });
        expect(run.run).toMatch(/if \[ "\$REPHRASE" = "true" \]; then extra="\$extra --rephrase"; fi/);
    });

    it('runs the book-level interrogation sets (Phase 4.3: stress test, gap ranking, rounds summary) on the same model path', () => {
        expect(wf.on.workflow_dispatch.inputs!.book_level.type).toBe('boolean');
        expect(wf.on.workflow_dispatch.inputs!.book_level.default).toBe(false);
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ BOOK_LEVEL: '${{ inputs.book_level }}' });
        // Phase 4.4: the same input runs the interview tie-break's set (the dispatch form holds at most ten inputs).
        expect(run.run).toMatch(/if \[ "\$BOOK_LEVEL" = "true" \]; then extra="\$extra --book-level --question-order"; fi/);
    });

    it('runs the deep continuity check’s set (Phase 4.2) on the same model path, its record uploaded with the others', () => {
        expect(wf.on.workflow_dispatch.inputs!.continuity.type).toBe('boolean');
        expect(wf.on.workflow_dispatch.inputs!.continuity.default).toBe(false);
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ CONTINUITY: '${{ inputs.continuity }}' });
        expect(run.run).toMatch(/if \[ "\$CONTINUITY" = "true" \]; then extra="\$extra --continuity"; fi/);
    });

    // The run step's own script with `npm` replaced by an echo of what it was given.
    const commandFor = (env: Record<string, string>): string => {
        const script = job.steps.find((s) => s.run?.includes('packs:evaluate'))!.run!;
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-evals-run-'));
        try {
            const r = spawnSync('bash', ['-c', `npm() { echo "npm $*"; }\n${script}`], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: path.join(dir, 'summary'), COVERAGE: 'false', RECONCILE: 'false', RESEARCH: 'false', REPHRASE: 'false', SOURCES: 'false', BIBLE_FACTS: 'false', CONTINUITY: 'false', BOOK_LEVEL: 'false', MATERIALS: 'false', GAME: 'false', PATTERNS: 'false', CATALOGUE_WORK: 'none', BUDGET: '5', ...env } as unknown as NodeJS.ProcessEnv });
            expect([r.status, r.stderr]).toEqual([0, '']);
            return r.stdout.trim().replace(/ +/g, ' ');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };

    it('runs one selection-detection sample (reasoning roadmap) ALONE: no pack set and neither judge spends beside it', () => {
        const input = wf.on.workflow_dispatch.inputs!.selection_detection;
        expect(input).toMatchObject({ type: 'choice', default: 'none', options: ['none', 'FRESH', 'CLEAN60', 'THIRD'] });
        expect(commandFor({ PACK_ARGS: '--no-packs', SELECTION_DETECTION: 'CLEAN60' })).toBe('npm run packs:evaluate -- --generator model --out evals-out --no-packs --selection-detection=CLEAN60');
        // Not chosen, a run is what it was.
        expect(commandFor({ PACK_ARGS: '--packs all', SELECTION_DETECTION: 'none', CONTINUITY: 'true' })).toBe('npm run packs:evaluate -- --generator model --out evals-out --judge --prose-judge --packs all --continuity');
    });

    it('states each sample’s calls and price as the product prices them, and gives a sample’s calls the time they take', () => {
        const usd = (microUsd: number) => `$${(Math.ceil(microUsd / 10_000) / 100).toFixed(2)}`;
        const said = wf.on.workflow_dispatch.inputs!.selection_detection.description!;
        const [fresh, clean] = [detectionCost(DETECTION_SAMPLES.FRESH()), detectionCost(DETECTION_SAMPLES.CLEAN60())];
        expect(said).toContain(`${fresh.calls} calls, about ${usd(fresh.expected)}, at most ${usd(fresh.firstAttempts)} if none is repaired; budget_usd 17.50 (the owner's limit; the least accepted is ${usd(fresh.needed)})`);
        expect(said).toContain(`${clean.calls} calls, about ${usd(clean.expected)}, at most ${usd(clean.firstAttempts)} if none is repaired`);
        // The most a run may be given holds every call unrepaired and the last call's reservation.
        for (const cost of [fresh, clean]) expect(cost.needed).toBeLessThanOrEqual(EVAL_RUN_BUDGET_MAX_USD * 1_000_000);
        // The owner's limit for the one FRESH run (31 December 2026) is a budget the runner starts on, with under three cents to spare.
        expect([17.5, 17.48, 17.47].map((budget) => modelRunBudgetRefusal(budget, fresh.needed, 'selection-detection'))).toEqual([null, null, expect.stringContaining('$17.48')]);
        // THIRD is priced without asking what any arm shows: the set is unseen until its similarities are committed.
        const third = armFreeCostBound(DETECTION_SAMPLES.THIRD(), 2);
        expect(said).toContain(`At most ${third.calls} calls, about ${usd(third.expected)}, at most ${usd(third.firstAttempts)} if none is repaired; budget_usd ${THIRD_BUDGET_USD} (the owner's limit; the least accepted is at most ${usd(third.needed)})`);
        expect([THIRD_BUDGET_USD, THIRD_BUDGET_USD + 0.01].map((budget) => modelRunBudgetRefusal(budget, third.needed, 'third'))).toEqual([null, expect.stringContaining('at most $15')]);
        // Two minutes a call.
        expect(job['timeout-minutes']).toBeGreaterThanOrEqual(2 * clean.calls);
    });

    describe('prints a selection-detection record in the job’s log, for a reader who cannot fetch the artifact', () => {
        const print = job.steps.find((s) => s.name === 'Print the selection-detection record')!;
        const stored = fs.readFileSync(path.resolve(__dirname, '../fixtures/selection-detection/run-50140881012.json'));
        const inRunDir = (record: Buffer | null) => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-evals-print-'));
            try {
                if (record) {
                    fs.mkdirSync(path.join(dir, 'evals-out/selection-detection'), { recursive: true });
                    fs.writeFileSync(path.join(dir, 'evals-out/selection-detection/evaluation-record.json'), record);
                }
                const r = spawnSync('bash', ['-c', print.run!], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, PLANTED: 'must-not-be-printed' } as unknown as NodeJS.ProcessEnv });
                expect([r.status, r.stderr]).toEqual([0, '']);
                return r.stdout;
            } finally {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        };

        it('on every run of a sample, a cut-short one too, and on no other run; it is given no key and no variable', () => {
            expect(print.if).toBe("always() && steps.key.outputs.present == 'true' && inputs.selection_detection != 'none'");
            expect(print.env).toBeUndefined();
            // A fault in the copy never makes a run that was made read as failed.
            expect(print['continue-on-error']).toBe(true);
            expect(job.steps.filter((s) => s['continue-on-error'] !== undefined)).toEqual([print]);
            expect(print.run).not.toMatch(/\b(env|printenv|set -x|ANTHROPIC\w*)\b/);
            // Beside the artifact, never instead of it: the upload stands before it.
            expect(job.steps.findIndex((s) => s.uses?.startsWith('actions/upload-artifact@'))).toBeLessThan(job.steps.indexOf(print));
        });

        it('in a form the command in this file’s header turns back into the same bytes, from a log with times and the script’s own echo in it', () => {
            const printed = inRunDir(stored);
            expect(printed).not.toContain('must-not-be-printed');
            const sha = createHash('sha256').update(stored).digest('hex');
            const lines = printed.trimEnd().split('\n');
            const about = `sha256=${sha} bytes=${stored.length} lines=${lines.length - 2}`;
            expect([lines[0], lines.at(-1)]).toEqual([`DETECTION-RECORD BEGIN ${about}`, `DETECTION-RECORD END ${about}`]);
            for (const line of lines.slice(1, -1)) expect(line).toMatch(/^DETECTION-RECORD \d{5} [A-Za-z0-9+/=]{1,120}$/);

            // The reader's command, as the header gives it, over the log as GitHub serves it: the step's script is echoed first.
            const command = text.split('\n').filter((l) => /^# {7}( {2})?(sed -nE|\| sort -u)/.test(l)).map((l) => l.slice(1).trim()).join('\n');
            const log = [...print.run!.split('\n'), ...lines].map((l) => `Evals (real model)\tPrint the selection-detection record\t2027-01-01T09:00:00.0000000Z ${l}`).join('\n');
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-evals-read-'));
            try {
                fs.writeFileSync(path.join(dir, 'job.log'), log);
                const r = spawnSync('bash', ['-o', 'pipefail', '-c', command], { cwd: dir, encoding: 'utf8' });
                expect([r.status, r.stderr]).toEqual([0, '']);
                expect(fs.readFileSync(path.join(dir, 'evaluation-record.json')).equals(stored)).toBe(true);
            } finally {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });

        it('and says so when the run wrote none (refused before its first call)', () => {
            expect(inRunDir(null)).toBe('::notice::No selection-detection record was written, so there is none to print.\n');
        });
    });

    it('runs the story pattern sets (Phase 8.1) ALONE on the same model path: no judge, the records, the gold answers, the gold report and the unsent list uploaded', () => {
        const input = wf.on.workflow_dispatch.inputs!.patterns;
        expect(input).toMatchObject({ type: 'boolean', default: false });
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ PATTERNS: '${{ inputs.patterns }}' });
        expect(commandFor({ PACK_ARGS: '--no-packs', SELECTION_DETECTION: 'none', PATTERNS: 'true' })).toBe('npm run packs:evaluate -- --generator model --out evals-out --no-packs --patterns');
        // Switched off, a run is what it was.
        expect(commandFor({ PACK_ARGS: '--packs all', SELECTION_DETECTION: 'none', PATTERNS: 'false' })).toBe('npm run packs:evaluate -- --generator model --out evals-out --judge --prose-judge --packs all');
        // --patterns is APPENDED: were the inputs check to let another set through beside it, the runner still sees both
        // and refuses them by name, rather than the other set being silently dropped.
        const misWired = commandFor({ PACK_ARGS: '--no-packs', SELECTION_DETECTION: 'none', PATTERNS: 'true', RECONCILE: 'true' });
        expect(misWired).toBe('npm run packs:evaluate -- --generator model --out evals-out --no-packs --reconcile --patterns');
        expect(() => parseEvalArgs(misWired.split(' -- ')[1].split(' '))).toThrow('--patterns runs alone under --generator model');
        const upload = job.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
        for (const p of ['evals-out/**/evaluation-record.json', 'evals-out/**/gold-answers.json', 'evals-out/patterns/gold-report.md', 'evals-out/patterns/not-sent.json']) expect(String(upload.with!.path)).toContain(p);
    });

    it('reads one catalogue work (Phase 8.2) ALONE through npm run patterns:dissect, after fetching the two pinned texts, its candidate uploaded', () => {
        const input = wf.on.workflow_dispatch.inputs!.catalogue_work;
        expect(input).toMatchObject({ type: 'choice', default: 'none', options: ['none', 'commedia', 'odyssey'] });
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ CATALOGUE_WORK: '${{ inputs.catalogue_work }}', BUDGET: '${{ inputs.budget_usd }}' });
        for (const w of ['commedia', 'odyssey']) {
            expect(commandFor({ PACK_ARGS: '--no-packs', SELECTION_DETECTION: 'none', CATALOGUE_WORK: w, BUDGET: '20' })).toBe(
                `npm run patterns:dissect -- --work ${w} --sources .catalogue-sources --budget-usd 20 --generator model --out evals-out/catalogue/${w}.dissection.json`,
            );
        }
        // Not chosen, a run is what it was.
        expect(commandFor({ PACK_ARGS: '--packs all', SELECTION_DETECTION: 'none' })).toBe('npm run packs:evaluate -- --generator model --out evals-out --judge --prose-judge --packs all');
        const fetchStep = job.steps.find((s) => s.run?.includes('fetch-sources.js'))!;
        expect(fetchStep).toMatchObject({ if: "steps.key.outputs.present == 'true' && inputs.catalogue_work != 'none'", run: 'node scripts/patterns/fetch-sources.js .catalogue-sources' });
        // The texts are fetched after the install and before the run.
        expect(job.steps.indexOf(fetchStep)).toBeGreaterThan(job.steps.findIndex((s) => s.run === 'npm ci'));
        expect(job.steps.indexOf(fetchStep)).toBeLessThan(job.steps.indexOf(run));
        const upload = job.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
        expect(String(upload.with!.path)).toContain('evals-out/catalogue/*.dissection.json');
    });

    it('states each catalogue work’s calls and price as the reading prices them, within D88’s 20 dollars (the committed texts are the units the reading cuts)', () => {
        // As `npm run patterns:dissect` prints its price line.
        const usd = (microUsd: number) => `$${(microUsd / 1e6).toFixed(2)}`;
        const said = wf.on.workflow_dispatch.inputs!.catalogue_work.description!;
        for (const [name, work] of [['commedia', 'COMMEDIA'], ['odyssey', 'ODYSSEY']] as const) {
            const cost = dissectUnitsAtMost('NARRATIVE', { catalogue: work }, committedCatalogueUnits(name, work));
            expect(said).toContain(`${name}: ${catalogueWorkUnits(work).length} units, ${cost.calls} calls, about ${usd(cost.expected)}, at most ${usd(cost.firstAttempts)} with none repaired, ${usd(cost.worst)} with every call repaired, needs at least ${usd(cost.needed)}`);
            expect(cost.needed).toBeLessThanOrEqual(CATALOGUE_DISPATCH_BUDGET_USD * 1_000_000);
        }
        expect(said).toContain(`dispatch with budget_usd ${CATALOGUE_DISPATCH_BUDGET_USD} (D88)`);
        expect(said).toContain(`within ${PATTERN_EVAL_DEADLINE_MINUTES} minutes of a UTC month's end`);
        expect(said).toContain('Refused while the alias and figure tables are unreviewed (D111)');
    });

    it('states the pattern sets’ calls and price as the runner prices them, within the dispatch budget D88 sets, and gives them the time their deadline needs', () => {
        const usd = (microUsd: number) => `$${(Math.ceil(microUsd / 10_000) / 100).toFixed(2)}`;
        const said = wf.on.workflow_dispatch.inputs!.patterns.description!;
        const cost = patternEvalCost();
        expect(said).toContain(`${cost.calls} calls, about ${usd(cost.expected)}, at most ${usd(cost.firstAttempts)} with none repaired, ${usd(cost.worst)} with every call repaired`);
        expect(said).toContain(`budget_usd is the hard stop, at least ${usd(cost.needed)} and at most $${PATTERN_EVAL_DISPATCH_BUDGET_USD}: dispatch with budget_usd ${PATTERN_EVAL_DISPATCH_BUDGET_USD}`);
        expect(said).toContain(`Refused within ${PATTERN_EVAL_DEADLINE_MINUTES} minutes of a UTC month's end`);
        // Every call repaired costs more than any budget: the budget, the workspace's ceiling, is what stops the run.
        expect(cost.worst).toBeGreaterThan(EVAL_RUN_BUDGET_MAX_USD * 1_000_000);
        // D88: the least budget fits the dispatch budget, which fits the most a run may be given.
        expect(cost.needed).toBeLessThanOrEqual(PATTERN_EVAL_DISPATCH_BUDGET_USD * 1_000_000);
        expect(PATTERN_EVAL_DISPATCH_BUDGET_USD).toBeLessThanOrEqual(EVAL_RUN_BUDGET_MAX_USD);
        // The deadline, the longest call that may start just before it, and the job's set-up fit the job's timeout.
        expect(job['timeout-minutes']).toBe(PATTERN_EVAL_JOB_TIMEOUT_MINUTES);
        expect(PATTERN_EVAL_DEADLINE_MINUTES + cost.longestCallMinutes + PATTERN_EVAL_SETUP_MINUTES).toBeLessThanOrEqual(PATTERN_EVAL_JOB_TIMEOUT_MINUTES);
    });

    it('runs the submission materials’ set (Phase 6.3) on the same model path, its record uploaded with the others', () => {
        expect(wf.on.workflow_dispatch.inputs!.materials.type).toBe('boolean');
        expect(wf.on.workflow_dispatch.inputs!.materials.default).toBe(false);
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ MATERIALS: '${{ inputs.materials }}' });
        expect(run.run).toMatch(/if \[ "\$MATERIALS" = "true" \]; then extra="\$extra --materials"; fi/);
    });

    it('runs the game’s reconcile set (12.5) on the same model path, its record uploaded with the others, the round’s calls and price stated', () => {
        expect(wf.on.workflow_dispatch.inputs!.game.type).toBe('boolean');
        expect(wf.on.workflow_dispatch.inputs!.game.default).toBe(false);
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ GAME: '${{ inputs.game }}' });
        expect(run.run).toMatch(/if \[ "\$GAME" = "true" \]; then extra="\$extra --game"; fi/);
        expect(commandFor({ PACK_ARGS: '--no-packs', SELECTION_DETECTION: 'none', GAME: 'true' })).toBe('npm run packs:evaluate -- --generator model --out evals-out --judge --prose-judge --no-packs --game');
        // What the form says is the set's own count, and the price of each call its enforced budget.
        const said = wf.on.workflow_dispatch.inputs!.game.description!;
        const calls = gameReconcileCallsPerRound();
        expect(said).toContain(`${calls} calls, each at most $${(GAME_RECONCILE_CALL_COST_BUDGET_MICRO_USD / 1_000_000).toFixed(2)} with its repair`);
        const sets = gameReconcileSets();
        expect(said).toContain(`${sets.game.length} cases and ${sets.adversarial.length} adversarial`);
        // The round's worst case fits the dispatch budget it names, which fits the most a run may be given.
        expect(calls * GAME_RECONCILE_CALL_COST_BUDGET_MICRO_USD).toBeLessThanOrEqual(25 * 1_000_000);
        expect(said).toContain('budget_usd 25');
        expect(25).toBeLessThanOrEqual(EVAL_RUN_BUDGET_MAX_USD);
    });

    it('runs bible fact extraction’s set (Phase 4.1) on the same model path, its record uploaded with the others', () => {
        expect(wf.on.workflow_dispatch.inputs!.bible_facts.type).toBe('boolean');
        expect(wf.on.workflow_dispatch.inputs!.bible_facts.default).toBe(false);
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ BIBLE_FACTS: '${{ inputs.bible_facts }}' });
        expect(run.run).toMatch(/if \[ "\$BIBLE_FACTS" = "true" \]; then extra="\$extra --bible-facts"; fi/);
    });

    it('runs source fact extraction’s set (Phase 4.0) on the same model path, its record uploaded with the others', () => {
        expect(wf.on.workflow_dispatch.inputs!.sources.type).toBe('boolean');
        expect(wf.on.workflow_dispatch.inputs!.sources.default).toBe(false);
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ SOURCES: '${{ inputs.sources }}' });
        // Phase 5.3: the nightly draft reading's set runs with the sources input (both read the author's own drafts).
        expect(run.run).toMatch(/if \[ "\$SOURCES" = "true" \]; then extra="\$extra --sources --draft-read"; fi/);
        const upload = job.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
        expect(String(upload.with!.path)).toContain('evals-out/**/evaluation-record.json');
    });

    it('runs the judge over the ungraded behaviours on every model run, its report uploaded (Phase 2.H)', () => {
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        // Every run but a selection-detection sample's, which is budgeted on its own (above).
        expect(run.run).toMatch(/npm run packs:evaluate -- --generator model --out evals-out \$judges /);
        expect(commandFor({ PACK_ARGS: '--packs all', SELECTION_DETECTION: 'none' })).toContain('--judge --prose-judge');
        const upload = job.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
        expect(String(upload.with!.path)).toContain('evals-out/judge-report.json');
        // Phase 5.H-b: the prose-usefulness judge's report, beside it (a report, never committed).
        expect(String(upload.with!.path)).toContain('evals-out/prose-usefulness/judge-report.json');
    });

    it('runs the research sets (Phase 2.6) on the same model path, its record uploaded with the others', () => {
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.env).toMatchObject({ RESEARCH: '${{ inputs.research }}' });
        expect(run.run).toMatch(/if \[ "\$RESEARCH" = "true" \]; then extra="\$extra --research"; fi/);
    });

    it('holds contents: read and nothing else, at every level', () => {
        expect(wf.permissions).toEqual({ contents: 'read' });
        expect(job.permissions).toBeUndefined();
        expect(text).not.toMatch(/:\s*write\b/);
    });

    it('pushes, commits and opens nothing: the records are an artifact a person reviews', () => {
        expect(text).not.toMatch(/\bgit (push|commit|add|tag)\b/);
        expect(text).not.toMatch(/\bgh (pr|release|api)\b/);
        expect(text).not.toMatch(/create-pull-request|git-auto-commit/);
        const checkout = job.steps.find((s) => s.uses?.startsWith('actions/checkout@'))!;
        expect(checkout.with).toMatchObject({ 'persist-credentials': false });
        const upload = job.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
        expect(String(upload.with!.path)).toMatch(/evaluation-record\.json/);
        expect(upload.if).toMatch(/always\(\)/);
    });

    it('reads the key from secrets.ANTHROPIC_API_KEY only, and skips with a notice when it is absent', () => {
        const secrets = [...text.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]);
        expect(new Set(secrets)).toEqual(new Set(['ANTHROPIC_API_KEY']));
        const check = job.steps[0];
        expect(check).toMatchObject({ id: 'key', env: { KEY: '${{ secrets.ANTHROPIC_API_KEY }}' } });
        expect(check.run).toMatch(/if \[ -z "\$KEY" \]/);
        expect(check.run).toMatch(/::notice::/);
        expect(check.run).toMatch(/present=false/);
        expect(check.run).not.toMatch(/exit 1/);
        // Every later step waits on the key.
        for (const step of job.steps.slice(1)) expect([step.name ?? step.uses, step.if]).toEqual([step.name ?? step.uses, expect.stringContaining("steps.key.outputs.present == 'true'")]);
    });

    it('runs the model path and never the structural generator', () => {
        const run = job.steps.find((s) => s.run?.includes('packs:evaluate'))!;
        expect(run.run).toMatch(/--generator model/);
        expect(text).not.toMatch(/--generator structural/);
        expect(run.env).toMatchObject({ ANTHROPIC_API_KEY: '${{ secrets.ANTHROPIC_API_KEY }}', AI_MONTHLY_CEILING_USD_DEFAULT: '${{ inputs.budget_usd }}' });
        expect(run.run).toMatch(/--out evals-out/);
    });

    it('caps the budget at the runner’s own maximum, in the input check', () => {
        const check = job.steps.find((s) => s.id === 'inputs')!;
        expect(check.run).toContain(`b <= ${EVAL_RUN_BUDGET_MAX_USD}`);
        expect(String(wf.on.workflow_dispatch.inputs!.budget_usd.default)).toBe('5');
    });

    it('never interpolates an input or a step output into a shell script: they reach `run` through env', () => {
        for (const step of job.steps) {
            if (!step.run) continue;
            expect([step.name, step.run.match(/\$\{\{\s*(inputs|steps|github\.event|vars|secrets)\b[^}]*\}\}/g)]).toEqual([step.name, null]);
        }
    });

    it('accepts only pack names, all or none as the packs input: nothing that reaches the runner as an option', () => {
        const check = job.steps.find((s) => s.id === 'inputs')!;
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-evals-wf-'));
        try {
            const run = (packs: string, sample = 'none', others = 'false', patterns = 'false', besidePatterns = 'false', budget = '5', catalogue = 'none') => {
                const out = path.join(dir, 'out');
                fs.writeFileSync(out, '');
                const r = spawnSync('bash', ['-c', check.run!], {
                    env: { PATH: process.env.PATH, PACKS: packs, BUDGET: budget, SAMPLE: sample, OTHER_SETS: others, PATTERNS: patterns, SETS_BESIDE_PATTERNS: besidePatterns, CATALOGUE: catalogue, GITHUB_OUTPUT: out } as unknown as NodeJS.ProcessEnv,
                    encoding: 'utf8',
                });
                return { status: r.status, out: fs.readFileSync(out, 'utf8') };
            };
            expect(run('all')).toEqual({ status: 0, out: 'args=--packs all\n' });
            expect(run('none')).toEqual({ status: 0, out: 'args=--no-packs\n' });
            expect(run('craft-character,persona-socratic')).toEqual({ status: 0, out: 'args=--packs craft-character,persona-socratic\n' });
            for (const bad of ['--out', '-x', 'all,--coverage', 'craft-character --out /tmp', 'a;b', '$(id)', '']) expect([bad, run(bad).status]).toEqual([bad, 1]);
            // A sample runs alone: the form's default packs are not run, another set is refused, and so is a name it does not know.
            for (const sample of ['CLEAN60', 'THIRD']) expect(run('all', sample)).toEqual({ status: 0, out: 'args=--no-packs\n' });
            expect(run('all', 'CLEAN60', 'true')).toEqual({ status: 1, out: '' });
            expect(run('all', 'true').status).toBe(1);
            const others = check.env!.OTHER_SETS;
            for (const [name, i] of Object.entries(wf.on.workflow_dispatch.inputs!)) if (i.type === 'boolean') expect(others).toContain(`inputs.${name}`);
            // Phase 8.1: the story pattern sets run alone. With packs none and nothing beside them, the pack sets are not run;
            // the form's default packs, or another set switched on, are refused.
            expect(run('none', 'none', 'true', 'true')).toEqual({ status: 0, out: 'args=--no-packs\n' });
            expect(run('all', 'none', 'true', 'true')).toEqual({ status: 1, out: '' });
            expect(run('craft-character', 'none', 'true', 'true')).toEqual({ status: 1, out: '' });
            expect(run('none', 'none', 'true', 'true', 'true')).toEqual({ status: 1, out: '' });
            // And a selection-detection sample with the pattern sets is refused by the sample's own rule (they are among OTHER_SETS).
            expect(run('none', 'CLEAN60', 'true', 'true')).toEqual({ status: 1, out: '' });
            expect(check.env).toMatchObject({ PATTERNS: '${{ inputs.patterns }}' });
            // What runs beside the pattern sets is every boolean input but theirs, OR-ed, exactly (an `&&` among them would
            // read true only when every one is on, and let one through); and the other sets beside a sample, every one.
            const booleans = Object.entries(wf.on.workflow_dispatch.inputs!).filter(([, i]) => i.type === 'boolean').map(([name]) => name);
            const anyOf = (names: readonly string[]) => ['${{', names.map((name) => `inputs.${name}`).join(' || '), '}}'].join(' ');
            expect(check.env!.SETS_BESIDE_PATTERNS).toBe(anyOf(booleans.filter((name) => name !== 'patterns')));
            expect(check.env!.OTHER_SETS).toBe(anyOf(booleans));
            // D88: a pattern run is dispatched with at most its budget; the check's figure is the runner's constant.
            expect(run('none', 'none', 'true', 'true', 'false', String(PATTERN_EVAL_DISPATCH_BUDGET_USD))).toEqual({ status: 0, out: 'args=--no-packs\n' });
            expect(run('none', 'none', 'true', 'true', 'false', String(PATTERN_EVAL_DISPATCH_BUDGET_USD + 0.01)).status).toBe(1);
            expect(run('none', 'none', 'true', 'true', 'false', String(EVAL_RUN_BUDGET_MAX_USD)).status).toBe(1);
            // Another set's run may still be given the most a run may be given.
            expect(run('all', 'none', 'false', 'false', 'false', String(EVAL_RUN_BUDGET_MAX_USD))).toEqual({ status: 0, out: 'args=--packs all\n' });
            // Phase 8.2: the catalogue reading runs alone, one work, on at most its D88 budget.
            expect(run('none', 'none', 'false', 'false', 'false', '20', 'commedia')).toEqual({ status: 0, out: 'args=--no-packs\n' });
            expect(run('none', 'none', 'false', 'false', 'false', '20', 'odyssey')).toEqual({ status: 0, out: 'args=--no-packs\n' });
            expect(run('none', 'none', 'false', 'false', 'false', '20.01', 'commedia').status).toBe(1);
            expect(run('all', 'none', 'false', 'false', 'false', '20', 'commedia')).toEqual({ status: 1, out: '' });
            expect(run('none', 'none', 'true', 'true', 'false', '20', 'commedia')).toEqual({ status: 1, out: '' });
            expect(run('none', 'none', 'true', 'false', 'false', '20', 'commedia')).toEqual({ status: 1, out: '' });
            expect(run('none', 'CLEAN60', 'false', 'false', 'false', '20', 'commedia')).toEqual({ status: 1, out: '' });
            for (const bad of ['inferno', 'iliad', '--work', '$(id)', '']) expect([bad, run('none', 'none', 'false', 'false', 'false', '20', bad).status]).toEqual([bad, 1]);
            expect(check.env).toMatchObject({ CATALOGUE: '${{ inputs.catalogue_work }}' });
            expect([...check.run!.matchAll(/Number\(process\.argv\[1\]\) <= (\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]))).toEqual([CATALOGUE_DISPATCH_BUDGET_USD, PATTERN_EVAL_DISPATCH_BUDGET_USD]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('is not part of CI: ci.yml neither names nor needs it', () => {
        const ci = fs.readFileSync(path.resolve(__dirname, '../../.github/workflows/ci.yml'), 'utf8');
        expect(ci).not.toMatch(/evals\.yml|packs:evaluate/);
    });

    it('pins every action by commit SHA (its release in a comment): each shares the job with the step holding the key', () => {
        const uses = text.split('\n').filter((l) => /^\s*(-\s+)?uses:/.test(l));
        expect(uses.length).toBeGreaterThanOrEqual(5);
        for (const l of uses) expect(l.replace(/^\s*-?\s*/, '')).toMatch(/^uses: [a-z0-9-]+\/[a-z0-9-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    });
});
