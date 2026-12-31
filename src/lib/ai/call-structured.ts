/**
 * callStructured — ONE streamed model call that returns a Zod-validated object
 * (Phase 2.1).
 *
 * New for Inkquisitor. Every model feature calls this (through
 * `src/app-layer/usecases/model-calls.ts`, which binds it to a workspace's
 * ledger); nothing else sends a request. The order of a call, and what each
 * refusal leaves behind:
 *
 *    1. build the request          `./prompt.ts`: the template's static system
 *                                  prompt, the fenced data. A malformed
 *                                  template is a programming error, thrown
 *                                  before anything is recorded.
 *    2. caller already aborted     ABORTED, nothing sent
 *    3. kill switch                AI_DISABLED=1 → KILLED, nothing sent
 *    4. guard the author text      a block → REFUSED_GUARD, nothing sent; a
 *                                  flag → the call proceeds, fenced, and the
 *                                  result says `reviewRequired`; a scanner that
 *                                  throws → REFUSED_GUARD GUARD_UNAVAILABLE
 *    5. a connection               the provider's (`providerForRun`, asked
 *                                  once at the start: the call keeps the
 *                                  provider and model it began with); none →
 *                                  PROVIDER_ERROR with the configuration's
 *                                  reason, nothing sent
 *    6. reserve the worst case     max input (UTF-8 bytes) and max_tokens at the
 *                                  model's dearest rates, against the month's
 *                                  ceiling; refused → CEILING, nothing sent
 *    7. send, streamed             one deadline (the tier's `timeoutMs`) over
 *                                  the whole call and the SDK's retries; the
 *                                  caller's `signal` cancels it
 *    8. validate                   a refusal → MODEL_REFUSED; cut off
 *                                  (`max_tokens`, the context window) →
 *                                  TRUNCATED; the provider's own schema
 *                                  enforcement failed → discarded unread, an
 *                                  invalid output (repaired once, as below);
 *                                  any other stop but an answer's →
 *                                  NO_OUTPUT; none repaired. Then JSON, then
 *                                  the Zod schema. On failure, ONE
 *                                  repair: the validation problems go back as a
 *                                  new turn (no new author text), after the
 *                                  repair's worst case is re-reserved. A second
 *                                  failure → INVALID_OUTPUT
 *    9. guard the answer           the egress scanner; a block → REFUSED_GUARD,
 *                                  the answer is withheld
 *   10. settle                     one `AiCallLog` row, the cost added to the
 *                                  month, the reservation released — on EVERY
 *                                  exit from step 2 on
 *
 * Streaming is used for every call (the SDK's guidance for long outputs and
 * high `max_tokens`); `finalMessage()` assembles the answer. No text is
 * logged: a log line carries the call id, codes, counts and money.
 */
import { randomUUID } from 'node:crypto';
import type Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';

import { env } from '@/env';
import { logger } from '@/lib/observability/logger';
import type { AiCallRecord, AiLedger } from './call-record';
import { spendPeriod } from './call-record';
import { aiDisabled, monthlyCeilingMicroUsd, type AiSettingsRecord } from './config';
import {
    AiCallAbortedError,
    AiCallError,
    AiGuardBlockedError,
    AiOutputInvalidError,
    AiPromptError,
    AiProviderError,
    AiSpendCeilingError,
    AiTimeoutError,
    AiUnavailableError,
    type AiCallOutcome,
    type AiErrorCode,
    type SafeIssue,
} from './errors';
import { guardAuthorText, guardModelOutput, summariseChecks, type GuardCheck } from './guard';
import { isModelId } from './model-id';
import { costOfUsage, worstCaseOf } from './pricing';
import {
    buildModelRequest,
    buildRepairRequest,
    ID_PATTERN,
    newFenceNonce,
    OUTPUT_TOOL_NAME,
    resolveCall,
    type AuthorDataBlock,
    type ModelRequest,
    type PromptTemplate,
    type RepairIssue,
} from './prompt';
import { providerForRun } from './providers/registry';
import { PROVIDER_ID_PATTERN, type ModelProvider, type ProviderMessage } from './providers/types';
import { providerForTier } from './tiers';

/** How long a reservation outlives the call's deadline before it stops counting (a dead process's). */
export const RESERVATION_GRACE_MS = 60_000;

