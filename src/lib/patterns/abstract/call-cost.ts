/**
 * What one abstraction call can cost at most (Phase 8.1, ABSTRACT; rule 9). Server-only: the tier's model is
 * configuration, and the bound counts UTF-8 bytes.
 *
 * The worst case is 4.1's formula over THIS prompt and output schema (`src/lib/stress-test/cost.ts` is its twin): the
 * first attempt over the very request the call sends, every UTF-8 byte of it counted as a token, with the whole output
 * budget, PLUS the one repair 2.1 may make (the first request, the model's whole answer at
 * `ASSISTANT_TURN_BYTES_PER_TOKEN` bytes a token, and the repair's fixed sentence). On the default deep model it is
 * `10·I + 120·O + 40,960` µUSD for an input of I bytes and an output budget of O tokens.
 *
 * It lives apart from `cost.ts` so the window planner can price a window without importing what prices a whole run
 * (the evaluation set's cost reads the set, and the set plans its windows here).
 */
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { worstCaseCostMicroUsd } from '@/lib/ai/pricing';
import { buildModelRequest, inputTokenBound, neutralizeAuthorText, resolveCall, type AuthorDataBlock } from '@/lib/ai/prompt';
import { modelForTier } from '@/lib/ai/tiers';
import { ASSISTANT_TURN_BYTES_PER_TOKEN, REPAIR_TURN_BYTES } from '@/lib/sources/cost';
import { PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS } from './limits';
import { PATTERN_ABSTRACT_PROMPT } from './prompt';
import { PatternAbstractCallSchema } from './schema';

const NONCE_OF_A_REAL_LENGTH = '0'.repeat(32);
let outputSchema: Record<string, unknown> | null = null;

function jsonStringBytes(text: string): number {
    return Buffer.byteLength(JSON.stringify(text), 'utf8') - 2;
}

/** 2.1's input bound, in tokens (every byte one), for the call's first request over these blocks. */
export function patternAbstractInputBound(blocks: readonly AuthorDataBlock[]): number {
    outputSchema ??= jsonSchemaFor(PatternAbstractCallSchema);
    const empty = buildModelRequest(
        PATTERN_ABSTRACT_PROMPT,
        blocks.map((b) => ({ label: b.label, text: '' })),
        resolveCall(PATTERN_ABSTRACT_PROMPT),
        outputSchema,
        NONCE_OF_A_REAL_LENGTH,
    );
    return inputTokenBound(empty) + blocks.reduce((n, b) => n + jsonStringBytes(neutralizeAuthorText(b.text)), 0);
}

/** A call's two prices in µUSD: its first attempt alone, and its worst case (the first attempt and the one repair). */
export interface PatternAbstractCallPrice {
    readonly firstAttempt: number;
    readonly worst: number;
}

/**
 * Both prices of one call from ONE input bound: the bound neutralises every block's text, which is most of a price's
 * work, so the window planner prices each window once and the estimate reads the plan's figures (`cost.ts`).
 */
export function patternAbstractCallPrice(blocks: readonly AuthorDataBlock[], model: string = modelForTier(PATTERN_ABSTRACT_PROMPT.tier)): PatternAbstractCallPrice {
    const first = patternAbstractInputBound(blocks);
    const repair = first + PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS * ASSISTANT_TURN_BYTES_PER_TOKEN + REPAIR_TURN_BYTES;
    const firstAttempt = worstCaseCostMicroUsd(model, { inputTokens: first, outputTokens: PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS });
    return { firstAttempt, worst: firstAttempt + worstCaseCostMicroUsd(model, { inputTokens: repair, outputTokens: PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS }) };
}

/** The call's worst case in µUSD: the first attempt and the one repair, each with the whole output budget. */
export function patternAbstractCallWorstCase(blocks: readonly AuthorDataBlock[], model: string = modelForTier(PATTERN_ABSTRACT_PROMPT.tier)): number {
    return patternAbstractCallPrice(blocks, model).worst;
}

/** The call's first attempt alone, in µUSD: what it costs at most when it is not repaired. */
export function patternAbstractCallFirstAttempt(blocks: readonly AuthorDataBlock[], model: string = modelForTier(PATTERN_ABSTRACT_PROMPT.tier)): number {
    return patternAbstractCallPrice(blocks, model).firstAttempt;
}
