/**
 * The long model jobs stay off the short jobs' slots, and no workspace holds every long slot (audit A-67), against a
 * real PostgreSQL and Redis:
 *
 *   a workspace holds at most `LONG_JOBS_IN_FLIGHT_MAX` long jobs at once — sources being read (every library),
 *   research runs and stress tests counted together: a further dispatch of any of the three is 409
 *   LONG_JOBS_IN_FLIGHT, nothing written; a stale or finished one does not count, nor does another workspace's;
 *   a stress test left QUEUED past its stale bound (so no longer counted) is ended CLAIM_EXPIRED when its job is
 *   reached, never run, so tests queued while the long queue was busy cannot all run at once later;
 *   the count is the workspace's, not the requester's book scope: a co-author granted another book is held to it too;
 *   two dispatches at once cannot both take the last room (the workspace's long-job lock), shown deterministically;
 *   the main Worker never runs a long or nightly job: one an older release put on its queue is moved to its own queue
 *   under the id it was queued with, and the long Worker runs only the long jobs.
 *
 * Queues of their own, on Redis database 14, so nothing here meets a worker sharing the Redis.
 */
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { Worker } from 'bullmq';
import type Redis from 'ioredis';
import { testRedisUrl } from '../helpers/test-redis';

process.env.REDIS_URL = testRedisUrl();

// Imported after REDIS_URL is set: the queue's connection reads it.
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { dispatchIngestion, uploadSource } from '@/app-layer/usecases/source-library';
import { createResearchBrief, dispatchResearchRun } from '@/app-layer/usecases/research-briefs';
import { executeStressTest, startStressTest } from '@/app-layer/usecases/stress-tests';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { memberContext } from '@/app-layer/member-context';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { closeQueue, enqueue, getQueue } from '@/app-layer/jobs/queue';
import { createJobWorker, relocateToOwnQueue } from '@/app-layer/jobs/worker';
import { LONG_JOB_CONCURRENCY, LONG_JOB_QUEUE_NAME, LONG_JOBS, LONG_JOBS_IN_FLIGHT_MAX, NIGHTLY_JOB_QUEUE_NAME } from '@/app-layer/jobs/types';
import { executorRegistry } from '@/app-layer/jobs/executor-registry';
import { LongJobRepository } from '@/app-layer/repositories/long-job.repository';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { createProcessLogger } from '@/lib/observability/process-logger';
import { closeRedisClient, createRedisClient } from '@/lib/redis';
import { AppError } from '@/lib/errors/types';
import { STALE_INGEST_MS } from '@/lib/sources/vocabulary';
import { STALE_RUN_MS } from '@/lib/research/vocabulary';
import { STALE_STRESS_TEST_MS } from '@/lib/stress-test/vocabulary';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { MOUNTED } from '../helpers/interrogation';
import { MOUNTED_GATE } from '../helpers/research';
import { CLEAN_SCAN } from '../helpers/sources';
import { createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

const deps = { scan: CLEAN_SCAN, gate: MOUNTED, enqueue: async () => undefined };
const researchDeps = { gate: MOUNTED_GATE, enqueue: async () => undefined };
const stressDeps = { gate: MOUNTED, enqueue: async () => undefined };

let undoKey: () => void;
beforeAll(() => {
    undoKey = setFakeApiKey();
});
afterAll(async () => {
    undoKey();
    await closeQueue();
    await prisma.$disconnect();
});

async function refusal(p: Promise<unknown>): Promise<{ status: number; reason: unknown; max?: unknown }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) {
            const d = err.details as { reason?: unknown; max?: unknown } | undefined;
            return { status: err.status, reason: d?.reason, max: d?.max };
        }
        throw err;
    }
    throw new Error('expected a refusal');
}

const FULL = { status: 409, reason: 'LONG_JOBS_IN_FLIGHT', max: LONG_JOBS_IN_FLIGHT_MAX };

let seq = 0;
async function upload(ctx: WorkspaceRequestContext, target: Parameters<typeof uploadSource>[1]) {
    seq++;
    const text = `Chapter ${seq}\n\nWren wants to find the lighthouse keeper number ${seq} (${randomUUID()}) before the tide turns.`;
    return uploadSource(ctx, target, { bytes: new TextEncoder().encode(text), filename: `notes-${seq}.txt` }, deps);
}

