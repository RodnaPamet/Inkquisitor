/**
 * The BullMQ worker — a standalone process beside the Next.js server.
 *
 *   npm run worker          development, from source through tsx
 *   npm run build:worker    bundle to dist/worker.mjs for the image
 *   node dist/worker.mjs    production
 *
 * Boot order:
 *   1. refuse to start a production process whose configuration is missing
 *      something production requires (the web tier asks the same in
 *      src/instrumentation.ts; this process never loads that hook);
 *   1b. the encryption sentinel: the master key must round-trip a value
 *      (src/lib/security/encryption-sentinel.ts, Phase 0.3);
 *   2. OpenTelemetry (no-op unless OTEL_ENABLED=true), Sentry, the mailer;
 *   2b. the evaluation records warmed (5.H-b, issue #77 item 1): every question
 *      pack's record and every D11 gate checked once, as the web tier does at
 *      its start, so the first job to need them does not replay them inside its
 *      transaction (fail-soft: WARN lines, never a refusal to start);
 *   3. register the repeatable schedules (idempotent), so a running worker
 *      always implies its schedules exist;
 *   4. start the Workers (src/app-layer/jobs/worker.ts): the main one on
 *      `QUEUE_NAME`, the long one on `LONG_JOB_QUEUE_NAME` at
 *      `LONG_JOB_CONCURRENCY` for `LONG_JOBS`, and the nightly one on
 *      `NIGHTLY_JOB_QUEUE_NAME` at `NIGHTLY_JOB_CONCURRENCY` for `NIGHTLY_JOBS`
 *      (audit A-67), so a short job never waits behind a source ingestion, a
 *      research run, a stress test or the nightly fan-out. Only the main Worker
 *      refreshes the heartbeat: its two-minute `heartbeat` job is what proves the
 *      short queue drains.
 * SIGTERM / SIGINT close the Workers (which wait for their active jobs), quit
 * the connections and drain OTel and Sentry, then exit.
 *
 * Adapted from inflect-compliance's `scripts/worker.ts`.
 */
import { Queue, type Worker, type ConnectionOptions } from 'bullmq';
import type Redis from 'ioredis';
import { enforceProductionConfig } from '../src/lib/startup-checks';
import { runEncryptionSentinel } from '../src/lib/security/encryption-sentinel';
import { createProcessLogger } from '../src/lib/observability/process-logger';
import { safeErrorMeta } from '../src/lib/observability/safe-error';
import { initTelemetry, shutdownTelemetry } from '../src/lib/observability/instrumentation';
import { initSentry, shutdownSentry } from '../src/lib/observability/sentry';
import { initMailerFromEnv } from '../src/lib/mailer';
import { closeRedisClient, createRedisClient, redactRedisUrl, resolveRedisUrl } from '../src/lib/redis';
import { abortRunningJobs } from '../src/app-layer/jobs/shutdown-signal';
import { closeProseCheckBudget } from '../src/lib/security/prose-check-rate-limit';
import { registerSchedules } from '../src/app-layer/jobs/register-schedules';
import { createJobWorker, relocateToOwnQueue } from '../src/app-layer/jobs/worker';
import { defaultWarmupDeps, warmEvaluationRecords } from '../src/app-layer/jobs/worker-warmup';
import { executorRegistry } from '../src/app-layer/jobs/executor-registry';
import { LONG_JOB_CONCURRENCY, LONG_JOB_QUEUE_NAME, LONG_JOBS, NIGHTLY_JOB_CONCURRENCY, NIGHTLY_JOB_QUEUE_NAME, NIGHTLY_JOBS, QUEUE_NAME } from '../src/app-layer/jobs/types';

