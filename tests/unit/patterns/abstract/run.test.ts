/**
 * A run over a planned work (Phase 8.1, ABSTRACT): each outcome (NOT_ASSESSED, NOTHING_SENT, COMPLETE with patterns and
 * with none, PARTIAL, STOPPED), the stop mapping of each call failure, the budget stop, windows not sent named by their
 * lines, and a pattern found again in a later window merged into its first finding (DUPLICATE, `foundIn`).
 */
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { caseInput, caseWindow, patternAbstractCases } from '@/lib/patterns/abstract/evals/eval-set';
import { buildAbstractLines, type AbstractLines } from '@/lib/patterns/abstract/lines';
import { notAssessedResult, runAbstraction, type AbstractionDeps, type AbstractStop } from '@/lib/patterns/abstract/run';
import type { CandidateRuleOutput } from '@/lib/patterns/abstract/schema';
import { planAbstractWindows, type PlannedWindow, type WindowPlan } from '@/lib/patterns/abstract/windows';
import type { ExtractFailure, ExtractResult, FactExtractor } from '@/lib/sources/extractor';

const pa12 = patternAbstractCases.find((c) => c.id === 'pa-12')!;
const INPUT = caseInput(pa12);
const built = buildAbstractLines(INPUT);
if (!built.ok) throw new Error('pa-12 does not build');
const LINES: AbstractLines = built.lines;
const ONE: WindowPlan = planAbstractWindows(LINES);
/** pa-12 in windows of four lines (two overlapping). */
const SMALL: WindowPlan = planAbstractWindows(LINES, { maxLines: 4, minLines: 2 });

const cost = { tokensUsed: 10, costMicroUsd: 5, callIds: ['call'] };
const ok = (output: unknown): ExtractResult => ({ ok: true, output, ...cost });
const fail = (failure: ExtractFailure, errorCode: string = failure): ExtractResult => ({ ok: false, failure, errorCode, ...cost });

function abstracter(answer: (w: readonly AuthorDataBlock[], i: number) => ExtractResult): FactExtractor & { calls: number } {
    const a = {
        calls: 0,
        async extract(req: { data: readonly AuthorDataBlock[] }) {
            return answer(req.data, a.calls++);
        },
    };
    return a;
}

const go: AbstractionDeps['beforeCall'] = async () => 'GO';
const run = (plan: WindowPlan, a: FactExtractor, beforeCall = go) => runAbstraction(INPUT, LINES, plan, { abstracter: a, beforeCall });

/** The recognition seed of pa-12, citing whatever of the window's lines it can. */
const KNOWN = pa12.reference.rules[1] as CandidateRuleOutput;
function citingWindow(w: PlannedWindow): CandidateRuleOutput {
    const shown = new Set(w.occTags);
    return { ...KNOWN, steps: KNOWN.steps.map((s) => ({ ...s, restsOn: LINES.occurrences.filter((l) => l.move === s.move && shown.has(l.tag)).map((l) => l.tag) })) };
}