async function dispatch(ctx: WorkspaceRequestContext, source: { id: string; worstCaseMicroUsd: number }) {
    return dispatchIngestion(ctx, source.id, { confirmWorstCaseMicroUsd: source.worstCaseMicroUsd }, deps);
}

async function research(ctx: WorkspaceRequestContext, bookId: string) {
    seq++;
    const brief = await createResearchBrief(ctx, bookId, { question: `How were tide tables printed in harbour town ${seq}?`, purpose: 'Background for a harbour master.', depth: 'QUICK' });
    return { briefId: brief.id, run: () => dispatchResearchRun(ctx, bookId, brief.id, researchDeps) };
}

/** A book a stress test can read (one element), and the start. */
async function stressable(ctx: WorkspaceRequestContext, title: string) {
    const bookId = (await createBook(ctx, { title })).id;
    await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren', summary: 'The lock-keeper’s daughter.' });
    return { bookId, start: () => startStressTest(ctx, bookId, { confirmWorstCaseMicroUsd: 10_000_000 }, stressDeps) };
}

/** The workspace's long jobs in flight, every kind, read as the superuser. */
async function inFlight(workspaceId: string): Promise<number> {
    const [s, r, t] = await Promise.all([
        prisma.source.count({ where: { workspaceId, status: { in: ['QUEUED', 'RUNNING'] } } }),
        prisma.researchRun.count({ where: { workspaceId, status: { in: ['QUEUED', 'RUNNING'] } } }),
        prisma.stressTest.count({ where: { workspaceId, status: { in: ['QUEUED', 'RUNNING'] } } }),
    ]);
    return s + r + t;
}

/** A collaborator of `kind` on `bookIds`, through the product's own invitation and redemption, and its context. */
async function collaborator(ctx: WorkspaceRequestContext, bookIds: string[]): Promise<WorkspaceRequestContext> {
    const email = uniqueEmail('long-jobs-co');
    const account = await createAccount({ email });
    const { link } = await createInvite(ctx, { email, kind: 'CO_AUTHOR', bookIds }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
    const membership = await prisma.workspaceMembership.findFirstOrThrow({
        where: { workspaceId: ctx.workspaceId, userId: account.userId },
        select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
    });
    return memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, membership);
}

