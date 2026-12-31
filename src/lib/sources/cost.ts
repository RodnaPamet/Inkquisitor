/**
 * What extracting a source's facts will cost (Phase 4.0, D23: shown before
 * the job starts, and the author confirms it). Server-only (the tier's model
 * is configuration).
 *
 *   expected     each chunk's prompt at `CHARS_PER_TOKEN`, and `EXPECTED_OUTPUT_TOKENS` back
 *   at most      what 2.1 can charge for the chunk's call, at the model's dearest
 *                rates (`worstCaseCostMicroUsd`): the FIRST attempt over the
 *                very request the call sends (`buildModelRequest` over the
 *                chunk's data blocks: its UTF-8 bytes with JSON escaping and the
 *                fence, the system prompt and the output schema, 2.1's own
 *                `inputTokenBound`) with the whole output budget, PLUS the one
 *                REPAIR attempt 2.1 may make (that request again, the model's
 *                answer and the repair turn, with the whole output budget again)
 *
 * The confirmed "at most" is the ingestion's BUDGET: before each chunk the job
 * asks whether that chunk's worst case still fits what is left of it, with the
 * same function over the same blocks, so a job never spends more than the
 * author confirmed — a repaired call included. The monthly ceiling (D10) is
 * checked by 2.1 before every call, independently.
 */
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { costMicroUsd, worstCaseCostMicroUsd } from '@/lib/ai/pricing';
import { buildModelRequest, inputTokenBound, neutralizeAuthorText, resolveCall } from '@/lib/ai/prompt';
import { modelForTier } from '@/lib/ai/tiers';
import { EXTRACT_MAX_OUTPUT_TOKENS, EXTRACT_PROMPT, extractBlocks } from './prompt';
import { FactsOutputSchema } from './schema';
import { CHARS_PER_TOKEN } from './vocabulary';

/** Output tokens a chunk's answer is expected to take (a handful of facts). */
export const EXPECTED_OUTPUT_TOKENS = 700;
/**
 * The repair attempt's input beyond the first request: the model's answer sent back (at most
 * `ASSISTANT_TURN_BYTES_PER_TOKEN` UTF-8 bytes, JSON-escaped, for each of its at most
 * `EXTRACT_MAX_OUTPUT_TOKENS` tokens) and the repair turn (at most 20 issues, each a path, a code and a
 * fixed sentence: `REPAIR_TURN_BYTES`).
 */
export const ASSISTANT_TURN_BYTES_PER_TOKEN = 16;
export const REPAIR_TURN_BYTES = 8_192;

/** A 32-hex fence nonce: every real nonce is this long, so the request's size does not depend on which one is drawn. */
const NONCE_OF_A_REAL_LENGTH = '0'.repeat(32);

let outputSchema: Record<string, unknown> | null = null;

export interface ChunkCostInput {
    /** The chunk's heading path, as sent (`passage.headings`). */
    readonly headings: readonly string[];
    /** The passage, as stored and sent (`passage.text`). */
    readonly text: string;
    /** The book's element names, as sent (`book-names`; none for the series library). */
    readonly bookNames: readonly string[];
}

/** A string's bytes inside a JSON document: its UTF-8 bytes with JSON's escaping, without the quotes. */
function jsonStringBytes(text: string): number {
    return Buffer.byteLength(JSON.stringify(text), 'utf8') - 2;
}

/**
 * 2.1's input bound (`inputTokenBound`) for the chunk's first request, over the blocks the job sends:
 * the request built with the same blocks EMPTIED (every byte of code: the system prompt, the task, the
 * fence, the labels, the output schema), plus each block's text as the fence writes it (neutralised) and
 * as the body serialises it (JSON-escaped) — byte for byte what the real request's body holds. Built with
 * empty blocks so that a passage which happens to repeat a sentence of the prompt (2.1 refuses to SEND
 * that, `AiPromptError`) still has a price rather than failing the upload.
 */
export function chunkRequestInputBound(chunk: ChunkCostInput): number {
    outputSchema ??= jsonSchemaFor(FactsOutputSchema);
    const blocks = extractBlocks(chunk);
    const empty = buildModelRequest(EXTRACT_PROMPT, blocks.map((b) => ({ label: b.label, text: '' })), resolveCall(EXTRACT_PROMPT), outputSchema, NONCE_OF_A_REAL_LENGTH);
    return inputTokenBound(empty) + blocks.reduce((n, b) => n + jsonStringBytes(neutralizeAuthorText(b.text)), 0);
}

