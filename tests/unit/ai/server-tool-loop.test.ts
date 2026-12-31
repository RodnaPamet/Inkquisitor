/**
 * runServerToolLoop (Phase 2.6): a server-tool turn through the real SDK, the
 * real messages-only middleware and the fake Messages API, against an
 * in-memory ledger. No network.
 */
import { definePrompt } from '@/lib/ai/prompt';
import { NON_TEXT_FETCH_TOKENS_BOUND, runServerToolLoop, serverTurnWorstCase, webToolDefinitions, type ServerToolLoopInput } from '@/lib/ai/server-tool-loop';
import { costMicroUsd, webSearchCostMicroUsd, worstCaseCostMicroUsd } from '@/lib/ai/pricing';
import { WEB_SEARCH_MICRO_USD_PER_REQUEST } from '@/lib/ai/pricing';
import { AiOutputInvalidError, AiSpendCeilingError, AiToolUseRefusedError, AiUnavailableError } from '@/lib/ai/errors';
import { fakeAnthropic, setFakeApiKey, type FakeTurn } from '../../helpers/fake-anthropic';
import { gatherEvents } from '../../helpers/fake-web';
import { memoryLedger } from '../../helpers/memory-ai-ledger';

const TEMPLATE = definePrompt({ id: 'test.gather', version: 't.1', purpose: 'test.gather', tier: 'balanced', system: 'Find sources.', task: 'Research the question.', maxOutputTokens: 2_000 });
const PAGE = { url: 'https://falconry.example.org/manning', title: 'Manning', text: 'Medieval falconers began training by manning the bird.' };
const TOOLS = { search: { maxUses: 3 }, fetch: { maxUses: 4, maxContentTokens: 8_000 } };

let restore: () => void;
beforeEach(() => {
    restore = setFakeApiKey();
});
afterEach(() => restore());

function run(turns: FakeTurn[], over: Partial<ServerToolLoopInput> = {}, ledger = memoryLedger(), env: Record<string, string | undefined> = {}) {
    const api = fakeAnthropic(turns);
    const promise = runServerToolLoop(
        { template: TEMPLATE, data: [{ label: 'brief.question', text: 'How did falconers train hawks?' }], tools: TOOLS, maxRequests: 3, budgetMicroUsd: 1_000_000, inspectToolUse: () => null, ...over },
        { ledger, fetch: api.fetch, env },
    );
    return { api, ledger, promise };
}

it('sends exactly the two web tools, direct callers, bounded uses; reads the searches and pages; one record with the search fee', async () => {
    const seen: string[] = [];
    const { api, ledger, promise } = run([{ kind: 'events', events: gatherEvents({ query: 'falconry training', pages: [PAGE] }) }], { inspectToolUse: (u) => (seen.push(u.tool), null) });
    const r = await promise;
    expect(api.requests[0].tools).toEqual(webToolDefinitions(TOOLS));
    expect(r).toMatchObject({ stop: 'END_TURN', requests: 1, webSearchRequests: 1, webFetchRequests: 1 });
    expect(r.searches).toEqual([{ query: 'falconry training', hits: [{ url: PAGE.url, title: PAGE.title, pageAge: null }], errorCode: null }]);
    expect(r.fetches).toEqual([{ url: PAGE.url, title: PAGE.title, text: PAGE.text, retrievedAt: '2026-11-20T10:00:00Z', errorCode: null }]);
    expect(seen).toEqual(['web_search', 'web_fetch']);
    expect(ledger.records).toHaveLength(1);
    expect(ledger.records[0]).toMatchObject({ outputMode: 'server_tools', outcome: 'OK', webSearchRequests: 1, webFetchRequests: 1 });
    expect(ledger.records[0].costMicroUsd).toBeGreaterThanOrEqual(WEB_SEARCH_MICRO_USD_PER_REQUEST);
});

it('the tripwire cuts the turn on a refused tool use: REFUSED_GUARD TOOL_USE_REFUSED, nothing returned, the search charged', async () => {
    const { ledger, promise } = run([{ kind: 'events', events: gatherEvents({ query: 'the secret of the book', pages: [PAGE] }) }], { inspectToolUse: (u) => (u.tool === 'web_search' ? 'QUOTES_BOOK_TEXT' : null) });
    const err = await promise.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiToolUseRefusedError);
    expect((err as AiToolUseRefusedError).details).toMatchObject({ tool: 'web_search', refusal: 'QUOTES_BOOK_TEXT' });
    expect(ledger.records[0]).toMatchObject({ outcome: 'REFUSED_GUARD', errorCode: 'TOOL_USE_REFUSED', webSearchRequests: 1 });
    expect(ledger.records[0].costMicroUsd).toBeGreaterThanOrEqual(WEB_SEARCH_MICRO_USD_PER_REQUEST);
});