export interface StructuredCallInput<S extends z.ZodType> {
    readonly template: Readonly<PromptTemplate>;
    /** The author text the call works on, each block fenced as data. */
    readonly data: readonly AuthorDataBlock[];
    /** The answer's shape. Code: its JSON schema is cached by the API outside zero retention. */
    readonly schema: S;
    readonly bookId?: string | null;
    readonly requestedById?: string | null;
    /** Cancels the call (an author leaving the page). */
    readonly signal?: AbortSignal;
    /**
     * 4.H-b (D32): the purpose the call is recorded, reserved and shared under, when it is a SUB-PURPOSE of the
     * template's (`<template purpose>.<label>`, e.g. the backfill's `facts.bible-extract.backfill`): the same prompt
     * (its record, its gate), its spend measured apart. Anything else is refused PROMPT_INVALID before a call.
     */
    readonly purpose?: string;
}

/** The purpose a call is recorded under: the template's, or a sub-purpose of it (4.H-b). */
export function callPurposeOf(template: Readonly<PromptTemplate>, purpose: string | undefined): string {
    if (purpose === undefined || purpose === template.purpose) return template.purpose;
    if (!purpose.startsWith(`${template.purpose}.`) || !ID_PATTERN.test(purpose)) throw new AiPromptError(`prompt ${template.id}: a call's purpose must be a sub-purpose of the template's`);
    return purpose;
}

export interface StructuredCallDeps {
    readonly ledger: AiLedger;
    /** The switches (`AI_DISABLED`, the ceiling). Default: the process env. */
    readonly env?: AiSettingsRecord;
    /** TEST SEAM: the SDK's fetch. No production caller passes it. */
    readonly fetch?: typeof fetch;
    /** TEST SEAM: a shorter deadline than the tier's. */
    readonly timeoutMs?: number;
}

export interface StructuredCallResult<T> {
    readonly callId: string;
    readonly value: T;
    readonly outcome: Extract<AiCallOutcome, 'OK' | 'REPAIRED'>;
    readonly attempts: number;
    /** True when the guard flagged the input or the answer: a person must look before it is applied. */
    readonly reviewRequired: boolean;
    readonly guardRuleIds: readonly string[];
    readonly costMicroUsd: number;
    /**
     * Every token the call used, both attempts: input, output and cache reads
     * and writes, as the provider reported them. A failed call's count and
     * cost are on the error it throws (`AiCallError.tokensUsed`, `.costMicroUsd`).
     */
    readonly tokensUsed: number;
}

interface Usage {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    /** Both caches together; `cacheWrite1hTokens` is the 1-hour part of it (`./pricing.ts`). */
    cacheWriteTokens: number;
    cacheWrite1hTokens: number;
}

const ZERO_USAGE: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cacheWrite1hTokens: 0 };

function usageOf(u: Anthropic.Usage | undefined | null): Usage | null {
    if (!u) return null;
    return {
        inputTokens: u.input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0,
        cacheReadTokens: u.cache_read_input_tokens ?? 0,
        cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
        cacheWrite1hTokens: u.cache_creation?.ephemeral_1h_input_tokens ?? 0,
    };
}

/** A thrown call's ending: what to record and what to throw. */
class CallEnd extends Error {
    constructor(
        readonly outcome: AiCallOutcome,
        readonly errorCode: AiErrorCode,
        readonly toThrow: (callId: string) => Error,
    ) {
        super(errorCode);
    }
}

/**
 * What the repair turn says about each kind of Zod issue: a FIXED sentence per
 * issue code (issue #32 item 13). Zod's own message can quote the value it
 * judged ("Invalid option: expected one of …", an unrecognised key's name),
 * which is the model's output and may carry author text or an injection the
 * model copied; the repair turn sits OUTSIDE the fence, so nothing but code
 * reaches it. The path is the schema's member names and array indices.
 */
const REPAIR_MESSAGES: Readonly<Record<string, string>> = {
    invalid_type: 'has the wrong type',
    too_big: 'is too long or too large',
    too_small: 'is too short, too small or empty',
    invalid_value: 'is not one of the allowed values',
    invalid_format: 'is not in the required format',
    invalid_union: 'matches none of the allowed shapes',
    unrecognized_keys: 'has a member the schema does not allow',
    not_multiple_of: 'is not an allowed number',
    invalid_key: 'has a key the schema does not allow',
    invalid_element: 'has an element the schema does not allow',
    custom: 'is not valid',
};

