/**
 * Latency of the first question (Phase 2.H item 4), measured as COUNTED WORK
 * rather than a wall clock: a wall-clock bound measures the machine CI ran on,
 * and has flaked here before. What the 3-second p95 depends on is what a
 * request does before the author sees something, and that is countable:
 *
 *   • the first event (`started`) and the round's targets (`planned`) are on
 *     the wire before ANY model call is made — the page shows the interview
 *     and the fields it will ask about at once;
 *   • the first question (`draft`) follows exactly ONE generation call, however
 *     many personas the round has (each persona's call streams its drafts as
 *     it returns, never after the whole round): the first question waits for
 *     one balanced-tier call, not three;
 *   • and a bounded number of database transactions, held to the count the
 *     design needs so that a new read on the path to the first question fails
 *     here.
 *
 * Run against the stubbed model (D13), through the real 2.1 path: the client,
 * its middleware, `callStructured` and the ledger. Nothing reaches a network.
 */
import { prisma } from '@/lib/db';
import * as rls from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { startInterview } from '@/app-layer/usecases/interviews';
import { defaultQuestionGenerator } from '@/lib/interview/model-seam';
import { getPacks } from '@/lib/interview/packs';
import { packMounts, packRecordModeOf } from '@/lib/interview/pack-mount';
import { embedderFrom, type QuestionEmbedder } from '@/app-layer/usecases/question-embeddings';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import type { QuestionGenerator } from '@/lib/interview/generator';
import type { InterviewStreamEvent } from '@/lib/interview/stream-events';
import { createAccount, workspaceCtx } from '../helpers/workspaces';
import { ONLINE } from '../helpers/edition';

afterAll(() => prisma.$disconnect());

/**
 * The pack-mount verdicts, warmed as production warms them at boot (`src/instrumentation-node.ts` calls `packMounts`
 * over every pack before the server takes a request). Without it the FIRST start in this file replayed every pack's
 * evaluation record itself — about two seconds of counted-nothing CPU, on a cache each Jest file starts empty — inside
 * the first test's five-second budget, which is how this file timed out once in a full in-band run. The verdicts are
 * content-keyed and computed once a process, so warming them changes no count the tests read; it only stops a cold
 * start no production request pays from deciding a test about counted work.
 */
beforeAll(async () => {
    await packMounts(getPacks(), packRecordModeOf({ ...ONLINE, ...process.env }));
}, 60_000);

/**
 * Transactions a streamed start opens before its first question, as measured
 * on 2026-11-20: the start and claim (the session written, the round claimed),
 * then 2.1's reservation and its settlement around the one call. Raise it only
 * with a reason: each is a database round trip the author waits on.
 */
const TRANSACTIONS_BEFORE_FIRST_QUESTION_MAX = 3;

/**
 * Phase 4.1 (D27): with a query embedder the round's context is searched by
 * meaning as well as by its words. The query is embedded in the deployment
 * (D8, non-model work, counted below) OUTSIDE every transaction — after the
 * claim, never inside it — and the context is read in ONE transaction more.
 * So: one transaction more than without an embedder, one embedding before the
 * first call, and still exactly one model call before the first question.
 */
const TRANSACTIONS_BEFORE_FIRST_QUESTION_WITH_QUERY_MAX = TRANSACTIONS_BEFORE_FIRST_QUESTION_MAX + 1;

const before = { ...process.env };
afterEach(() => {
    for (const key of ['AI_MODEL_STUB', 'ANTHROPIC_API_KEY']) {
        if (before[key] === undefined) delete process.env[key];
        else process.env[key] = before[key];
    }
    jest.restoreAllMocks();
});

