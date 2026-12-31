/**
 * A web-tools turn asks its provider whether it runs server tools at all (Phase 10.4, D76). The hosted provider does
 * (`server-tool-loop.test.ts`); one that does not is refused before anything is reserved or sent, and the refusal is
 * recorded once. The registry is replaced here by a provider that is the hosted one in every way but its server tools.
 */
import { anthropicProvider } from '@/lib/ai/providers/anthropic';
import type { ModelProvider } from '@/lib/ai/providers/types';
import { definePrompt } from '@/lib/ai/prompt';
import { runServerToolLoop } from '@/lib/ai/server-tool-loop';
import { AiProviderError } from '@/lib/ai/errors';
import { fakeAnthropic, setFakeApiKey } from '../../helpers/fake-anthropic';
import { gatherEvents } from '../../helpers/fake-web';
import { memoryLedger } from '../../helpers/memory-ai-ledger';

let connects = 0;
jest.mock('@/lib/ai/providers/registry', () => ({
    providerForRun: async (): Promise<ModelProvider> => ({
        ...anthropicProvider,
        serverTools: [],
        connect: (options) => {
            connects += 1;
            return anthropicProvider.connect(options);
        },
    }),
}));

const TEMPLATE = definePrompt({ id: 'test.gather', version: 't.1', purpose: 'test.gather', tier: 'balanced', system: 'Find sources.', task: 'Research the question.', maxOutputTokens: 2_000 });
const PAGE = { url: 'https://falconry.example.org/manning', title: 'Manning', text: 'Medieval falconers began training by manning the bird.' };

let restore: () => void;
beforeEach(() => {
    restore = setFakeApiKey();
    connects = 0;
});
afterEach(() => restore());

it('a provider with no server tools is refused before a connection, a reservation or a request', async () => {
    const api = fakeAnthropic([{ kind: 'events', events: gatherEvents({ query: 'falconry training', pages: [PAGE] }) }]);
    const ledger = memoryLedger();
    const err = await runServerToolLoop(
        {
            template: TEMPLATE,
            data: [{ label: 'brief.question', text: 'How did falconers train hawks?' }],
            tools: { search: { maxUses: 3 }, fetch: { maxUses: 4, maxContentTokens: 8_000 } },
            maxRequests: 3,
            budgetMicroUsd: 1_000_000,
            inspectToolUse: () => null,
        },
        { ledger, fetch: api.fetch, env: {} },
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect(api.requests).toHaveLength(0);
    expect(connects).toBe(0);
    expect(ledger.reserveRequests).toHaveLength(0);
    expect(ledger.records).toHaveLength(1);
    expect(ledger.records[0]).toMatchObject({ outcome: 'PROVIDER_ERROR', errorCode: 'REQUEST_REFUSED', attempts: 0, costMicroUsd: 0 });
});
