/**
 * WHAT A DISSECTION CALL, AND A WHOLE RUN, CAN COST (Phase 8.1; rule 9, D67, D88). Server-only: the tier's model is
 * configuration. The same figures 4.0, 4.1 and the continuity check price their calls by (`src/lib/facts/cost.ts`,
 * `src/lib/sources/cost.ts`), over THIS prompt and output schema:
 *
 *   input bound   2.1's `inputTokenBound` of the call's first request over its blocks: the request built with the
 *                 blocks EMPTIED (every byte of code: the system prompt with its rendered vocabulary, the task, the
 *                 fence and labels, the output schema), plus each block's text as the fence writes it and the body
 *                 carries it (neutralised, JSON-escaped UTF-8). Byte for byte what the body holds, and built emptied
 *                 so that a passage repeating a sentence of the prompt still has a price
 *   first attempt every byte priced as a token at the dearer of the input and cache-write rates, and the whole
 *                 output budget (`DISSECT_MAX_OUTPUT_TOKENS`)
 *   worst case    the first attempt PLUS the one repair 2.1 may make: that request again, the model's whole answer
 *                 sent back and the repair turn, with the whole output budget again
 *   expected      the prompt's characters and the blocks' at `CHARS_PER_TOKEN`, and `DISSECT_EXPECTED_OUTPUT_TOKENS` back
 *   needed        a run's least budget: every call's first attempt, and room for the dearest call's worst case, which
 *                 the ledger reserves before sending it (the selection-detection rule, `detection-cost.ts`)
 *
 * The planner (`./call-plan.ts`) is pure and is handed the worst case as a function, so nothing it imports, nor the
 * validator, the replay or the record gate, loads this module.
 */
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { costMicroUsd, worstCaseCostMicroUsd } from '@/lib/ai/pricing';
import { buildModelRequest, inputTokenBound, resolveCall, type AuthorDataBlock } from '@/lib/ai/prompt';
import { modelForTier } from '@/lib/ai/tiers';
import { ASSISTANT_TURN_BYTES_PER_TOKEN, REPAIR_TURN_BYTES } from '@/lib/sources/cost';
import { CHARS_PER_TOKEN } from '@/lib/sources/vocabulary';
import type { DissectedWork } from '../input-shape';
import type { PatternDomain } from '../vocabulary';
import { DISSECT_CALL_COST_BUDGET_MICRO_USD, DISSECT_ENTITY_BLOCK_MAX_BYTES, DISSECT_EXPECTED_OUTPUT_TOKENS, DISSECT_MAX_OUTPUT_TOKENS, DISSECT_PIECE_MAX_CHARS, DISSECT_PIECE_MIN_CHARS, DISSECT_UNIT_TEXT_MAX_CHARS } from './bounds';
import { planDissectPieces } from './call-plan';
import { blockTextBytes } from './entity-block';
import { PATTERN_DISSECT_PROMPTS, dissectBlocks } from './prompt';
import { dissectOutputSchemaFor } from './schema';
import { positionsForWork, type DissectUnitText } from './unit-text';

/** A 32-hex fence nonce: every real nonce is this long, so the request's size does not depend on which one is drawn. */
const NONCE_OF_A_REAL_LENGTH = '0'.repeat(32);

const OUTPUT_SCHEMAS = new Map<PatternDomain, Record<string, unknown>>();

function outputSchemaOf(domain: PatternDomain): Record<string, unknown> {
    let s = OUTPUT_SCHEMAS.get(domain);
    if (s === undefined) {
        s = jsonSchemaFor(dissectOutputSchemaFor(domain));
        OUTPUT_SCHEMAS.set(domain, s);
    }
    return s;
}

const defaultModel = (domain: PatternDomain) => modelForTier(PATTERN_DISSECT_PROMPTS[domain].tier);

/** 2.1's input bound for a dissection call's first request over these blocks. */
export function dissectRequestInputBound(domain: PatternDomain, blocks: readonly AuthorDataBlock[]): number {
    const template = PATTERN_DISSECT_PROMPTS[domain];
    const empty = buildModelRequest(template, blocks.map((b) => ({ label: b.label, text: '' })), resolveCall(template), outputSchemaOf(domain), NONCE_OF_A_REAL_LENGTH);
    return inputTokenBound(empty) + blocks.reduce((n, b) => n + blockTextBytes(b.text), 0);
}

/** The first attempt's most, in µUSD: the input bound with the whole output budget. */
export function dissectCallFirstAttempt(domain: PatternDomain, blocks: readonly AuthorDataBlock[], model: string = defaultModel(domain)): number {
    return worstCaseCostMicroUsd(model, { inputTokens: dissectRequestInputBound(domain, blocks), outputTokens: DISSECT_MAX_OUTPUT_TOKENS });
}

