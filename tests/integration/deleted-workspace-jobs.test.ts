/**
 * A LONG OR NIGHTLY JOB NAMING A DELETED WORKSPACE DOES NOTHING (the audit's final review, jobs-1), against a real
 * PostgreSQL. Nothing reaches a network: every model step is scripted and counted.
 *
 * A workspace's deletion removes its queued jobs (`removeWorkspaceJobs`), but not a job on a queue it could not reach,
 * nor one on a queue the release that ran the deletion did not know: a rollback past the release that added the long
 * and nightly queues leaves their jobs there, and rolling forward again hands them to the long and nightly Workers
 * (docs/deployment.md, "Releasing"). Each test here deletes the workspace with a job remover that removes nothing, as
 * that release's did for these queues, then reaches the job, through the registry the Workers call and directly:
 *
 *   the job answers WORKSPACE_DELETED, and its row is exactly as it was queued (not claimed, not ended);
 *   no model step is built or called, no passage is embedded, and no audit row is written;
 *   restored, the workspace's same job runs again as it would have (the skip was the deletion's, nothing else's).
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { dispatchIngestion, uploadSource } from '@/app-layer/usecases/source-library';
import { executeSourceIngest } from '@/app-layer/usecases/source-ingest';
import { createResearchBrief, dispatchResearchRun } from '@/app-layer/usecases/research-briefs';
import { executeResearchRun } from '@/app-layer/usecases/research-run';
import { executeStressTest, startStressTest } from '@/app-layer/usecases/stress-tests';
import { executeContinuityDispatch } from '@/app-layer/usecases/continuity-dispatch';
import { executeContinuityCheck } from '@/app-layer/usecases/continuity-check';
import { executeDraftReadDispatch } from '@/app-layer/usecases/draft-read-dispatch';
import { executeDraftRead } from '@/app-layer/usecases/draft-read';
import { requestWorkspaceDeletion, restoreWorkspace } from '@/app-layer/usecases/workspace-deletion';
import { executorRegistry } from '@/app-layer/jobs/executor-registry';
import { LONG_JOBS, NIGHTLY_JOBS, type JobName } from '@/app-layer/jobs/types';
import { WORKSPACE_DELETED } from '@/app-layer/jobs/workspace-isolation';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import type { EmbedOptions } from '@/lib/ai/embeddings/types';
import { stubMessagesFetch } from '@/lib/ai/model-stub';
import { defaultResearcher } from '@/lib/research/model-seam';
import type { FactExtractor } from '@/lib/sources/extractor';
import { CONTINUITY_PASS_SETTLE_MS } from '@/lib/continuity/vocabulary';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { ageExtractor, extractPending } from '../helpers/facts';
import { nextTestNight } from '../helpers/continuity';
import { MOUNTED } from '../helpers/interrogation';
import { MOUNTED_GATE } from '../helpers/research';
import { CLEAN_SCAN } from '../helpers/sources';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

let undoKey: () => void;
beforeAll(() => {
    // A key, so a job that went on would reach its model step (the deployment can call): only the deletion stops it.
    undoKey = setFakeApiKey();
});
afterAll(async () => {
    undoKey();
    await prisma.$disconnect();
});

/** A model step that answers `output` and counts every call (and every time one is built). */
function counted(output: unknown): { make: () => FactExtractor; built: () => number; calls: () => number } {
    let built = 0;
    let calls = 0;
    return {
        make: () => {
            built++;
            return {
                async extract() {
                    calls++;
                    return { ok: true, output, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
                },
            };
        },
        built: () => built,
        calls: () => calls,
    };
}

/** The stub embedder, counting the passages it is handed. */
class CountingEmbedder extends StubEmbeddingProvider {
    embedded = 0;
    override async embed(texts: readonly string[], opts: EmbedOptions) {
        this.embedded += texts.length;
        return super.embed(texts, opts);
    }
}

/** Delete the workspace as its OWNER asks, with a job remover that reaches none of its jobs (as a rolled-back release's). */
async function deleteLeavingJobs(ctx: WorkspaceRequestContext): Promise<void> {
    const { name } = await prisma.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { name: true } });
    let asked = 0;
    await requestWorkspaceDeletion(ctx, { confirmName: name }, { removeJobs: async () => ((asked++, { removed: 0, active: 0, cut: false })) });
    expect(asked).toBe(1);
    expect((await prisma.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { deletedAt: true } })).deletedAt).not.toBeNull();
}

async function restore(ctx: WorkspaceRequestContext): Promise<void> {
    await restoreWorkspace({ requestId: randomUUID(), userId: ctx.userId }, ctx.workspaceId);
}

async function auditRows(workspaceId: string): Promise<number> {
    return prisma.auditLog.count({ where: { workspaceId } });
}

async function aiCalls(workspaceId: string): Promise<number> {
    return runWithoutRls({ reason: 'test' }, (db) => db.aiCallLog.count({ where: { workspaceId } }));
}

