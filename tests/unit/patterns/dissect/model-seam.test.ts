/**
 * THE DISSECTION'S MODEL SEAM (Phase 8.1; rule 3): one structured call a piece, with the domain's own template and
 * output schema, the request's blocks and book, and every 2.1 failure named as a piece's failure, the model declining
 * (MODEL_REFUSED) included. The deployment's dissector calls the workspace-bound wrapper with the context it was made in.
 */
jest.mock('@/app-layer/usecases/model-calls', () => ({ callStructured: jest.fn() }));

import { callStructured } from '@/app-layer/usecases/model-calls';
import { AiCallAbortedError, AiGuardBlockedError, AiOutputInvalidError, AiPromptError, AiProviderError, AiSpendCeilingError, AiTimeoutError, AiUnavailableError } from '@/lib/ai/errors';
import { MODEL_REFUSED } from '@/lib/model-refusal';
import { defaultDissector, dissectorOver, type DissectCaller } from '@/lib/patterns/dissect/model-seam';
import { PATTERN_DISSECT_PROMPTS } from '@/lib/patterns/dissect/prompt';
import { dissectOutputSchemaFor } from '@/lib/patterns/dissect/schema';
import type { WorkspaceRequestContext } from '@/app-layer/types';

const DATA = [{ label: 'unit.text', text: 'Odysseus came to the hall.' }];
const ok = { callId: 'c1', value: { entities: [] }, outcome: 'OK' as const, attempts: 1, reviewRequired: false, guardRuleIds: [], costMicroUsd: 42, tokensUsed: 900 };

describe('dissectorOver', () => {
    it('calls with the domain’s template and schema, the blocks, the book and the signal', async () => {
        const seen: Parameters<DissectCaller>[0][] = [];
        const d = dissectorOver('NARRATIVE', async (input) => {
            seen.push(input);
            return ok;
        });
        const ac = new AbortController();
        const r = await d.extract({ data: DATA, bookId: 'b1' }, ac.signal);
        expect(r).toEqual({ ok: true, output: ok.value, tokensUsed: 900, costMicroUsd: 42, callIds: ['c1'] });
        expect(seen[0].template).toBe(PATTERN_DISSECT_PROMPTS.NARRATIVE);
        expect(JSON.stringify(seen[0].schema.toJSONSchema())).toBe(JSON.stringify(dissectOutputSchemaFor('NARRATIVE').toJSONSchema()));
        expect([seen[0].data, seen[0].bookId, seen[0].signal]).toEqual([DATA, 'b1', ac.signal]);
    });

    it.each([
        ['the kill switch', new AiUnavailableError('AI_DISABLED'), 'KILL_SWITCH', 'AI_DISABLED'],
        ['no key', new AiUnavailableError('CREDENTIAL_NOT_CONFIGURED'), 'AI_UNAVAILABLE', 'CREDENTIAL_NOT_CONFIGURED'],
        ['the ceiling', new AiSpendCeilingError({ spentMicroUsd: 1, reservedMicroUsd: 0, worstCaseMicroUsd: 2, ceilingMicroUsd: 2, period: '2026-12' }, null), 'WORKSPACE_CEILING', 'SPEND_CEILING'],
        ['the guard', new AiGuardBlockedError('input', ['inj.x'], 'c2'), 'GUARD_REFUSED', expect.any(String)],
        ['a timeout', new AiTimeoutError('c3'), 'TIMEOUT', 'DEADLINE'],
        ['an abort', new AiCallAbortedError(null), 'ABORTED', 'CALLER_ABORT'],
        ['the model declining', new AiProviderError('MODEL_REFUSED', 'c4'), 'PROVIDER_FAILURE', MODEL_REFUSED],
        ['a provider failure', new AiProviderError('PROVIDER_HTTP_ERROR', 'c5'), 'PROVIDER_FAILURE', 'PROVIDER_HTTP_ERROR'],
        ['an answer never valid', new AiOutputInvalidError('INVALID_AFTER_REPAIR', [], 'c6'), 'INVALID_OUTPUT', 'INVALID_AFTER_REPAIR'],
        ['a passage that repeats the prompt', new AiPromptError('the system prompt contains author text'), 'PROMPT_INVALID', 'REPEATS_PROMPT'],
    ] as const)('%s is named, not thrown', async (_name, err, failure, errorCode) => {
        const d = dissectorOver('NARRATIVE', async () => {
            throw err;
        });
        expect(await d.extract({ data: DATA, bookId: null })).toMatchObject({ ok: false, failure, errorCode });
    });

    it('an error that is not the model layer’s is thrown', async () => {
        const d = dissectorOver('NARRATIVE', async () => {
            throw new TypeError('bug');
        });
        await expect(d.extract({ data: DATA, bookId: null })).rejects.toThrow('bug');
    });
});

describe('defaultDissector', () => {
    it('calls the workspace-bound wrapper with its context and the call seam', async () => {
        const call = jest.mocked(callStructured);
        call.mockResolvedValueOnce(ok);
        const ctx = { workspaceId: 'ws', requestId: 'r', userId: 'u' } as unknown as WorkspaceRequestContext;
        const fetch = jest.fn();
        await defaultDissector(ctx, 'NARRATIVE', { fetch, timeoutMs: 5 }).extract({ data: DATA, bookId: 'b1' });
        expect(call).toHaveBeenCalledTimes(1);
        const [givenCtx, input, deps] = call.mock.calls[0];
        expect(givenCtx).toBe(ctx);
        expect(input.template).toBe(PATTERN_DISSECT_PROMPTS.NARRATIVE);
        expect(deps).toEqual({ fetch, timeoutMs: 5 });
    });
});
