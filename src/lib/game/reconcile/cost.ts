/**
 * What one call of the game's reconcile can cost at most, and the request cut until it fits (12.5). Server-only (the
 * tier's model is configuration). The worst case is 4.1's formula over THIS prompt and output schema, as the stress
 * test's (`src/lib/stress-test/cost.ts`): the first attempt over the very request the call sends, every UTF-8 byte
 * counted as a token, with the whole output budget, PLUS the one repair 2.1 may make.
 *
 *   `gameReconcileWorstCase(blocks)`  the call about to be made
 *   `fitGameReconcile(build)`          the names block halved until the worst case fits the ENFORCED per-call budget;
 *                                      with no name left and still over it, CALL_OVER_BUDGET and nothing is sent
 */
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { worstCaseCostMicroUsd } from '@/lib/ai/pricing';
import { buildModelRequest, inputTokenBound, neutralizeAuthorText, resolveCall, type AuthorDataBlock } from '@/lib/ai/prompt';
import { modelForTier } from '@/lib/ai/tiers';
import type { ReconcileRequest } from '@/lib/enrichment/prompt';
import { ASSISTANT_TURN_BYTES_PER_TOKEN, REPAIR_TURN_BYTES } from '@/lib/sources/cost';
import { GAME_ENTRIES_IN_PROMPT_MAX, GAME_RECONCILE_CALL_COST_BUDGET_MICRO_USD, GAME_RECONCILE_MAX_OUTPUT_TOKENS, GAME_RECONCILE_PROMPT } from './prompt';
import { GameReconcileOutputSchema } from './schema';

const NONCE_OF_A_REAL_LENGTH = '0'.repeat(32);
let outputSchema: Record<string, unknown> | null = null;

function jsonStringBytes(text: string): number {
    return Buffer.byteLength(JSON.stringify(text), 'utf8') - 2;
}

/** 2.1's input bound for the call's first request over these blocks. */
export function gameReconcileInputBound(blocks: readonly AuthorDataBlock[]): number {
    outputSchema ??= jsonSchemaFor(GameReconcileOutputSchema);
    const empty = buildModelRequest(GAME_RECONCILE_PROMPT, blocks.map((b) => ({ label: b.label, text: '' })), resolveCall(GAME_RECONCILE_PROMPT), outputSchema, NONCE_OF_A_REAL_LENGTH);
    return inputTokenBound(empty) + blocks.reduce((n, b) => n + jsonStringBytes(neutralizeAuthorText(b.text)), 0);
}

/** The call's worst case in µUSD: the first attempt and the one repair, each with the whole output budget. */
export function gameReconcileWorstCase(blocks: readonly AuthorDataBlock[], model: string = modelForTier(GAME_RECONCILE_PROMPT.tier)): number {
    const first = gameReconcileInputBound(blocks);
    const repair = first + GAME_RECONCILE_MAX_OUTPUT_TOKENS * ASSISTANT_TURN_BYTES_PER_TOKEN + REPAIR_TURN_BYTES;
    return (
        worstCaseCostMicroUsd(model, { inputTokens: first, outputTokens: GAME_RECONCILE_MAX_OUTPUT_TOKENS }) +
        worstCaseCostMicroUsd(model, { inputTokens: repair, outputTokens: GAME_RECONCILE_MAX_OUTPUT_TOKENS })
    );
}

export type FittedGameReconcile =
    | { ok: true; request: ReconcileRequest; namesShown: number; worstMicroUsd: number }
    | { ok: false; reason: 'CALL_OVER_BUDGET'; worstMicroUsd: number };

/**
 * The request with the most names whose worst case fits: every name (up to `GAME_ENTRIES_IN_PROMPT_MAX`), then half,
 * and so on to none; past that the call is not made. Deterministic over its input, so the validator, which must know
 * which ids the call was shown, finds the same cut by asking again.
 */
export function fitGameReconcile(
    build: (namesLimit: number) => ReconcileRequest,
    namesAvailable: number,
    worst: (blocks: readonly AuthorDataBlock[]) => number = (b) => gameReconcileWorstCase(b),
    budgetMicroUsd: number = GAME_RECONCILE_CALL_COST_BUDGET_MICRO_USD,
): FittedGameReconcile {
    let last = 0;
    for (let limit = Math.min(namesAvailable, GAME_ENTRIES_IN_PROMPT_MAX); ; limit = Math.floor(limit / 2)) {
        const request = build(limit);
        last = worst(request.data);
        if (last <= budgetMicroUsd) return { ok: true, request, namesShown: limit, worstMicroUsd: last };
        if (limit === 0) return { ok: false, reason: 'CALL_OVER_BUDGET', worstMicroUsd: last };
    }
}