describe('outcomes', () => {
    it('NOT_ASSESSED says why, and finds nothing (rule 6)', () => {
        expect(notAssessedResult()).toMatchObject({ outcome: 'NOT_ASSESSED', reason: 'EMPTY_WORK', lines: { total: 0 }, patterns: [] });
    });

    it('COMPLETE: one window, every line answered, both seeds kept as P1 and P2', async () => {
        const r = await run(ONE, abstracter(() => ok(pa12.reference)));
        expect(r).toMatchObject({ outcome: 'COMPLETE', reason: null, lines: { total: LINES.occurrences.length, answered: LINES.occurrences.length, notRead: [] } });
        expect(r.patterns.map((p) => p.def.name)).toEqual(['P1', 'P2']);
        expect(r.patterns[0]).toMatchObject({ label: 'A name asked and a lie in reply', foundIn: [0], instances: 2, canonical: { hash: expect.stringMatching(/^sha256:/) } });
        expect(Object.keys(r.patterns[0].citations)).toEqual(r.patterns[0].def.steps.map((s) => s.key));
        expect(r).toMatchObject({ costMicroUsd: 5, tokensUsed: 10, callIds: ['call'] });
    });

    it('COMPLETE with no pattern: the window was answered and nothing recurs', async () => {
        const r = await run(ONE, abstracter(() => ok({ rules: [] })));
        expect(r).toMatchObject({ outcome: 'COMPLETE', patterns: [], refusals: {} });
    });

    it('refusals are counted, never kept', async () => {
        const r = await run(ONE, abstracter(() => ok({ rules: [{ ...KNOWN, label: 'The road of trials' }, { bad: true }] })));
        expect(r.patterns).toEqual([]);
        expect(r.refusals).toEqual({ REFUSED_LABEL: 1, INVALID_ITEM: 1 });
        expect(r.malformed).toBe(1);
    });

    it('NOTHING_SENT: a budget stop before the first window', async () => {
        const a = abstracter(() => ok(pa12.reference));
        const r = await run(SMALL, a, async () => 'BUDGET');
        expect(a.calls).toBe(0);
        expect(r).toMatchObject({ outcome: 'NOTHING_SENT', reason: 'BUDGET' });
        expect(r.windows.every((w) => w.state === 'NOT_SENT' && w.code === 'BUDGET')).toBe(true);
        expect(r.lines.notRead).toEqual([{ from: LINES.occurrences[0].tag, to: LINES.occurrences.at(-1)!.tag, reason: 'BUDGET' }]);
    });

    it('STOPPED: a budget stop after the first window, the rest not sent', async () => {
        const r = await run(SMALL, abstracter(() => ok({ rules: [] })), async (_w, spent) => (spent > 0 ? 'BUDGET' : 'GO'));
        expect(SMALL.windows.length).toBeGreaterThan(2);
        expect(r).toMatchObject({ outcome: 'STOPPED', reason: 'BUDGET' });
        expect(r.windows.map((w) => w.state)).toEqual(['ANSWERED', ...SMALL.windows.slice(1).map(() => 'NOT_SENT')]);
    });

    it('PARTIAL: lines over the per-call budget are named, never read', async () => {
        const plan = planAbstractWindows(LINES, { maxLines: 4, minLines: 4, contextMax: 0, worst: (blocks) => (blocks.some((b) => b.text.includes(LINES.occurrences[5].tag)) ? 10 ** 12 : 1) });
        expect(plan.notSent.length).toBeGreaterThan(0);
        const r = await run(plan, abstracter(() => ok({ rules: [] })));
        expect(r).toMatchObject({ outcome: 'PARTIAL', reason: 'CALL_OVER_BUDGET' });
        expect(r.lines.notRead.map((n) => n.reason)).toEqual(plan.notSent.map(() => 'CALL_OVER_BUDGET'));
        expect(r.lines.answered + r.lines.notRead.length).toBeLessThanOrEqual(LINES.occurrences.length);
    });
});