/**
 * Reach the job after the deletion: through the registry (as the long or nightly Worker does) and then directly with
 * counted model steps. Each answers WORKSPACE_DELETED, leaves `row()` exactly as it was, and writes no audit row.
 */
async function reachedWhileDeleted<T>(ctx: WorkspaceRequestContext, job: JobName, payload: Record<string, string>, row: () => Promise<T>, direct: () => Promise<{ ran: boolean; outcome: unknown; skipped?: string }>): Promise<void> {
    const before = await row();
    const audits = await auditRows(ctx.workspaceId);
    const viaWorker = await executorRegistry.execute(job, payload as never);
    expect(viaWorker).toMatchObject({ success: true, itemsActioned: 0, itemsSkipped: 1, details: { outcome: null, skipped: WORKSPACE_DELETED } });
    expect(await direct()).toEqual({ ran: false, outcome: null, skipped: WORKSPACE_DELETED });
    expect(await row()).toEqual(before);
    expect(await auditRows(ctx.workspaceId)).toBe(audits);
    expect(await aiCalls(ctx.workspaceId)).toBe(0);
}

it('covers every long and every nightly job', () => {
    // The five below are exactly the jobs routed to the long and nightly queues: a sixth joins this file.
    expect([...LONG_JOBS, ...NIGHTLY_JOBS].sort()).toEqual(['continuity-check', 'draft-read', 'research-run', 'source-ingest', 'stress-test']);
});

describe('a long job, reached after its workspace was deleted', () => {
    it('source-ingest: the source is neither claimed nor ended, nothing is embedded or sent', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The weir' })).id;
        const text = `Chapter 1\n\nWren wants to find the lighthouse keeper (${randomUUID()}) before the tide turns.`;
        const source = await uploadSource(ctx, { kind: 'book', bookId }, { bytes: new TextEncoder().encode(text), filename: 'notes.txt' }, { scan: CLEAN_SCAN });
        await dispatchIngestion(ctx, source.id, { confirmWorstCaseMicroUsd: source.worstCaseMicroUsd }, { enqueue: async () => undefined });
        await deleteLeavingJobs(ctx);

        const extractor = counted({ facts: [] });
        const embedder = new CountingEmbedder();
        const deps = { extractor: extractor.make, embedder: () => embedder, gate: MOUNTED, charge: () => undefined };
        const row = () => prisma.source.findUniqueOrThrow({ where: { id: source.id }, select: { status: true, outcome: true, startedAt: true, heartbeatAt: true, finishedAt: true, chunksDone: true, spentMicroUsd: true, metrics: true } });
        expect((await row()).status).toBe('QUEUED');
        await reachedWhileDeleted(ctx, 'source-ingest', { workspaceId: ctx.workspaceId, sourceId: source.id }, row, () => executeSourceIngest({ workspaceId: ctx.workspaceId, sourceId: source.id }, deps));
        expect({ built: extractor.built(), calls: extractor.calls(), embedded: embedder.embedded }).toEqual({ built: 0, calls: 0, embedded: 0 });

        // Restored, the same job reads the source.
        await restore(ctx);
        expect((await executeSourceIngest({ workspaceId: ctx.workspaceId, sourceId: source.id }, deps)).outcome).toBe('OK');
        expect(extractor.calls()).toBeGreaterThan(0);
        expect(embedder.embedded).toBeGreaterThan(0);
    });

    it('research-run: the run is neither claimed nor ended, nothing is gathered or sent', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The harbour' })).id;
        const brief = await createResearchBrief(ctx, bookId, { question: 'How were tide tables printed in a harbour town?', purpose: 'Background for a harbour master.', depth: 'QUICK' });
        const { runId } = await dispatchResearchRun(ctx, bookId, brief.id, { gate: MOUNTED_GATE, enqueue: async () => undefined });
        await deleteLeavingJobs(ctx);

        let built = 0;
        let sent = 0;
        const fetchCounted = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => ((sent++, (stubMessagesFetch as typeof fetch)(input, init)))) as typeof fetch;
        const deps = { gate: MOUNTED_GATE, researcher: (c: WorkspaceRequestContext) => ((built++, defaultResearcher(c, { fetch: fetchCounted }))) };
        const row = () => prisma.researchRun.findUniqueOrThrow({ where: { id: runId }, select: { status: true, outcome: true, startedAt: true, finishedAt: true, spentMicroUsd: true, progress: true, metrics: true } });
        expect((await row()).status).toBe('QUEUED');
        await reachedWhileDeleted(ctx, 'research-run', { workspaceId: ctx.workspaceId, runId }, row, () => executeResearchRun({ workspaceId: ctx.workspaceId, runId }, deps));
        expect({ built, sent }).toEqual({ built: 0, sent: 0 });

        await restore(ctx);
        await executeResearchRun({ workspaceId: ctx.workspaceId, runId }, deps);
        expect(built).toBe(1);
        expect(sent).toBeGreaterThan(0);
        expect((await row()).status).not.toBe('QUEUED');
    });

    it('stress-test: the test is neither claimed nor ended, nothing is read or sent', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The lock' })).id;
        await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren', summary: 'The lock-keeper’s daughter.' });
        const queued: string[] = [];
        await startStressTest(ctx, bookId, { confirmWorstCaseMicroUsd: 10_000_000 }, { gate: MOUNTED, enqueue: async (p) => void queued.push(p.stressTestId) });
        const stressTestId = queued[0];
        await deleteLeavingJobs(ctx);

        const tester = counted({ weakPoints: [] });
        const deps = { tester: tester.make, gate: MOUNTED, charge: () => undefined };
        const row = () => prisma.stressTest.findUniqueOrThrow({ where: { id: stressTestId }, select: { status: true, outcome: true, startedAt: true, heartbeatAt: true, finishedAt: true, costMicroUsd: true, metrics: true } });
        expect((await row()).status).toBe('QUEUED');
        await reachedWhileDeleted(ctx, 'stress-test', { workspaceId: ctx.workspaceId, stressTestId }, row, () => executeStressTest({ workspaceId: ctx.workspaceId, stressTestId }, deps));
        expect({ built: tester.built(), calls: tester.calls() }).toEqual({ built: 0, calls: 0 });

        await restore(ctx);
        await executeStressTest({ workspaceId: ctx.workspaceId, stressTestId }, deps);
        expect(tester.calls()).toBe(1);
    });
});

