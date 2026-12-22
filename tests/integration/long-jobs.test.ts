/**
 * The long model jobs stay off the short jobs' slots (audit A-67, owner decision 2026-12-22), against a real
 * PostgreSQL and Redis:
 *
 *   a workspace reads at most `SOURCE_INGESTS_IN_FLIGHT_MAX` sources at once, every library counted: a further
 *   dispatch is 409 INGESTS_IN_FLIGHT, nothing queued; a stale or finished one does not count, nor does another
 *   workspace's; two dispatches at once cannot both take the last room (the workspace's dispatch lock);
 *   the main Worker never runs a long job: one an older release put on its queue is moved to the long queue, and the
 *   long Worker runs only the long jobs.
 *
 * Queues of their own, on Redis database 14, so nothing here meets a worker sharing the Redis.
 */
import { Writable } from 'node:stream';
import type { Worker } from 'bullmq';
import type Redis from 'ioredis';
import { testRedisUrl } from '../helpers/test-redis';

process.env.REDIS_URL = testRedisUrl();

// Imported after REDIS_URL is set: the queue's connection reads it.
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { dispatchIngestion, uploadSource } from '@/app-layer/usecases/source-library';
import { closeQueue, enqueue, getQueue } from '@/app-layer/jobs/queue';
import { createJobWorker, relocateLongJobs } from '@/app-layer/jobs/worker';
import { LONG_JOB_QUEUE_NAME, LONG_JOBS } from '@/app-layer/jobs/types';
import { executorRegistry } from '@/app-layer/jobs/executor-registry';
import { createProcessLogger } from '@/lib/observability/process-logger';
import { closeRedisClient, createRedisClient } from '@/lib/redis';
import { AppError } from '@/lib/errors/types';
import { SOURCE_INGESTS_IN_FLIGHT_MAX, STALE_INGEST_MS } from '@/lib/sources/vocabulary';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { CLEAN_SCAN } from '../helpers/sources';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const MOUNTED = () => ({ mounted: true as const, recordKind: 'structural' as const });
const deps = { scan: CLEAN_SCAN, gate: MOUNTED, enqueue: async () => undefined };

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

let seq = 0;
async function upload(ctx: ReturnType<typeof workspaceCtx>, target: Parameters<typeof uploadSource>[1]) {
    seq++;
    const text = `Chapter ${seq}\n\nWren wants to find the lighthouse keeper number ${seq} before the tide turns.`;
    return uploadSource(ctx, target, { bytes: new TextEncoder().encode(text), filename: `notes-${seq}.txt` }, deps);
}

async function dispatch(ctx: ReturnType<typeof workspaceCtx>, source: { id: string; worstCaseMicroUsd: number }) {
    return dispatchIngestion(ctx, source.id, { confirmWorstCaseMicroUsd: source.worstCaseMicroUsd }, deps);
}

describe('a workspace reads at most SOURCE_INGESTS_IN_FLIGHT_MAX sources at once', () => {
    it('a third dispatch is refused by name and queues nothing; a finished or stale one frees its room', async () => {
        expect(SOURCE_INGESTS_IN_FLIGHT_MAX).toBe(2);
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The Lock Keeper' })).id;
        const a = await upload(ctx, { kind: 'book', bookId });
        // The series library counts against the same workspace.
        const b = await upload(ctx, { kind: 'series' });
        const c = await upload(ctx, { kind: 'book', bookId });
        await dispatch(ctx, a);
        await dispatch(ctx, b);

        const refused = await refusal(dispatch(ctx, c));
        expect(refused).toEqual({ status: 409, reason: 'INGESTS_IN_FLIGHT', max: SOURCE_INGESTS_IN_FLIGHT_MAX });
        const [row] = await prisma.source.findMany({ where: { id: c.id }, select: { status: true } });
        expect(row.status).toBe('ESTIMATED');

        // Another workspace is not held by this one's.
        const other = workspaceCtx(await createAccount());
        const otherBook = (await createBook(other, { title: 'Elsewhere' })).id;
        await dispatch(other, await upload(other, { kind: 'book', bookId: otherBook }));

        // One finishes: room again.
        await prisma.source.update({ where: { id: a.id }, data: { status: 'DONE', outcome: 'OK', finishedAt: new Date() } });
        await dispatch(ctx, c);
        expect(await refusal(dispatch(ctx, await upload(ctx, { kind: 'book', bookId })))).toMatchObject({ reason: 'INGESTS_IN_FLIGHT' });

        // A live row whose worker is gone (its heartbeat past STALE_INGEST_MS) reads CLAIM_EXPIRED and does not count.
        await prisma.source.update({ where: { id: b.id }, data: { status: 'RUNNING', heartbeatAt: new Date(Date.now() - STALE_INGEST_MS - 60_000) } });
        await dispatch(ctx, await upload(ctx, { kind: 'book', bookId }));
    }, 60_000);

    it('two dispatches at once cannot both take the last room', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Racing' })).id;
        await dispatch(ctx, await upload(ctx, { kind: 'book', bookId }));
        const x = await upload(ctx, { kind: 'book', bookId });
        const y = await upload(ctx, { kind: 'book', bookId });
        const results = await Promise.allSettled([dispatch(ctx, x), dispatch(ctx, y)]);
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        const rejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')!;
        expect((rejected.reason as AppError).details).toMatchObject({ reason: 'INGESTS_IN_FLIGHT' });
        expect(await prisma.source.count({ where: { workspaceId: ctx.workspaceId, status: 'QUEUED' } })).toBe(SOURCE_INGESTS_IN_FLIGHT_MAX);
    }, 60_000);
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
        main = createJobWorker({ connection, log, queueName: mainQueue, relocateTo: (name) => (relocateLongJobs(name) ? longQueue : null), onCompleted: async () => undefined });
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

    it('routes the three long jobs, and the main Worker’s default leaves them alone', () => {
        expect([...LONG_JOBS].sort()).toEqual(['research-run', 'source-ingest', 'stress-test']);
        for (const name of LONG_JOBS) expect(relocateLongJobs(name)).toBe(LONG_JOB_QUEUE_NAME);
        expect(relocateLongJobs('prose-check')).toBeNull();
        expect(relocateLongJobs('heartbeat')).toBeNull();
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
});
