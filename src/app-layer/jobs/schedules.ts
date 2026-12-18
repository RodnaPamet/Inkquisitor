/**
 * Job schedules — the repeatable jobs and their cron patterns.
 *
 * Registered with BullMQ by `registerSchedules` on every worker boot
 * (idempotent: BullMQ deduplicates a scheduler by id), and readable by the
 * in-process `scheduler.tick()` for a host with no BullMQ.
 *
 * Times are UTC unless an entry sets `tz`.
 *
 * IDEMPOTENCY: do not rely on BullMQ's job-id dedupe as an exactly-once
 * guarantee (a completed job's id is reusable once it leaves the retained
 * set). A job whose double run would be visible carries its own durable
 * idempotency key at the work layer.
 *
 * Adapted from inflect-compliance's `src/app-layer/jobs/schedules.ts`.
 */
import type { JobName } from './types';

export interface ScheduleDefinition {
    name: JobName;
    /** Five-field cron, evaluated in `tz` when set, otherwise UTC. */
    pattern: string;
    tz?: string;
    description: string;
    defaultPayload: Record<string, unknown>;
}

export const SCHEDULED_JOBS: readonly ScheduleDefinition[] = [
    {
        // Two minutes against an eight-minute heartbeat TTL: four missed
        // beats before the worker reads unhealthy (`heartbeat.ts`).
        name: 'heartbeat',
        pattern: '*/2 * * * *',
        description: 'Give the worker a job to complete on a quiet queue; completing it refreshes the heartbeat key.',
        defaultPayload: {},
    },
    {
        // Daily, off the hour (03:17 UTC). A book becomes due 30 days after
        // its deletion; a day's lateness is the most it waits.
        name: 'book-purge',
        pattern: '17 3 * * *',
        description: 'Delete for good every book deleted more than 30 days ago, with its elements, history and vectors (Phase 1.H).',
        defaultPayload: {},
    },
    {
        // Daily, off the hour (03:23 UTC), after the book purge (5.H-a, issue #71): a scene becomes due 30 days after
        // its deletion by the database's clock; a day's lateness is the most it waits.
        name: 'scene-purge',
        pattern: '23 3 * * *',
        description: 'Delete for good every manuscript scene, chapter and part deleted more than 30 days ago, with everything under it, its history and research proposals (Phase 5.H-a).',
        defaultPayload: {},
    },
    {
        // Daily, off the hour (03:29 UTC), after the scene purge (5.H-a, D36): a workspace becomes due 30 days after
        // its OWNER asked; a day's lateness is the most it waits, so every deletion completes within 31 days.
        name: 'workspace-purge',
        pattern: '29 3 * * *',
        description: 'Delete for good every workspace deleted more than 30 days ago: every row, vector, stored object and queued job of it, and the requesting owner’s account when asked (Phase 5.H-a).',
        defaultPayload: {},
    },
    {
        // Daily, off the hour (03:41 UTC), after the book purge. A record
        // becomes due after AI_CALL_LOG_RETENTION_DAYS days; a day's lateness
        // is the most it waits.
        name: 'ai-call-log-retention',
        pattern: '41 3 * * *',
        description: 'Delete model-call records (AiCallLog: numbers and names, no text) past their retention (Phase 2.H).',
        defaultPayload: {},
    },
    {
        // Every minute: an accepted bible version waits FACT_EXTRACTION_SETTLE_MS
        // and then at most a minute for its extraction (D27), and a vector due at
        // most a minute.
        name: 'fact-layer-dispatch',
        pattern: '* * * * *',
        description: 'Queue due bible fact extractions and embed due elements, facts and answers (Phase 4.1).',
        defaultPayload: {},
    },
    {
        // Nightly, off the hour (02:23 UTC), before the purge and the call-log
        // retention: each book changed since its last deep check gets one night's
        // bounded page (D28); a pass longer than a night goes on the next.
        name: 'continuity-dispatch',
        pattern: '23 2 * * *',
        description: 'Queue the nightly continuity check of every book changed since its last one: rules, then a bounded deep-tier page (Phase 4.2).',
        defaultPayload: {},
    },
    {
        // Nightly at 03:07 UTC, AFTER the continuity check (02:23; D35 item 2: the two share one nightly budget, the
        // check first — it is bounded and protects the canon — the draft reading after, taking what is left): each book
        // with a scene changed since it was last read gets one night's bounded read.
        name: 'draft-read-dispatch',
        pattern: '7 3 * * *',
        description: 'Queue the nightly draft reading of every book with a scene changed since it was last read: its facts held against the bible, threads planted and paid off (Phase 5.3).',
        defaultPayload: {},
    },
    {
        // Every ten minutes, at :05, :15 … (no other schedule's minutes): the embedding backfill after a model switch
        // (7.4, D41, #89). Each tick embeds at most EMBEDDING_BACKFILL_TEXTS_PER_TICK rows in the deployment's own TEI
        // (no money, no egress) and does nothing once every workspace has verified the current revision.
        name: 'embedding-backfill',
        pattern: '5,15,25,35,45,55 * * * *',
        description: 'Embed every vector source again under the current embedding revision, resumably and bounded, verifying each workspace (7.4).',
        defaultPayload: {},
    },
    {
        // Hourly, at :43 (no other schedule's minute): the question dedupe rekey (#43 item 1). Each tick re-keys at most
        // QUESTION_REKEY_ROWS_PER_TICK rows written under a key other than their workspace's current one (the
        // deployment-wide key of before, or a key a master-key rotation replaced), and costs two index probes a
        // workspace once every row is current.
        name: 'question-dedupe-rekey',
        pattern: '43 * * * *',
        description: 'Key every question again under its workspace\'s current dedupe key, resumably and bounded (#43).',
        defaultPayload: {},
    },
    {
        // Hourly, at :37 (no other schedule's minute): the backfill of bibles
        // saved before 4.1 (D31, D32). A tick gives at most
        // BACKFILL_ENTRIES_PER_WORKSPACE_TICK entries of a workspace an outbox
        // row and queues them; each workspace spends at most BACKFILL_DAILY_SHARE
        // (10 %) of its monthly ceiling a day on it, so a large bible is read
        // over days, never on a request's path.
        name: 'fact-backfill',
        pattern: '37 * * * *',
        description: 'Extract facts from bible entries saved before 4.1, resumably, under each workspace\'s daily share (Phase 4.H-b).',
        defaultPayload: {},
    },
    {
        // Daily, off the hour (03:47 UTC), after the purges (Phase 6.2, D39): an export's file is kept 30 days after its
        // build while it is the newest of its kind for its book, and an older one goes at the next run; a day's
        // lateness is the most it waits. The rows stay (EXPIRED): any export can be rebuilt from its recorded version.
        name: 'export-retention',
        pattern: '47 3 * * *',
        description: 'Delete the files of exports past their retention: 30 days for the newest of each kind per book, at once for an older one (Phase 6.2).',
        defaultPayload: {},
    },
    {
        // Daily, off the hour (03:53 UTC), after the purges and the export retention (owner decisions 2026-12-12, #123,
        // #115, #79): an ended invitation or share link is due 30 days after it ended, an ended session 90, a Stripe
        // event id 90 after it was processed; an account asking for deletion with no membership left goes the same run.
        // A day's lateness is the most any of them waits.
        name: 'data-retention',
        pattern: '53 3 * * *',
        description: 'Delete ended invitations and share links (30 days), ended sessions and processed Stripe event ids (90 days), and accounts that asked to be deleted and belong to no workspace.',
        defaultPayload: {},
    },
    {
        // Hourly, off the hour (Phase 7.2, D44): a reminder is due by the day and a weekly note by the week, so an
        // hour's lateness is nothing; the cursor walks every workspace across ticks.
        name: 'lifecycle-email-dispatch',
        pattern: '19 * * * *',
        description: 'Queue the session reminders and weekly progress notes that are due (Phase 7.2).',
        defaultPayload: {},
    },
];

/**
 * The exporter's own schedule (Phase 6.2): the same two-minute heartbeat, on ITS queue, registered by the exporter at
 * boot (`scripts/exporter.ts`), so a quiet export queue still gives it a job to complete and its key stays fresh.
 */
export const EXPORTER_SCHEDULES: readonly ScheduleDefinition[] = [
    {
        name: 'heartbeat',
        pattern: '*/2 * * * *',
        description: 'Give the exporter a job to complete on a quiet export queue; completing it refreshes the exporter heartbeat key.',
        defaultPayload: {},
    },
];
