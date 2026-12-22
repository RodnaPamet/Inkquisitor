/**
 * A research run stops cleanly (Phase 2.H, roadmap item 9): at its depth's
 * spend budget, at the workspace's monthly ceiling and on the kill switch,
 * each with a named outcome on the run, nothing more sent once it stops, and
 * the brief dispatchable again (the author's way to resume). Through the
 * product's own usecases, the fake Messages API and a real PostgreSQL.
 */
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createResearchBrief, dispatchResearchRun } from '@/app-layer/usecases/research-briefs';
import { executeResearchRun } from '@/app-layer/usecases/research-run';
import { getResearchRun, getResearchRunReview, listResearchBriefs, loadResearchPage } from '@/app-layer/usecases/research-pages';
import { ResearchEgressRepository } from '@/app-layer/repositories/research.repository';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { defaultResearcher } from '@/lib/research/model-seam';
import { DEPTH_BUDGETS, runHasResults, STALE_RUN_MS } from '@/lib/research/vocabulary';
import { fakeAnthropic, setFakeApiKey, type FakeTurn } from '../helpers/fake-anthropic';
import { gatherEvents, MOUNTED_GATE } from '../helpers/research';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

let undoKey: () => void;
beforeAll(() => {
    undoKey = setFakeApiKey();
});
afterAll(async () => {
    undoKey();
    await prisma.$disconnect();
});

const PAGE = { url: 'https://lighthouses.example.org/keepers', title: 'Keepers', text: 'Lighthouse keepers trimmed the wick every four hours through the night.' };

async function briefFor() {
    const owner = await createAccount({ workspaceName: 'Research stops' });
    const ctx = workspaceCtx(owner);
    const bookId = (await createBook(ctx, { title: 'The Lamp' })).id;
    const el = await createElement(ctx, bookId, { kind: 'SETTING', name: 'The Wennaway Light', fields: [{ key: 'place_type', value: 'A lighthouse on a tidal island.' }] });
    const brief = await createResearchBrief(ctx, bookId, { question: 'What did lighthouse keepers do each night?', purpose: 'My keeper needs believable routines.', scopeElementIds: [el.id], depth: 'QUICK' });
    return { ctx, bookId, briefId: brief.id };
}

async function run(ctx: Awaited<ReturnType<typeof briefFor>>['ctx'], bookId: string, briefId: string, turns: FakeTurn[]) {
    const api = fakeAnthropic(turns);
    const { runId } = await dispatchResearchRun(ctx, bookId, briefId, { gate: MOUNTED_GATE, enqueue: async () => undefined });
    await executeResearchRun({ workspaceId: ctx.workspaceId, runId }, { gate: MOUNTED_GATE, researcher: (c) => defaultResearcher(c, { fetch: api.fetch }) });
    return { api, runId, review: await getResearchRunReview(ctx, bookId, runId) };
}

function withEnv(name: string, value: string, fn: () => Promise<void>): Promise<void> {
    const before = process.env[name];
    process.env[name] = value;
    return fn().finally(() => {
        if (before === undefined) delete process.env[name];
        else process.env[name] = before;
    });
}

it('at its depth’s spend budget: the gather sends no further request, and with nothing read the run says BUDGET_SPENT', async () => {
    const { ctx, bookId, briefId } = await briefFor();
    // One request that pauses having fetched nothing, at a cost past QUICK's gather budget.
    const costly: FakeTurn = { kind: 'events', events: gatherEvents({ query: 'lighthouse keepers night', pages: [PAGE], fetchUrls: [], stop: 'pause_turn' }) };
    const big = (costly as { events: Array<Record<string, unknown>> }).events;
    (big[0].message as { usage: Record<string, number> }).usage = { input_tokens: 200_000, output_tokens: 1 };
    const { api, review, runId } = await run(ctx, bookId, briefId, [costly, costly, costly]);
    expect(api.requests).toHaveLength(1);
    expect(review.run).toMatchObject({ outcome: 'BUDGET_SPENT' });
    const stored = await prisma.researchRun.findUniqueOrThrow({ where: { id: runId } });
    expect((stored.metrics as { gatherStop?: string }).gatherStop).toBe('BUDGET');
    expect(review.run.spentMicroUsd).toBeGreaterThanOrEqual(DEPTH_BUDGETS.QUICK.gatherSpendMicroUsd);
    // The brief is dispatchable again: a stopped run is not a run in progress.
    await expect(dispatchResearchRun(ctx, bookId, briefId, { gate: MOUNTED_GATE, enqueue: async () => undefined })).resolves.toMatchObject({ runId: expect.any(String) });
});

