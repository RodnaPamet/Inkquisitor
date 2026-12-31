/**
 * What one material call can cost at most (Phase 6.3, D40): 4.1's worst-case formula over THAT material's
 * prompt and schema (the first attempt, every UTF-8 byte a token, the whole output budget, plus 2.1's one
 * repair). Server-only. The Materials page shows this figure before drafting, and the draft refuses an
 * author's confirmation below it (409 ESTIMATE_CHANGED: 4.3's confirmation pattern).
 */
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { worstCaseCostMicroUsd } from '@/lib/ai/pricing';
import { buildModelRequest, inputTokenBound, neutralizeAuthorText, resolveCall, type AuthorDataBlock } from '@/lib/ai/prompt';
import { modelForTier } from '@/lib/ai/tiers';
import { ASSISTANT_TURN_BYTES_PER_TOKEN, REPAIR_TURN_BYTES } from '@/lib/sources/cost';
import { MATERIAL_MAX_OUTPUT_TOKENS, MATERIAL_PROMPTS } from './prompt';
import { MaterialOutputSchema } from './schema';
import type { MaterialKind } from './vocabulary';

const NONCE_OF_A_REAL_LENGTH = '0'.repeat(32);
let outputSchema: Record<string, unknown> | null = null;

function jsonStringBytes(text: string): number {
    return Buffer.byteLength(JSON.stringify(text), 'utf8') - 2;
}

export function materialInputBound(kind: MaterialKind, blocks: readonly AuthorDataBlock[]): number {
    outputSchema ??= jsonSchemaFor(MaterialOutputSchema);
    const template = MATERIAL_PROMPTS[kind];
    const empty = buildModelRequest(template, blocks.map((b) => ({ label: b.label, text: '' })), resolveCall(template), outputSchema, NONCE_OF_A_REAL_LENGTH);
    return inputTokenBound(empty) + blocks.reduce((n, b) => n + jsonStringBytes(neutralizeAuthorText(b.text)), 0);
}

export function materialWorstCase(kind: MaterialKind, blocks: readonly AuthorDataBlock[], model: string = modelForTier(MATERIAL_PROMPTS[kind].tier)): number {
    const out = MATERIAL_MAX_OUTPUT_TOKENS[kind];
    const first = materialInputBound(kind, blocks);
    const repair = first + out * ASSISTANT_TURN_BYTES_PER_TOKEN + REPAIR_TURN_BYTES;
    return worstCaseCostMicroUsd(model, { inputTokens: first, outputTokens: out }) + worstCaseCostMicroUsd(model, { inputTokens: repair, outputTokens: out });
}
