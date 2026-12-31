/**
 * THE STORY PATTERN RUN (Phase 8.1; D88, D91): what `npm run packs:evaluate -- --patterns` spends at most, what it
 * refuses to run beside, and what a run the deadline cuts short writes.
 *
 *   - its price (`patternEvalCost`) is the two sets' and the gold report's EXACT calls, priced by the features' own cost
 *     modules, and it needs at most $21 (D88), under the Evals workflow's own cap;
 *   - under a real model it runs alone (no pack set, no other set, no judge, no selection sample);
 *   - its seams are held to the month the run started in and counted as every other set's are;
 *   - it prints its at-most before anything is provisioned, and refuses a smaller budget in its own words;
 *   - a deadline stops it sending: every case left unsent is missing from its record (CASES_MISSING) and listed beside
 *     it, never graded as an empty answer;
 *   - a committed record names its Evals run, never a model.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { FactExtractor } from '@/lib/sources/extractor';
import {
    d53WordsRuleHits,
    deadlineExtractor,
    EVAL_RUN_BUDGET_MAX_USD,
    modelRunBudgetRefusal,
    parseEvalArgs,
    patternAbstractCheckLine,
    patternEvalCostLine,
    patternEvalSeams,
    patternRecordGeneratorId,
    patternRunMonthRefusal,
    runPatternEvaluation,
} from '@/lib/interview/evals/run-evaluations';
import {
    barCaseBlocks,
    goldExcerptBlocks,
    PATTERN_EVAL_ABSTRACT_CASES_MAX,
    PATTERN_EVAL_DEADLINE_MINUTES,
    PATTERN_EVAL_DISPATCH_BUDGET_USD,
    PATTERN_EVAL_DISSECT_CALLS_MAX,
    PATTERN_EVAL_NEEDED_CAP_MICRO_USD,
    patternEvalCost,
} from '@/lib/patterns/evals/run-cost';
import { dissectRunCost } from '@/lib/patterns/dissect/cost';
import { patternAbstractEvalCost } from '@/lib/patterns/abstract/cost';
import { patternDissectCases } from '@/lib/patterns/dissect/evals/eval-set';
import { patternDissectGoldExcerpts } from '@/lib/patterns/dissect/evals/gold-set';
import { patternAbstractCases } from '@/lib/patterns/abstract/evals/eval-set';
import { structuralPatternDissectRecord } from '@/lib/patterns/dissect/evals/evaluation';
import { checkPatternAbstractRecord, structuralPatternAbstractRecord } from '@/lib/patterns/abstract/evals/evaluation';
import { TIER_DEFAULTS } from '@/lib/ai/tiers';
import { PATTERN_DISSECT_NARRATIVE_PROMPT } from '@/lib/patterns/dissect/prompt';
import { PATTERN_ABSTRACT_PROMPT } from '@/lib/patterns/abstract/prompt';

const ROOT = path.resolve(__dirname, '../../..');

describe('what the run costs at most (D88)', () => {
    const cost = patternEvalCost();

    it('needs at most $21, under the Evals workflow’s own cap, in at most the calls the plan allows', () => {
        expect(cost.needed).toBeLessThanOrEqual(PATTERN_EVAL_NEEDED_CAP_MICRO_USD);
        expect(cost.needed).toBeLessThan(EVAL_RUN_BUDGET_MAX_USD * 1_000_000);
        expect(cost.dissect.calls).toBe(cost.barCalls + cost.goldCalls);
        expect(cost.dissect.calls).toBeLessThanOrEqual(PATTERN_EVAL_DISSECT_CALLS_MAX);
        expect(cost.abstract.calls).toBeLessThanOrEqual(PATTERN_EVAL_ABSTRACT_CASES_MAX);
        expect([cost.barCalls, cost.goldCalls, cost.abstract.calls]).toEqual([patternDissectCases.length, patternDissectGoldExcerpts.length, patternAbstractCases.length]);
    });

    it('is the features’ own figures over the exact calls: every first attempt, and the dearest call’s worst', () => {
        const dissect = dissectRunCost('NARRATIVE', [...patternDissectCases.map(barCaseBlocks), ...patternDissectGoldExcerpts.map(goldExcerptBlocks)]);
        const abstract = patternAbstractEvalCost();
        expect(cost.dissect).toEqual(dissect);
        expect(cost.firstAttempts).toBe(dissect.firstAttempts + abstract.firstAttempts);
        expect(cost.needed).toBe(cost.firstAttempts + Math.max(dissect.dearestCall, abstract.dearestCall));
        expect(cost.firstAttempts).toBeLessThan(cost.needed);
        expect(cost.expected).toBeLessThan(cost.firstAttempts);
    });

    it('reads the real blocks: a case whose unit grows moves it', () => {
        const [first, ...rest] = patternDissectCases;
        const grown = { ...first, unit: { ...first.unit, text: `${first.unit.text} ${'The keeper climbed the stair and trimmed the wick. '.repeat(80)}` } };
        expect(patternEvalCost({ cases: [grown, ...rest] }).needed).toBeGreaterThan(cost.needed);
    });

    it('says, before anything is sent, its calls, its at-most with no call and with every call repaired, that the budget is the stop, and the budgets it accepts', () => {
        const line = patternEvalCostLine(cost);
        const up = (micro: number) => `$${(Math.ceil(micro / 10_000) / 100).toFixed(2)}`;
        expect(line).toContain(`${cost.dissect.calls} reading calls (${cost.barCalls} bar cases, ${cost.goldCalls} gold excerpts) and ${cost.abstract.calls} abstraction calls`);
        expect(line).toContain(`at most ${up(cost.firstAttempts)} with no call repaired, ${up(cost.worst)} with every call repaired; the budget is a hard stop, and the least one accepted is ${up(cost.needed)}, the most ${up(PATTERN_EVAL_DISPATCH_BUDGET_USD * 1_000_000)}`);
        expect(line).toContain(`nothing is sent after ${PATTERN_EVAL_DEADLINE_MINUTES} minutes or past the UTC month the run starts in (every call at its whole timeout, repairs included, would take ${cost.minutesLongest} minutes)`);
        // The figure with every call repaired is no upper bound any budget meets: the budget is.
        expect(cost.worst).toBeGreaterThan(EVAL_RUN_BUDGET_MAX_USD * 1_000_000);
        expect(cost.worst).toBe(cost.dissect.worst + cost.abstract.worst);
    });

    it('times a call by its tier’s timeout ONCE: the timeout bounds the whole call, its repair and retries included', () => {
        const [dissect, abstract] = [TIER_DEFAULTS[PATTERN_DISSECT_NARRATIVE_PROMPT.tier].timeoutMs, TIER_DEFAULTS[PATTERN_ABSTRACT_PROMPT.tier].timeoutMs];
        expect(cost.longestCallMinutes).toBe(Math.ceil(Math.max(dissect, abstract) / 60_000));
        expect(cost.minutesLongest).toBe(Math.ceil((cost.dissect.calls * dissect + cost.abstract.calls * abstract) / 60_000));
        // Longer than the deadline: why the deadline exists.
        expect(cost.minutesLongest).toBeGreaterThan(PATTERN_EVAL_DEADLINE_MINUTES);
    });

    it('refuses a budget below what it needs, or above what D88 dispatches it with, in its own words', () => {
        expect(modelRunBudgetRefusal(PATTERN_EVAL_DISPATCH_BUDGET_USD, cost.needed, 'patterns')).toBeNull();
        const refusal = modelRunBudgetRefusal(5, cost.needed, 'patterns')!;
        expect(refusal).toContain('does not hold this story pattern run');
        expect(refusal).toContain('Nothing was sent');
        const over = modelRunBudgetRefusal(EVAL_RUN_BUDGET_MAX_USD, cost.needed, 'patterns')!;
        expect(over).toContain(`more than the story pattern sets are dispatched with (D88: at most $${PATTERN_EVAL_DISPATCH_BUDGET_USD}`);
        expect(over).toContain('Nothing was sent');
        expect(modelRunBudgetRefusal(PATTERN_EVAL_DISPATCH_BUDGET_USD + 0.01, cost.needed, 'patterns')).not.toBeNull();
        expect(modelRunBudgetRefusal(5, cost.needed, 'selection-detection')).toContain('selection-detection run');
        // The cap is the pattern run's alone: another priced run may be given the most a run may be.
        expect(modelRunBudgetRefusal(EVAL_RUN_BUDGET_MAX_USD, cost.needed, 'selection-detection')).toBeNull();
    });
});

describe('a real model’s pattern run runs alone', () => {
    it('beside nothing: no pack set, no other set, no judge, no selection sample', () => {
        expect(parseEvalArgs(['--generator', 'model', '--out', 'evals-out', '--no-packs', '--patterns']).patterns).toBe(true);
        for (const beside of [[], ['--coverage'], ['--reconcile'], ['--research'], ['--sources'], ['--bible-facts'], ['--draft-read'], ['--materials'], ['--continuity'], ['--book-level'], ['--question-order'], ['--rephrase'], ['--judge'], ['--prose-judge'], ['--selection-detection=FRESH']]) {
            const argv = ['--generator', 'model', '--out', 'evals-out', '--patterns', ...(beside.length === 0 ? [] : ['--no-packs', ...beside])];
            expect(() => parseEvalArgs(argv)).toThrow('--patterns runs alone under --generator model');
        }
        // A structural run may write every record at once.
        expect(parseEvalArgs(['--patterns', '--reconcile']).patterns).toBe(true);
    });
});

describe('its seams, as every other set’s', () => {
    const answering = (calls: string[]): FactExtractor => ({
        extract: async () => {
            calls.push('sent');
            return { ok: true, output: {}, tokensUsed: 0, costMicroUsd: 0, callIds: [] };
        },
    });

    it('are held to the month the run started in, and counted under their features’ names', async () => {
        const calls: string[] = [];
        const noted: string[] = [];
        const startedAt = new Date('2026-12-31T23:30:00Z');
        let at = startedAt;
        const seams = patternEvalSeams({ dissector: answering(calls), abstracter: answering(calls) }, startedAt, (feature, e) => (noted.push(feature), e), () => at);
        expect(noted).toEqual(['patterns.dissect', 'patterns.abstract']);
        expect((await seams.dissector.extract({ data: [], bookId: null })).ok).toBe(true);
        at = new Date('2027-01-01T00:00:01Z');
        for (const s of [seams.dissector, seams.abstracter]) expect(await s.extract({ data: [], bookId: null })).toEqual({ ok: false, failure: 'WORKSPACE_CEILING', errorCode: 'RUN_CROSSED_MONTH', tokensUsed: 0, costMicroUsd: 0, callIds: [] });
        expect(calls).toEqual(['sent']);
    });

    it('a deadline refuses each later call unsent and lists it', async () => {
        const calls: string[] = [];
        let now = 0;
        const late = deadlineExtractor(answering(calls), ['a', 'b', 'c'], 10, () => now);
        expect((await late.extractor.extract({ data: [], bookId: null })).ok).toBe(true);
        now = 10;
        expect(await late.extractor.extract({ data: [], bookId: null })).toEqual({ ok: false, failure: 'ABORTED', errorCode: 'DEADLINE', tokensUsed: 0, costMicroUsd: 0, callIds: [] });
        await late.extractor.extract({ data: [], bookId: null });
        expect([calls, late.notSent]).toEqual([['sent'], ['b', 'c']]);
    });

    it('a committed record names its Evals run, never a model', () => {
        expect(patternRecordGeneratorId({ GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '20412345678' }, 'claude-x')).toBe('evals-run:20412345678');
        expect(patternRecordGeneratorId({ GITHUB_RUN_ID: '20412345678' }, 'claude-x')).toBe('claude-x');
        expect(patternRecordGeneratorId({ GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '12; rm' }, 'claude-x')).toBe('claude-x');
    });

    it('counts the lines of a record the D53 words rule would refuse', () => {
        expect(d53WordsRuleHits(['{', `  "gloss": "as in ${['Od.', '12.165'].join(' ')}"`, '}'].join('\n'))).toBe(1);
        expect(d53WordsRuleHits('{\n  "gloss": "Inf. 3.12 is the gate"\n}')).toBe(0);
    });
});

describe('a run that would cross the UTC month (its calls are held to the month it starts in)', () => {
    it('is refused before anything is provisioned when its deadline could reach the month’s end', () => {
        const minutes = PATTERN_EVAL_DEADLINE_MINUTES;
        const lastStart = new Date(Date.UTC(2027, 0, 1) - minutes * 60_000 - 1_000);
        expect(patternRunMonthRefusal(lastStart)).toBeNull();
        expect(patternRunMonthRefusal(new Date(Date.UTC(2027, 0, 1) - minutes * 60_000))).toContain('start it at 2027-01-01T00:00 UTC or later. Nothing was sent');
        expect(patternRunMonthRefusal(new Date('2026-12-31T22:00:00Z'))).not.toBeNull();
        expect(patternRunMonthRefusal(new Date('2026-12-15T12:00:00Z'))).toBeNull();
        expect(patternRunMonthRefusal(new Date('2027-02-28T21:00:00Z'))).toContain('2027-03-01T00:00 UTC');
    });

    it('is asked by the runner script before the model is provisioned', () => {
        const main = fs.readFileSync(path.join(ROOT, 'scripts', 'evaluate-packs.ts'), 'utf8');
        const body = main.slice(main.indexOf('async function main(): Promise<void> {'));
        const asked = body.indexOf('patternRunMonthRefusal(startedAt)');
        expect(asked).toBeGreaterThan(0);
        expect(asked).toBeLessThan(body.indexOf('await modelGenerator('));
    });

    /** A dissector answering each bar case with its reference and each gold excerpt with nothing, counting its calls. */
    const answering = (calls: { n: number }): { dissector: FactExtractor; abstracter: FactExtractor } => {
        const reference = new Map(structuralPatternDissectRecord().answers.map((a) => [a.caseId, a.output]));
        return {
            dissector: {
                extract: async () => {
                    const c = patternDissectCases[calls.n];
                    calls.n++;
                    return { ok: true, output: c === undefined ? { entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] } : reference.get(c.id), tokensUsed: 0, costMicroUsd: 0, callIds: [] };
                },
            },
            abstracter: { extract: async () => (calls.n++, { ok: true, output: { rules: [] }, tokensUsed: 0, costMicroUsd: 0, callIds: [] }) },
        };
    };

    it('stops sending at the month’s end: what the month refused is not sent, never a failed call', async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-pattern-month-'));
        try {
            const calls = { n: 0 };
            const startedAt = new Date('2026-12-31T22:00:00Z');
            // The clock crosses midnight after ten calls (a dispatch the script would refuse; the runner holds anyway).
            const clock = () => (calls.n >= 10 ? new Date('2027-01-01T00:00:05Z') : startedAt);
            const seams = patternEvalSeams(answering(calls), startedAt, (_f, e) => e, clock);
            const r = await runPatternEvaluation({ ...seams, generatorId: 'evals-run:1' }, { outRoot: out, startedAt: startedAt.getTime(), now: () => clock().getTime() });
            expect(calls.n).toBe(10);
            expect(r.callFailures).toEqual([]);
            expect(r.dissect.notSent).toEqual(patternDissectCases.slice(10).map((c) => c.id));
            expect(r.abstract.notSent).toEqual(patternAbstractCases.map((c) => c.id));
            expect(r.dissect.detail).toMatch(/^CASES_MISSING/);
            const written = JSON.parse(fs.readFileSync(path.join(out, 'patterns', 'dissect', 'evaluation-record.json'), 'utf8')) as { answers: { caseId: string }[] };
            expect(written.answers.map((a) => a.caseId)).toEqual(patternDissectCases.slice(0, 10).map((c) => c.id));
        } finally {
            fs.rmSync(out, { recursive: true, force: true });
        }
    });

    it('ends its own deadline at the month’s end, so even seams that do not hold the month are never called past it', async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-pattern-month-'));
        try {
            const calls = { n: 0 };
            const startedAt = new Date('2026-12-31T22:00:00Z');
            const clock = () => (calls.n >= 7 ? new Date('2027-01-01T00:00:01Z') : startedAt);
            // The bare dissector and abstracter: no `checkerWithinRunMonth` behind them, so only the runner stops them.
            const r = await runPatternEvaluation({ ...answering(calls), generatorId: 'evals-run:1' }, { outRoot: out, startedAt: startedAt.getTime(), now: () => clock().getTime() });
            expect(calls.n).toBe(7);
            expect(r.callFailures).toEqual([]);
            expect(r.dissect.notSent).toEqual(patternDissectCases.slice(7).map((c) => c.id));
            expect(r.abstract.notSent).toEqual(patternAbstractCases.map((c) => c.id));
        } finally {
            fs.rmSync(out, { recursive: true, force: true });
        }
    });

    it('and a call the month refuses before the runner’s own clock says so is not sent either', async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-pattern-month-'));
        try {
            const calls = { n: 0 };
            const startedAt = new Date('2026-12-31T12:00:00Z');
            // The seams' clock is past midnight after five calls; the runner's still reads noon.
            const seamClock = () => (calls.n >= 5 ? new Date('2027-01-01T00:00:05Z') : startedAt);
            const seams = patternEvalSeams(answering(calls), startedAt, (_f, e) => e, seamClock);
            const r = await runPatternEvaluation({ ...seams, generatorId: 'evals-run:1' }, { outRoot: out, startedAt: startedAt.getTime(), now: () => startedAt.getTime() });
            expect(calls.n).toBe(5);
            expect(r.callFailures.filter((f) => f.includes('RUN_CROSSED_MONTH'))).toEqual([]);
            expect(r.dissect.notSent).toEqual(patternDissectCases.slice(5).map((c) => c.id));
            expect(r.gold.notSent).toEqual(patternDissectGoldExcerpts.map((e) => e.id));
            const notSent = JSON.parse(fs.readFileSync(path.join(out, 'patterns', 'not-sent.json'), 'utf8')) as Record<string, string[]>;
            expect(notSent.dissect).toEqual(r.dissect.notSent);
        } finally {
            fs.rmSync(out, { recursive: true, force: true });
        }
    });
});