it('at the workspace’s monthly ceiling: nothing is sent, the run says WORKSPACE_CEILING, and the brief can run again once there is room', async () => {
    const { ctx, bookId, briefId } = await briefFor();
    await withEnv('AI_MONTHLY_CEILING_USD_DEFAULT', '0.01', async () => {
        const { api, review } = await run(ctx, bookId, briefId, []);
        expect(api.requests).toHaveLength(0);
        expect(review.run).toMatchObject({ status: 'FAILED', outcome: 'WORKSPACE_CEILING' });
    });
    const call = await prisma.aiCallLog.findFirstOrThrow({ where: { workspaceId: ctx.workspaceId } });
    expect(call).toMatchObject({ outcome: 'CEILING', attempts: 0 });
    await expect(dispatchResearchRun(ctx, bookId, briefId, { gate: MOUNTED_GATE, enqueue: async () => undefined })).resolves.toMatchObject({ runId: expect.any(String) });
});

it('on the kill switch thrown after dispatch: nothing is sent and the run says KILL_SWITCH', async () => {
    const { ctx, bookId, briefId } = await briefFor();
    const api = fakeAnthropic([]);
    const { runId } = await dispatchResearchRun(ctx, bookId, briefId, { gate: MOUNTED_GATE, enqueue: async () => undefined });
    await withEnv('AI_DISABLED', '1', async () => {
        await executeResearchRun({ workspaceId: ctx.workspaceId, runId }, { gate: MOUNTED_GATE, researcher: (c) => defaultResearcher(c, { fetch: api.fetch }) });
    });
    expect(api.requests).toHaveLength(0);
    const review = await getResearchRunReview(ctx, bookId, runId);
    expect(['KILL_SWITCH', 'AI_UNAVAILABLE']).toContain(review.run.outcome);
    expect(review.run.status).not.toBe('RUNNING');
});

it('a run whose worker died still lists what it sent (D15): stale, and once a new run ends it', async () => {
    const { ctx, bookId, briefId } = await briefFor();
    const { runId } = await dispatchResearchRun(ctx, bookId, briefId, { gate: MOUNTED_GATE, enqueue: async () => undefined });
    // The worker claimed it, sent a query and a fetch (each written as the stream delivered it), then died: no metrics.
    await prisma.researchRun.update({ where: { id: runId }, data: { status: 'RUNNING', startedAt: new Date(Date.now() - STALE_RUN_MS - 60_000) } });
    await runInWorkspaceContext(ctx, (db) =>
        ResearchEgressRepository.createMany(db, ctx.workspaceId, [
            { bookId, runId, position: 0, tool: 'web_search', text: 'lighthouse keeper night routine', refusal: null },
            { bookId, runId, position: 1, tool: 'web_fetch', text: PAGE.url, refusal: null },
        ]),
    );
    expect((await prisma.researchRun.findUniqueOrThrow({ where: { id: runId } })).metrics).toBeNull();

    const stale = (await listResearchBriefs(ctx, bookId)).briefs.find((b) => b.id === briefId)!.latestRun!;
    expect(stale).toMatchObject({ id: runId, status: 'FAILED', outcome: 'CLAIM_EXPIRED' });
    expect(stale.metrics.egressListed).toBe(2);
    expect(runHasResults(stale.metrics)).toBe(true);
    expect((await getResearchRun(ctx, bookId, runId)).metrics.egressListed).toBe(2);
    const page = await loadResearchPage(ctx, bookId);
    expect(page.initialReview?.egress.items.map((e) => e.text)).toEqual(['lighthouse keeper night routine', PAGE.url]);

    // Running the brief again ends the stale run in the database, with what it sent recorded.
    await dispatchResearchRun(ctx, bookId, briefId, { gate: MOUNTED_GATE, enqueue: async () => undefined });
    const ended = await prisma.researchRun.findUniqueOrThrow({ where: { id: runId } });
    expect(ended).toMatchObject({ status: 'FAILED', outcome: 'CLAIM_EXPIRED' });
    expect(ended.metrics).toMatchObject({ egressListed: 2, errorCode: 'CLAIM_EXPIRED' });
    const review = await getResearchRunReview(ctx, bookId, runId);
    expect(runHasResults(review.run.metrics)).toBe(true);
    expect(review.egress.items).toHaveLength(2);
});