/** Zod issues as the record keeps them (path and code) and as the repair turn states them (path, code, a fixed sentence). */
function issuesOf(error: z.ZodError): { safe: SafeIssue[]; repair: RepairIssue[] } {
    const safe: SafeIssue[] = [];
    const repair: RepairIssue[] = [];
    for (const issue of error.issues) {
        const path = issue.path.map((p) => String(p)).join('.');
        safe.push({ path, code: issue.code });
        repair.push({ path, code: issue.code, message: REPAIR_MESSAGES[issue.code] ?? 'does not match the schema' });
    }
    return { safe, repair };
}

type Candidate = { ok: true; value: unknown } | { ok: false; safe: SafeIssue[]; repair: RepairIssue[] };

/** The answer a message carries, by output mode. */
function candidateOf(message: Anthropic.Message, singleTool: boolean): { candidate: Candidate; toolUseId: string | null } {
    if (singleTool) {
        const call = message.content.find(
            (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use' && b.name === OUTPUT_TOOL_NAME,
        );
        if (!call) {
            const issue = { path: '', code: 'missing_tool_call', message: `call the ${OUTPUT_TOOL_NAME} tool exactly once` };
            return { candidate: { ok: false, safe: [{ path: '', code: issue.code }], repair: [issue] }, toolUseId: null };
        }
        return { candidate: { ok: true, value: call.input }, toolUseId: call.id };
    }
    const text = message.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('');
    if (!text.trim()) {
        const issue = { path: '', code: 'missing_answer', message: 'the answer was empty' };
        return { candidate: { ok: false, safe: [{ path: '', code: issue.code }], repair: [issue] }, toolUseId: null };
    }
    try {
        return { candidate: { ok: true, value: JSON.parse(text) as unknown }, toolUseId: null };
    } catch {
        const issue = { path: '', code: 'invalid_json', message: 'the answer was not valid JSON' };
        return { candidate: { ok: false, safe: [{ path: '', code: issue.code }], repair: [issue] }, toolUseId: null };
    }
}

/**
 * The SDK's response content, as the next request's assistant turn: blocks
 * passed back unchanged, except an EMPTY text block, which the API refuses in
 * a turn that is not the last (and a turn carrying thinking is never edited
 * to drop one: it is left out instead). An answer with no text and no tool call left
 * (nothing, or thinking alone) is no turn at all (`null`): the repair then
 * asks again after the first request's own turns, as a fresh answer.
 */
function asAssistantTurn(message: Anthropic.Message): Anthropic.ContentBlockParam[] | null {
    const original = message.content as unknown as Anthropic.ContentBlockParam[];
    const content = original.filter((b) => !(b.type === 'text' && b.text === ''));
    // PRESERVED THINKING (issue #32 item 13): a turn that carries thinking is
    // passed back unchanged or not at all. Dropping its empty text block is an
    // edit of that turn, which invalidates its thinking; so such a turn is
    // left out and the repair asks again after the first request's own turns.
    const thinks = original.some((b) => b.type === 'thinking' || b.type === 'redacted_thinking');
    if (thinks && content.length !== original.length) return null;
    return content.some((b) => b.type === 'text' || b.type === 'tool_use') ? content : null;
}

/** The candidate failures that mean the model gave no answer at all, rather than a wrong one. */
const NO_ANSWER_CODES: ReadonlySet<string> = new Set(['missing_answer', 'missing_tool_call']);

/** The ending of an SDK error, given which signal (if any) aborted the call. */
function endingOfSdkError(provider: ModelProvider, err: unknown, deadlineHit: boolean, callerAborted: boolean): CallEnd {
    const kind = err === null ? ({ kind: 'other' } as const) : provider.classifyError(err);
    if (kind.kind === 'aborted' || deadlineHit || callerAborted) {
        if (deadlineHit) return new CallEnd('TIMEOUT', 'DEADLINE', (id) => new AiTimeoutError(id));
        if (callerAborted) return new CallEnd('ABORTED', 'CALLER_ABORT', (id) => new AiCallAbortedError(id));
    }
    switch (kind.kind) {
        case 'refused':
            return new CallEnd('PROVIDER_ERROR', 'REQUEST_REFUSED', (id) => new AiProviderError('REQUEST_REFUSED', id));
        case 'api':
            return new CallEnd(
                'PROVIDER_ERROR',
                'PROVIDER_HTTP_ERROR',
                (id) => new AiProviderError('PROVIDER_HTTP_ERROR', id, { status: kind.status, type: kind.type }),
            );
        default:
            return new CallEnd('PROVIDER_ERROR', 'PROVIDER_CONNECTION', (id) => new AiProviderError('PROVIDER_CONNECTION', id));
    }
}

/** How long the settlement waits before its one retry. */
export const SETTLE_RETRY_DELAY_MS = 200;

/**
 * A record every column CHECK of `AiCallLog` accepts: rule ids of the guard's
 * shape only, a model id of the column's shape, non-negative whole counts.
 * The FALLBACK settlement writes this when the record as built was refused,
 * so a call is never left with no row because one value was malformed. It names no book (KC2): the member a call was
 * made for may have left while the model answered, and the database then refuses that member's row about a book, though
 * the workspace has paid; a row about no book is the workspace's, and is taken.
 */
export function safeCallRecord(record: AiCallRecord): AiCallRecord {
    const count = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), Number.MAX_SAFE_INTEGER) : 0);
    return {
        ...record,
        bookId: null,
        provider: PROVIDER_ID_PATTERN.test(record.provider) ? record.provider : 'anthropic',
        model: isModelId(record.model) ? record.model : 'unknown-model',
        guardRuleIds: record.guardRuleIds.filter((id) => /^[a-z][a-z0-9_.]{0,79}$/.test(id)).slice(0, 32),
        attempts: Math.min(2, count(record.attempts)),
        inputTokens: Math.min(count(record.inputTokens), 2_147_483_647),
        outputTokens: Math.min(count(record.outputTokens), 2_147_483_647),
        cacheReadTokens: Math.min(count(record.cacheReadTokens), 2_147_483_647),
        cacheWriteTokens: Math.min(count(record.cacheWriteTokens), 2_147_483_647),
        costMicroUsd: count(record.costMicroUsd),
        worstCaseMicroUsd: count(record.worstCaseMicroUsd),
        durationMs: Math.min(count(record.durationMs), 2_147_483_647),
    };
}

