/**
 * Job types — the typed payload contract of every background job.
 *
 * Rules (from inflect-compliance's `src/app-layer/jobs/types.ts`):
 *   1. Job names are string literals, keys of `JobPayloadMap`.
 *   2. Payloads are JSON-serialisable: no Date, no class, no function.
 *   3. A workspace-scoped job's payload carries `workspaceId`, and its
 *      executor passes it to every query (decision D4).
 *   4. A payload never carries author text. A payload is stored in Redis in
 *      plain text and its fields reach the worker's log line; it names the
 *      rows to work on (ids), never their content (roadmap rule 4).
 *
 * Adding a job: extend `JobPayloadMap`, add its `JOB_DEFAULTS` entry (tsc
 * keeps that record exhaustive), register an executor in
 * `executor-registry.ts`, and, if it runs on a cadence, a schedule in
 * `schedules.ts`.
 *
 * Phase 1.H adds `book-purge`, the daily hard delete of books deleted more
 * than 30 days ago.
 *
 * Phase 0.4 shipped ONE job, `heartbeat`, which does nothing. Its only purpose
 * is to give the worker something to complete on a quiet queue, which proves
 * the queue → worker → executor wiring end to end and keeps the worker's
 * heartbeat key fresh (`heartbeat.ts`).
 */

/** The result every executor returns. */
export interface JobRunResult {
    jobName: string;
    jobRunId: string;
    success: boolean;
    startedAt: string;
    completedAt: string;
    durationMs: number;
    itemsScanned: number;
    itemsActioned: number;
    itemsSkipped: number;
    errorMessage?: string;
    /** Set when the failure must not be retried by the queue (UnrecoverableError). */
    noRetry?: boolean;
    details?: Record<string, unknown>;
}

export interface HeartbeatPayload {
    /** ISO timestamp the schedule (or a test) enqueued it at. Optional: a schedule sends `{}`. */
    enqueuedAt?: string;
}

/**
 * The daily book purge (Phase 1.H): no payload. The job finds every book
 * deleted more than 30 days ago itself (`usecases/book-purge.ts`).
 */
export type BookPurgePayload = Record<string, never>;

/**
 * The daily scene purge (Phase 5.H-a, issue #71) and workspace purge (5.H-a, D36): no payload. Each finds what is due
 * itself (`usecases/scene-purge.ts`, `usecases/workspace-deletion.ts`).
 */
export type ScenePurgePayload = Record<string, never>;
export type WorkspacePurgePayload = Record<string, never>;

/**
 * One research run (Phase 2.6, decision D9): the run's id and its workspace,
 * never the brief's text. The executor reads the run, rebuilds the requester's
 * context from their CURRENT membership (refused if they may no longer edit
 * the bible) and runs it (`usecases/research-run.ts`). Idempotent: a run that
 * is no longer QUEUED is left alone.
 */
export interface ResearchRunPayload {
    workspaceId: string;
    runId: string;
}

/**
 * Phase 2.H: the daily call-log retention (`usecases/ai-call-retention.ts`)
 * deletes `AiCallLog` rows past `AI_CALL_LOG_RETENTION_DAYS`. No payload.
 */
export type AiCallLogRetentionPayload = Record<string, never>;

/**
 * One source ingestion (Phase 4.0, D23): the source's id and its workspace,
 * never its text. The executor reads the source, rebuilds the requester's
 * context from their CURRENT membership (stopped if they may no longer edit
 * the bible) and reads it chunk by chunk (`usecases/source-ingest.ts`).
 * Resumable and idempotent: a source that is no longer QUEUED is left alone,
 * and a chunk already read is never read again.
 */
export interface SourceIngestPayload {
    workspaceId: string;
    sourceId: string;
}

/**
 * Phase 4.1 (D27): the fact layer's minutely dispatcher. No payload: it finds
 * due bible fact extractions and embedding tasks itself
 * (`usecases/fact-layer-dispatch.ts`).
 */
export type FactLayerDispatchPayload = Record<string, never>;