describe('a run the deadline cuts short', () => {
    let out: string;
    beforeAll(() => {
        out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-pattern-run-'));
    });
    afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

    it('records only what was sent: the rest is missing from each record (CASES_MISSING) and listed beside it', async () => {
        let calls = 0;
        const startedAt = 1_000_000;
        // Three reading calls are answered (with nothing kept); every call after them is past the deadline.
        const now = () => (calls >= 3 ? startedAt + 400 * 60_000 : startedAt);
        const empty = (output: unknown): FactExtractor => ({
            extract: async () => {
                calls++;
                return { ok: true, output, tokensUsed: 0, costMicroUsd: 0, callIds: [] };
            },
        });
        const result = await runPatternEvaluation(
            { dissector: empty({ entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] }), abstracter: empty({ rules: [] }), generatorId: 'evals-run:1' },
            { outRoot: out, startedAt, now, ranAt: new Date('2026-12-28T10:15:30.123Z') },
        );
        expect(calls).toBe(3);
        expect(result.dissect.notSent).toEqual(patternDissectCases.slice(3).map((c) => c.id));
        expect(result.abstract.notSent).toEqual(patternAbstractCases.map((c) => c.id));
        expect(result.gold.notSent.length).toBe(patternDissectGoldExcerpts.length);
        expect([result.passed, result.dissect.detail, result.abstract.detail]).toEqual([false, expect.stringMatching(/^CASES_MISSING/), expect.stringMatching(/^CASES_MISSING/)]);
        expect(result.callFailures).toEqual([]);
        const written = JSON.parse(fs.readFileSync(path.join(out, 'patterns', 'dissect', 'evaluation-record.json'), 'utf8')) as { generator: unknown; ranAt: string; answers: { caseId: string }[] };
        expect([written.generator, written.ranAt, written.answers.map((a) => a.caseId)]).toEqual([{ kind: 'model', id: 'evals-run:1' }, '2026-12-28T10:15:30Z', patternDissectCases.slice(0, 3).map((c) => c.id)]);
        const notSent = JSON.parse(fs.readFileSync(path.join(out, 'patterns', 'not-sent.json'), 'utf8')) as Record<string, string[]>;
        expect([notSent.dissect, notSent.abstract, notSent.gold.length]).toEqual([result.dissect.notSent, result.abstract.notSent, patternDissectGoldExcerpts.length]);
        expect(fs.readFileSync(path.join(out, 'patterns', 'gold-report.md'), 'utf8').length).toBeGreaterThan(0);
    });
});

