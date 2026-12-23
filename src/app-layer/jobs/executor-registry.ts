/**
 * Job executor registry — job name → executor, with fault isolation.
 *
 * Every entry point (the BullMQ worker, the in-process scheduler tick, a CLI
 * script, a test) runs a job through `executorRegistry.execute`, which never
 * throws: a failing executor becomes a `success: false` result, logged and
 * counted, so one job can never take the worker or the other jobs down.
 *
 * `heartbeat` is a no-op that exists to prove the wiring (see `types.ts`);
 * `book-purge` (Phase 1.H) is the first product job. A product job registers
 * here, below them, with a dynamic import so its dependencies load only when
 * it first runs.
 *
 * Adapted from inflect-compliance's `src/app-layer/jobs/executor-registry.ts`
 * (its ~60 compliance registrations and the integration retry-bypass are not
 * carried).
 */
import { logger } from '@/lib/observability/logger';
import { recordJobMetrics } from '@/lib/observability/metrics';
import { runJob } from '@/lib/observability/job-runner';
import { safeErrorMessage } from '@/lib/observability/safe-error';
import type { JobName, JobPayload, JobRunResult } from './types';

/** Hooks the BullMQ worker passes; cron and CLI callers pass none. */
export interface JobExecutorContext {
    updateProgress?: (progress: unknown) => Promise<void>;
}

export type JobExecutor<T extends JobName> = (payload: JobPayload<T>, ctx?: JobExecutorContext) => Promise<JobRunResult>;

// Payload erased to `never` on store (every concrete executor is assignable
// to it) and re-narrowed on lookup, where `name: T` makes the cast sound.
type StoredExecutor = JobExecutor<never>;
const executors = new Map<string, StoredExecutor>();

function failure(name: string, jobRunId: string, startedAt: string, durationMs: number, errorMessage: string): JobRunResult {
    return {
        jobName: name,
        jobRunId,
        success: false,
        startedAt,
        completedAt: new Date().toISOString(),
        durationMs,
        itemsScanned: 0,
        itemsActioned: 0,
        itemsSkipped: 0,
        errorMessage,
    };
}

export const executorRegistry = {
    register<T extends JobName>(name: T, executor: JobExecutor<T>): void {
        if (executors.has(name)) {
            throw new Error(`Duplicate executor registration for job "${name}". Each job has exactly one executor.`);
        }
        executors.set(name, executor as StoredExecutor);
    },

    /** Run a job. Always resolves; never throws. */
    async execute<T extends JobName>(name: T, payload: JobPayload<T>, ctx?: JobExecutorContext): Promise<JobRunResult> {
        const executor = executors.get(name) as JobExecutor<T> | undefined;
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        const jobRunId = crypto.randomUUID();

        if (!executor) {
            logger.error('no executor registered for job', { component: 'executor-registry', jobName: name });
            return failure(name, jobRunId, startedAt, 0, `No executor registered for job "${name}"`);
        }
        try {
            const result = await executor(payload, ctx);
            recordJobMetrics({ jobName: name, success: result.success, durationMs: result.durationMs });
            return result;
        } catch (error) {
            const durationMs = Math.round(performance.now() - startMs);
            // The failure reason is logged, stored by BullMQ in Redis and
            // shown to an operator: only an AppError's own message is.
            const errorMessage = safeErrorMessage(error);
            logger.error('job executor threw', { component: 'executor-registry', jobName: name, jobRunId, durationMs, error: errorMessage });
            recordJobMetrics({ jobName: name, success: false, durationMs });
            return failure(name, jobRunId, startedAt, durationMs, errorMessage);
        }
    },

    has(name: string): boolean {
        return executors.has(name);
    },

    listRegistered(): string[] {
        return Array.from(executors.keys());
    },

    /** @internal test-only: clear, then re-register the defaults unless told not to. */
    _reset(withDefaults = true): void {
        executors.clear();
        if (withDefaults) registerDefaultExecutors();
    },
};

/** A long or nightly job's skip for a deleted workspace (jobs-1), in its result's details; nothing otherwise. */
function skippedOf(r: object): { skipped?: string } {
    return 'skipped' in r && typeof r.skipped === 'string' ? { skipped: r.skipped } : {};
}