/**
 * One bible fact extraction (Phase 4.1, D27): the outbox row's id and its
 * workspace, never the version's text. The executor reads the version, rebuilds
 * its author's context from their CURRENT membership (skipped if they may no
 * longer edit the bible) and extracts (`usecases/bible-facts.ts`). Idempotent: a
 * row that is no longer QUEUED is left alone.
 */
export interface BibleFactsPayload {
    workspaceId: string;
    extractionId: string;
}

/**
 * Phase 4.H-b (D31, D32): the hourly backfill of bibles saved before 4.1. No
 * payload: it finds the workspaces with entries never extracted (and their due
 * backfill rows) itself, and queues `bible-facts` jobs under each workspace's
 * daily share (`usecases/fact-backfill.ts`).
 */
export type FactBackfillPayload = Record<string, never>;

/**
 * 7.4 (D41, #89): the embedding backfill after a model switch. No payload: it finds the live workspaces whose vectors
 * of the current revision it has not verified, from its cursors (`usecases/embedding-backfill.ts`).
 */
export type EmbeddingBackfillPayload = Record<string, never>;

/**
 * #43 item 1: the question dedupe rekey. No payload: it finds the rows whose dedupe key was written under a key other
 * than their workspace's current one itself (`usecases/question-dedupe-rekey.ts`).
 */
export type QuestionDedupeRekeyPayload = Record<string, never>;

/**
 * Phase 4.2 (D28): the nightly continuity dispatcher. No payload: it finds the
 * books changed since their last deep check itself (`usecases/continuity-dispatch.ts`).
 */
export type ContinuityDispatchPayload = Record<string, never>;

/**
 * One book's nightly continuity check (Phase 4.2, D28): the run's id and its
 * workspace, never a fact's text (`usecases/continuity-check.ts`). Idempotent: a
 * run that is no longer QUEUED is left alone.
 */
export interface ContinuityCheckPayload {
    workspaceId: string;
    runId: string;
}

/**
 * Phase 5.3 (D35): the nightly draft-reading dispatcher. No payload: it finds the books with a scene whose text changed
 * since it was last read itself (`usecases/draft-read-dispatch.ts`).
 */
export type DraftReadDispatchPayload = Record<string, never>;

/**
 * One book's nightly draft reading (Phase 5.3, D35): the run's id and its workspace, never a scene's text
 * (`usecases/draft-read.ts`). Idempotent: a run that is no longer QUEUED is left alone.
 */
export interface DraftReadPayload {
    workspaceId: string;
    runId: string;
}

export interface StressTestPayload {
    workspaceId: string;
    stressTestId: string;
}

/**
 * One scene's prose check (Phase 5.2, D34): names the scene; the worker reads
 * its CURRENT text, so a debounced burst of saves is one check of the newest.
 * Added with BullMQ's per-scene deduplication (`prose-check-schedule.ts`).
 */
export interface ProseCheckPayload {
    workspaceId: string;
    sceneId: string;
}

/**
 * One export build (Phase 6.2, D39): the export row's id and its workspace, never a word of the book. Run by the
 * EXPORTER process alone (`scripts/exporter.ts`, the `exporter` image: a JRE for EPUBCheck, Chromium for the print
 * interior), which consumes `EXPORT_QUEUE_NAME` and nothing else; the worker never sees it (`queueOf`). Idempotent:
 * an export that is no longer QUEUED is left alone (`usecases/export-build.ts`).
 */
export interface ExportBuildPayload {
    workspaceId: string;
    exportId: string;
}

/**
 * Phase 6.2 (D39): the daily export retention. No payload: it finds the exports past their `expiresAt` itself
 * (`usecases/export-retention.ts`) and deletes their files; the rows stay (EXPIRED), so any export can be rebuilt
 * from its recorded version.
 */
export type ExportRetentionPayload = Record<string, never>;

/**
 * The daily data retention (owner decisions 2026-12-12, issues #123, #115 and #79). No payload: it finds the ended
 * invitations, share links and sessions, the old Stripe event ids and the accounts asking for deletion with no
 * membership left itself (`usecases/data-retention.ts`).
 */
export type DataRetentionPayload = Record<string, never>;