describe('a nightly job, reached after its workspace was deleted', () => {
    it('continuity-check: the run is neither claimed nor ended, no fact is read or sent', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The tide' })).id;
        for (const name of ['Ada', 'Bram']) {
            await createElement(ctx, bookId, { kind: 'CHARACTER', name, summary: `${name} is 30 years old.` });
            await extractPending(ctx, bookId, ageExtractor(name));
        }
        const queued: string[] = [];
        await executeContinuityDispatch({ enqueue: async (_n, payload) => void queued.push((payload as { runId: string }).runId), workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
        expect(queued).toHaveLength(1);
        const runId = queued[0];
        await deleteLeavingJobs(ctx);

        const checker = counted({ contradictions: [] });
        const deps = { checker: checker.make, gate: MOUNTED, charge: () => undefined, now: () => new Date(Date.now() + CONTINUITY_PASS_SETTLE_MS) };
        const row = () => prisma.continuityRun.findUniqueOrThrow({ where: { id: runId }, select: { status: true, outcome: true, startedAt: true, finishedAt: true, callsMade: true, factsRead: true, metrics: true } });
        expect((await row()).status).toBe('QUEUED');
        await reachedWhileDeleted(ctx, 'continuity-check', { workspaceId: ctx.workspaceId, runId }, row, () => executeContinuityCheck({ workspaceId: ctx.workspaceId, runId }, deps));
        expect({ built: checker.built(), calls: checker.calls() }).toEqual({ built: 0, calls: 0 });

        await restore(ctx);
        expect((await executeContinuityCheck({ workspaceId: ctx.workspaceId, runId }, deps)).outcome).toBe('OK');
        expect(checker.calls()).toBeGreaterThan(0);
    });

    it('draft-read: the run is neither claimed nor ended, no scene is read or sent', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The lamp' })).id;
        await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara' });
        const chapterId = (await createChapter(ctx, bookId, { title: 'One' })).id;
        const sceneId = (await createScene(ctx, bookId, { chapterId, title: 'The lamp room' })).id;
        await saveSceneText(ctx, bookId, sceneId, { html: '<p>Mara looked up at the lamp, Mara’s blue eyes wet.</p>', baseRevision: 0, checkpoint: true });
        const queued: string[] = [];
        await executeDraftReadDispatch({ enqueue: async (_n, payload) => void queued.push((payload as { runId: string }).runId), workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
        expect(queued).toHaveLength(1);
        const runId = queued[0];
        await deleteLeavingJobs(ctx);

        const reader = counted({ facts: [], threads: [] });
        const deps = { reader: reader.make, gate: MOUNTED, charge: () => undefined, nightlyCapMicroUsd: 1_000_000_000 };
        const row = () => prisma.draftReadRun.findUniqueOrThrow({ where: { id: runId }, select: { status: true, outcome: true, startedAt: true, finishedAt: true, callsMade: true, scenesRead: true, metrics: true } });
        expect((await row()).status).toBe('QUEUED');
        await reachedWhileDeleted(ctx, 'draft-read', { workspaceId: ctx.workspaceId, runId }, row, () => executeDraftRead({ workspaceId: ctx.workspaceId, runId }, deps));
        expect({ built: reader.built(), calls: reader.calls() }).toEqual({ built: 0, calls: 0 });

        await restore(ctx);
        expect((await executeDraftRead({ workspaceId: ctx.workspaceId, runId }, deps)).outcome).toBe('OK');
        expect(reader.calls()).toBe(1);
    });
});
