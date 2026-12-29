/**
 * The BullMQ Worker that consumes the job queue.
 *
 * `scripts/worker.ts` is the process (bootstrap, signals, schedules); this is
 * the Worker itself, a function so an integration test can run the real
 * processor against a real Redis on a queue of its own.
 *
 * Per job: read and strip the trace carrier, run the executor through the
 * registry inside an `execute <name>` span parented on the enqueue span, and
 * turn a `success: false` result into a throw so BullMQ records the failure
 * (an `UnrecoverableError` when the result says `noRetry`). A job name with
 * no executor is skipped with a warning rather than failed. Every completed
 * job refreshes the heartbeat key (`onCompleted`).
 *
 * The worker process runs three of these (audit A-67): one on `QUEUE_NAME` for
 * the short jobs, one on `LONG_JOB_QUEUE_NAME` for `LONG_JOBS` alone and one on
 * `NIGHTLY_JOB_QUEUE_NAME` for `NIGHTLY_JOBS` alone, so neither a long model job
 * nor the nightly fan-out ever holds a slot a short job waits for. A job a
 * Worker does not run is skipped, unless `relocateTo` names another queue for
 * it: the main Worker moves a long or nightly job it finds (an older release
 * queued every job on the main queue) to its own queue rather than dropping it,
 * under the id it was queued with, so a moved job redelivered and moved again is
 * the same job there, never a second copy.
 *
 * The log line about a job carries its name, id, attempt and duration, never
 * its payload: payloads name rows, but a field added later must not be able
 * to reach a log line by being there.
 *
 * Adapted from the processor in inflect-compliance's `scripts/worker.ts`.
 */
import { Worker, UnrecoverableError, type Job, type ConnectionOptions } from 'bullmq';
import type Redis from 'ioredis';
import type pino from 'pino';
import { readTraceCarrier, runJobInTraceContext, stripTraceCarrier } from '@/lib/observability/job-trace';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { executorRegistry } from './executor-registry';
import { beat } from './heartbeat';
import { enqueue, isValidBullMqJobId } from './queue';
import { EXPORT_QUEUE_NAME, GAME_QUEUE_NAME, QUEUE_NAME, queueOf, type JobName, type JobPayload } from './types';

export interface JobWorkerOptions {
    connection: Redis;
    log: pino.Logger;
    queueName?: string;
    concurrency?: number;
    /**
     * The jobs this worker may run (Phase 6.2): the exporter runs `EXPORTER_JOBS` and nothing else, the long Worker
     * `LONG_JOBS` and the nightly Worker `NIGHTLY_JOBS` (A-67). A job outside the list is skipped with a warning, never
     * run. Omitted: every job whose own queue is `QUEUE_NAME` (`queueOf`), so neither the exporter's, the tool host's,
     * a long nor a nightly job.
     */
    jobs?: readonly JobName[];
    /**
     * Where a job this worker does not run is moved instead of skipped (null: skipped). The main Worker passes
     * `relocateToOwnQueue`, so a long or nightly job found on the main queue is re-queued, same payload and id, on its
     * own.
     */
    relocateTo?: (name: JobName) => string | null;
    /** Called after every completed job (the exporter refreshes its own heartbeat key). Default: the worker's. */
    onCompleted?: (connection: Redis) => Promise<void>;
}

/**
 * The main Worker's `relocateTo`: a long or nightly job goes to its own queue (`queueOf`). Nothing else is moved: a
 * main-queue job is the main Worker's own, and the exporter's and the tool host's jobs are left alone (only the
 * exporter, and only the tool host, can run them).
 */
export function relocateToOwnQueue(name: JobName): string | null {
    const own = queueOf(name);
    return [QUEUE_NAME, EXPORT_QUEUE_NAME, GAME_QUEUE_NAME].includes(own) ? null : own;
}

/**
 * The id a moved job keeps (BullMQ deduplicates by it, per queue): the custom id it was queued with. An id BullMQ
 * numbered itself is never carried over, as BullMQ refuses an integer custom id and the new queue numbers its own.
 */
function keptJobId(id: string | undefined): { jobId: string } | Record<string, never> {
    return id && !/^\d+$/.test(id) && isValidBullMqJobId(id) ? { jobId: id } : {};
}

export function createJobWorker({ connection, log, queueName = QUEUE_NAME, concurrency = 5, jobs, relocateTo, onCompleted = beat }: JobWorkerOptions): Worker {
    const allowed = (name: JobName) => (jobs ? jobs.includes(name) : queueOf(name) === QUEUE_NAME);
    const worker = new Worker(
        queueName,
        async (job: Job) => {
            const jobName = job.name as JobName;
            if (!allowed(jobName)) {
                const destination = relocateTo?.(jobName) ?? null;
                if (destination && destination !== queueName) {
                    // The payload as it was queued (ids only), without the old trace carrier: `enqueue` writes its own.
                    const payload = stripTraceCarrier((job.data ?? {}) as Record<string, unknown>);
                    const moved = await enqueue(jobName, payload as JobPayload<typeof jobName>, { queueName: destination, ...keptJobId(job.id) });
                    log.info({ jobName, jobId: job.id, movedTo: destination, movedJobId: moved.id }, 'job moved to its own queue');
                    return { moved: destination };
                }
                log.warn({ jobName, jobId: job.id }, 'job not run by this process — skipping');
                return { skipped: true };
            }
            if (!executorRegistry.has(jobName)) {
                log.warn({ jobName, jobId: job.id }, 'no executor registered for job — skipping');
                return { skipped: true };
            }
            return runJobInTraceContext(
                readTraceCarrier(job.data),
                `execute ${jobName}`,
                {
                    'job.name': jobName,
                    'job.id': job.id ?? 'unknown',
                    'job.attempts': job.attemptsMade,
                    'messaging.system': 'bullmq',
                    'messaging.destination.name': queueName,
                    'messaging.operation': 'process',
                },
                async () => {
                    const startTime = performance.now();
                    const payload = stripTraceCarrier((job.data ?? {}) as Record<string, unknown>);
                    log.info({ jobName, jobId: job.id }, 'processing job');
                    const result = await executorRegistry.execute(jobName, payload as JobPayload<typeof jobName>, {
                        updateProgress: (p) => job.updateProgress(p as object | number),
                    });
                    const durationMs = Math.round(performance.now() - startTime);
                    if (!result.success) {
                        log.error(
                            { jobName, jobId: job.id, attemptsMade: job.attemptsMade, durationMs, errorMessage: result.errorMessage },
                            'job processing failed',
                        );
                        const message = result.errorMessage || `Job "${jobName}" failed`;
                        throw result.noRetry ? new UnrecoverableError(message) : new Error(message);
                    }
                    log.info({ jobName, jobId: job.id, durationMs, itemsActioned: result.itemsActioned }, 'job processed');
                    return result;
                },
            );
        },
        { connection: connection as unknown as ConnectionOptions, concurrency },
    );

    worker.on('completed', () => void onCompleted(connection));
    worker.on('failed', (job, error) => {
        log.error({ jobName: job?.name, jobId: job?.id, error: safeErrorMeta(error) }, 'job failed');
    });
    worker.on('error', (error) => {
        log.error({ error: safeErrorMeta(error) }, 'worker error');
    });
    return worker;
}
