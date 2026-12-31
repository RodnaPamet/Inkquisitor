/**
 * The abstraction wired to the model layer (Phase 8.1, ABSTRACT), end to end through the real `callStructured`, SDK and
 * middleware against the fake Messages API and an in-memory ledger: the template it sends, the data in fenced blocks
 * only, an answer read back, and the outcomes a run maps (the model declining, a truncated answer). No network.
 */
import { callStructured as callStructuredCore } from '@/lib/ai/call-structured';
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { MODEL_REFUSED } from '@/lib/model-refusal';
import { caseInput, caseWindow, patternAbstractCases } from '@/lib/patterns/abstract/evals/eval-set';
import { patternAbstracterOver } from '@/lib/patterns/abstract/model-seam';
import { PATTERN_ABSTRACT_PROMPT, PATTERN_ABSTRACT_PROMPT_ID, PATTERN_ABSTRACT_PROMPT_VERSION } from '@/lib/patterns/abstract/prompt';
import { runAbstraction } from '@/lib/patterns/abstract/run';
import { PatternAbstractCallSchema } from '@/lib/patterns/abstract/schema';
import { fakeAnthropic, setFakeApiKey, type FakeTurn } from '../../../helpers/fake-anthropic';
import { fencedBlocks, systemOf } from '../../../helpers/fake-question-model';
import { memoryLedger } from '../../../helpers/memory-ai-ledger';

let restoreKey: () => void;
beforeEach(() => {
    restoreKey = setFakeApiKey();
});
afterEach(() => restoreKey());

const c = patternAbstractCases.find((x) => x.id === 'pa-01')!;
const { lines, window } = caseWindow(c);

function wired(turns: FakeTurn[]) {
    const api = fakeAnthropic(turns);
    const ledger = memoryLedger();
    const abstracter = patternAbstracterOver((input) => callStructuredCore({ ...input, requestedById: 'user-1' }, { ledger, fetch: api.fetch, env: {} }));
    return { abstracter, api, ledger };
}

describe('the request', () => {
    it('the output schema fits the structured-output limits', () => {
        expect(() => jsonSchemaFor(PatternAbstractCallSchema)).not.toThrow();
    });

    it('sends the deep-tier template, and the window only in fenced data blocks', async () => {
        expect(PATTERN_ABSTRACT_PROMPT).toMatchObject({ id: PATTERN_ABSTRACT_PROMPT_ID, version: PATTERN_ABSTRACT_PROMPT_VERSION, tier: 'deep' });
        const { abstracter, api, ledger } = wired([{ kind: 'text', text: JSON.stringify(c.reference) }]);
        const r = await abstracter.extract({ data: window.blocks, bookId: null });
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.output).toEqual(c.reference);
        const body = api.requests[0];
        expect(systemOf(body).startsWith(PATTERN_ABSTRACT_PROMPT.system)).toBe(true);
        expect([...fencedBlocks(body).keys()]).toEqual(window.blocks.map((b) => b.label));
        // No figure's name reaches the request: the window is codes and tags.
        const sent = JSON.stringify(body);
        for (const name of lines.figureNames) expect(sent).not.toContain(name);
        expect(ledger.records).toHaveLength(1);
        expect(ledger.records[0]).toMatchObject({ outcome: 'OK' });
    });
});

describe('the outcomes a run maps', () => {
    it('OK: an answer the run keeps', async () => {
        const { abstracter } = wired([{ kind: 'text', text: JSON.stringify(c.reference) }]);
        const built = { ...caseInput(c) };
        const r = await runAbstraction(built, lines, { windows: [window], overBudget: [], notSent: [], linesTotal: lines.occurrences.length }, { abstracter, beforeCall: async () => 'GO' });
        expect(r.outcome).toBe('COMPLETE');
        expect(r.patterns).toHaveLength(1);
        expect(r.callIds).toHaveLength(1);
    });

    it('the model declining is PROVIDER_FAILURE MODEL_REFUSED, which fails the window alone', async () => {
        const { abstracter } = wired([{ kind: 'text', text: '', stopReason: 'refusal', stopDetails: { type: 'refusal', category: 'cyber', explanation: null } }]);
        const r = await abstracter.extract({ data: window.blocks, bookId: null });
        expect(r).toMatchObject({ ok: false, failure: 'PROVIDER_FAILURE', errorCode: MODEL_REFUSED });
    });

    it('one rule past its own bounds, or past the list’s, costs only itself: one call, no repair, the rest kept', async () => {
        const good = c.reference.rules[0];
        const answer = { rules: [good, { ...(good as object), label: 'x'.repeat(300) }, ...Array.from({ length: 11 }, () => good)] };
        const { abstracter, api, ledger } = wired([
            { kind: 'text', text: JSON.stringify(answer) },
            { kind: 'text', text: JSON.stringify(c.reference) },
        ]);
        const r = await abstracter.extract({ data: window.blocks, bookId: null });
        expect(r.ok).toBe(true);
        expect(api.requests).toHaveLength(1);
        expect(ledger.records[0]).toMatchObject({ outcome: 'OK' });
        // The answer the call returned, read by the run as one window's: the malformed rule counted, the rest screened.
        const output = r.ok ? r.output : null;
        const run = await runAbstraction(caseInput(c), lines, { windows: [window], overBudget: [], notSent: [], linesTotal: lines.occurrences.length }, {
            abstracter: { extract: async () => ({ ok: true as const, output, tokensUsed: 0, costMicroUsd: 0, callIds: ['x'] }) },
            beforeCall: async () => 'GO',
        });
        expect(run.outcome).toBe('COMPLETE');
        expect(run.patterns).toHaveLength(1);
        expect(run.refusals.INVALID_ITEM).toBe(1);
    });

    it('a truncated answer is INVALID_OUTPUT TRUNCATED, never repaired', async () => {
        const { abstracter, api } = wired([
            { kind: 'text', text: '{"rules": [', stopReason: 'max_tokens' },
            { kind: 'text', text: JSON.stringify(c.reference) },
        ]);
        const r = await abstracter.extract({ data: window.blocks, bookId: null });
        expect(r).toMatchObject({ ok: false, failure: 'INVALID_OUTPUT', errorCode: 'TRUNCATED' });
        expect(api.requests).toHaveLength(1);
    });
});