it('the first event and the targets precede every model call; the first question follows ONE call of several, and a bounded number of transactions', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const bookId = (await createBook(ctx, { title: 'The Long Thaw' })).id;
    const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;

    process.env.AI_MODEL_STUB = '1';
    delete process.env.ANTHROPIC_API_KEY;
    const real = defaultQuestionGenerator(ctx);
    let callsStarted = 0;
    let callsFinished = 0;
    const generator: QuestionGenerator = {
        unavailableReason: () => real.unavailableReason(),
        async generateCandidates(request, signal) {
            callsStarted++;
            try {
                return await real.generateCandidates(request, signal);
            } finally {
                callsFinished++;
            }
        },
    };
    const tx = jest.spyOn(rls, 'runInWorkspaceContext');
    const log: Array<{ type: InterviewStreamEvent['type']; callsStarted: number; callsFinished: number; transactions: number }> = [];
    const view = await startInterview(
        ctx,
        bookId,
        { scope: 'ELEMENT', elementId, depth: 2, detail: 3, personaKeys: ['gentle-mentor', 'socratic', 'ruthless-editor'] },
        {
            generator,
            embedder: null,
            stream: {
                emit: (e) => log.push({ type: e.type, callsStarted, callsFinished, transactions: tx.mock.calls.length }),
                ready: () => undefined,
            },
        },
    );

    expect(view.round?.questions.length ?? 0).toBeGreaterThan(0);
    // A persona with a share of the round's targets makes a call: more than one here.
    expect(callsStarted).toBeGreaterThanOrEqual(2);
    const first = (type: InterviewStreamEvent['type']) => log.find((e) => e.type === type)!;
    expect(first('started')).toMatchObject({ callsStarted: 0 });
    expect(first('planned')).toMatchObject({ callsStarted: 0 });
    const draft = first('draft');
    expect(draft).toMatchObject({ callsStarted: 1, callsFinished: 1 });
    expect(draft.transactions).toBeLessThanOrEqual(TRANSACTIONS_BEFORE_FIRST_QUESTION_MAX);
    // And the committed round arrives after the last call, as one transaction more.
    expect(first('committed')).toBeUndefined(); // `committed` is the transport's (stream-response.ts), not the usecase's
    expect(log.filter((e) => e.type === 'draft').length).toBeGreaterThanOrEqual(callsStarted);
});

it('with a query embedder: the embedding is counted non-model work after the claim, outside every transaction, then one transaction more; the first question still follows ONE call', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const bookId = (await createBook(ctx, { title: 'The Long Thaw' })).id;
    const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;

    process.env.AI_MODEL_STUB = '1';
    delete process.env.ANTHROPIC_API_KEY;
    const real = defaultQuestionGenerator(ctx);
    const original = rls.runInWorkspaceContext;
    const tx = jest.spyOn(rls, 'runInWorkspaceContext');
    let callsStarted = 0;
    let embeds = 0;
    let openTransactions = 0;
    const counting = embedderFrom(new StubEmbeddingProvider());
    const embedder: QuestionEmbedder = {
        revision: counting.revision,
        async embed(texts) {
            embeds++;
            // Never inside a transaction: a provider call would hold a connection while it waits.
            expect(openTransactions).toBe(0);
            return counting.embed(texts);
        },
    };
    tx.mockImplementation(async (...args: Parameters<typeof rls.runInWorkspaceContext>) => {
        openTransactions++;
        try {
            return await original(...args);
        } finally {
            openTransactions--;
        }
    });
    let embedsAtFirstCall = -1;
    const generator: QuestionGenerator = {
        unavailableReason: () => real.unavailableReason(),
        async generateCandidates(request, signal) {
            if (callsStarted++ === 0) embedsAtFirstCall = embeds;
            return real.generateCandidates(request, signal);
        },
    };
    const log: Array<{ type: InterviewStreamEvent['type']; callsStarted: number; embeds: number; transactions: number }> = [];
    await startInterview(
        ctx,
        bookId,
        { scope: 'ELEMENT', elementId, depth: 2, detail: 3, personaKeys: ['gentle-mentor', 'socratic'] },
        { generator, embedder, stream: { emit: (e) => log.push({ type: e.type, callsStarted, embeds, transactions: tx.mock.calls.length }), ready: () => undefined } },
    );
    const first = (type: InterviewStreamEvent['type']) => log.find((e) => e.type === type)!;
    // The targets are on the wire before the query is embedded, and before any call.
    expect(first('planned')).toMatchObject({ callsStarted: 0, embeds: 0 });
    // Exactly one embedding (the context query) precedes the first call.
    expect(embedsAtFirstCall).toBe(1);
    const draft = first('draft');
    expect(draft.callsStarted).toBe(1);
    expect(draft.transactions).toBeLessThanOrEqual(TRANSACTIONS_BEFORE_FIRST_QUESTION_WITH_QUERY_MAX);
    expect(draft.transactions).toBeGreaterThan(TRANSACTIONS_BEFORE_FIRST_QUESTION_MAX - 1);
});