describe('a workspace holds at most LONG_JOBS_IN_FLIGHT_MAX long jobs at once', () => {
    it('is fewer than the long slots, so no workspace fills them', () => {
        // The owner's value (decision 6 of the audit's round 2, 2026-12-22).
        expect(LONG_JOBS_IN_FLIGHT_MAX).toBe(2);
        expect(LONG_JOB_CONCURRENCY).toBeGreaterThan(LONG_JOBS_IN_FLIGHT_MAX);
    });

    it('a further source is refused by name and queues nothing; a finished or stale one frees its room', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The Lock Keeper' })).id;
        const a = await upload(ctx, { kind: 'book', bookId });
        // The series library counts against the same workspace.
        const b = await upload(ctx, { kind: 'series' });
        const c = await upload(ctx, { kind: 'book', bookId });
        await dispatch(ctx, a);
        await dispatch(ctx, b);

        expect(await refusal(dispatch(ctx, c))).toEqual(FULL);
        const [row] = await prisma.source.findMany({ where: { id: c.id }, select: { status: true } });
        expect(row.status).toBe('ESTIMATED');

        // Another workspace is not held by this one's.
        const other = workspaceCtx(await createAccount());
        const otherBook = (await createBook(other, { title: 'Elsewhere' })).id;
        await dispatch(other, await upload(other, { kind: 'book', bookId: otherBook }));

        // One finishes: room again.
        await prisma.source.update({ where: { id: a.id }, data: { status: 'DONE', outcome: 'OK', finishedAt: new Date() } });
        await dispatch(ctx, c);
        expect(await refusal(dispatch(ctx, await upload(ctx, { kind: 'book', bookId })))).toEqual(FULL);

        // A live row whose worker is gone (its heartbeat past STALE_INGEST_MS) reads CLAIM_EXPIRED and does not count.
        await prisma.source.update({ where: { id: b.id }, data: { status: 'RUNNING', heartbeatAt: new Date(Date.now() - STALE_INGEST_MS - 60_000) } });
        await dispatch(ctx, await upload(ctx, { kind: 'book', bookId }));
        expect(await inFlight(ctx.workspaceId)).toBe(LONG_JOBS_IN_FLIGHT_MAX + 1); // the stale one, still RUNNING in its row
    }, 90_000);

    it('research runs and stress tests count against the same bound: one workspace cannot occupy every long slot through them', async () => {
        const ctx = workspaceCtx(await createAccount());
        const first = await stressable(ctx, 'The Weir');
        const second = await stressable(ctx, 'The Mill');
        const third = await stressable(ctx, 'The Ford');

        // Two research runs, each of its own brief (one live run a brief), fill the workspace's room …
        const r1 = await research(ctx, first.bookId);
        const r2 = await research(ctx, second.bookId);
        const r3 = await research(ctx, third.bookId);
        await r1.run();
        await r2.run();
        // … and every kind is refused, nothing written: no third run, no stress test, no source queued.
        expect(await refusal(r3.run())).toEqual(FULL);
        expect(await refusal(first.start())).toEqual(FULL);
        const source = await upload(ctx, { kind: 'book', bookId: third.bookId });
        expect(await refusal(dispatch(ctx, source))).toEqual(FULL);
        expect(await prisma.researchRun.count({ where: { briefId: r3.briefId } })).toBe(0);
        expect(await prisma.stressTest.count({ where: { workspaceId: ctx.workspaceId } })).toBe(0);
        expect(await inFlight(ctx.workspaceId)).toBe(LONG_JOBS_IN_FLIGHT_MAX);

        // A research run whose claim has gone stale (STALE_RUN_MS) frees its room; a stress test takes it.
        const [lost] = await prisma.researchRun.findMany({ where: { briefId: r1.briefId }, select: { id: true } });
        await prisma.researchRun.update({ where: { id: lost.id }, data: { status: 'RUNNING', startedAt: new Date(Date.now() - STALE_RUN_MS - 60_000) } });
        await first.start();
        expect(await refusal(second.start())).toEqual(FULL);
        expect(await refusal(r3.run())).toEqual(FULL);

        // Stress tests alone: with both research runs ended, two books' tests fill the room and a third book's waits.
        await prisma.researchRun.updateMany({ where: { workspaceId: ctx.workspaceId }, data: { status: 'DONE', outcome: 'OK', finishedAt: new Date() } });
        await second.start();
        expect(await refusal(third.start())).toEqual(FULL);
        expect(await refusal(r3.run())).toEqual(FULL);
        // A stress test whose heartbeat has gone stale (STALE_STRESS_TEST_MS) frees its room.
        await prisma.stressTest.updateMany({ where: { workspaceId: ctx.workspaceId, bookId: first.bookId }, data: { status: 'RUNNING', heartbeatAt: new Date(Date.now() - STALE_STRESS_TEST_MS - 60_000) } });
        await r3.run();
        expect(await prisma.researchRun.count({ where: { briefId: r3.briefId, status: 'QUEUED' } })).toBe(1);
    }, 120_000);

    it('a stress test that waited in the queue past its stale bound is ended CLAIM_EXPIRED when its job is reached, never run', async () => {
        const ctx = workspaceCtx(await createAccount());
        const books = [await stressable(ctx, 'The Weir'), await stressable(ctx, 'The Mill'), await stressable(ctx, 'The Ford'), await stressable(ctx, 'The Lock')];

        // Two tests queued while the long queue was busy, and still waiting past STALE_STRESS_TEST_MS: the bound no
        // longer counts them, so two more are accepted …
        await books[0].start();
        await books[1].start();
        await prisma.stressTest.updateMany({ where: { workspaceId: ctx.workspaceId }, data: { heartbeatAt: new Date(Date.now() - STALE_STRESS_TEST_MS - 60_000) } });
        await books[2].start();
        await books[3].start();
        expect(await refusal(research(ctx, books[0].bookId).then((r) => r.run()))).toEqual(FULL);
        const tests = await prisma.stressTest.findMany({ where: { workspaceId: ctx.workspaceId }, select: { id: true, bookId: true } });
        const testOf = (i: number) => tests.find((t) => t.bookId === books[i].bookId)!.id;

        // … and when the slots free up, the stale ones' jobs end them as they read, calling nothing: only the two the
        // bound admitted can run, so the workspace never holds more than LONG_JOBS_IN_FLIGHT_MAX long slots.
        let calls = 0;
        const tester = () => ({
            async extract() {
                calls++;
                return { ok: true as const, output: { weakPoints: [] }, tokensUsed: 10, costMicroUsd: 1_000, callIds: [] };
            },
        });
        const run = (i: number) => executeStressTest({ workspaceId: ctx.workspaceId, stressTestId: testOf(i) }, { gate: MOUNTED, charge: () => undefined, tester: tester as never });
        expect(await run(0)).toEqual({ ran: true, outcome: 'CLAIM_EXPIRED' });
        expect(await run(1)).toEqual({ ran: true, outcome: 'CLAIM_EXPIRED' });
        expect(calls).toBe(0);
        const stale = await prisma.stressTest.findMany({ where: { id: { in: [testOf(0), testOf(1)] } }, select: { status: true, outcome: true, startedAt: true } });
        expect(stale).toEqual([
            { status: 'STOPPED', outcome: 'CLAIM_EXPIRED', startedAt: null },
            { status: 'STOPPED', outcome: 'CLAIM_EXPIRED', startedAt: null },
        ]);
        // A job reached again for an ended test does nothing.
        expect(await run(0)).toEqual({ ran: false, outcome: null });

        // The admitted ones run, and an ended one is its author's to start again once there is room.
        expect((await run(2)).ran).toBe(true);
        expect(calls).toBe(1);
        await books[0].start();
        expect(await prisma.stressTest.count({ where: { workspaceId: ctx.workspaceId, bookId: books[0].bookId, status: 'QUEUED' } })).toBe(1);
    }, 120_000);

    it('a co-author granted another book is held to the workspace’s bound, not its own books’ (the count is outside book scope)', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookA = (await createBook(ctx, { title: 'The Weir' })).id;
        const stressB = await stressable(ctx, 'The Mill');
        for (let i = 0; i < LONG_JOBS_IN_FLIGHT_MAX; i++) await dispatch(ctx, await upload(ctx, { kind: 'book', bookId: bookA }));

        const co = await collaborator(ctx, [stressB.bookId]);
        expect(co.bookScope).toMatchObject({ kind: 'BOOKS' });
        // The co-author cannot see book A's sources, but they still count: every long job it starts is refused.
        expect(await refusal(dispatch(co, await upload(co, { kind: 'book', bookId: stressB.bookId })))).toEqual(FULL);
        const brief = await createResearchBrief(co, stressB.bookId, { question: 'How did millers dress a millstone?', purpose: 'A miller in my story.', depth: 'QUICK' });
        expect(await refusal(dispatchResearchRun(co, stressB.bookId, brief.id, researchDeps))).toEqual(FULL);
        expect(await refusal(startStressTest(co, stressB.bookId, { confirmWorstCaseMicroUsd: 10_000_000 }, stressDeps))).toEqual(FULL);
        expect(await inFlight(ctx.workspaceId)).toBe(LONG_JOBS_IN_FLIGHT_MAX);
    }, 120_000);

    it('the count answers only the bound workspace, and only app_user (and its owner) may call it (the final review, db-3)', async () => {
        // long_jobs_in_flight is SECURITY DEFINER: it runs as its owner, outside row-level security. What stops it
        // answering another workspace's count is its own refusal, and what stops a caller's search_path or PUBLIC from
        // reaching it is its pinned search_path and its EXECUTE grant. Each is held here, as the export count's are.
        const mine = workspaceCtx(await createAccount());
        const theirs = workspaceCtx(await createAccount());
        const bookId = (await createBook(mine, { title: 'The Sluice' })).id;
        await dispatch(mine, await upload(mine, { kind: 'book', bookId }));
        const now = new Date();
        expect(await runInWorkspaceContext(mine, (db) => LongJobRepository.countInFlight(db, mine.workspaceId, now))).toBe(1);
        expect(await runInWorkspaceContext(theirs, (db) => LongJobRepository.countInFlight(db, theirs.workspaceId, now))).toBe(0);
        // Inside one workspace's transaction, another's count is refused, whichever it is.
        await expect(runInWorkspaceContext(theirs, (db) => LongJobRepository.countInFlight(db, mine.workspaceId, now))).rejects.toThrow(
            /only the workspace its transaction is bound to/,
        );
        // Outside a workspace context there is no bound workspace to count.
        await expect(runWithoutRls({ reason: 'test' }, (db) => LongJobRepository.countInFlight(db, mine.workspaceId, now))).rejects.toThrow(
            /only the workspace its transaction is bound to/,
        );
        const [fn] = await prisma.$queryRaw<Array<{ definer: boolean; config: string[] | null; publicMay: boolean; appUserMay: boolean }>>`
            SELECT p.prosecdef AS definer, p.proconfig AS config,
                   has_function_privilege('public', p.oid, 'EXECUTE') AS "publicMay",
                   has_function_privilege('app_user', p.oid, 'EXECUTE') AS "appUserMay"
              FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'public' AND p.proname = 'long_jobs_in_flight'`;
        expect(fn).toEqual({ definer: true, config: ['search_path=pg_catalog, public, pg_temp'], publicMay: false, appUserMay: true });
    }, 60_000);

    it('two dispatches at once cannot both take the last room: the second waits for the first to commit', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Racing' })).id;
        await dispatch(ctx, await upload(ctx, { kind: 'book', bookId }));
        const x = await upload(ctx, { kind: 'book', bookId });
        const y = await upload(ctx, { kind: 'book', bookId });

        // The workspace's audit lock is held, so each dispatch that gets past the bound stops at its audit row, its
        // source already queued and not committed. Without the long-job lock both would get there, each counting one
        // job in flight; with it, the second waits on the lock until the first commits, and then counts two.
        let locked!: () => void;
        let release!: () => void;
        const isLocked = new Promise<void>((resolve) => (locked = resolve));
        const released = new Promise<void>((resolve) => (release = resolve));
        const holder = prisma.$transaction(
            async (tx) => {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'audit:' + ctx.workspaceId}))`;
                locked();
                await released;
            },
            { timeout: 60_000, maxWait: 10_000 },
        );
        await isLocked;
        const racing = Promise.allSettled([dispatch(ctx, x), dispatch(ctx, y)]);
        try {
            // Both dispatches are waiting on an advisory lock (the audit's, or the long-job lock) before either commits.
            const deadline = Date.now() + 30_000;
            for (;;) {
                const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>`
                    SELECT count(*)::int AS "n" FROM pg_locks
                    WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
                if (n >= 2) break;
                if (Date.now() > deadline) throw new Error(`the two dispatches never both waited (${n} waiting)`);
                await new Promise((resolve) => setTimeout(resolve, 50));
            }
        } finally {
            release();
            await holder;
        }
        const results = await racing;
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        const rejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')!;
        expect((rejected.reason as AppError).details).toMatchObject({ reason: 'LONG_JOBS_IN_FLIGHT' });
        expect(await prisma.source.count({ where: { workspaceId: ctx.workspaceId, status: 'QUEUED' } })).toBe(LONG_JOBS_IN_FLIGHT_MAX);
    }, 90_000);
});

