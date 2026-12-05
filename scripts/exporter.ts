/**
 * The EXPORTER (Phase 6.2, D39) — a standalone process, in its own image (`deploy/exporter/Dockerfile`: a JRE,
 * EPUBCheck pinned by version and checksum, Chromium), that consumes ONLY the export queue
 * (`EXPORT_QUEUE_NAME`) and runs ONLY `export-build` and its own heartbeat. The app and worker images carry neither
 * Java nor Chromium, and their worker never runs an export (its allowlist excludes `EXPORTER_JOBS`).
 *
 *   npm run exporter          development, from source through tsx
 *   npm run build:worker      also bundles dist/exporter.mjs and dist/exporter-healthcheck.mjs
 *   node dist/exporter.mjs    production
 *
 * Boot order: the production checks and the exporter's own (`enforceExporterConfig`: EPUBCheck's jar and Chromium
 * are required in production, and the tools' bubblewrap sandbox must run, 6.H-b); the encryption sentinel (it decrypts author text); telemetry and Sentry; the
 * heartbeat schedule on the export queue; the Worker, one build at a time (a print interior holds a Chromium).
 * SIGTERM / SIGINT abort a running build at its next step (FAILED INTERRUPTED), close the Worker and exit.
 */
import { Queue, type Worker, type ConnectionOptions } from 'bullmq';
import type Redis from 'ioredis';
import { enforceExporterConfig } from '../src/lib/startup-checks';
import { probeBwrap } from '../src/lib/export/sandbox';
import { runEncryptionSentinel } from '../src/lib/security/encryption-sentinel';
import { createProcessLogger } from '../src/lib/observability/process-logger';
import { safeErrorMeta } from '../src/lib/observability/safe-error';
import { initTelemetry, shutdownTelemetry } from '../src/lib/observability/instrumentation';
import { initSentry, shutdownSentry } from '../src/lib/observability/sentry';
import { closeRedisClient, createRedisClient, redactRedisUrl, resolveRedisUrl } from '../src/lib/redis';
import { abortRunningJobs } from '../src/app-layer/jobs/shutdown-signal';
import { registerSchedules } from '../src/app-layer/jobs/register-schedules';
import { EXPORTER_SCHEDULES } from '../src/app-layer/jobs/schedules';
import { createJobWorker } from '../src/app-layer/jobs/worker';
import { beat, EXPORTER_HEARTBEAT_KEY } from '../src/app-layer/jobs/heartbeat';
import { EXPORT_QUEUE_NAME, EXPORTER_JOBS } from '../src/app-layer/jobs/types';

// The tools' sandbox is probed here, once, as the process starts (6.H-b, D42): FATAL in production when bubblewrap
// cannot run, a WARN elsewhere.
enforceExporterConfig(process.env, () => probeBwrap());
try {
    runEncryptionSentinel();
} catch (err) {
    process.stderr.write(`[startup] FATAL: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
}

const log = createProcessLogger('exporter');
let connection: Redis | undefined;
let worker: Worker | undefined;

async function bootstrap(): Promise<void> {
    await initTelemetry();
    await initSentry();
    const url = resolveRedisUrl();
    log.info({ queueName: EXPORT_QUEUE_NAME, redisUrl: redactRedisUrl(url), jobs: [...EXPORTER_JOBS, 'heartbeat'] }, 'starting exporter');

    const schedulerConnection = createRedisClient(url, 'inkquisitor-exporter-scheduler');
    const schedulerQueue = new Queue(EXPORT_QUEUE_NAME, { connection: schedulerConnection as unknown as ConnectionOptions });
    try {
        const count = await registerSchedules(schedulerQueue, EXPORTER_SCHEDULES);
        log.info({ count }, 'exporter schedules registered');
    } catch (err) {
        log.error({ error: safeErrorMeta(err) }, 'failed to register the exporter schedules');
    } finally {
        await schedulerQueue.close().catch(() => undefined);
        await closeRedisClient(schedulerConnection);
    }

    connection = createRedisClient(url, 'inkquisitor-exporter');
    worker = createJobWorker({
        connection,
        log,
        queueName: EXPORT_QUEUE_NAME,
        concurrency: 1,
        jobs: [...EXPORTER_JOBS, 'heartbeat'],
        onCompleted: (c) => beat(c, Date.now, EXPORTER_HEARTBEAT_KEY),
    });
    worker.on('ready', () => log.info({ queueName: EXPORT_QUEUE_NAME }, 'exporter ready — listening for exports'));
}

async function shutdown(signal: string): Promise<void> {
    log.info({ signal }, 'shutdown signal received — closing exporter');
    try {
        abortRunningJobs();
        await worker?.close();
        if (connection) await closeRedisClient(connection);
        await shutdownTelemetry();
        await shutdownSentry();
        log.info('exporter shut down gracefully');
        process.exit(0);
    } catch (error) {
        log.error({ error: safeErrorMeta(error) }, 'error during shutdown');
        process.exit(1);
    }
}

process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

bootstrap().catch((err) => {
    log.fatal({ error: safeErrorMeta(err) }, 'exporter bootstrap failed');
    process.exit(1);
});