/**
 * Settle a call's record (issue #32 item 12): once, again after a short wait
 * (a dropped connection, a deadlock victim), and then as `safeCallRecord`.
 * A call that SUCCEEDED and was paid for used to leave no `AiCallLog` row when
 * its one settlement failed. If all three fail the numbers are logged (ids,
 * counts and money, never text) so the spend can be reconciled by hand, and
 * the error goes on.
 */
export async function settleRecord(ledger: AiLedger, record: AiCallRecord): Promise<void> {
    try {
        await ledger.settle(record);
        return;
    } catch {
        await new Promise((resolve) => setTimeout(resolve, SETTLE_RETRY_DELAY_MS));
    }
    try {
        await ledger.settle(record);
        return;
    } catch {
        // The record itself may be what was refused: write the safe one.
    }
    try {
        await ledger.settle(safeCallRecord(record));
    } catch (err) {
        // Token COUNTS, named so: the usage object's member names read as content.
        const tokensIn = record.inputTokens + record.cacheReadTokens + record.cacheWriteTokens;
        const tokensOut = record.outputTokens;
        logger.error('ai: call record could not be settled', {
            component: 'ai',
            callId: record.id,
            purpose: record.purpose,
            outcome: record.outcome,
            errorCode: record.errorCode,
            attempts: record.attempts,
            tokensIn,
            tokensOut,
            costMicroUsd: record.costMicroUsd,
            errorName: err instanceof Error ? err.name : 'unknown',
        });
        throw err;
    }
}

/**
 * THE structured model call. Returns the validated answer, or throws one of
 * the errors of `./errors.ts`; every path from the first check on settles one
 * `AiCallLog` row first.
 */
