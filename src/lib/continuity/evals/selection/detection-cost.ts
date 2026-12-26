/**
 * WHAT A SELECTION-DETECTION RUN COSTS, from the product's own price table and the rule 2.1's ledger reserves by.
 * Server-only (the tier's model is configuration). For a person to read before a paid run, and for the runner to refuse a
 * budget the run could not finish on: a run that stops half way has been paid for and answers nothing.
 *
 *   expected       every prompt at `CHARS_PER_TOKEN`, and the WHOLE output budget: no run has recorded how much of it a deep
 *                  call uses, thinking included, so this is likelier high than low
 *   firstAttempts  the most the calls can cost if none is repaired (every UTF-8 byte a token, the whole output budget)
 *   worst          the same with every call repaired: `continuityCallWorstCase`, summed. Past any budget a run may be given
 *   needed         the least budget the run is started on: `firstAttempts`, and room for the last call's reservation,
 *                  which the ledger takes at that call's worst case before sending it. Repairs come out of what is above
 *                  that; when they do not fit, the ledger stops the run at the budget and the report says INCOMPLETE
 */
import { costMicroUsd, worstCaseCostMicroUsd } from '@/lib/ai/pricing';
import { modelForTier } from '@/lib/ai/tiers';
import { CHARS_PER_TOKEN } from '@/lib/sources/vocabulary';
import { continuityCallWorstCase, continuityRequestInputBound } from '../../cost';
import { CONTINUITY_MAX_OUTPUT_TOKENS, CONTINUITY_PROMPT } from '../../prompt';
import { callBlocks } from './call-lines';
import type { SelectionCase } from './cases';
import { detectionCalls } from './detection';

export interface DetectionCost {
    readonly calls: number;
    /** All in µUSD. */
    readonly expected: number;
    readonly firstAttempts: number;
    readonly worst: number;
    readonly dearestCall: number;
    readonly needed: number;
}

export function detectionCost(sample: readonly SelectionCase[], model: string = modelForTier(CONTINUITY_PROMPT.tier)): DetectionCost {
    const outputTokens = CONTINUITY_MAX_OUTPUT_TOKENS;
    let [expected, firstAttempts, worst, dearestCall] = [0, 0, 0, 0];
    const calls = detectionCalls(sample).map(callBlocks);
    for (const blocks of calls) {
        const chars = CONTINUITY_PROMPT.system.length + CONTINUITY_PROMPT.task.length + blocks.reduce((n, b) => n + b.text.length, 0);
        const most = continuityCallWorstCase(blocks, model);
        expected += costMicroUsd(model, { inputTokens: Math.ceil(chars / CHARS_PER_TOKEN), outputTokens });
        firstAttempts += worstCaseCostMicroUsd(model, { inputTokens: continuityRequestInputBound(blocks), outputTokens });
        worst += most;
        dearestCall = Math.max(dearestCall, most);
    }
    return { calls: calls.length, expected, firstAttempts, worst, dearestCall, needed: firstAttempts + dearestCall };
}