/** The call's worst case in µUSD: the first attempt and the one repair, each with the whole output budget. */
export function dissectCallWorstCase(domain: PatternDomain, blocks: readonly AuthorDataBlock[], model: string = defaultModel(domain)): number {
    const first = dissectRequestInputBound(domain, blocks);
    const repair = first + DISSECT_MAX_OUTPUT_TOKENS * ASSISTANT_TURN_BYTES_PER_TOKEN + REPAIR_TURN_BYTES;
    return worstCaseCostMicroUsd(model, { inputTokens: first, outputTokens: DISSECT_MAX_OUTPUT_TOKENS }) + worstCaseCostMicroUsd(model, { inputTokens: repair, outputTokens: DISSECT_MAX_OUTPUT_TOKENS });
}

/** What the call is expected to cost: the prompt's and the blocks' characters at `CHARS_PER_TOKEN`, and the expected output. */
export function dissectCallExpected(domain: PatternDomain, blocks: readonly AuthorDataBlock[], model: string = defaultModel(domain)): number {
    const template = PATTERN_DISSECT_PROMPTS[domain];
    const chars = template.system.length + template.task.length + blocks.reduce((n, b) => n + b.text.length, 0);
    return costMicroUsd(model, { inputTokens: Math.ceil(chars / CHARS_PER_TOKEN), outputTokens: DISSECT_EXPECTED_OUTPUT_TOKENS });
}

/**
 * A piece's worst case with an entity block of at most `blockBytes` bytes: the call priced with a block of exactly
 * that many bytes of one-byte characters, which bounds every block that measures no more (its share of the input is
 * its measured bytes). With `blockBytes` 0 the call has no block at all, as a real call with none has.
 */
export function dissectPieceWorstCase(domain: PatternDomain, pieceText: string, blockBytes: number, model: string = defaultModel(domain)): number {
    return dissectCallWorstCase(domain, dissectBlocks({ pieceText, entities: 'x'.repeat(Math.max(0, blockBytes)) }), model);
}

/** A run's figures, all in µUSD but `calls`. */
export interface DissectRunCost {
    readonly calls: number;
    readonly expected: number;
    readonly firstAttempts: number;
    readonly worst: number;
    readonly dearestCall: number;
    /** The least budget the run is started on: every first attempt, and the dearest call's worst case. */
    readonly needed: number;
}

/** A run's figures over the exact blocks of each of its calls (an evaluation's cases). */
export function dissectRunCost(domain: PatternDomain, calls: readonly (readonly AuthorDataBlock[])[], model: string = defaultModel(domain)): DissectRunCost {
    let [expected, firstAttempts, worst, dearestCall] = [0, 0, 0, 0];
    for (const blocks of calls) {
        const most = dissectCallWorstCase(domain, blocks, model);
        expected += dissectCallExpected(domain, blocks, model);
        firstAttempts += dissectCallFirstAttempt(domain, blocks, model);
        worst += most;
        dearestCall = Math.max(dearestCall, most);
    }
    return Object.freeze({ calls: calls.length, expected, firstAttempts, worst, dearestCall, needed: firstAttempts + dearestCall });
}

/**
 * A whole work's figures before anything is sent (the offline script prints them first, and refuses a budget below
 * `needed`): every unit planned as the run will plan it (`planDissectPieces` with the same worst case), each planned
 * piece priced with an entity block of its whole cap, which no block the run then chooses can pass. A unit whose
 * smallest call is still over the budget sends nothing and is named in `unitsOverBudget`.
 */
export function dissectUnitsAtMost(domain: PatternDomain, work: DissectedWork, units: readonly DissectUnitText[], model: string = defaultModel(domain)): DissectRunCost & { readonly unitsOverBudget: readonly string[] } {
    const positions = positionsForWork(work);
    const calls: AuthorDataBlock[][] = [];
    const unitsOverBudget: string[] = [];
    for (const unit of units) {
        const plan = planDissectPieces({
            text: unit.text,
            positions,
            budgetMicroUsd: DISSECT_CALL_COST_BUDGET_MICRO_USD,
            maxChars: DISSECT_PIECE_MAX_CHARS,
            minChars: DISSECT_PIECE_MIN_CHARS,
            textMax: DISSECT_UNIT_TEXT_MAX_CHARS,
            blockBytesMax: DISSECT_ENTITY_BLOCK_MAX_BYTES,
            worst: (pieceText, blockBytes) => dissectPieceWorstCase(domain, pieceText, blockBytes, model),
        });
        if (plan.ok) for (const p of plan.pieces) calls.push(dissectBlocks({ pieceText: p.text, entities: 'x'.repeat(p.blockBytes) }));
        else if (plan.reason === 'CALL_OVER_BUDGET') unitsOverBudget.push(unit.key);
    }
    return Object.freeze({ ...dissectRunCost(domain, calls, model), unitsOverBudget: Object.freeze(unitsOverBudget) });
}