/** A chunk's cost from its first request's input bound and the characters the expected figure counts. */
function costOf(first: number, chars: number, model: string): { expected: number; worst: number } {
    const repair = first + EXTRACT_MAX_OUTPUT_TOKENS * ASSISTANT_TURN_BYTES_PER_TOKEN + REPAIR_TURN_BYTES;
    return {
        expected: costMicroUsd(model, { inputTokens: Math.ceil(chars / CHARS_PER_TOKEN), outputTokens: EXPECTED_OUTPUT_TOKENS, cacheReadTokens: 0, cacheWriteTokens: 0 }),
        worst:
            worstCaseCostMicroUsd(model, { inputTokens: first, outputTokens: EXTRACT_MAX_OUTPUT_TOKENS }) +
            worstCaseCostMicroUsd(model, { inputTokens: repair, outputTokens: EXTRACT_MAX_OUTPUT_TOKENS }),
    };
}

/** The prompt's own characters (the expected figure counts them in every chunk). */
const PROMPT_CHARS = EXTRACT_PROMPT.system.length + EXTRACT_PROMPT.task.length;

/** One chunk's cost over its real blocks (the job prices each chunk with this before its call). */
export function chunkCost(chunk: ChunkCostInput, model: string = modelForTier(EXTRACT_PROMPT.tier)): { expected: number; worst: number } {
    const chars = PROMPT_CHARS + chunk.headings.join(' › ').length + chunk.text.length + chunk.bookNames.join('\n').length;
    return costOf(chunkRequestInputBound(chunk), chars, model);
}

/**
 * A chunk's OWN share of its first request (A-43), computed once and stored with the chunk at upload: the bytes its
 * passage and headings take in the request's body (neutralised, JSON-escaped, the heading block's own markup counted
 * in) and the characters the expected figure counts. A source is then priced from these and its book's names, priced
 * once (`sourceCostFromShares`), never by decrypting and re-neutralising every passage: that was about 7 ms a passage,
 * ten seconds of the request's thread for a long source, and a dispatch refused ESTIMATE_CHANGED paid it every time.
 * The two routes agree exactly (a unit test holds them equal), and the job still prices each chunk over its real
 * blocks (`chunkCost`), so the budget it holds is the real request's.
 */
export interface ChunkRequestShare {
    readonly bytes: number;
    readonly chars: number;
}

/** No block of the chunk's own: what every chunk's request holds before its passage and headings. */
const NO_OWN_BLOCKS: ChunkCostInput = { headings: [], text: '', bookNames: [] };

/**
 * A meter of chunks' shares: the requests with no text of the chunk's own (with and without a heading block) are built
 * once for all of them, so each chunk costs only its own text's neutralising — what `chunkRequestInputBound` adds for it.
 */
export function chunkShareMeter(): (chunk: { readonly headings: readonly string[]; readonly text: string }) => ChunkRequestShare {
    const none = chunkRequestInputBound(NO_OWN_BLOCKS);
    // A heading block's own markup (its label and fence), with no heading text in it.
    const headingMarkup = chunkRequestInputBound({ headings: [''], text: '', bookNames: [] }) - none;
    return (chunk) => ({
        bytes: (chunk.headings.length > 0 ? headingMarkup : 0) + extractBlocks({ headings: chunk.headings, text: chunk.text, bookNames: [] }).reduce((n, b) => n + jsonStringBytes(neutralizeAuthorText(b.text)), 0),
        chars: chunk.headings.join(' › ').length + chunk.text.length,
    });
}

/** One chunk's share (`chunkShareMeter`, for one). */
export function chunkRequestShare(chunk: { readonly headings: readonly string[]; readonly text: string }): ChunkRequestShare {
    return chunkShareMeter()(chunk);
}

/** A source's estimate from its chunks' stored shares: the book's names priced once, then a sum. */
export function sourceCostFromShares(shares: Iterable<ChunkRequestShare>, bookNames: readonly string[], model: string = modelForTier(EXTRACT_PROMPT.tier)): { expected: number; worst: number } {
    // The request with no block of the chunk's own: the prompt, the fence, the schema, and the book's names.
    const base = chunkRequestInputBound({ headings: [], text: '', bookNames });
    const baseChars = PROMPT_CHARS + bookNames.join('\n').length;
    let expected = 0;
    let worst = 0;
    for (const share of shares) {
        const one = costOf(base + share.bytes, baseChars + share.chars, model);
        expected += one.expected;
        worst += one.worst;
    }
    return { expected, worst };
}

/** A source's estimate over its chunks' real blocks: the sum over its chunks. */
export function sourceCost(chunks: readonly ChunkCostInput[], model: string = modelForTier(EXTRACT_PROMPT.tier)): { expected: number; worst: number } {
    let expected = 0;
    let worst = 0;
    for (const c of chunks) {
        const one = chunkCost(c, model);
        expected += one.expected;
        worst += one.worst;
    }
    return { expected, worst };
}