export async function callStructured<S extends z.ZodType>(
    input: StructuredCallInput<S>,
    deps: StructuredCallDeps,
): Promise<StructuredCallResult<z.infer<S>>> {
    const { template, data, schema } = input;
    const purpose = callPurposeOf(template, input.purpose);
    const switches = deps.env ?? env;
    // The provider is asked ONCE, before anything is built, recorded or sent:
    // every attempt of this call (the repair included) goes to it, on the model
    // its tier resolved to now. Nothing falls back to another provider.
    const provider = await providerForRun({ provider: providerForTier(template.tier) });
    const resolved = resolveCall(template);
    const price = provider.price(resolved.model);
    const nonce = newFenceNonce(data);
    const firstRequest = buildModelRequest(template, data, resolved, provider.schemaFor(schema), nonce);
    const singleTool = resolved.mode === 'single_tool';

    const callId = randomUUID();
    const startedAt = new Date();
    const t0 = Date.now();
    const timeoutMs = deps.timeoutMs ?? resolved.timeoutMs;
    const ceiling = monthlyCeilingMicroUsd(switches);

    let attempts = 0;
    let usage: Usage = { ...ZERO_USAGE };
    let spent = 0;
    let costEstimated = false;
    let worstCase = 0;
    const checks: GuardCheck[] = [];

    const settle = async (outcome: AiCallOutcome, errorCode: AiErrorCode | null): Promise<void> => {
        const guard = summariseChecks(checks);
        const record: AiCallRecord = {
            id: callId,
            bookId: input.bookId ?? null,
            requestedById: input.requestedById ?? null,
            purpose,
            promptId: template.id,
            promptVersion: template.version,
            tier: template.tier,
            provider: provider.id,
            model: resolved.model,
            outputMode: attempts > 0 ? resolved.mode : null,
            attempts,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            cacheReadTokens: usage.cacheReadTokens,
            cacheWriteTokens: usage.cacheWriteTokens,
            costMicroUsd: spent,
            costEstimated,
            worstCaseMicroUsd: worstCase,
            durationMs: Date.now() - t0,
            outcome,
            errorCode,
            guardRuleIds: guard.ruleIds,
            guardReviewRequired: guard.reviewRequired,
            startedAt,
        };
        await settleRecord(deps.ledger, record);
        // Token COUNTS, named so: the usage object's member names read as content.
        const tokensIn = record.inputTokens + record.cacheReadTokens + record.cacheWriteTokens;
        const tokensOut = record.outputTokens;
        const costBudget = template.costBudgetMicroUsd ?? null;
        logger.info('ai: call settled', {
            component: 'ai',
            callId,
            purpose,
            promptId: template.id,
            templateVersion: template.version,
            provider: provider.id,
            model: resolved.model,
            outcome,
            errorCode,
            attempts,
            tokensIn,
            tokensOut,
            costMicroUsd: spent,
            costBudgetMicroUsd: costBudget,
            overBudget: costBudget !== null && spent > costBudget,
            durationMs: record.durationMs,
            guardRuleIds: guard.ruleIds,
        });
    };

    /** Every token used so far, both attempts (a count, never text). */
    const tokensSoFar = (): number => usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;

    const end = async (e: CallEnd): Promise<never> => {
        await settle(e.outcome, e.errorCode);
        const error = e.toThrow(callId);
        if (error instanceof AiCallError) {
            error.tokensUsed = tokensSoFar();
            error.costMicroUsd = spent;
            const guard = summariseChecks(checks);
            error.reviewRequired = guard.reviewRequired;
            error.guardRuleIds = guard.ruleIds;
        }
        throw error;
    };

    // 2. The caller has already given up.
    if (input.signal?.aborted) return end(new CallEnd('ABORTED', 'CALLER_ABORT', (id) => new AiCallAbortedError(id)));

    // 3. The kill switch: nothing read, nothing sent.
    if (aiDisabled(switches)) {
        return end(new CallEnd('KILLED', 'AI_DISABLED', (id) => new AiUnavailableError('AI_DISABLED', id)));
    }

    // 4. Author text, guard-scanned on the way in. A scanner that throws
    //    fails closed: nothing is sent.
    try {
        checks.push(...guardAuthorText(data, resolved.guardMode));
    } catch {
        return end(new CallEnd('REFUSED_GUARD', 'GUARD_UNAVAILABLE', (id) => new AiGuardBlockedError('input', [], id, true)));
    }
    const inbound = summariseChecks(checks);
    if (inbound.blocked) {
        const ruleIds = inbound.ruleIds;
        return end(new CallEnd('REFUSED_GUARD', 'GUARD_BLOCKED_INPUT', (id) => new AiGuardBlockedError('input', ruleIds, id)));
    }

    // 5. A connection to the provider, or the configuration's reason there is none.
    const connection = provider.connect({ callId, fetch: deps.fetch, timeoutMs });
    if (!connection.ok) {
        const reason = connection.reason;
        return end(
            new CallEnd(reason === 'AI_DISABLED' ? 'KILLED' : 'PROVIDER_ERROR', reason, (id) => new AiUnavailableError(reason, id)),
        );
    }

    // 6. Reserve the attempt's worst case (plus what earlier attempts cost).
    const reserve = async (request: ModelRequest): Promise<void> => {
        const attemptWorst = worstCaseOf(price, {
            inputTokens: provider.countBound(request),
            outputTokens: request.max_tokens,
        });
        worstCase = spent + attemptWorst;
        const held = await deps.ledger.reserve({
            callId,
            amountMicroUsd: worstCase,
            ceilingMicroUsd: ceiling,
            ttlMs: timeoutMs + RESERVATION_GRACE_MS,
            startedAt,
            purpose,
        });
        if (!held.ok) {
            const details = {
                spentMicroUsd: held.spentMicroUsd,
                reservedMicroUsd: held.reservedMicroUsd,
                worstCaseMicroUsd: worstCase,
                ceilingMicroUsd: held.ceilingMicroUsd,
                period: spendPeriod(startedAt),
                limit: held.limit ?? 'MONTH',
            };
            throw new CallEnd('CEILING', 'SPEND_CEILING', (id) => new AiSpendCeilingError(details, id));
        }
    };

    // 7. One deadline over the whole call; the caller's signal cancels it.
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), timeoutMs);
    const signal = input.signal ? AbortSignal.any([input.signal, deadline.signal]) : deadline.signal;

    const send = async (request: ModelRequest): Promise<ProviderMessage> => {
        // Cancelled or past the deadline before this attempt left (while its
        // reservation was being written, say): nothing is sent, so nothing
        // more is charged.
        if (signal.aborted) throw endingOfSdkError(provider, null, deadline.signal.aborted, input.signal?.aborted === true);
        attempts += 1;
        const stream = connection.stream(request, { signal });
        try {
            const message = await stream.finalMessage();
            const u = usageOf(message.usage) ?? ZERO_USAGE;
            addUsage(u);
            return message;
        } catch (err) {
            const ending = endingOfSdkError(provider, err, deadline.signal.aborted, input.signal?.aborted === true);
            // What the stream reported before it stopped, if anything. A request
            // the provider answered with an error status, or that this process
            // refused, was not billed. Otherwise (cut off by the deadline, the
            // caller or the connection before any usage arrived) the request may
            // have been processed: its input's worst case is charged, marked.
            const partial = usageOf(stream.currentMessage?.usage);
            if (partial) {
                addUsage(partial);
                // Cut off MID-STREAM (issue #30, item 10): the stream's output
                // count is what it had reported when it stopped, and the bill
                // can be higher — generation runs on until the provider sees the
                // disconnect, and thinking is not streamed (its display is
                // omitted) though it is billed. So the unseen output is charged
                // at its bound, `max_tokens`, and the charge is marked
                // estimated. Never more than the reservation already held.
                const unseen = Math.max(0, request.max_tokens - partial.outputTokens);
                if (unseen > 0) {
                    spent += costOfUsage(price, { inputTokens: 0, outputTokens: unseen, cacheReadTokens: 0, cacheWriteTokens: 0 });
                    costEstimated = true;
                }
            } else if (ending.errorCode !== 'PROVIDER_HTTP_ERROR' && ending.errorCode !== 'REQUEST_REFUSED') {
                costEstimated = true;
                spent += worstCaseOf(price, { inputTokens: provider.countBound(request), outputTokens: 0 });
            }
            throw ending;
        }
    };

    const addUsage = (u: Usage): void => {
        usage = {
            inputTokens: usage.inputTokens + u.inputTokens,
            outputTokens: usage.outputTokens + u.outputTokens,
            cacheReadTokens: usage.cacheReadTokens + u.cacheReadTokens,
            cacheWriteTokens: usage.cacheWriteTokens + u.cacheWriteTokens,
            cacheWrite1hTokens: usage.cacheWrite1hTokens + u.cacheWrite1hTokens,
        };
        spent += costOfUsage(price, {
            inputTokens: u.inputTokens,
            outputTokens: u.outputTokens,
            cacheReadTokens: u.cacheReadTokens,
            cacheWriteTokens: u.cacheWriteTokens,
            cacheWrite1hTokens: u.cacheWrite1hTokens,
        });
    };

    try {
        let request = firstRequest;
        let lastIssues: SafeIssue[] = [];
        for (let attempt = 1; attempt <= 2; attempt++) {
            await reserve(request);
            const message = await send(request);

            const stop = message.stop_reason;
            if (stop === 'refusal') {
                const category = message.stop_details?.category ?? null;
                throw new CallEnd('PROVIDER_ERROR', 'MODEL_REFUSED', (id) => new AiProviderError('MODEL_REFUSED', id, { category }));
            }
            // Cut off: by `max_tokens`, or by the context window. A repair
            // would only resend a longer request, so neither is repaired.
            if (stop === 'max_tokens' || stop === 'model_context_window_exceeded') {
                throw new CallEnd('INVALID_OUTPUT', 'TRUNCATED', (id) => new AiOutputInvalidError('TRUNCATED', [], id));
            }
            // The provider's own schema enforcement failed (SDK 1.25.0's
            // stop, 10.4): "Discard the response, and don't run its tool
            // calls." Nothing of it is read, shown or passed back; it counts
            // as an invalid output, within the one repair, and its tokens are
            // charged (`send` counted them). The repair asks again after the
            // first request's own turns, as for a turn that carries thinking.
            if (stop === 'schema_enforcement_failed') {
                const issue = { path: '', code: 'schema_enforcement_failed', message: 'the answer did not match the output schema' };
                lastIssues = [{ path: '', code: issue.code }];
                request = buildRepairRequest(firstRequest, null, [issue], null);
                continue;
            }
            // An answer ends `end_turn` (or `tool_use` on the single-tool
            // path). Anything else (`pause_turn`, `stop_sequence`, a stop this
            // layer does not know) did not end in an answer: not repaired.
            if (!(stop === 'end_turn' || (singleTool && stop === 'tool_use'))) {
                throw new CallEnd('INVALID_OUTPUT', 'NO_OUTPUT', (id) => new AiOutputInvalidError('NO_OUTPUT', [], id));
            }

            const { candidate, toolUseId } = candidateOf(message, singleTool);
            let failure: { safe: SafeIssue[]; repair: RepairIssue[] };
            if (candidate.ok) {
                const parsed = schema.safeParse(candidate.value);
                if (parsed.success) {
                    // 9. The answer, guard-scanned on the way out. A scanner
                    //    that throws fails closed: the answer is withheld.
                    let outbound: GuardCheck;
                    try {
                        outbound = guardModelOutput(parsed.data, resolved.guardMode);
                    } catch {
                        throw new CallEnd(
                            'REFUSED_GUARD',
                            'GUARD_UNAVAILABLE',
                            (id) => new AiGuardBlockedError('egress', [], id, true),
                        );
                    }
                    checks.push(outbound);
                    if (outbound.action === 'block') {
                        const ruleIds = [...outbound.ruleIds];
                        throw new CallEnd(
                            'REFUSED_GUARD',
                            'GUARD_BLOCKED_OUTPUT',
                            (id) => new AiGuardBlockedError('egress', ruleIds, id),
                        );
                    }
                    const outcome = attempt === 1 ? 'OK' : 'REPAIRED';
                    await settle(outcome, null);
                    const guard = summariseChecks(checks);
                    return {
                        callId,
                        value: parsed.data as z.infer<S>,
                        outcome,
                        attempts,
                        reviewRequired: guard.reviewRequired,
                        guardRuleIds: guard.ruleIds,
                        costMicroUsd: spent,
                        tokensUsed: tokensSoFar(),
                    };
                }
                failure = issuesOf(parsed.error);
            } else {
                failure = { safe: candidate.safe, repair: candidate.repair };
            }
            lastIssues = failure.safe;
            // 8. One repair: the problems, as a new turn after the model's own.
            request = buildRepairRequest(firstRequest, asAssistantTurn(message), failure.repair, toolUseId);
        }
        const issues = lastIssues;
        // Twice no answer at all is NO_OUTPUT; anything else is a wrong answer.
        const reason = issues.length > 0 && issues.every((i) => NO_ANSWER_CODES.has(i.code)) ? 'NO_OUTPUT' : 'INVALID_AFTER_REPAIR';
        throw new CallEnd('INVALID_OUTPUT', reason, (id) => new AiOutputInvalidError(reason, issues, id));
    } catch (err) {
        if (err instanceof CallEnd) return end(err);
        // Not ours and not the SDK's (a ledger failure, a bug): record what is
        // known, then let the original error through.
        logger.error('ai: call failed unexpectedly', { component: 'ai', callId, errorName: err instanceof Error ? err.name : 'unknown' });
        await settle('PROVIDER_ERROR', 'INTERNAL_ERROR').catch(() => undefined);
        throw err;
    } finally {
        clearTimeout(timer);
    }
}