describe('the abstraction record’s line in the run’s summary (D99)', () => {
    const check = checkPatternAbstractRecord(structuralPatternAbstractRecord(new Date('2026-12-28T10:00:00Z')));

    it('reports a passing record’s variants beside its recovery and precision, so a hedging record that passes shows', () => {
        expect(check.ok).toBe(true);
        if (!check.ok) return;
        const r = check.report;
        expect(patternAbstractCheckLine(check)).toBe(`recovery ${r.recovered}/${r.seeds}, precision ${r.precise}/${r.kept}, variants 0`);
        // A record that passes with three of a seed's other forms kept beside it says so.
        expect(patternAbstractCheckLine({ ...check, report: { ...r, kept: r.kept + 3, variants: 3 } })).toBe(`recovery ${r.recovered}/${r.seeds}, precision ${r.precise}/${r.kept + 3}, variants 3`);
    });

    it('a refused record keeps its reason and the check’s own detail', () => {
        expect(patternAbstractCheckLine({ ok: false, reason: 'BELOW_BAR', detail: 'recovery 20/20, precision 20/26 (variants 6), adversarial failed none' })).toBe('BELOW_BAR: recovery 20/20, precision 20/26 (variants 6), adversarial failed none');
    });

    it('is the line the run itself reports for the abstraction record', async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-pattern-line-'));
        try {
            const result = await runPatternEvaluation(null, { outRoot: out, startedAt: Date.now(), ranAt: new Date('2026-12-28T10:15:30Z') });
            expect(result.abstract.detail).toBe(patternAbstractCheckLine(check));
            expect(result.abstract.detail).toMatch(/, variants 0$/);
        } finally {
            fs.rmSync(out, { recursive: true, force: true });
        }
    });
});