enforceProductionConfig(process.env);
try {
    runEncryptionSentinel();
} catch (err) {
    process.stderr.write(`[startup] FATAL: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
}

const log = createProcessLogger('worker');
let connection: Redis | undefined;
let worker: Worker | undefined;
let longConnection: Redis | undefined;
let longWorker: Worker | undefined;
let nightlyConnection: Redis | undefined;
let nightlyWorker: Worker | undefined;

async function bootstrap(): Promise<void> {
    await initTelemetry();
    await initSentry();
    initMailerFromEnv();
    try {
        const warmed = await warmEvaluationRecords(await defaultWarmupDeps());
        log.info({ packs: warmed.packs, refused: warmed.refused }, 'evaluation records warmed');
        for (const line of warmed.warnings) log.warn({ gate: line }, 'evaluation record');
    } catch (err) {
        log.error({ error: safeErrorMeta(err) }, 'evaluation records not warmed (a job checks them itself)');
    }

    const url = resolveRedisUrl();
    log.info({ queueName: QUEUE_NAME, redisUrl: redactRedisUrl(url), executors: executorRegistry.listRegistered() }, 'starting worker');

    // Its own connection, quit when done: BullMQ leaves a connection it was
    // handed open on close().
    const schedulerConnection = createRedisClient(url, 'inkquisitor-scheduler');
    const schedulerQueue = new Queue(QUEUE_NAME, { connection: schedulerConnection as unknown as ConnectionOptions });
    try {
        const count = await registerSchedules(schedulerQueue);
        log.info({ count }, 'repeatable schedules registered');
    } catch (err) {
        // Failure-soft: the worker must still come up to drain queued jobs.
        log.error({ error: safeErrorMeta(err) }, 'failed to register repeatable schedules');
    } finally {
        await schedulerQueue.close().catch(() => undefined);
        await closeRedisClient(schedulerConnection);
    }

    connection = createRedisClient(url, 'inkquisitor-worker');
    worker = createJobWorker({ connection, log, relocateTo: relocateToOwnQueue });
    worker.on('ready', () => log.info({ queueName: QUEUE_NAME }, 'worker ready — listening for jobs'));

    // A-67: the long model jobs on a queue and a connection of their own. Its completions do not beat: the heartbeat
    // says the short queue drains, which is what a long job must never be able to hide.
    longConnection = createRedisClient(url, 'inkquisitor-long-worker');
    longWorker = createJobWorker({
        connection: longConnection,
        log,
        queueName: LONG_JOB_QUEUE_NAME,
        concurrency: LONG_JOB_CONCURRENCY,
        jobs: LONG_JOBS,
        onCompleted: async () => undefined,
    });
    longWorker.on('ready', () => log.info({ queueName: LONG_JOB_QUEUE_NAME, concurrency: LONG_JOB_CONCURRENCY }, 'long-job worker ready'));

    // The nightly per-book jobs (continuity checks, draft readings), on a queue and a connection of their own, and no beat either.
    nightlyConnection = createRedisClient(url, 'inkquisitor-nightly-worker');
    nightlyWorker = createJobWorker({
        connection: nightlyConnection,
        log,
        queueName: NIGHTLY_JOB_QUEUE_NAME,
        concurrency: NIGHTLY_JOB_CONCURRENCY,
        jobs: NIGHTLY_JOBS,
        onCompleted: async () => undefined,
    });
    nightlyWorker.on('ready', () => log.info({ queueName: NIGHTLY_JOB_QUEUE_NAME, concurrency: NIGHTLY_JOB_CONCURRENCY }, 'nightly-job worker ready'));
}

async function shutdown(signal: string): Promise<void> {
    log.info({ signal }, 'shutdown signal received — closing worker');
    try {
        // #57 item 6: a running ingestion or extraction stops at its next step (ABORTED, resumable) rather than holding its claim until it goes stale.
        abortRunningJobs();
        await Promise.all([worker?.close(), longWorker?.close(), nightlyWorker?.close()]);
        if (connection) await closeRedisClient(connection);
        if (longConnection) await closeRedisClient(longConnection);
        if (nightlyConnection) await closeRedisClient(nightlyConnection);
        await closeProseCheckBudget();
        await shutdownTelemetry();
        await shutdownSentry();
        log.info('worker shut down gracefully');
        process.exit(0);
    } catch (error) {
        log.error({ error: safeErrorMeta(error) }, 'error during shutdown');
        process.exit(1);
    }
}

process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

bootstrap().catch((err) => {
    log.fatal({ error: safeErrorMeta(err) }, 'worker bootstrap failed');
    process.exit(1);
});