/**
 * One account email (Phase 7.2, D44): the person's id and the kind (WELCOME), never an address.
 */
export interface AccountEmailPayload {
    userId: string;
    kind: 'WELCOME';
}

/**
 * Phase 7.2 (D44): the hourly lifecycle email dispatcher. No payload: it walks the live workspaces from its cursor
 * and finds the reminders and weekly notes due itself (`usecases/lifecycle-email.ts`).
 */
export type LifecycleEmailDispatchPayload = Record<string, never>;

/**
 * One lifecycle email (Phase 7.2, D44): the ledger row's id and its workspace, never an address or a figure. The
 * executor reads everything again as it stands and sends at most once (`usecases/lifecycle-email.ts`).
 */
export interface LifecycleEmailPayload {
    workspaceId: string;
    emailId: string;
}

/**
 * Phase 13.2 (D77): one run on a game's linked engine project, carried on from where its rows say it stands. The tool
 * host alone runs it (`src/app-layer/tool-host/`), on `GAME_QUEUE_NAME`.
 */
export interface GameRunPayload {
    workspaceId: string;
    runId: string;
}

/** Phase 13.2: "Check what happened": one change nobody could account for, read back from the project. */
export interface ToolCallCheckPayload {
    workspaceId: string;
    runId: string;
    callId: string;
}

/**
 * Phase 13.3 (D78): go back to the copy from before a batch. The checkpoint's row says what is asked: what it would do
 * (ASKED), or to do it (APPROVED, with the author's choices).
 */
export interface RunRollbackPayload {
    workspaceId: string;
    checkpointId: string;
}

/** Phase 13.2: look at a linked folder, and keep our own files in it as the author allows. `userId`: who asked. */
export interface ProjectFolderPayload {
    workspaceId: string;
    projectLinkId: string;
    userId: string;
}

/** Phase 13.2 (Q26): write the bible into a linked folder as Markdown, one way, at the author's click. */
export type ProjectBiblePayload = ProjectFolderPayload;

/** Phase 13.4: look for the tools of this computer. `userId`: who opened the page, or asked. */
export interface ToolsDiscoverPayload {
    workspaceId: string;
    userId: string;
}

/** Phase 14.1: copy the files the author named into the game's folder, and make them the asset's next version. `userId`: who asked. */
export interface AssetFilePayload {
    workspaceId: string;
    assetId: string;
    userId: string;
}

/** Phase 14.1: check one version of an asset. `userId`: who added it, or asked for it again. */
export interface AssetCheckPayload {
    workspaceId: string;
    bookId: string;
    versionId: string;
    userId: string;
}

/**
 * Phase 14.6: one errand of the Assets page: list a folder, search the free library, or bring something of it in. What is
 * asked is on the disk under `errandId` (`intake/errands.ts`): a folder's path and a search word are no payload's to hold.
 */
export interface AssetErrandPayload {
    workspaceId: string;
    bookId: string;
    errandId: string;
    userId: string;
}

/** Phase 14.5: make the preview of one file of a version. `sha256`: which. `userId`: who wants to see it. */
export interface AssetPreviewPayload extends AssetCheckPayload {
    sha256: string;
}

export interface JobPayloadMap {
    heartbeat: HeartbeatPayload;
    'book-purge': BookPurgePayload;
    'scene-purge': ScenePurgePayload;
    'workspace-purge': WorkspacePurgePayload;
    'research-run': ResearchRunPayload;
    'ai-call-log-retention': AiCallLogRetentionPayload;
    'source-ingest': SourceIngestPayload;
    'fact-layer-dispatch': FactLayerDispatchPayload;
    'bible-facts': BibleFactsPayload;
    'continuity-dispatch': ContinuityDispatchPayload;
    'continuity-check': ContinuityCheckPayload;
    'stress-test': StressTestPayload;
    'fact-backfill': FactBackfillPayload;
    'embedding-backfill': EmbeddingBackfillPayload;
    'question-dedupe-rekey': QuestionDedupeRekeyPayload;
    'prose-check': ProseCheckPayload;
    'draft-read-dispatch': DraftReadDispatchPayload;
    'draft-read': DraftReadPayload;
    'export-build': ExportBuildPayload;
    'export-retention': ExportRetentionPayload;
    'data-retention': DataRetentionPayload;
    'account-email': AccountEmailPayload;
    'lifecycle-email-dispatch': LifecycleEmailDispatchPayload;
    'lifecycle-email': LifecycleEmailPayload;
    'game-run': GameRunPayload;
    'tool-call-check': ToolCallCheckPayload;
    'run-rollback': RunRollbackPayload;
    'project-folder': ProjectFolderPayload;
    'project-bible': ProjectBiblePayload;
    'tools-discover': ToolsDiscoverPayload;
    'asset-file': AssetFilePayload;
    'asset-check': AssetCheckPayload;
    'asset-preview': AssetPreviewPayload;
    'asset-errand': AssetErrandPayload;
}