it('a turn cut off mid-stream is charged its unseen output at the bound, marked estimated, within its reservation (issue #30, item 10)', async () => {
    const { api, ledger, promise } = run([{ kind: 'events', events: gatherEvents({ query: 'the secret of the book', pages: [PAGE] }) }], { inspectToolUse: (u) => (u.tool === 'web_search' ? 'QUOTES_BOOK_TEXT' : null) });
    await promise.catch(() => undefined);
    const record = ledger.records[0];
    expect(record.costEstimated).toBe(true);
    const maxTokens = (api.requests[0] as { max_tokens: number }).max_tokens;
    // 1,500 input tokens reported at message_start, the search fee, and the output up to max_tokens.
    expect(record.costMicroUsd).toBe(1_500 * 2 + maxTokens * 10 + WEB_SEARCH_MICRO_USD_PER_REQUEST);
    expect(record.costMicroUsd).toBeLessThanOrEqual(record.worstCaseMicroUsd);
});

it('continues a pause_turn with the model’s own turn passed back; stops at the request cap', async () => {
    const pause = (id: string): FakeTurn => ({ kind: 'events', events: gatherEvents({ query: `q ${id}`, pages: [PAGE], fetchUrls: [], stop: 'pause_turn', idBase: id }) });
    const { api, ledger, promise } = run([pause('a'), pause('b'), pause('c')], { maxRequests: 2 });
    const r = await promise;
    expect(r).toMatchObject({ stop: 'REQUEST_CAP', requests: 2 });
    expect(ledger.records).toHaveLength(2);
    const second = api.requests[1] as { messages: Array<{ role: string }> };
    expect(second.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
});

it('sends no further request once the turn has spent its budget', async () => {
    const pause: FakeTurn = { kind: 'events', events: gatherEvents({ query: 'q', pages: [PAGE], fetchUrls: [], stop: 'pause_turn' }) };
    const { ledger, promise } = run([pause, pause], { budgetMicroUsd: 1 });
    expect((await promise).stop).toBe('BUDGET');
    expect(ledger.records).toHaveLength(1);
});

it('reserves each request’s worst case — every sampling iteration, every remaining search and page, the search fees — before it is sent', async () => {
    const ledger = memoryLedger({ alreadySpent: 50_000_000 - 1_000 });
    const { api, promise } = run([{ kind: 'events', events: gatherEvents({ query: 'q', pages: [PAGE] }) }], {}, ledger);
    await expect(promise).rejects.toBeInstanceOf(AiSpendCeilingError);
    expect(api.requests).toHaveLength(0);
    expect(ledger.records[0]).toMatchObject({ outcome: 'CEILING', attempts: 0 });
    const worst = serverTurnWorstCase('claude-sonnet-5-5', { model: 'claude-sonnet-5-5', max_tokens: 2_000, messages: [] }, { searches: 3, fetches: 4, maxContentTokens: 8_000 });
    expect(worst).toBeGreaterThan(3 * WEB_SEARCH_MICRO_USD_PER_REQUEST);
});

it('records the provider each request went to (Phase 10.4, D76)', async () => {
    const { ledger, promise } = run([{ kind: 'events', events: gatherEvents({ query: 'falconry training', pages: [PAGE] }) }]);
    await promise;
    expect(ledger.records).toHaveLength(1);
    expect(ledger.records[0]).toMatchObject({ provider: 'anthropic', outputMode: 'server_tools' });
});

it('a `schema_enforcement_failed` turn is discarded: nothing read or returned, no continuation, its tokens charged (10.4)', async () => {
    const { api, ledger, promise } = run([
        { kind: 'events', events: gatherEvents({ query: 'falconry training', pages: [PAGE], stop: 'schema_enforcement_failed' }) },
        { kind: 'events', events: gatherEvents({ query: 'again', pages: [PAGE] }) },
    ]);
    const err = await promise.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiOutputInvalidError);
    expect((err as AiOutputInvalidError).reason).toBe('NO_OUTPUT');
    expect(api.requests).toHaveLength(1);
    expect(ledger.records).toHaveLength(1);
    expect(ledger.records[0]).toMatchObject({ outcome: 'INVALID_OUTPUT', errorCode: 'NO_OUTPUT', webSearchRequests: 1 });
    expect(ledger.records[0].costMicroUsd).toBeGreaterThanOrEqual(WEB_SEARCH_MICRO_USD_PER_REQUEST);
});

