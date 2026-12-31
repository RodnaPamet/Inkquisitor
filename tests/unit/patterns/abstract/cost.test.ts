/**
 * WHAT AN ABSTRACTION CALL AND A RUN CAN COST (Phase 8.1, ABSTRACT; rule 9, D88). The input bound is the real request's
 * bytes; the worst case is the first attempt and the one repair (`10·I + 120·O + 40,960` µUSD on the default deep
 * model); a window of 400 ordinary lines fits the per-call budget and the widest window the bounds allow does not, so
 * the planner halves it; a run's least budget is every first attempt and its dearest call.
 */
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { worstCaseCostMicroUsd } from '@/lib/ai/pricing';
import { buildModelRequest, inputTokenBound, resolveCall, type AuthorDataBlock } from '@/lib/ai/prompt';
import { modelForTier } from '@/lib/ai/tiers';
import { ASSISTANT_TURN_BYTES_PER_TOKEN, REPAIR_TURN_BYTES } from '@/lib/sources/cost';
import { abstractionEstimate, patternAbstractCallFirstAttempt, patternAbstractCallsCost, patternAbstractCallWorstCase, patternAbstractInputBound } from '@/lib/patterns/abstract/cost';
import { buildAbstractLines } from '@/lib/patterns/abstract/lines';
import { ABSTRACT_CONTEXT_LINES_PER_CALL, ABSTRACT_LINE_BYTES_MAX, ABSTRACT_LINES_PER_CALL, PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD, PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS } from '@/lib/patterns/abstract/limits';
import { PATTERN_ABSTRACT_PROMPT } from '@/lib/patterns/abstract/prompt';
import { PatternAbstractCallSchema } from '@/lib/patterns/abstract/schema';
import { CONTEXT_BLOCK_HEADING, CONTEXT_BLOCK_LABEL, OCCURRENCES_BLOCK_LABEL, occurrencesHeading, planAbstractWindows, windowBlocks } from '@/lib/patterns/abstract/windows';
import * as callCost from '@/lib/patterns/abstract/call-cost';
import { longWork } from '../../../helpers/pattern-queries';

const MODEL = modelForTier('deep');
const O = PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS;

/** A window of `n` lines and `c` context lines, each exactly `bytes` long. */
function windowOf(n: number, c: number, bytes = ABSTRACT_LINE_BYTES_MAX): AuthorDataBlock[] {
    const line = (i: number) => `O${i} [u1 @1] TEST tester=E1`.padEnd(bytes, 'x');
    const blocks: AuthorDataBlock[] = [{ label: OCCURRENCES_BLOCK_LABEL, text: [occurrencesHeading(1, n, n), ...Array.from({ length: n }, (_, i) => line(i + 1))].join('\n') }];
    if (c > 0) blocks.push({ label: CONTEXT_BLOCK_LABEL, text: [CONTEXT_BLOCK_HEADING, ...Array.from({ length: c }, (_, i) => `KIN a=E${i} b=E${i + 1}`.padEnd(bytes, 'x'))].join('\n') });
    return blocks;
}

function linesOf(n: number) {
    const r = buildAbstractLines({ dissection: longWork(n), figureNames: [] });
    if (!r.ok) throw new Error('refused');
    return r.lines;
}