export type JobName = keyof JobPayloadMap;
export type JobPayload<T extends JobName> = JobPayloadMap[T];

export interface JobDefaults {
    attempts: number;
    backoff: { type: 'exponential' | 'fixed'; delay: number };
    removeOnComplete: number | boolean;
    removeOnFail: number | boolean;
}

export const JOB_DEFAULTS: Record<JobName, JobDefaults> = {
    heartbeat: {
        // One attempt: the next tick is the retry, and a heartbeat that
        // retried would refresh the key for a worker that failed to run it.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 50,
        removeOnFail: 100,
    },
    'book-purge': {
        // A failed run is retried twice; a book that fails every time is
        // logged and due again the next day (the purge is idempotent).
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'scene-purge': {
        // As the book purge: idempotent, a failed run retried twice, a scene that fails every time due again tomorrow.
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'workspace-purge': {
        // As the book purge: idempotent (a purged workspace is not found again), a failed one due again tomorrow.
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'research-run': {
        // One attempt: a retry would search the web again and spend again. A
        // run that fails ends with its named outcome; the author runs the brief
        // again, which is a new run.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 100,
        removeOnFail: 200,
    },
    'ai-call-log-retention': {
        // Idempotent: a failed run is retried; what it left is due tomorrow.
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'source-ingest': {
        // One attempt: an ingestion that stops ends with its named outcome and
        // the author resumes it (a new job), so nothing is ever spent twice
        // without their confirmation.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 100,
        removeOnFail: 200,
    },
    'fact-layer-dispatch': {
        // One attempt: the next minute is the retry, and every row it would
        // have dispatched is still due then.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 50,
        removeOnFail: 100,
    },
    'bible-facts': {
        // One attempt: an extraction that stops records its outcome and the
        // dispatcher queues it again when it is due, so a call is never repeated
        // by the queue behind the row's back.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'prose-check': {
        // One attempt: the next save (or the editor's "check now") is the retry,
        // and a check is deterministic, so running it again gains nothing.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'draft-read-dispatch': {
        // One attempt: the next night is the retry, and every book it would have queued is still due then.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'draft-read': {
        // One attempt: a night that stops records its outcome and keeps every scene read; the next night's
        // dispatcher queues the book again, so a call is never repeated by the queue behind the run's back.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'fact-backfill': {
        // One attempt: the next hour is the retry, and every entry it would have
        // given a row (and every due row) is still due then.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'embedding-backfill': {
        // One attempt: the next tick is the retry, and its cursors resume where this one stopped.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'question-dedupe-rekey': {
        // One attempt: the next tick is the retry, and every row it did not reach is still stale.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'continuity-dispatch': {
        // One attempt: the next night is the retry, and every book it would have
        // queued is still due then (a pass keeps its cursor).
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'continuity-check': {
        // One attempt: a night that stops records its outcome and keeps its
        // cursor; the next night's dispatcher queues the book again, so a call is
        // never repeated by the queue behind the run's back.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'stress-test': {
        // One attempt: a deep call is never repeated behind the author's back. A
        // test that stops records its named outcome; the author starts another
        // (confirming its cost again).
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 100,
        removeOnFail: 200,
    },
    'export-build': {
        // One attempt: a build that fails ends FAILED with a named reason and the author rebuilds (a new row), so a
        // file is never built twice behind the author's back.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'export-retention': {
        // Idempotent: a failed run is retried; what it left is due tomorrow.
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'data-retention': {
        // Idempotent: a failed run is retried; what it left is due tomorrow.
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'account-email': {
        // A failed send (the mail server down) is retried twice. The welcome email carries no token and nothing to
        // confirm, so a retry sends the same email; a send that succeeded is never repeated (the job completed).
        attempts: 3,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'lifecycle-email-dispatch': {
        // One attempt: the next hour is the retry, and everything it would have queued is still due then.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 30,
        removeOnFail: 100,
    },
    'lifecycle-email': {
        // One attempt: a lifecycle email is sent at most once; a failed send is recorded on its row, never retried.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'game-run': {
        // One attempt: a change is never sent twice behind the author's back. A run says itself where it stopped.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'tool-call-check': {
        // One attempt: it only looks, and the author asks again.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'run-rollback': {
        // One attempt: files are moved once for one yes. A rollback that was cut off is ended by the tool host's next start.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'project-folder': {
        // One attempt: the author asks again.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'project-bible': {
        // One attempt: the author asks again.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'tools-discover': {
        // One attempt: the page asks when it is opened, and the author asks again.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'asset-file': {
        // One attempt: the row says why it was refused, and the author asks again.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'asset-check': {
        // One attempt: a version whose check was cut off waits, and the author asks again.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'asset-preview': {
        // One attempt: what went wrong is kept in the preview's place, and the author asks again.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
    'asset-errand': {
        // One attempt: the errand says what became of it, and the author asks again.
        attempts: 1,
        backoff: { type: 'fixed', delay: 0 },
        removeOnComplete: 200,
        removeOnFail: 200,
    },
};

/** The queue every job travels on but the exporter's, the tool host's, the long model jobs (`LONG_JOBS`) and the nightly ones (`NIGHTLY_JOBS`). */
export const QUEUE_NAME = 'inkquisitor-jobs';

/**
 * The long model jobs' queue (audit A-67). A source ingestion reads every passage of a source (up to 1,500 model calls)
 * in one execution, a research run a whole gather, and a stress test one deep call; on the one queue, five of them held
 * every slot of the worker for as long as they ran, and every other workspace's short jobs (the heartbeat, prose
 * checks, the minutely dispatchers, emails, purges) waited behind them. They travel on a queue of their own, consumed
 * in the worker process by a second Worker of `LONG_JOB_CONCURRENCY`, so a short job never waits behind one; each of
 * the three dispatchers also holds a workspace to `LONG_JOBS_IN_FLIGHT_MAX` of them at once (`assertLongJobRoom`).
 */
export const LONG_JOB_QUEUE_NAME = 'inkquisitor-long-jobs';

/** The jobs on `LONG_JOB_QUEUE_NAME`, and the only ones the worker's long Worker runs. */
export const LONG_JOBS: readonly JobName[] = Object.freeze(['source-ingest', 'research-run', 'stress-test']);

/** How many long jobs the worker runs at once; the main Worker's five stay the short jobs'. */
export const LONG_JOB_CONCURRENCY = 3;

/**
 * At most this many long jobs of one workspace are in flight at once, every kind and every book counted together (a
 * source being read, a research run, a stress test; QUEUED or RUNNING and not stale by its own rule), whoever dispatched
 * them: a further dispatch of any of the three is 409 `LONG_JOBS_IN_FLIGHT` until one finishes (A-67, second review).
 * Counted by `long_jobs_in_flight` (migration 20261223150000), outside the requester's book scope. The value, and that
 * it counts the three kinds together, is the owner's (decision 6 of round 2 of the audit, 2026-12-22).
 *
 * What it holds, exactly: being fewer than `LONG_JOB_CONCURRENCY`, it keeps any ONE workspace from holding every long
 * slot (a job that waited in the queue past its own stale bound is no longer counted, so its job ends it CLAIM_EXPIRED
 * when reached rather than running it: `executeSourceIngest`, `executeResearchRun`, `executeStressTest`). It does not
 * keep a slot free for every other workspace: two busy workspaces can fill the long queue between them (2 + 1), and a
 * third's long job waiting past its stale bound behind them ends CLAIM_EXPIRED unrun, which its author starts again (a
 * source resumes where it stopped; a research run or a stress test runs again). There is no per-workspace fairness
 * inside the long queue.
 */
export const LONG_JOBS_IN_FLIGHT_MAX = 2;

/**
 * The nightly per-book jobs' queue (A-67, second review). The continuity dispatcher (02:23 UTC) and the draft-reading
 * dispatcher (03:07 UTC) each queue up to 500 of them a night, and each makes model calls; on the main queue they
 * landed ahead of the minutely dispatchers and the heartbeat in one FIFO and held its slots for hours. They travel on a
 * queue of their own, consumed by a third Worker of `NIGHTLY_JOB_CONCURRENCY`; the main Worker's slots stay the short
 * jobs', and the dispatchers themselves (one short job each) stay on the main queue.
 */
export const NIGHTLY_JOB_QUEUE_NAME = 'inkquisitor-nightly-jobs';

/** The jobs on `NIGHTLY_JOB_QUEUE_NAME`, and the only ones the worker's nightly Worker runs. */
export const NIGHTLY_JOBS: readonly JobName[] = Object.freeze(['continuity-check', 'draft-read']);

/** How many nightly per-book jobs the worker runs at once: the owner's (decision 7 of round 2 of the audit, 2026-12-22). */
export const NIGHTLY_JOB_CONCURRENCY = 3;

/**
 * The exporter's queue (Phase 6.2, D39). The exporter image carries a JRE and Chromium that the worker image does not,
 * so its job travels on a queue of its own: the worker never takes one it cannot run, and the exporter takes nothing
 * else (`EXPORTER_JOBS`).
 */
export const EXPORT_QUEUE_NAME = 'inkquisitor-exports';

/** The jobs the exporter runs, and the only ones on `EXPORT_QUEUE_NAME`. */
export const EXPORTER_JOBS: readonly JobName[] = Object.freeze(['export-build']);

/**
 * The tool host's queue (Phase 13.2, D77). Only `scripts/tool-host.ts` consumes it, and only in the local edition: the
 * hosted service runs no tool, and its worker never takes one of these. The list is closed; a later subphase adds its
 * own name to it (`evidence-tool-run`, `asset-generate`).
 */
export const GAME_QUEUE_NAME = 'inkquisitor-game-runs';

/** The jobs the tool host runs, and the only ones on `GAME_QUEUE_NAME`. */
export const TOOL_HOST_JOBS: readonly JobName[] = Object.freeze(['game-run', 'tool-call-check', 'run-rollback', 'project-folder', 'project-bible', 'tools-discover', 'asset-file', 'asset-check', 'asset-preview', 'asset-errand']);

/**
 * Every queue a job of this deployment can be on. A new queue, or a job moved to another one, ships in two deploys:
 * first a Worker on the queue that runs the job and the queue named here, then the routing in `queueOf`; a rollback
 * to a release that does not consume a queue strands every job waiting on it (docs/deployment.md, "Releasing", which
 * names every queue and every job routed off `QUEUE_NAME`).
 */
export const ALL_QUEUE_NAMES: readonly string[] = Object.freeze([QUEUE_NAME, LONG_JOB_QUEUE_NAME, NIGHTLY_JOB_QUEUE_NAME, EXPORT_QUEUE_NAME, GAME_QUEUE_NAME]);

/** The queue a job travels on. */
export function queueOf(name: JobName): string {
    if (EXPORTER_JOBS.includes(name)) return EXPORT_QUEUE_NAME;
    if (TOOL_HOST_JOBS.includes(name)) return GAME_QUEUE_NAME;
    if (LONG_JOBS.includes(name)) return LONG_JOB_QUEUE_NAME;
    if (NIGHTLY_JOBS.includes(name)) return NIGHTLY_JOB_QUEUE_NAME;
    return QUEUE_NAME;
}