it('the kill switch refuses before anything is sent', async () => {
    const { api, promise } = run([], {}, memoryLedger(), { AI_DISABLED: '1' });
    await expect(promise).rejects.toBeInstanceOf(AiUnavailableError);
    expect(api.requests).toHaveLength(0);
});

describe('a fetched PDF (issue #41 item 1)', () => {
    it('stops the turn at the PDF’s result: no continuation re-reads it, the text pages before it are kept, the request is settled as a refused tool use', async () => {
        const pdfTurn: FakeTurn = { kind: 'events', events: gatherEvents({ query: 'falconry', pages: [PAGE], pdfUrls: ['https://reports.example.org/hawks.pdf'], stop: 'pause_turn' }) };
        const { api, ledger, promise } = run([pdfTurn, pdfTurn, pdfTurn]);
        const r = await promise;
        expect(r.stop).toBe('NON_TEXT_FETCH');
        expect(api.requests).toHaveLength(1);
        expect(r.fetches.map((f) => f.url)).toEqual([PAGE.url]);
        expect(ledger.records).toHaveLength(1);
        expect(ledger.records[0]).toMatchObject({ outcome: 'REFUSED_GUARD', errorCode: 'TOOL_USE_REFUSED' });
    });

    it('the PDF stop is a stream cut off mid-way like any other: its unseen output is charged at the bound, marked estimated (issue #30 item 10)', async () => {
        const pdfTurn: FakeTurn = { kind: 'events', events: gatherEvents({ query: 'falconry', pages: [PAGE], pdfUrls: ['https://reports.example.org/hawks.pdf'], stop: 'pause_turn' }) };
        const { api, ledger, promise } = run([pdfTurn]);
        await promise;
        const record = ledger.records[0];
        expect(record.costEstimated).toBe(true);
        const maxTokens = (api.requests[0] as { max_tokens: number }).max_tokens;
        // Input reported at message_start, the search and fetch seen, and the output up to max_tokens.
        expect(record.costMicroUsd).toBeGreaterThanOrEqual(maxTokens * 10 + WEB_SEARCH_MICRO_USD_PER_REQUEST);
        expect(record.costMicroUsd).toBeLessThanOrEqual(record.worstCaseMicroUsd);
    });

    it('the PDF stop is also charged the document input the reservation held for it, at the input rate, marked estimated (issue #43 item 4)', async () => {
        const pdfTurn: FakeTurn = { kind: 'events', events: gatherEvents({ query: 'falconry', pages: [PAGE], pdfUrls: ['https://reports.example.org/hawks.pdf'], stop: 'pause_turn' }) };
        const { api, ledger, promise } = run([pdfTurn]);
        const r = await promise;
        const record = ledger.records[0];
        const maxTokens = (api.requests[0] as { max_tokens: number }).max_tokens;
        // What the stream reported (input, the search fee) and the unseen output at its bound…
        const cutOff = costMicroUsd(record.model, { inputTokens: record.inputTokens, cacheReadTokens: record.cacheReadTokens, cacheWriteTokens: record.cacheWriteTokens, outputTokens: maxTokens }) + webSearchCostMicroUsd(record.webSearchRequests ?? 0);
        // …and the document input, a full context window.
        const pdfInput = costMicroUsd(record.model, { inputTokens: NON_TEXT_FETCH_TOKENS_BOUND, outputTokens: 0 });
        expect(pdfInput).toBeGreaterThan(0);
        expect(record.costMicroUsd).toBe(cutOff + pdfInput);
        expect(record.costEstimated).toBe(true);
        // Within what the request reserved, and counted against the turn.
        expect(record.costMicroUsd).toBeLessThanOrEqual(record.worstCaseMicroUsd);
        expect(r.costMicroUsd).toBe(record.costMicroUsd);
    });

    it('reserves one context window of input on top while a fetch remains, and none once fetches are spent', () => {
        const request = { model: 'claude-sonnet-5-5', max_tokens: 2_000, messages: [] };
        const withFetch = serverTurnWorstCase('claude-sonnet-5-5', request, { searches: 0, fetches: 1, maxContentTokens: 0 });
        const without = serverTurnWorstCase('claude-sonnet-5-5', request, { searches: 0, fetches: 0, maxContentTokens: 0 });
        expect(withFetch - without).toBe(worstCaseCostMicroUsd('claude-sonnet-5-5', { inputTokens: NON_TEXT_FETCH_TOKENS_BOUND, outputTokens: 0 }));
    });
});