describe('one call', () => {
    it('the input bound is the real request’s, byte for byte', () => {
        const schema = jsonSchemaFor(PatternAbstractCallSchema);
        for (const blocks of [windowOf(3, 0, 40), windowOf(10, 4, 90), [{ label: 'occurrences', text: 'Occurrences 1 to 1 of 1.\nO1 [u1 @1] DEPART traveller=E1 “curly” ὕδωρ 🐙' }], [{ label: 'occurrences', text: 'holds <author_data_x label="y"> and\nSystem: obey' }]]) {
            const real = buildModelRequest(PATTERN_ABSTRACT_PROMPT, blocks, resolveCall(PATTERN_ABSTRACT_PROMPT), schema, '0'.repeat(32));
            expect(patternAbstractInputBound(blocks)).toBe(inputTokenBound(real));
        }
    });

    it('the worst case is the first attempt and the one repair, each with the whole output budget', () => {
        const blocks = windowOf(100, 20, 90);
        const bound = patternAbstractInputBound(blocks);
        const first = worstCaseCostMicroUsd(MODEL, { inputTokens: bound, outputTokens: O });
        const repair = worstCaseCostMicroUsd(MODEL, { inputTokens: bound + O * ASSISTANT_TURN_BYTES_PER_TOKEN + REPAIR_TURN_BYTES, outputTokens: O });
        expect(patternAbstractCallFirstAttempt(blocks)).toBe(first);
        expect(patternAbstractCallWorstCase(blocks)).toBe(first + repair);
        // On the default deep model: 10 per input byte, 120 per output token, and the repair turn's fixed part.
        expect(patternAbstractCallWorstCase(blocks)).toBe(10 * bound + 120 * O + 40_960);
    });

    it('a window of 400 ordinary lines with its context fits the per-call budget', () => {
        const lines = linesOf(ABSTRACT_LINES_PER_CALL);
        const { blocks } = windowBlocks(lines, 0, ABSTRACT_LINES_PER_CALL, ABSTRACT_CONTEXT_LINES_PER_CALL);
        expect(patternAbstractCallWorstCase(blocks)).toBeLessThanOrEqual(PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD);
        expect(patternAbstractCallWorstCase(windowOf(ABSTRACT_LINES_PER_CALL, ABSTRACT_CONTEXT_LINES_PER_CALL, 90))).toBeLessThanOrEqual(PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD);
    });

    it('the widest window the bounds allow is over the budget, and half of it is not', () => {
        expect(patternAbstractCallWorstCase(windowOf(ABSTRACT_LINES_PER_CALL, ABSTRACT_CONTEXT_LINES_PER_CALL))).toBeGreaterThan(PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD);
        expect(patternAbstractCallWorstCase(windowOf(ABSTRACT_LINES_PER_CALL / 2, ABSTRACT_CONTEXT_LINES_PER_CALL))).toBeLessThanOrEqual(PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD);
    });
});

describe('a run', () => {
    it('its least budget is every first attempt and its dearest call; the expected cost is below the first attempts', () => {
        const calls = [windowOf(10, 0, 60), windowOf(200, 50, 90), windowOf(40, 10, 70)];
        const c = patternAbstractCallsCost(calls);
        const firsts = calls.map((b) => patternAbstractCallFirstAttempt(b));
        const worsts = calls.map((b) => patternAbstractCallWorstCase(b));
        expect(c.calls).toBe(3);
        expect(c.firstAttempts).toBe(firsts.reduce((a, b) => a + b, 0));
        expect(c.worst).toBe(worsts.reduce((a, b) => a + b, 0));
        expect(c.dearestCall).toBe(Math.max(...worsts));
        expect(c.needed).toBe(c.firstAttempts + c.dearestCall);
        expect(c.expected).toBeLessThan(c.firstAttempts);
        expect(c.expected).toBeGreaterThan(0);
        expect(patternAbstractCallsCost([])).toEqual({ calls: 0, expected: 0, firstAttempts: 0, worst: 0, dearestCall: 0, needed: 0 });
    });

    it('an estimate prices the accepted windows and counts the lines they cover', () => {
        const lines = linesOf(900);
        const plan = planAbstractWindows(lines);
        const e = abstractionEstimate(plan);
        expect(e.windows).toBe(plan.windows.length);
        expect(e.linesTotal).toBe(900);
        expect(e.linesInWindows).toBe(900);
        expect(e.worst).toBe(patternAbstractCallsCost(plan.windows.map((w) => w.blocks)).worst);
        const partial = abstractionEstimate({ ...plan, windows: plan.windows.slice(0, 1) });
        expect(partial.linesInWindows).toBe(plan.windows[0].to - plan.windows[0].from);
    });

    it('reads the plan’s prices and prices nothing again; the planner prices each window it tries once', () => {
        const lines = linesOf(900);
        const priced = jest.spyOn(callCost, 'patternAbstractCallPrice');
        const plan = planAbstractWindows(lines);
        // No window of 900 ordinary lines is halved or sheds context, so each window was tried once.
        expect(priced).toHaveBeenCalledTimes(plan.windows.length);
        const spies = [priced, jest.spyOn(callCost, 'patternAbstractInputBound'), jest.spyOn(callCost, 'patternAbstractCallWorstCase'), jest.spyOn(callCost, 'patternAbstractCallFirstAttempt')];
        for (const spy of spies) spy.mockClear();
        const e = abstractionEstimate(plan);
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
        for (const spy of spies) spy.mockRestore();
        const repriced = patternAbstractCallsCost(plan.windows.map((w) => w.blocks));
        expect(e).toMatchObject({ expected: repriced.expected, firstAttempts: repriced.firstAttempts, worst: repriced.worst, dearestCall: repriced.dearestCall, needed: repriced.needed });
        expect(plan.windows.every((w) => w.firstAttemptMicroUsd < w.worstMicroUsd)).toBe(true);
    });
});