describe('the long jobs travel on their own queue', () => {
    const stamp = `${process.pid}-${Date.now()}`;
    const mainQueue = `inkquisitor-jobs-test-main-${stamp}`;
    const longQueue = `inkquisitor-jobs-test-long-${stamp}`;
    const log = createProcessLogger('worker', new Writable({ write: (_c, _e, cb) => cb() }));
    let connection: Redis;
    let longConnection: Redis;
    let main: Worker;
    let long: Worker;

    beforeAll(async () => {
        connection = createRedisClient(testRedisUrl(), 'inkquisitor-long-jobs-test');
        longConnection = createRedisClient(testRedisUrl(), 'inkquisitor-long-jobs-test-long');
        main = createJobWorker({ connection, log, queueName: mainQueue, relocateTo: (name) => (relocateToOwnQueue(name) === LONG_JOB_QUEUE_NAME ? longQueue : null), onCompleted: async () => undefined });
        long = createJobWorker({ connection: longConnection, log, queueName: longQueue, concurrency: 3, jobs: LONG_JOBS, onCompleted: async () => undefined });
        await Promise.all([main.waitUntilReady(), long.waitUntilReady()]);
    });
    afterAll(async () => {
        await Promise.all([main?.close(), long?.close()]);
        await getQueue(mainQueue).obliterate({ force: true }).catch(() => undefined);
        await getQueue(longQueue).obliterate({ force: true }).catch(() => undefined);
        await closeRedisClient(connection);
        await closeRedisClient(longConnection);
    });

    it('routes the three long jobs and the two nightly ones, and the main Worker’s default leaves them alone', () => {
        expect([...LONG_JOBS].sort()).toEqual(['research-run', 'source-ingest', 'stress-test']);
        for (const name of LONG_JOBS) expect(relocateToOwnQueue(name)).toBe(LONG_JOB_QUEUE_NAME);
        expect(relocateToOwnQueue('continuity-check')).toBe(NIGHTLY_JOB_QUEUE_NAME);
        expect(relocateToOwnQueue('draft-read')).toBe(NIGHTLY_JOB_QUEUE_NAME);
        expect(relocateToOwnQueue('prose-check')).toBeNull();
        expect(relocateToOwnQueue('heartbeat')).toBeNull();
        expect(relocateToOwnQueue('export-build')).toBeNull();
    });

    it('a long job found on the main queue is moved to the long queue and run there, never on a main slot', async () => {
        const ran: Array<{ name: string; payload: unknown }> = [];
        const spy = jest.spyOn(executorRegistry, 'execute').mockImplementation(async (name, payload) => {
            ran.push({ name, payload });
            return { jobName: name, jobRunId: 'r', startedAt: '', completedAt: '', durationMs: 0, success: true, itemsScanned: 0, itemsActioned: 0, itemsSkipped: 0 } as never;
        });
        try {
            const mainDone = new Promise<unknown>((resolve) => main.once('completed', (_j, r) => resolve(r)));
            const longDone = new Promise<{ name: string }>((resolve) => long.once('completed', (j) => resolve({ name: j.name })));
            // An older release queued every job on the main queue.
            await enqueue('source-ingest', { workspaceId: 'ws-1', sourceId: 'src-1' }, { queueName: mainQueue });
            expect(await mainDone).toEqual({ moved: longQueue });
            expect(await longDone).toEqual({ name: 'source-ingest' });
            expect(ran).toEqual([{ name: 'source-ingest', payload: { workspaceId: 'ws-1', sourceId: 'src-1' } }]);

            // A short job is the main Worker's; the long Worker skips one put on its queue.
            const shortDone = new Promise<unknown>((resolve) => main.once('completed', (_j, r) => resolve(r)));
            await enqueue('heartbeat', { enqueuedAt: new Date().toISOString() }, { queueName: mainQueue });
            expect(await shortDone).toMatchObject({ success: true });
            const skipped = new Promise<unknown>((resolve) => long.once('completed', (_j, r) => resolve(r)));
            await enqueue('prose-check', { workspaceId: 'ws-1', sceneId: 'scene-1' } as never, { queueName: longQueue });
            expect(await skipped).toEqual({ skipped: true });
            expect(ran.map((r) => r.name)).toEqual(['source-ingest', 'heartbeat']);
        } finally {
            spy.mockRestore();
        }
    }, 30_000);

    it('a moved job keeps the id it was queued with, so moving it again adds no second copy', async () => {
        const ran: string[] = [];
        const spy = jest.spyOn(executorRegistry, 'execute').mockImplementation(async (name) => {
            ran.push(name);
            return { jobName: name, jobRunId: 'r', startedAt: '', completedAt: '', durationMs: 0, success: true, itemsScanned: 0, itemsActioned: 0, itemsSkipped: 0 } as never;
        });
        const jobId = `research-run-moved-${stamp}`;
        try {
            const mainDone = new Promise<unknown>((resolve) => main.once('completed', (_j, r) => resolve(r)));
            const longDone = new Promise<string | undefined>((resolve) => long.once('completed', (j) => resolve(j.id)));
            await enqueue('research-run', { workspaceId: 'ws-1', runId: 'run-1' }, { queueName: mainQueue, jobId });
            expect(await mainDone).toEqual({ moved: longQueue });
            expect(await longDone).toBe(jobId);
            expect(ran).toEqual(['research-run']);

            // The same job met again on the main queue (a redelivery, say) is moved again under the same id: the long
            // queue already holds it, so nothing new is queued there and it does not run twice.
            await (await getQueue(mainQueue).getJob(jobId))?.remove();
            const movedAgain = new Promise<unknown>((resolve) => main.once('completed', (_j, r) => resolve(r)));
            await enqueue('research-run', { workspaceId: 'ws-1', runId: 'run-1' }, { queueName: mainQueue, jobId });
            expect(await movedAgain).toEqual({ moved: longQueue });
            await new Promise((resolve) => setTimeout(resolve, 500));
            expect(ran).toEqual(['research-run']);
            expect(await getQueue(longQueue).getJobCounts('wait', 'active', 'completed')).toMatchObject({ wait: 0, active: 0 });
            expect((await getQueue(longQueue).getJob(jobId))?.id).toBe(jobId);
        } finally {
            spy.mockRestore();
        }
    }, 30_000);
});