describe('the runner script (scripts/evaluate-packs.ts)', () => {
    it('prints the pattern run’s at-most first, and refuses a budget that does not hold it before anything is provisioned', () => {
        // The script reads the real clock, and near a UTC month's end it refuses for that first (the rule has its own test,
        // on a pinned clock). Either refusal comes before anything is provisioned; one of these two instants is the script's.
        const before = patternRunMonthRefusal(new Date());
        const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'scripts/evaluate-packs.ts', '--generator', 'model', '--out', path.join(os.tmpdir(), 'ink-pattern-budget-out'), '--no-packs', '--patterns'], {
            cwd: ROOT,
            encoding: 'utf8',
            env: {
                PATH: process.env.PATH,
                HOME: process.env.HOME,
                NODE_ENV: 'test',
                SKIP_ENV_VALIDATION: '1',
                LOG_LEVEL: 'silent',
                ANTHROPIC_API_KEY: 'not-a-real-key',
                DATABASE_URL: 'postgresql://nobody@127.0.0.1:1/none',
                AI_MONTHLY_CEILING_USD_DEFAULT: '5',
            } as unknown as NodeJS.ProcessEnv,
        });
        expect(r.status).toBe(2);
        expect(r.stdout.split('\n')[0]).toBe(patternEvalCostLine(patternEvalCost()));
        const crossing = [before, patternRunMonthRefusal(new Date())].filter((refusal) => refusal !== null);
        const refusals = crossing.length === 2 ? crossing : ['does not hold this story pattern run', ...crossing];
        expect(refusals.filter((refusal) => r.stderr.includes(refusal))).not.toEqual([]);
        expect(r.stderr).not.toContain('ECONNREFUSED');
    });
});

describe('the paid run’s clock (./run-month.ts)', () => {
    it('stops at the deadline, or at the next UTC month when that comes first', () => {
        const { patternRunStopAt, nextUtcMonthStart } = jest.requireActual<typeof import('@/lib/patterns/evals/run-month')>('@/lib/patterns/evals/run-month');
        const mid = Date.UTC(2026, 11, 15, 12, 0);
        expect(patternRunStopAt(mid)).toBe(mid + 320 * 60_000);
        const late = Date.UTC(2026, 11, 31, 22, 0);
        expect(patternRunStopAt(late)).toBe(Date.UTC(2027, 0, 1));
        expect(nextUtcMonthStart(new Date(late))).toBe(Date.UTC(2027, 0, 1));
    });
});
