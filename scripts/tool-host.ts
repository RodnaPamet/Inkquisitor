/**
 * THE TOOL HOST (Phase 13.2, D77): the only process that may start an editor on the author's project. It runs in the
 * local edition alone, on the author's own computer, and drains `GAME_QUEUE_NAME`, whose jobs nothing else takes.
 *
 *   npm run tool-host                                development, from source, with the local edition's environment
 *   npm run tool-host -- --real-tools                the same in the test lane, with the real tools and not the stand-in
 *   BUILD_TOOL_HOST=1 npm run build:worker           also bundles dist/tool-host.mjs. The images never set it, so no
 *                                                    image holds this file
 *
 * IT REFUSES TO START in the online edition, where the tools are not offered, and without `FILE_STORAGE_ROOT`
 * (`toolHostConfigProblems`). It also refuses beside another tool host on this computer.
 *
 * AS IT STARTS, in this order: the start-up checks; the encryption check (it reads the author's text); the place on this
 * computer, which first ends what a host that is gone had left running (`machine-lock.ts`); a rollback that was cut off
 * is ended, before anything else is done to its project (13.3); the runs nobody is working on any more are settled, and
 * so is what it was reading or checking of an asset (14.1); and only then does it take a job, one at a time. When it has
 * none, old checkpoints go. SIGTERM and SIGINT call off what is under
 * way (the run stops HOST_STOPPED, and a change already sent is UNKNOWN), close and give the place back.
 */
import type { Worker } from 'bullmq';
import type Redis from 'ioredis';
import { enforceToolHostConfig } from '../src/lib/startup-checks';
import { runEncryptionSentinel } from '../src/lib/security/encryption-sentinel';
import { createProcessLogger } from '../src/lib/observability/process-logger';
import { safeErrorMeta } from '../src/lib/observability/safe-error';
import { initTelemetry, shutdownTelemetry } from '../src/lib/observability/instrumentation';
import { initSentry, shutdownSentry } from '../src/lib/observability/sentry';
import { closeRedisClient, createRedisClient, redactRedisUrl, resolveRedisUrl } from '../src/lib/redis';
import { isTestServer } from '../src/lib/edition';
import { appDataRoot } from '../src/lib/tools/app-data';
import { CHECK_WORKER, checkWorkerScript, measureInWorker, showInWorker } from '../src/lib/game/asset/checks/run';
import { newCapabilityKey } from '../src/lib/tools/host/capabilities';
import { HostAlreadyRunningError, takeMachineLock, type MachineLock } from '../src/lib/tools/host/machine-lock';
import { STALE_RUN_MS } from '../src/lib/tools/run-vocabulary';
import { abortRunningJobs, jobShutdownSignal } from '../src/app-layer/jobs/shutdown-signal';
import { GAME_QUEUE_NAME, TOOL_HOST_JOBS } from '../src/app-layer/jobs/types';
import { createJobWorker } from '../src/app-layer/jobs/worker';
import { clearMarks, idlePruner, projectCheckpoints, PRUNE_EVERY_MS, resumeAll } from '../src/app-layer/tool-host/checkpoints';
import { settleAssetWorkLeftBehind } from '../src/app-layer/tool-host/assets';
import { offerTools } from '../src/app-layer/tool-host/deps';
import { registerToolHostJobs, settleRunsLeftBehind } from '../src/app-layer/tool-host/jobs';
import { trialPlan } from '../src/app-layer/tool-host/trial-plan';

