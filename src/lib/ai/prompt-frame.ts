/**
 * THE REQUEST FRAME'S HASH (audit A-16; owner decision 2026-12-22).
 *
 * `promptContentHash` (`./prompt-hash.ts`) pins what a TEMPLATE sends: its
 * system text, task, budgets and output schema. Every request also carries
 * what no template holds, and an edit to it changes every feature's request
 * while every record's content hash stays as it was:
 *
 *   · the trust-boundary paragraph appended to every system prompt
 *     (`systemPromptFor`) and the system block's caching mark;
 *   · the user turn's frame (`userTurnFor`): the fence line naming the nonce,
 *     and the fenced block's layout, over a fixed placeholder nonce;
 *   · the single-tool path's instruction, its tool and `tool_choice`, and the
 *     structured-output path's `output_config`;
 *   · the repair turn's sentences (`buildRepairRequest`);
 *   · each tier's effort and output budget (`TIER_DEFAULTS`).
 *
 * The owner decided against folding these into the content hash, which would
 * invalidate every committed record at once. They have a hash of their own
 * instead, pinned by `tests/unit/ai/prompt-frame-hash.test.ts`: the pin moves
 * only after every evaluation record has been re-evaluated against the new
 * frame, because every record graded answers to the frame as it was.
 *
 * Built by the request builder's own functions over fixed placeholders, so it
 * is the frame as sent, not a copy of it. Not hashed: the model (a deployment
 * chooses it, and no record names one by design), and the timeout (it changes
 * no answer). Pure: it reads no environment.
 */
import { createHash } from 'node:crypto';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import { DEFAULT_GUARD_MODE } from './guard';
import { buildModelRequest, buildRepairRequest, OUTPUT_TOOL_NAME, type OutputMode, type PromptTemplate, type ResolvedCall } from './prompt';
import { MODEL_TIERS, TIER_DEFAULTS, type ModelTier } from './tiers';

/** The fixed nonce the frame is built over (32 hex characters, as every real one). */
export const FRAME_PLACEHOLDER_NONCE = '0'.repeat(32);

const PLACEHOLDER_TEMPLATE: Omit<PromptTemplate, 'tier'> = {
    id: 'frame.placeholder',
    version: '0',
    purpose: 'frame-placeholder',
    system: 'SYSTEM',
    task: 'TASK',
};
const PLACEHOLDER_BLOCKS = [{ label: 'block.1', text: 'DATA' }] as const;
const PLACEHOLDER_SCHEMA: Record<string, unknown> = { type: 'object', properties: {}, additionalProperties: false };
const OUTPUT_MODES: readonly OutputMode[] = ['json_schema', 'single_tool'];

/** One tier's request in one output mode, as `buildModelRequest` builds it, without the model. */
function frameRequest(tier: ModelTier, mode: OutputMode, repaired: boolean): Record<string, unknown> {
    const resolved: ResolvedCall = {
        model: 'frame-placeholder',
        capabilities: { effort: true, structuredOutput: mode === 'json_schema' },
        mode,
        maxOutputTokens: TIER_DEFAULTS[tier].maxOutputTokens,
        timeoutMs: 0,
        guardMode: DEFAULT_GUARD_MODE,
    };
    const first = buildModelRequest({ ...PLACEHOLDER_TEMPLATE, tier }, PLACEHOLDER_BLOCKS, resolved, PLACEHOLDER_SCHEMA, FRAME_PLACEHOLDER_NONCE);
    const request = repaired
        ? buildRepairRequest(
              first,
              mode === 'single_tool' ? [{ type: 'tool_use', id: 'toolu_placeholder', name: OUTPUT_TOOL_NAME, input: {} }] : [{ type: 'text', text: 'ANSWER' }],
              [{ path: 'field', code: 'invalid_type', message: 'MESSAGE' }],
              mode === 'single_tool' ? 'toolu_placeholder' : null,
          )
        : first;
    const frame: Record<string, unknown> = { ...request };
    delete frame.model;
    return frame;
}

/** The frame every request carries, as one value: what `promptFrameHash` hashes. */
export function promptFrame(): Record<string, unknown> {
    return {
        tiers: MODEL_TIERS.map((tier) => ({ tier, effort: TIER_DEFAULTS[tier].effort, maxOutputTokens: TIER_DEFAULTS[tier].maxOutputTokens })),
        requests: MODEL_TIERS.flatMap((tier) =>
            OUTPUT_MODES.flatMap((mode) => [
                { tier, mode, repaired: false, request: frameRequest(tier, mode, false) },
                { tier, mode, repaired: true, request: frameRequest(tier, mode, true) },
            ]),
        ),
    };
}

/** The frame's hash (canonical JSON, keys sorted, so a reordered literal is not a change). */
export function promptFrameHash(): string {
    return `sha256:${createHash('sha256').update(canonicalJsonStringify(promptFrame()), 'utf8').digest('hex')}`;
}