describe('the stop mapping', () => {
    it.each<[ExtractFailure, AbstractStop]>([
        ['KILL_SWITCH', 'KILL_SWITCH'],
        ['WORKSPACE_CEILING', 'WORKSPACE_CEILING'],
        ['AI_UNAVAILABLE', 'AI_UNAVAILABLE'],
        ['ABORTED', 'ABORTED'],
    ])('%s stops the run at its window', async (failure, stop) => {
        const a = abstracter(() => fail(failure));
        const r = await run(SMALL, a);
        expect(a.calls).toBe(1);
        expect(r).toMatchObject({ outcome: 'STOPPED', reason: stop });
        expect(r.windows[0]).toMatchObject({ state: 'FAILED', code: failure });
        expect(r.windows.slice(1).every((w) => w.state === 'NOT_SENT' && w.code === stop)).toBe(true);
    });

    it.each<[ExtractFailure, string, string]>([
        ['GUARD_REFUSED', 'GUARD_REFUSED', 'GUARD_REFUSED'],
        ['PROMPT_INVALID', 'PROMPT_INVALID', 'PROMPT_INVALID'],
        ['PROVIDER_FAILURE', 'MODEL_REFUSED', 'MODEL_REFUSED'],
    ])('%s (%s) fails its window alone, however many', async (failure, errorCode, code) => {
        const a = abstracter(() => fail(failure, errorCode));
        const r = await run(SMALL, a);
        expect(a.calls).toBe(SMALL.windows.length);
        expect(r).toMatchObject({ outcome: 'PARTIAL', reason: code });
        expect(r.windows.every((w) => w.state === 'FAILED' && w.code === code)).toBe(true);
    });

    it('three other failures in a row stop it PROVIDER_FAILING; an answer between them resets the count', async () => {
        const stopped = await run(SMALL, abstracter(() => fail('TIMEOUT')));
        expect(stopped).toMatchObject({ outcome: 'STOPPED', reason: 'PROVIDER_FAILING' });
        expect(stopped.windows.filter((w) => w.state === 'FAILED')).toHaveLength(3);
        const reset = await run(SMALL, abstracter((_d, i) => (i % 3 === 2 ? ok({ rules: [] }) : fail('PROVIDER_FAILURE', 'PROVIDER_ERROR'))));
        expect(reset.outcome).toBe('PARTIAL');
        expect(reset.windows.every((w) => w.state !== 'NOT_SENT')).toBe(true);
    });

    it('an aborted signal stops before the next window', async () => {
        const controller = new AbortController();
        const a = abstracter(() => {
            controller.abort();
            return ok({ rules: [] });
        });
        const r = await runAbstraction(INPUT, LINES, SMALL, { abstracter: a, beforeCall: go, signal: controller.signal });
        expect(a.calls).toBe(1);
        expect(r).toMatchObject({ outcome: 'STOPPED', reason: 'ABORTED' });
    });
});

describe('a pattern found in several windows', () => {
    it('is kept once, with every window it was found in; later findings count as DUPLICATE', async () => {
        const windows = SMALL.windows.filter((w) => {
            const moves = new Set(LINES.occurrences.slice(w.from, w.to).map((l) => l.move));
            return KNOWN.steps.every((s) => moves.has(s.move));
        });
        expect(windows.length).toBeGreaterThanOrEqual(2);
        const r = await run(SMALL, abstracter((data) => {
            const w = SMALL.windows.find((x) => x.blocks === data)!;
            return ok({ rules: windows.includes(w) ? [citingWindow(w)] : [] });
        }));
        // A window whose cited lines hold no whole instance is refused by verification; every other one finds it again.
        expect(r.patterns).toHaveLength(1);
        const foundIn = r.patterns[0].foundIn;
        expect(foundIn.length).toBeGreaterThanOrEqual(2);
        expect(foundIn).toEqual([...foundIn].sort((a, b) => a - b));
        expect(foundIn.every((i) => windows.some((w) => w.index === i))).toBe(true);
        expect(r.refusals.DUPLICATE).toBe(foundIn.length - 1);
        expect(foundIn.length + (r.refusalDetails['NOT_SATISFIED_BY_ITS_WORK:CITED_NOT_A_WITNESS'] ?? 0)).toBe(windows.length);
    });
});

describe('a pattern found twice in one window', () => {
    it('is kept once, the second a DUPLICATE, and the run goes on', async () => {
        const r = await run(ONE, abstracter(() => ok({ rules: [pa12.reference.rules[0], pa12.reference.rules[0], pa12.reference.rules[1]] })));
        expect(r.outcome).toBe('COMPLETE');
        expect(r.patterns.map((p) => [p.def.name, p.foundIn])).toEqual([
            ['P1', [0]],
            ['P2', [0]],
        ]);
        expect(r.refusals).toEqual({ DUPLICATE: 1 });
    });
});

describe('the evaluation set’s windows', () => {
    it('every case is one window, as a run would send it', () => {
        for (const c of patternAbstractCases) expect(caseWindow(c).window.index).toBe(0);
    });
});