enforceToolHostConfig(process.env);
try {
    runEncryptionSentinel();
} catch (err) {
    process.stderr.write(`[startup] FATAL: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
}

const REAL_TOOLS = '--real-tools';
const log = createProcessLogger('tool-host');
let connection: Redis | undefined;
let worker: Worker | undefined;
let lock: MachineLock | undefined;
let sweep: NodeJS.Timeout | undefined;
let pruning: NodeJS.Timeout | undefined;

async function settle(): Promise<void> {
    try {
        const ended = await settleRunsLeftBehind();
        if (ended > 0) log.warn({ ended }, 'runs nobody was working on any more were ended');
    } catch (err) {
        log.error({ error: safeErrorMeta(err) }, 'could not settle the runs left behind');
    }
}

async function bootstrap(): Promise<void> {
    await initTelemetry();
    await initSentry();
    const appData = appDataRoot();
    if (!appData) throw new Error('no app data'); // the start-up check has asked
    lock = await takeMachineLock(appData);
    if (lock.endedChild) log.warn('ended a program an earlier tool host had left running');
    const checkpoints = projectCheckpoints({ appData });
    // A project it could not be done for is asked about again before its next job, and nothing is done to it until then.
    await resumeAll(checkpoints).catch((err: unknown) => log.error({ error: safeErrorMeta(err) }, 'could not end the rollbacks that were cut off'));
    // Not waited for: Git may take its time, and no job needs it.
    void clearMarks({ appData }).catch((err: unknown) => log.warn({ error: safeErrorMeta(err) }, 'could not clear the marks nobody needs any more'));
    await settle();
    // Once, and never on the timer: what is read or checked while this one lives is its own.
    const left = await settleAssetWorkLeftBehind(appData).catch((err: unknown) => void log.error({ error: safeErrorMeta(err) }, 'could not settle the asset files left behind'));
    if (left) log.warn({ left }, 'asset files an earlier tool host was working on were given back');
    sweep = setInterval(() => void settle(), STALE_RUN_MS);

    registerToolHostJobs({ appData, lock, capabilities: newCapabilityKey(), offer: offerTools(isTestServer() && !process.argv.includes(REAL_TOOLS)), planner: trialPlan, checkpoints, measure: (file) => measureInWorker(checkWorkerScript(process.argv[1]!), file, { ...CHECK_WORKER, signal: jobShutdownSignal() }), show: (file) => showInWorker(checkWorkerScript(process.argv[1]!), file, { ...CHECK_WORKER, signal: jobShutdownSignal() }), signal: jobShutdownSignal() });
    const url = resolveRedisUrl();
    log.info({ queueName: GAME_QUEUE_NAME, redisUrl: redactRedisUrl(url), jobs: TOOL_HOST_JOBS }, 'starting tool host');
    connection = createRedisClient(url, 'inkquisitor-tool-host');
    // The worker's heartbeat says that the worker lives, so this process leaves it alone.
    worker = createJobWorker({ connection, log, queueName: GAME_QUEUE_NAME, concurrency: 1, jobs: TOOL_HOST_JOBS, onCompleted: async () => undefined });
    const prune = idlePruner({ appData });
    let working = false;
    worker.on('active', () => (working = true));
    worker.on('drained', () => {
        working = false;
        void prune();
    });
    pruning = setInterval(() => void (working ? undefined : prune()), PRUNE_EVERY_MS);
    worker.on('ready', () => log.info({ queueName: GAME_QUEUE_NAME }, 'tool host ready'));
}

async function shutdown(signal: string): Promise<void> {
    log.info({ signal }, 'shutdown signal received — closing tool host');
    try {
        clearInterval(sweep);
        clearInterval(pruning);
        abortRunningJobs();
        await worker?.close();
        if (connection) await closeRedisClient(connection);
        lock?.release();
        await shutdownTelemetry();
        await shutdownSentry();
        log.info('tool host shut down gracefully');
        process.exit(0);
    } catch (error) {
        log.error({ error: safeErrorMeta(error) }, 'error during shutdown');
        process.exit(1);
    }
}

process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

bootstrap().catch((err) => {
    if (err instanceof HostAlreadyRunningError) process.stderr.write(`[startup] FATAL: ${err.message}\n`);
    log.fatal({ error: safeErrorMeta(err) }, 'tool host bootstrap failed');
    lock?.release();
    process.exit(1);
});