/** A result for an executor that scanned and actioned nothing. */
export function emptyResult(jobName: string, startedAt: string, startMs: number): JobRunResult {
    return {
        jobName,
        jobRunId: crypto.randomUUID(),
        success: true,
        startedAt,
        completedAt: new Date().toISOString(),
        durationMs: Math.round(performance.now() - startMs),
        itemsScanned: 0,
        itemsActioned: 0,
        itemsSkipped: 0,
    };
}

// ─── Registrations ───────────────────────────────────────────────────

function registerDefaultExecutors(): void {
    // The no-op. Completing it is the evidence: the worker pulled a job off
    // the queue, ran an executor and came back, and its `completed` event
    // refreshes the heartbeat key.
    executorRegistry.register('heartbeat', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('heartbeat', async () => emptyResult('heartbeat', startedAt, startMs));
    });

    // Phase 1.H: books deleted more than 30 days ago, deleted for good.
    executorRegistry.register('book-purge', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('book-purge', async () => {
            const { purgeDeletedBooks } = await import('@/app-layer/usecases/book-purge');
            const r = await purgeDeletedBooks();
            return {
                ...emptyResult('book-purge', startedAt, startMs),
                success: r.failed === 0,
                itemsScanned: r.due,
                itemsActioned: r.purged,
                itemsSkipped: r.skipped,
                ...(r.failed > 0 ? { errorMessage: `${r.failed} book(s) could not be purged` } : {}),
                details: { failed: r.failed, more: r.more },
            };
        });
    });

    // Phase 5.H-a (issue #71; the D36 addendum, decision D): scenes, chapters and parts deleted more than 30 days ago, deleted for good with everything under them and their histories.
    executorRegistry.register('scene-purge', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('scene-purge', async () => {
            const { purgeDeletedScenes } = await import('@/app-layer/usecases/scene-purge');
            const r = await purgeDeletedScenes();
            return {
                ...emptyResult('scene-purge', startedAt, startMs),
                success: r.failed === 0,
                itemsScanned: r.due,
                itemsActioned: r.purged,
                itemsSkipped: r.skipped,
                ...(r.failed > 0 ? { errorMessage: `${r.failed} manuscript row(s) could not be purged` } : {}),
                details: { failed: r.failed, more: r.more, levels: r.levels },
            };
        });
    });

    // Phase 5.H-a (D36): workspaces deleted more than 30 days ago, deleted for good with everything they hold.
    executorRegistry.register('workspace-purge', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('workspace-purge', async () => {
            const { purgeDeletedWorkspaces } = await import('@/app-layer/usecases/workspace-deletion');
            const r = await purgeDeletedWorkspaces();
            return {
                ...emptyResult('workspace-purge', startedAt, startMs),
                success: r.failed === 0,
                itemsScanned: r.due,
                itemsActioned: r.purged,
                itemsSkipped: r.skipped,
                ...(r.failed > 0 ? { errorMessage: `${r.failed} workspace(s) could not be purged` } : {}),
                details: {
                    failed: r.failed,
                    more: r.more,
                    accountsDeleted: r.accountsDeleted,
                    // #98: Stripe failures never fail the purge; they are counted here and tried again tomorrow.
                    subscriptionsCancelled: r.subscriptionsCancelled,
                    cancellationsPending: r.cancellationsPending,
                    customersDeleted: r.customersDeleted,
                    customersFailed: r.customersFailed,
                },
            };
        });
    });

    // Phase 2.H: call records past their retention, deleted (issue #30 item 4).
    executorRegistry.register('ai-call-log-retention', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('ai-call-log-retention', async () => {
            const { purgeExpiredAiCallLogs } = await import('@/app-layer/usecases/ai-call-retention');
            const r = await purgeExpiredAiCallLogs();
            return {
                ...emptyResult('ai-call-log-retention', startedAt, startMs),
                success: true,
                itemsActioned: r.deleted,
                details: { days: r.days, more: r.more },
            };
        });
    });

    // Owner decisions 2026-12-12 (#123, #115, #79): ended rows past their window, and accounts asking for deletion with no
    // membership left, deleted.
    executorRegistry.register('data-retention', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('data-retention', async () => {
            const { runDataRetention } = await import('@/app-layer/usecases/data-retention');
            const r = await runDataRetention();
            return {
                ...emptyResult('data-retention', startedAt, startMs),
                success: r.accountsFailed === 0,
                itemsActioned: r.invitesDeleted + r.shareLinksDeleted + r.sessionsDeleted + r.stripeEventsDeleted + r.notificationsDeleted + r.accountsDeleted,
                ...(r.accountsFailed > 0 ? { errorMessage: `${r.accountsFailed} account deletion(s) failed` } : {}),
                details: { ...r },
            };
        });
    });

    // Phase 6.2 (D39): one export build, named by id — run by the EXPORTER process only (its worker's allowlist).
    executorRegistry.register('export-build', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('export-build', async () => {
            const { executeExportBuild } = await import('@/app-layer/usecases/export-build');
            const { jobShutdownSignal } = await import('./shutdown-signal');
            // The exporter's shutdown aborts the build at its next step (FAILED INTERRUPTED; the author rebuilds it).
            const r = await executeExportBuild(payload, { signal: jobShutdownSignal() });
            return {
                ...emptyResult('export-build', startedAt, startMs),
                itemsScanned: 1,
                itemsActioned: r.ran ? 1 : 0,
                itemsSkipped: r.ran ? 0 : 1,
                details: { exportId: payload.exportId, status: r.status, failureReason: r.failureReason ?? null },
            };
        });
    });

    // Phase 6.2 (D39): ready exports past their expiry: the file deleted, the row kept (rebuildable from its version).
    executorRegistry.register('export-retention', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('export-retention', async () => {
            const { runExportRetention } = await import('@/app-layer/usecases/export-retention');
            const r = await runExportRetention();
            return {
                ...emptyResult('export-retention', startedAt, startMs),
                success: r.failedWorkspaces === 0,
                itemsScanned: r.expired + r.skipped,
                itemsActioned: r.expired,
                itemsSkipped: r.skipped,
                ...(r.failedWorkspaces > 0 ? { errorMessage: `${r.failedWorkspaces} workspace(s) could not be served` } : {}),
                details: { workspaces: r.workspaces, failedWorkspaces: r.failedWorkspaces, more: r.more },
            };
        });
    });

    // Phase 7.2 (D44): one account email (the welcome email), named by id.
    executorRegistry.register('account-email', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('account-email', async () => {
            const { runAccountEmail } = await import('@/app-layer/usecases/account-email');
            const outcome = await runAccountEmail(payload);
            return {
                ...emptyResult('account-email', startedAt, startMs),
                itemsScanned: 1,
                itemsActioned: outcome === 'SENT' ? 1 : 0,
                itemsSkipped: outcome === 'SENT' ? 0 : 1,
                details: { kind: payload.kind, outcome },
            };
        });
    });

    // Phase 7.2 (D44): the hourly lifecycle email dispatcher, and one lifecycle email per ledger row.
    executorRegistry.register('lifecycle-email-dispatch', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('lifecycle-email-dispatch', async () => {
            const { runLifecycleEmailDispatch } = await import('@/app-layer/usecases/lifecycle-email');
            const r = await runLifecycleEmailDispatch();
            return {
                ...emptyResult('lifecycle-email-dispatch', startedAt, startMs),
                success: r.failedWorkspaces === 0,
                itemsScanned: r.workspaces,
                itemsActioned: r.queued,
                itemsSkipped: r.enqueueFailed,
                ...(r.failedWorkspaces > 0 ? { errorMessage: `${r.failedWorkspaces} workspace(s) could not be served` } : {}),
                details: { ...r },
            };
        });
    });

    executorRegistry.register('lifecycle-email', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('lifecycle-email', async () => {
            const { runLifecycleEmail } = await import('@/app-layer/usecases/lifecycle-email');
            const outcome = await runLifecycleEmail(payload);
            return {
                ...emptyResult('lifecycle-email', startedAt, startMs),
                itemsScanned: 1,
                itemsActioned: outcome === 'SENT' ? 1 : 0,
                itemsSkipped: outcome === 'SENT' ? 0 : 1,
                details: { emailId: payload.emailId, outcome },
            };
        });
    });

    // Phase 2.6: one research run, named by id (decision D9).
    executorRegistry.register('research-run', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('research-run', async () => {
            const { executeResearchRun } = await import('@/app-layer/usecases/research-run');
            const { jobShutdownSignal } = await import('./shutdown-signal');
            // A-33: the worker's shutdown aborts the run's in-flight request, which settles its cost (FAILED ABORTED).
            const r = await executeResearchRun(payload, { signal: jobShutdownSignal() });
            return {
                ...emptyResult('research-run', startedAt, startMs),
                itemsScanned: 1,
                itemsActioned: r.ran ? 1 : 0,
                itemsSkipped: r.ran ? 0 : 1,
                details: { runId: payload.runId, outcome: r.outcome, ...skippedOf(r) },
            };
        });
    });

    // Phase 4.0: one source ingestion, named by id (decision D23).
    executorRegistry.register('source-ingest', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('source-ingest', async () => {
            const { executeSourceIngest } = await import('@/app-layer/usecases/source-ingest');
            const { jobShutdownSignal } = await import('./shutdown-signal');
            // #57 item 6: the worker's shutdown aborts the ingestion at its next chunk (STOPPED ABORTED, resumable).
            const r = await executeSourceIngest(payload, { signal: jobShutdownSignal() });
            return {
                ...emptyResult('source-ingest', startedAt, startMs),
                itemsScanned: 1,
                itemsActioned: r.ran ? 1 : 0,
                itemsSkipped: r.ran ? 0 : 1,
                details: { sourceId: payload.sourceId, outcome: r.outcome, ...skippedOf(r) },
            };
        });
    });

    // Phase 4.1 (D27): the fact layer's minutely dispatcher, and one bible fact extraction per accepted version.
    executorRegistry.register('fact-layer-dispatch', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('fact-layer-dispatch', async () => {
            const { executeFactLayerDispatch } = await import('@/app-layer/usecases/fact-layer-dispatch');
            const r = await executeFactLayerDispatch();
            return {
                ...emptyResult('fact-layer-dispatch', startedAt, startMs),
                itemsScanned: r.queued + r.enqueueFailed + r.embedded + r.embedDropped + r.embedFailed,
                itemsActioned: r.queued + r.embedded,
                itemsSkipped: r.embedDropped + r.workspacesSkipped,
                details: { ...r },
            };
        });
    });

    executorRegistry.register('bible-facts', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('bible-facts', async () => {
            const { executeBibleFactExtraction } = await import('@/app-layer/usecases/bible-facts');
            const { jobShutdownSignal } = await import('./shutdown-signal');
            const r = await executeBibleFactExtraction(payload, { signal: jobShutdownSignal() });
            return {
                ...emptyResult('bible-facts', startedAt, startMs),
                itemsScanned: 1,
                itemsActioned: r.ran ? 1 : 0,
                itemsSkipped: r.ran ? 0 : 1,
                details: { extractionId: payload.extractionId, outcome: r.outcome },
            };
        });
    });

    // 7.4 (D41, #89): the embedding backfill after a model switch, resumable and bounded.
    executorRegistry.register('embedding-backfill', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('embedding-backfill', async () => {
            const { executeEmbeddingBackfill } = await import('@/app-layer/usecases/embedding-backfill');
            const r = await executeEmbeddingBackfill();
            return {
                ...emptyResult('embedding-backfill', startedAt, startMs),
                itemsScanned: r.workspaces,
                itemsActioned: r.embedded + r.tasksQueued,
                itemsSkipped: r.workspacesSkipped + r.embedFailed,
                details: { ...r },
            };
        });
    });

    // #43 item 1: the question dedupe rekey, resumable and bounded.
    executorRegistry.register('question-dedupe-rekey', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('question-dedupe-rekey', async () => {
            const { executeQuestionDedupeRekey } = await import('@/app-layer/usecases/question-dedupe-rekey');
            const r = await executeQuestionDedupeRekey();
            return {
                ...emptyResult('question-dedupe-rekey', startedAt, startMs),
                itemsScanned: r.workspaces,
                itemsActioned: r.rekeyedRows + r.rekeyedEditorRows,
                itemsSkipped: r.workspacesSkipped,
                details: { ...r },
            };
        });
    });

    // Phase 4.H-b (D31, D32): the hourly backfill of bibles saved before 4.1, under each workspace's daily share.
    executorRegistry.register('fact-backfill', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('fact-backfill', async () => {
            const { executeFactBackfill } = await import('@/app-layer/usecases/fact-backfill');
            const r = await executeFactBackfill();
            return {
                ...emptyResult('fact-backfill', startedAt, startMs),
                itemsScanned: r.workspaces,
                itemsActioned: r.queued,
                itemsSkipped: r.enqueueFailed + r.workspacesSkipped + r.deferredAtCeiling + r.deferredAtShare + r.deferredAtMonthlyShare,
                details: { ...r },
            };
        });
    });

    // Phase 4.2 (D28): the nightly continuity dispatcher, and one book's night per run.
    executorRegistry.register('continuity-dispatch', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('continuity-dispatch', async () => {
            const { executeContinuityDispatch } = await import('@/app-layer/usecases/continuity-dispatch');
            const r = await executeContinuityDispatch();
            return {
                ...emptyResult('continuity-dispatch', startedAt, startMs),
                itemsScanned: r.due,
                itemsActioned: r.queued,
                itemsSkipped: r.enqueueFailed + r.workspacesSkipped,
                details: { ...r },
            };
        });
    });

    executorRegistry.register('continuity-check', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('continuity-check', async () => {
            const { executeContinuityCheck } = await import('@/app-layer/usecases/continuity-check');
            const { jobShutdownSignal } = await import('./shutdown-signal');
            const r = await executeContinuityCheck(payload, { signal: jobShutdownSignal() });
            return {
                ...emptyResult('continuity-check', startedAt, startMs),
                itemsScanned: 1,
                itemsActioned: r.ran ? 1 : 0,
                itemsSkipped: r.ran ? 0 : 1,
                details: { runId: payload.runId, outcome: r.outcome, ...skippedOf(r) },
            };
        });
    });

    // Phase 5.3 (D35): the nightly draft-reading dispatcher, and one book's night per run.
    executorRegistry.register('draft-read-dispatch', async () => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('draft-read-dispatch', async () => {
            const { executeDraftReadDispatch } = await import('@/app-layer/usecases/draft-read-dispatch');
            const r = await executeDraftReadDispatch();
            return {
                ...emptyResult('draft-read-dispatch', startedAt, startMs),
                itemsScanned: r.due,
                itemsActioned: r.queued,
                itemsSkipped: r.enqueueFailed + r.workspacesSkipped,
                details: { ...r },
            };
        });
    });

    executorRegistry.register('draft-read', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('draft-read', async () => {
            const { executeDraftRead } = await import('@/app-layer/usecases/draft-read');
            const { jobShutdownSignal } = await import('./shutdown-signal');
            const r = await executeDraftRead(payload, { signal: jobShutdownSignal() });
            return {
                ...emptyResult('draft-read', startedAt, startMs),
                itemsScanned: 1,
                itemsActioned: r.ran ? 1 : 0,
                itemsSkipped: r.ran ? 0 : 1,
                details: { runId: payload.runId, outcome: r.outcome, ...skippedOf(r) },
            };
        });
    });

    // Phase 4.3 (D29): one stress test, named by id, run once the author confirmed its cost.
    executorRegistry.register('stress-test', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('stress-test', async () => {
            const { executeStressTest } = await import('@/app-layer/usecases/stress-tests');
            const { jobShutdownSignal } = await import('./shutdown-signal');
            const r = await executeStressTest(payload, { signal: jobShutdownSignal() });
            return {
                ...emptyResult('stress-test', startedAt, startMs),
                itemsScanned: 1,
                itemsActioned: r.ran ? 1 : 0,
                itemsSkipped: r.ran ? 0 : 1,
                details: { stressTestId: payload.stressTestId, outcome: r.outcome, ...skippedOf(r) },
            };
        });
    });

    // Phase 5.2 (D34): one scene's prose check — deterministic code over the scene's current text, no model.
    executorRegistry.register('prose-check', async (payload) => {
        const startedAt = new Date().toISOString();
        const startMs = performance.now();
        return runJob('prose-check', async () => {
            const { executeProseCheck } = await import('@/app-layer/usecases/prose-check-run');
            const r = await executeProseCheck(payload);
            return {
                ...emptyResult('prose-check', startedAt, startMs),
                success: r.outcome !== 'FAILED',
                itemsScanned: 1,
                itemsActioned: r.outcome === 'CHECKED' ? 1 : 0,
                itemsSkipped: r.outcome === 'CHECKED' ? 0 : 1,
                details: { sceneId: payload.sceneId, outcome: r.outcome, findings: r.findings },
            };
        });
    });
}

registerDefaultExecutors();
