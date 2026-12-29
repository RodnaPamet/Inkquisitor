/**
 * Continuity's rows (Phase 4.2, D28): the nightly check's state and runs, the
 * registries (threads and their proposals), propagation debt (stale flags),
 * and the fact reads the checks make. Every method takes the caller's
 * transaction and filters by workspace, except DISCOVERY, which the nightly
 * dispatcher makes through `runWithoutRls` (reason `continuity-discovery`) and
 * which returns ids only.
 *
 * A thread's and a proposal's text are encrypted (the manifest); their writers
 * here are called only with text the continuity sanitisers returned
 * (`encrypted-field-sanitiser-coverage`). Facts are written in
 * `source.repository.ts`; proposals to invalidate one in `fact-layer.repository.ts`.
 */
import { Prisma, type BibleElementKind, type PrismaClient } from '@prisma/client';
import { UNKNOWN_KINDS } from '@/lib/bible/kinds';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import type { ContinuityOutcome, ContinuityRunStatus, SelectionReason } from '@/lib/continuity/vocabulary';

type Db = PrismaTx;

// ─── The nightly check ─────────────────────────────────────────────

const CHECK_SELECT = { id: true, bookId: true, coveredThrough: true, passTarget: true, passCursor: true, lastRunAt: true, lastOutcome: true, pageFailures: true, parkedSubjects: true, passedOver: true, passedOverCut: true, newFactsUnchecked: true } as const satisfies Prisma.ContinuityCheckSelect;
export type ContinuityCheckRow = Prisma.ContinuityCheckGetPayload<{ select: typeof CHECK_SELECT }>;

export const ContinuityCheckRepository = {
    async find(db: Db, workspaceId: string, bookId: string): Promise<ContinuityCheckRow | null> {
        return db.continuityCheck.findFirst({ where: { workspaceId, bookId }, select: CHECK_SELECT });
    },
    async ensure(db: Db, workspaceId: string, bookId: string): Promise<ContinuityCheckRow> {
        return db.continuityCheck.upsert({ where: { workspaceId_bookId: { workspaceId, bookId } }, create: { workspaceId, bookId }, update: {}, select: CHECK_SELECT });
    },
    async save(
        db: Db,
        workspaceId: string,
        bookId: string,
        data: {
            coveredThrough?: Date | null;
            passTarget: Date | null;
            passCursor: string | null;
            lastRunAt: Date;
            lastOutcome: ContinuityOutcome;
            pageFailures?: number;
            parkedSubjects?: number;
            /** 4.H-b (D32): the subjects passed over and outstanding, and whether more were than the list holds. */
            passedOver?: string[];
            passedOverCut?: boolean;
            /** K2: facts new to the pass that no answered call held, so far. */
            newFactsUnchecked?: number;
        },
    ): Promise<void> {
        await db.continuityCheck.updateMany({ where: { workspaceId, bookId }, data });
    },
};

const RUN_SELECT = {
    id: true,
    bookId: true,
    status: true,
    outcome: true,
    passTarget: true,
    factsRead: true,
    ruleProposals: true,
    deepProposals: true,
    subjectsCovered: true,
    subjectsRemaining: true,
    callsMade: true,
    costMicroUsd: true,
    metrics: true,
    nightKey: true,
    createdAt: true,
    startedAt: true,
    finishedAt: true,
} as const satisfies Prisma.ContinuityRunSelect;
export type ContinuityRunRow = Prisma.ContinuityRunGetPayload<{ select: typeof RUN_SELECT }>;

export const ContinuityRunRepository = {
    /**
     * D35 addendum B: does the deep check still have work in this workspace THIS night — a run of the night queued or
     * running? Read under the ledger's spend lock (the night's halves). A run that has ended (DONE, STOPPED, SKIPPED,
     * FAILED) does nothing more tonight, and a book not queued by the night's dispatch waits for the next night, so
     * neither holds the draft reading to its half. Bounded: one row.
     */
    async liveTonight(db: Db, workspaceId: string, nightKey: string): Promise<boolean> {
        const row = await db.continuityRun.findFirst({ where: { workspaceId, nightKey, status: { in: ['QUEUED', 'RUNNING'] } }, select: { id: true } });
        return row !== null;
    },
    /** A QUEUED run for the night `nightKey` names (4.H-a: one a book a night, the partial unique index answering P2002). */
    async create(db: Db, workspaceId: string, bookId: string, nightKey: string | null = null): Promise<{ id: string }> {
        return db.continuityRun.create({ data: { workspaceId, bookId, status: 'QUEUED', nightKey }, select: { id: true } });
    },
    async find(db: Db, workspaceId: string, id: string): Promise<ContinuityRunRow | null> {
        return db.continuityRun.findFirst({ where: { workspaceId, id }, select: RUN_SELECT });
    },
    /** A book's newest runs (the Continuity page's "last checked"; tests). */
    async listForBook(db: Db, workspaceId: string, bookId: string, take: number): Promise<ContinuityRunRow[]> {
        return db.continuityRun.findMany({ where: { workspaceId, bookId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take, select: RUN_SELECT });
    },
    /** The book's newest run that has finished (DONE, STOPPED, SKIPPED or FAILED). */
    async lastFinished(db: Db, workspaceId: string, bookId: string): Promise<ContinuityRunRow | null> {
        return db.continuityRun.findFirst({ where: { workspaceId, bookId, finishedAt: { not: null } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: RUN_SELECT });
    },
    /**
     * KC2: the newest finished run that READ the book's facts and compared them (its rule sweep ran: `rulePairsCompared`
     * is written with it, `factsRead` before it). A night skipped or lost compared nothing, so what the last one left
     * out still stands and the page must go on saying so.
     */
    async lastCompared(db: Db, workspaceId: string, bookId: string): Promise<Pick<ContinuityRunRow, 'id' | 'factsRead' | 'metrics'> | null> {
        return db.continuityRun.findFirst({
            where: { workspaceId, bookId, finishedAt: { not: null }, factsRead: { gt: 0 } },
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            select: { id: true, factsRead: true, metrics: true },
        });
    },
    /** QUEUED → RUNNING, conditionally; the claim's identity is `startedAt`. */
    async claim(db: Db, workspaceId: string, id: string, at: Date): Promise<boolean> {
        const r = await db.continuityRun.updateMany({ where: { workspaceId, id, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: at } });
        return r.count === 1;
    },
    async finish(
        db: Db,
        workspaceId: string,
        id: string,
        data: {
            status: ContinuityRunStatus;
            outcome: ContinuityOutcome;
            from: ContinuityRunStatus[];
            claim?: Date;
            passTarget?: Date | null;
            counts: { factsRead: number; ruleProposals: number; deepProposals: number; subjectsCovered: number; subjectsRemaining: number; callsMade: number };
            promptVersion?: string | null;
            metrics: Prisma.InputJsonValue;
            at: Date;
        },
    ): Promise<boolean> {
        const r = await db.continuityRun.updateMany({
            where: { workspaceId, id, status: { in: data.from }, ...(data.claim ? { startedAt: data.claim } : {}) },
            data: {
                status: data.status,
                outcome: data.outcome,
                ...(data.passTarget !== undefined ? { passTarget: data.passTarget } : {}),
                ...data.counts,
                ...(data.promptVersion !== undefined ? { promptVersion: data.promptVersion } : {}),
                metrics: data.metrics,
                finishedAt: data.at,
            },
        });
        return r.count === 1;
    },
    /** A book's live runs with no sign of life since `staleBefore` (a lost job or a dead worker): ended STOPPED CLAIM_EXPIRED, resumable. */
    async expireStale(db: Db, workspaceId: string, bookId: string, staleBefore: Date, at: Date): Promise<number> {
        const r = await db.continuityRun.updateMany({
            where: { workspaceId, bookId, status: { in: ['QUEUED', 'RUNNING'] }, createdAt: { lte: staleBefore } },
            data: { status: 'STOPPED', outcome: 'CLAIM_EXPIRED', finishedAt: at },
        });
        return r.count;
    },
    /** Is the run still RUNNING under this claim (its worker has not been given up for lost)? */
    async holds(db: Db, workspaceId: string, id: string, claim: Date): Promise<boolean> {
        return (await db.continuityRun.findFirst({ where: { workspaceId, id, status: 'RUNNING', startedAt: claim }, select: { id: true } })) !== null;
    },
    /** What a call cost, counted in its own transaction whatever becomes of the run. */
    async addCost(db: Db, workspaceId: string, id: string, costMicroUsd: number): Promise<void> {
        if (costMicroUsd <= 0) return;
        await db.continuityRun.updateMany({ where: { workspaceId, id }, data: { costMicroUsd: { increment: BigInt(Math.round(costMicroUsd)) } } });
    },
};

// ─── Why the deep calls held what they did (reasoning roadmap I4) ──

/** The selection of one subject that did not go whole, as its answered call stores it: ids, codes and counts only. */
export interface SelectionSubjectInsert {
    subjectKey: string;
    newFacts: number;
    factsSent: number;
    factsOmitted: number;
    pairsShown: number;
    pairsOmitted: number;
    reasons: SelectionReason[];
    pairsCut: boolean;
}

/** One witness pair the selector placed, and whether the answered call held both of its facts. */
export interface SelectionPairInsert {
    subjectKey: string;
    newFactId: string;
    oldFactId: string;
    shown: boolean;
}

const SELECTION_SUBJECT_SELECT = { runId: true, subjectKey: true, newFacts: true, factsSent: true, factsOmitted: true, pairsShown: true, pairsOmitted: true, reasons: true, pairsCut: true, createdAt: true } as const satisfies Prisma.ContinuitySelectionSubjectSelect;
export type SelectionSubjectRow = Prisma.ContinuitySelectionSubjectGetPayload<{ select: typeof SELECTION_SUBJECT_SELECT }>;
const SELECTION_PAIR_SELECT = { subjectKey: true, newFactId: true, oldFactId: true, shown: true } as const satisfies Prisma.ContinuitySelectionPairSelect;
export type SelectionPairRow = Prisma.ContinuitySelectionPairGetPayload<{ select: typeof SELECTION_PAIR_SELECT }>;

export const ContinuitySelectionRepository = {
    /**
     * The run's selection replaces the book's: every EARLIER run's rows are deleted, then these of this run's written
     * (none, for an answered call that held no oversized subject). Called by each deep call the model answered, in the
     * transaction that saves its page, so a run's rows add up call by call and are lost with no later crash.
     */
    async replace(db: Db, workspaceId: string, bookId: string, runId: string, data: { subjects: readonly SelectionSubjectInsert[]; pairs: readonly SelectionPairInsert[]; at: Date }): Promise<void> {
        await db.continuitySelectionPair.deleteMany({ where: { workspaceId, bookId, runId: { not: runId } } });
        await db.continuitySelectionSubject.deleteMany({ where: { workspaceId, bookId, runId: { not: runId } } });
        if (data.subjects.length > 0) {
            await db.continuitySelectionSubject.createMany({ data: data.subjects.map((s) => ({ ...s, reasons: [...s.reasons], workspaceId, bookId, runId, createdAt: data.at })) });
        }
        if (data.pairs.length > 0) {
            await db.continuitySelectionPair.createMany({ data: data.pairs.map((p) => ({ ...p, workspaceId, bookId, runId, createdAt: data.at })) });
        }
    },
    /** The book's stored subjects (its latest explained run's), by key. Bounded; the caller asks one more to know a cut. */
    async subjectsForBook(db: Db, workspaceId: string, bookId: string, take: number): Promise<SelectionSubjectRow[]> {
        return db.continuitySelectionSubject.findMany({ where: { workspaceId, bookId }, orderBy: [{ subjectKey: 'asc' }, { id: 'asc' }], take, select: SELECTION_SUBJECT_SELECT });
    },
    /** A run's stored pairs, by subject. Bounded; the caller asks one more to know a cut. */
    async pairsForRun(db: Db, workspaceId: string, bookId: string, runId: string, take: number): Promise<SelectionPairRow[]> {
        return db.continuitySelectionPair.findMany({ where: { workspaceId, bookId, runId }, orderBy: [{ subjectKey: 'asc' }, { newFactId: 'asc' }, { oldFactId: 'asc' }], take, select: SELECTION_PAIR_SELECT });
    },
    /** I4.H: the book's stored explanation of one subject (its latest explained run's row), or null. */
    async subjectOfBook(db: Db, workspaceId: string, bookId: string, subjectKey: string): Promise<SelectionSubjectRow | null> {
        return db.continuitySelectionSubject.findFirst({ where: { workspaceId, bookId, subjectKey }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: SELECTION_SUBJECT_SELECT });
    },
    /** I4.H: one subject's stored pairs in a run. Bounded; the caller asks one more to know a cut. */
    async pairsForSubject(db: Db, workspaceId: string, bookId: string, runId: string, subjectKey: string, take: number): Promise<SelectionPairRow[]> {
        return db.continuitySelectionPair.findMany({ where: { workspaceId, bookId, runId, subjectKey }, orderBy: [{ newFactId: 'asc' }, { oldFactId: 'asc' }], take, select: SELECTION_PAIR_SELECT });
    },
};

/**
 * Reasoning roadmap I4.H: the explanations the author dismissed — a subject's order key and the keyed hash of what it
 * explained (`explanationContentKey`), never a row of the explanation, which the next answered run replaces.
 */
export const ContinuityExplanationDismissalRepository = {
    /**
     * Record a dismissal; a repeat is a no-op (INSERT … ON CONFLICT DO NOTHING: two clicks at once never race to a
     * unique violation). Past `max` the book's oldest go first. Returns whether a row was written.
     */
    async dismiss(db: Db, workspaceId: string, bookId: string, data: { subjectKey: string; contentKey: string; dismissedById: string; max: number }): Promise<boolean> {
        const written = await db.continuityExplanationDismissal.createMany({ data: [{ workspaceId, bookId, subjectKey: data.subjectKey, contentKey: data.contentKey, dismissedById: data.dismissedById }], skipDuplicates: true });
        const count = await db.continuityExplanationDismissal.count({ where: { workspaceId, bookId } });
        if (count > data.max) {
            const oldest = await db.continuityExplanationDismissal.findMany({ where: { workspaceId, bookId }, select: { id: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: count - data.max });
            await db.continuityExplanationDismissal.deleteMany({ where: { workspaceId, id: { in: oldest.map((o) => o.id) } } });
        }
        return written.count > 0;
    },
    /** Which of these (subject, content) keys the book dismissed, as `subjectKey\u0000contentKey`. One read, by the unique key. */
    async dismissedOf(db: Db, workspaceId: string, bookId: string, keys: ReadonlyArray<{ subjectKey: string; contentKey: string }>): Promise<Set<string>> {
        if (keys.length === 0) return new Set();
        const rows = await db.continuityExplanationDismissal.findMany({
            where: { workspaceId, bookId, OR: keys.map((k) => ({ subjectKey: k.subjectKey, contentKey: k.contentKey })) },
            select: { subjectKey: true, contentKey: true },
            take: keys.length,
        });
        return new Set(rows.map((r) => `${r.subjectKey}\u0000${r.contentKey}`));
    },
    /** Every dismissal of the book goes (the explanations show again). Returns how many. */
    async clear(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return (await db.continuityExplanationDismissal.deleteMany({ where: { workspaceId, bookId } })).count;
    },
};

/** What discovery hands the dispatcher: ids only. */
export interface DueBook {
    workspaceId: string;
    bookId: string;
}

export const ContinuityDiscovery = {
    /**
     * DISCOVERY (outside RLS, ids only): the live books CHANGED since their last complete deep check — a live fact
     * created (or a book-library source fact confirmed) after the check's `coveredThrough`, or a pass under way —
     * with no live run (one QUEUED or RUNNING since `staleBefore`), SHARED FAIRLY between workspaces: each
     * workspace's books are numbered, and the list is taken in that number's order, so one workspace's hundred books
     * never hold back another's one. Within a workspace (and among workspaces in one round) the book checked least
     * recently comes first: a book stays due while its pass is under way (and, without an evaluation record, for as
     * long as that lasts), so an order fixed by id would hand the same books every night's places and never reach
     * the rest. A book with a run already dispatched for THIS night (`nightKey`, 4.H-a) is never due a second time.
     */
    async listDueBooks(db: PrismaClient, data: { take: number; staleBefore: Date; nightKey: string; workspaceIds?: readonly string[]; retryBefore?: Date }): Promise<DueBook[]> {
        // 4.H-b (D32): a book with subjects passed over and outstanding is due again once its last run is older than
        // `CONTINUITY_PASSED_OVER_RETRY_MS` (the caller's `retryBefore`), changed or not: its next pass retries them.
        const retryBefore = data.retryBefore ?? new Date(0);
        const scope = data.workspaceIds ? Prisma.sql`AND b."workspaceId" = ANY(${[...data.workspaceIds]}::text[])` : Prisma.empty;
        return db.$queryRaw<DueBook[]>(Prisma.sql`
            SELECT "workspaceId", "bookId" FROM (
                SELECT b."workspaceId", b."id" AS "bookId", c."lastRunAt",
                       row_number() OVER (PARTITION BY b."workspaceId" ORDER BY c."lastRunAt" ASC NULLS FIRST, b."id") AS rn
                FROM "Book" b
                LEFT JOIN "ContinuityCheck" c ON c."workspaceId" = b."workspaceId" AND c."bookId" = b."id"
                WHERE b."deletedAt" IS NULL ${scope}
                  AND (c."passTarget" IS NOT NULL
                       OR ((cardinality(c."passedOver") > 0 OR c."passedOverCut") AND c."lastRunAt" < ${retryBefore})
                       OR EXISTS (SELECT 1 FROM "StoryFact" f
                                  WHERE f."workspaceId" = b."workspaceId" AND f."bookId" = b."id" AND f."supersededAt" IS NULL
                                    -- 5.3: a draft fact (SCENE_TEXT) is never canon: the nightly draft reading compares it, and this check
                                    -- reads it only for a book whose author turned that on (D35 addendum A)
                                    AND (f."sourceKind"::text <> 'SCENE_TEXT'
                                         OR EXISTS (SELECT 1 FROM "ContinuitySettings" cs
                                                    WHERE cs."workspaceId" = b."workspaceId" AND cs."bookId" = b."id" AND cs."deepReadsDraft"))
                                    AND f."createdAt" > COALESCE(c."coveredThrough", '-infinity'::timestamp))
                       -- D35 addendum A: the draft reading turned on since the last complete pass, with a draft fact to read
                       OR EXISTS (SELECT 1 FROM "ContinuitySettings" cs
                                  JOIN "StoryFact" f ON f."workspaceId" = cs."workspaceId" AND f."bookId" = cs."bookId"
                                                    AND f."sourceKind"::text = 'SCENE_TEXT' AND f."supersededAt" IS NULL
                                  WHERE cs."workspaceId" = b."workspaceId" AND cs."bookId" = b."id" AND cs."deepReadsDraft"
                                    AND cs."deepReadsDraftSince" > COALESCE(c."coveredThrough", '-infinity'::timestamp))
                       OR EXISTS (SELECT 1 FROM "StoryFact" f
                                  JOIN "Source" s ON s."workspaceId" = f."workspaceId" AND s."id" = f."sourceId"
                                  JOIN "SourceLibrary" l ON l."workspaceId" = s."workspaceId" AND l."id" = s."libraryId"
                                  WHERE f."workspaceId" = b."workspaceId" AND l."bookId" = b."id" AND f."status" = 'CONFIRMED'
                                    AND f."supersededAt" IS NULL AND f."decidedAt" > COALESCE(c."coveredThrough", '-infinity'::timestamp)))
                  AND NOT EXISTS (SELECT 1 FROM "ContinuityRun" r
                                  WHERE r."workspaceId" = b."workspaceId" AND r."bookId" = b."id"
                                    AND r."status" IN ('QUEUED', 'RUNNING') AND r."createdAt" > ${data.staleBefore})
                  -- 4.H-a (#62 item 4): a book that already had a run dispatched for this night is not queued again.
                  AND NOT EXISTS (SELECT 1 FROM "ContinuityRun" r
                                  WHERE r."workspaceId" = b."workspaceId" AND r."bookId" = b."id" AND r."nightKey" = ${data.nightKey})
            ) due
            ORDER BY rn, "lastRunAt" ASC NULLS FIRST, "workspaceId", "bookId"
            LIMIT ${data.take}`);
    },
};

// ─── The book's continuity settings (D35 addendum A) ───────────────

const SETTINGS_SELECT = { deepReadsDraft: true, deepReadsDraftSince: true, updatedAt: true } as const satisfies Prisma.ContinuitySettingsSelect;
/**
 * The pilot report's reads (reasoning roadmap I5.1; `continuity-report.ts`): outside row-level security, counts and
 * codes only — never a statement, a name or a title. Live books of live workspaces, never the sample book.
 */
export const ContinuityReportReads = {
    async finishedRuns(db: Db, workspaceId: string | null, take: number) {
        return db.continuityRun.findMany({
            where: { finishedAt: { not: null }, ...(workspaceId ? { workspaceId } : {}), book: { deletedAt: null, sample: false, workspace: { deletedAt: null } } },
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            take,
            select: { id: true, bookId: true, outcome: true, createdAt: true, factsRead: true, subjectsCovered: true, callsMade: true, costMicroUsd: true, metrics: true },
        });
    },
    /**
     * What the deep check raised (its contradictions, and the draft mismatches it found), by run and status. ONE ANSWER
     * COUNTS ONCE, for the proposal the author answered: its decision wrote an audit row naming it. Setting a fact aside
     * also closes every other open proposal about that fact, with the same person and time on the row; nobody judged
     * those, so they are counted as SETTLED_WITH_ANOTHER. A draft mismatch nobody answered settled by itself: BIBLE_GONE
     * when its bible fact went, DRAFT_CHANGED when the scene stopped saying it.
     */
    async proposalsByRun(db: Db, runIds: readonly string[]): Promise<Array<{ runId: string; status: string; count: number }>> {
        if (runIds.length === 0) return [];
        const runs = [...runIds];
        const rows = await db.$queryRaw<Array<{ runId: string; basis: string; status: string; answered: boolean; count: number }>>(Prisma.sql`
            SELECT p."checkRunId" AS "runId", p."basis", p."status",
                   p."id" IN (SELECT a."entityId" FROM "AuditLog" a
                              WHERE a."workspaceId" IN (SELECT r."workspaceId" FROM "ContinuityRun" r WHERE r."id" = ANY(${runs}::text[]))
                                AND a."action" IN ('STORY_FACT_PROPOSAL_DECIDED', 'DRAFT_MISMATCH_DECIDED') AND a."entityId" IS NOT NULL) AS "answered",
                   count(*)::int AS "count"
            FROM "StoryFactProposal" p
            WHERE p."checkRunId" = ANY(${runs}::text[]) AND p."basis" IN ('DEEP', 'DRAFT')
            GROUP BY 1, 2, 3, 4`);
        const counted = (r: (typeof rows)[number]): string => {
            if (r.basis === 'DEEP') return r.status !== 'PENDING' && !r.answered ? 'SETTLED_WITH_ANOTHER' : r.status;
            if (r.status === 'INVALIDATED') return 'BIBLE_GONE';
            return r.status === 'FIXED' && !r.answered ? 'DRAFT_CHANGED' : r.status;
        };
        return rows.map((r) => ({ runId: r.runId, status: counted(r), count: r.count }));
    },
    async dismissalsByBook(db: Db, bookIds: readonly string[]): Promise<Map<string, number>> {
        if (bookIds.length === 0) return new Map();
        const rows = await db.continuityExplanationDismissal.groupBy({ by: ['bookId'], where: { bookId: { in: [...bookIds] } }, _count: { _all: true } });
        return new Map(rows.map((r) => [r.bookId, r._count._all] as const));
    },
};

export type ContinuitySettingsRow = Prisma.ContinuitySettingsGetPayload<{ select: typeof SETTINGS_SELECT }>;

export const ContinuitySettingsRepository = {
    /** The book's settings, or null (the defaults: the deep check reads the bible only). */
    async find(db: Db, workspaceId: string, bookId: string): Promise<ContinuitySettingsRow | null> {
        return db.continuitySettings.findFirst({ where: { workspaceId, bookId }, select: SETTINGS_SELECT });
    },
    /** Write the book's settings (created on the first save); `since` is when the draft reading was turned on (null: off). */
    async save(db: Db, workspaceId: string, bookId: string, data: { deepReadsDraft: boolean; since: Date | null }): Promise<ContinuitySettingsRow> {
        return db.continuitySettings.upsert({
            where: { workspaceId_bookId: { workspaceId, bookId } },
            create: { workspaceId, bookId, deepReadsDraft: data.deepReadsDraft, deepReadsDraftSince: data.since },
            update: { deepReadsDraft: data.deepReadsDraft, deepReadsDraftSince: data.since },
            select: SETTINGS_SELECT,
        });
    },
};

// ─── Facts as the checks read them ────────────────────────────────

const CHECK_FACT_SELECT = {
    id: true,
    sourceKind: true,
    elementId: true,
    subjectName: true,
    subjectElementId: true,
    predicate: true,
    objectLiteral: true,
    statement: true,
    storyTimeFrom: true,
    storyTimeTo: true,
    statedAt: true,
    createdAt: true,
    decidedAt: true,
} as const satisfies Prisma.StoryFactSelect;
export type CheckFactRow = Prisma.StoryFactGetPayload<{ select: typeof CHECK_FACT_SELECT }>;

const CHECK_DRAFT_FACT_SELECT = { ...CHECK_FACT_SELECT, sceneId: true, dedupeKey: true } as const satisfies Prisma.StoryFactSelect;
/** D35 addendum A: a live DRAFT fact as the deep check reads it — its scene and its claim key beside the fact. */
export type CheckDraftFactRow = Prisma.StoryFactGetPayload<{ select: typeof CHECK_DRAFT_FACT_SELECT }>;

/**
 * Where an explained fact comes from (reasoning roadmap I4.H): the bible entry, the relation (named by its two ends,
 * linked through the end that declares it), the source file, the manuscript scene, or the author's own resolution of a
 * contradiction. A source whose row is gone reads UNKNOWN, never a guess.
 */
export type ExplanationFactSource =
    | { kind: 'ELEMENT'; elementId: string; name: string }
    | { kind: 'RELATION'; elementId: string; fromName: string; toName: string }
    | { kind: 'SOURCE'; filename: string; series: boolean }
    | { kind: 'SCENE'; sceneId: string | null; title: string | null }
    | { kind: 'RESOLUTION' }
    | { kind: 'UNKNOWN' };

export interface LiveExplanationFact {
    /** Null: read from a scene in Recently deleted, whose text is withheld until the scene is restored. */
    statement: string | null;
    subjectName: string;
    predicate: string;
    source: ExplanationFactSource;
    /** KC2: what it says about when it holds; the entry it was read from, which may stand in a story order; and its scene's own time. */
    storyTimeFrom: string | null;
    storyTimeTo: string | null;
    ownerElementId: string | null;
    scene: { storyTime: string | null; beatElementIds: string[] } | null;
}

/** One fact row's source, from the relations its read selected (pure; exported for its unit test). */
export function explanationSourceOf(r: {
    sourceKind: string;
    element: { id: string; name: string } | null;
    relation: { fromElementId: string; from: { name: string }; to: { name: string } } | null;
    source: { filename: string; library: { scope: string } } | null;
    scene: { id: string; title: string | null; deletedAt: Date | null } | null;
}): ExplanationFactSource {
    switch (r.sourceKind) {
        case 'BIBLE_VERSION':
            return r.element ? { kind: 'ELEMENT', elementId: r.element.id, name: r.element.name } : { kind: 'UNKNOWN' };
        case 'RELATION_VERSION':
            return r.relation ? { kind: 'RELATION', elementId: r.relation.fromElementId, fromName: r.relation.from.name, toName: r.relation.to.name } : { kind: 'UNKNOWN' };
        case 'SOURCE_CHUNK':
            return r.source ? { kind: 'SOURCE', filename: r.source.filename, series: r.source.library.scope === 'SERIES' } : { kind: 'UNKNOWN' };
        case 'SCENE_TEXT':
            // A scene in Recently deleted keeps its facts for its restore: named, but not linked (its editor is a 404), and
            // its words withheld (`liveStatements`).
            return r.scene ? { kind: 'SCENE', sceneId: r.scene.deletedAt ? null : r.scene.id, title: r.scene.title } : { kind: 'UNKNOWN' };
        case 'AUTHOR_RESOLUTION':
            return { kind: 'RESOLUTION' };
        default:
            return { kind: 'UNKNOWN' };
    }
}

export const ContinuityFactRepository = {
    /**
     * A book's LIVE facts the continuity checks read: its bible facts, the author's explanations, and the confirmed
     * facts of its OWN library's sources (never a series source's: shared with other books, it is never proposed for
     * invalidation by one of them, 4.1's rule). Linked subjects only (a rule never crosses subjects, and a page is a
     * subject's facts). Bounded; one more is asked so a cut is known.
     *
     * NEWEST ARRIVAL FIRST (reasoning roadmap, 2026-12-13 and 2026-12-24): a cut drops the book's OLDEST facts, never a
     * changed one. A fact ARRIVES when it is written, and a source fact when the author confirms it — the same moment
     * the check calls it new by (`arrivedAt`). Ordered by `createdAt` alone, a source fact read early and confirmed
     * last week was the first one cut, and the pass then covered it unread (`npm run continuity:selection`,
     * `BY_CREATION`, case `s-late-source`; before that the order was by subject, case `b-read-cap`). Ties go by id, so
     * the read is the same whatever order the rows were stored in. The first statement returns ids only; the second
     * reads the rows through Prisma, which decrypts them.
     */
    async listLiveForBook(db: Db, workspaceId: string, bookId: string, bookSourceIds: readonly string[], take: number): Promise<CheckFactRow[]> {
        const ranked = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
            SELECT f."id" FROM "StoryFact" f
            WHERE f."workspaceId" = ${workspaceId} AND f."supersededAt" IS NULL AND f."subjectElementId" IS NOT NULL
              AND ((f."bookId" = ${bookId} AND f."sourceKind"::text IN ('BIBLE_VERSION', 'RELATION_VERSION', 'AUTHOR_RESOLUTION'))
                OR (f."sourceId" = ANY(${[...bookSourceIds]}::text[]) AND f."sourceKind"::text = 'SOURCE_CHUNK' AND f."status"::text = 'CONFIRMED'))
            ORDER BY CASE WHEN f."sourceKind"::text = 'SOURCE_CHUNK' THEN COALESCE(f."decidedAt", f."createdAt") ELSE f."createdAt" END DESC, f."id" COLLATE "C"
            LIMIT ${take}`);
        if (ranked.length === 0) return [];
        const rows = await db.storyFact.findMany({ where: { workspaceId, id: { in: ranked.map((r) => r.id) } }, take: ranked.length, select: CHECK_FACT_SELECT });
        const byId = new Map(rows.map((r) => [r.id, r] as const));
        return ranked.flatMap((r) => byId.get(r.id) ?? []);
    },
    /**
     * D35 addendum A: a book's live DRAFT facts (SCENE_TEXT) the deep check reads beside its bible facts when the author
     * turned that on — linked subjects only, keyed claims only.
     *
     * EACH SUBJECT'S NEWEST `perSubject`, ranked in the query, then NEWEST FIRST over the book, at most `take` (the
     * caller asks one more, so a cut is known): no subject's draft facts take another's room, and a cut drops the book's
     * oldest, never a whole subject by its id. It was ordered by subject id and bounded per subject afterwards, so past
     * the bound the same later subjects were read on no night, and the pass marked their facts covered. The first
     * statement returns ids only; the second reads the rows through Prisma, which decrypts them.
     * `pastSubjectBound` counts the facts the per-subject bound left out, over the subjects read.
     */
    async listLiveDraftForBook(db: Db, workspaceId: string, bookId: string, bounds: { perSubject: number; take: number }): Promise<{ rows: CheckDraftFactRow[]; pastSubjectBound: number }> {
        const ranked = await db.$queryRaw<Array<{ id: string; subjectElementId: string; held: number }>>(Prisma.sql`
            SELECT "id", "subjectElementId", "held" FROM (
                SELECT f."id", f."subjectElementId", f."createdAt",
                       row_number() OVER (PARTITION BY f."subjectElementId" ORDER BY f."createdAt" DESC, f."id") AS rn,
                       (count(*) OVER (PARTITION BY f."subjectElementId"))::int AS "held"
                FROM "StoryFact" f
                -- 5.H-a: a deleted scene's draft facts are kept for its restore, and read by nothing meanwhile.
                JOIN "ManuscriptScene" s ON s."workspaceId" = f."workspaceId" AND s."id" = f."sceneId" AND s."deletedAt" IS NULL
                WHERE f."workspaceId" = ${workspaceId} AND f."bookId" = ${bookId} AND f."sourceKind"::text = 'SCENE_TEXT'
                  AND f."supersededAt" IS NULL AND f."subjectElementId" IS NOT NULL AND f."dedupeKey" IS NOT NULL
            ) ranked
            WHERE rn <= ${bounds.perSubject}
            ORDER BY "createdAt" DESC, "id"
            LIMIT ${bounds.take}`);
        if (ranked.length === 0) return { rows: [], pastSubjectBound: 0 };
        const rows = await db.storyFact.findMany({
            where: { workspaceId, bookId, id: { in: ranked.map((r) => r.id) } },
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            take: ranked.length,
            select: CHECK_DRAFT_FACT_SELECT,
        });
        const held = new Map(ranked.map((r) => [r.subjectElementId, r.held] as const));
        return { rows, pastSubjectBound: [...held.values()].reduce((n, h) => n + Math.max(0, h - bounds.perSubject), 0) };
    },
    /** How many live bible facts a book holds (the Continuity page: zero is "not assessed", rule 6). */
    async countLiveBibleFacts(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.storyFact.count({ where: { workspaceId, bookId, supersededAt: null, sourceKind: { in: ['BIBLE_VERSION', 'RELATION_VERSION', 'AUTHOR_RESOLUTION'] } } });
    },
    /** Which of these facts are still live (a pair is proposed only between two). */
    async liveIds(db: Db, workspaceId: string, ids: readonly string[]): Promise<Set<string>> {
        if (ids.length === 0) return new Set();
        const rows = await db.storyFact.findMany({ where: { workspaceId, id: { in: [...ids] }, supersededAt: null }, take: ids.length, select: { id: true } });
        return new Set(rows.map((r) => r.id));
    },
    /**
     * Reasoning roadmap I4 / I4.H: the explanation's facts as they stand now, each with where it comes from — the bible
     * entry or relation it was read from, the source file, the scene, or the author's own resolution. One read with its
     * relations (a fixed number of statements whatever the population), bounded by the ids asked; a superseded or gone
     * fact is absent. Names and titles only: no field value, quote or note. A fact read from a scene in Recently deleted
     * keeps its source and loses its statement until the scene is restored (5.H-a: a deleted scene's words are read by
     * nothing meanwhile).
     */
    async liveStatements(db: Db, workspaceId: string, ids: readonly string[]): Promise<Map<string, LiveExplanationFact>> {
        if (ids.length === 0) return new Map();
        const rows = await db.storyFact.findMany({
            where: { workspaceId, id: { in: [...ids] }, supersededAt: null },
            take: ids.length,
            select: {
                id: true,
                statement: true,
                subjectName: true,
                predicate: true,
                storyTimeFrom: true,
                storyTimeTo: true,
                sourceKind: true,
                element: { select: { id: true, name: true } },
                relation: { select: { fromElementId: true, from: { select: { name: true } }, to: { select: { name: true } } } },
                source: { select: { filename: true, library: { select: { scope: true } } } },
                scene: { select: { id: true, title: true, deletedAt: true, storyTime: true, beatLinks: { select: { beatElementId: true }, take: 13 } } },
            },
        });
        return new Map(
            rows.map((r) => {
                const withheld = r.sourceKind === 'SCENE_TEXT' && !!r.scene?.deletedAt;
                return [
                    r.id,
                    {
                        statement: withheld ? null : r.statement,
                        subjectName: r.subjectName,
                        predicate: r.predicate,
                        source: explanationSourceOf(r),
                        storyTimeFrom: withheld ? null : r.storyTimeFrom,
                        storyTimeTo: withheld ? null : r.storyTimeTo,
                        ownerElementId: r.sourceKind === 'BIBLE_VERSION' ? (r.element?.id ?? null) : null,
                        scene: r.scene && !withheld ? { storyTime: r.scene.storyTime, beatElementIds: r.scene.beatLinks.map((b) => b.beatElementId) } : null,
                    },
                ] as const;
            }),
        );
    },
    /** A proposal's explanation (the fact the author wrote resolving it). */
    async explanationsFor(db: Db, workspaceId: string, proposalIds: readonly string[]): Promise<Map<string, { id: string; statement: string }>> {
        if (proposalIds.length === 0) return new Map();
        const rows = await db.storyFact.findMany({ where: { workspaceId, resolvesProposalId: { in: [...proposalIds] } }, take: proposalIds.length, select: { id: true, statement: true, resolvesProposalId: true } });
        return new Map(rows.map((r) => [r.resolvesProposalId!, { id: r.id, statement: r.statement }] as const));
    },
};

/** The book's placed elements of the ordered kinds (D25), for the story clock. Bounded; one more is asked. */
export async function placedElementsOf(db: Db, workspaceId: string, bookId: string, take: number) {
    return db.bibleElement.findMany({
        // 12.2: an entry of a kind this version does not know is on no order it can name.
        where: { workspaceId, bookId, orderRank: { not: null }, kind: { notIn: [...UNKNOWN_KINDS] } },
        orderBy: [{ kind: 'asc' }, { orderRank: 'asc' }, { id: 'asc' }],
        take,
        select: { id: true, kind: true, name: true, orderRank: true },
    });
}

// ─── The registries ────────────────────────────────────────────────

const THREAD_SELECT = {
    id: true,
    bookId: true,
    kind: true,
    title: true,
    note: true,
    state: true,
    dropReason: true,
    subjectElementId: true,
    version: true,
    createdAt: true,
    updatedAt: true,
} as const satisfies Prisma.StoryThreadSelect;
export type StoryThreadRow = Prisma.StoryThreadGetPayload<{ select: typeof THREAD_SELECT }>;

export const StoryThreadRepository = {
    async list(db: Db, workspaceId: string, bookId: string, take: number): Promise<StoryThreadRow[]> {
        return db.storyThread.findMany({ where: { workspaceId, bookId }, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take, select: THREAD_SELECT });
    },
    /** A book's OPEN threads, oldest first (what an extraction is shown, to suggest one paid off). Ids, kinds and titles only. */
    async listOpen(db: Db, workspaceId: string, bookId: string, take: number): Promise<Array<{ id: string; kind: string; title: string }>> {
        return db.storyThread.findMany({ where: { workspaceId, bookId, state: 'OPEN' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: { id: true, kind: true, title: true } });
    },
    async count(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.storyThread.count({ where: { workspaceId, bookId } });
    },
    /** Phase 4.4: which of these threads are still OPEN (a continuity question's persist). */
    async openAmong(db: Db, workspaceId: string, bookId: string, ids: readonly string[]): Promise<string[]> {
        if (ids.length === 0) return [];
        const rows = await db.storyThread.findMany({ where: { workspaceId, bookId, id: { in: [...ids] }, state: 'OPEN' }, take: ids.length, select: { id: true } });
        return rows.map((r) => r.id);
    },
    /** Phase 4.4: a book's OPEN threads about these elements (the continuity generator's open threads), oldest first. */
    async listOpenAbout(db: Db, workspaceId: string, bookId: string, elementIds: readonly string[], take: number): Promise<Array<{ id: string; kind: string; title: string; subjectElementId: string | null }>> {
        if (elementIds.length === 0) return [];
        return db.storyThread.findMany({
            where: { workspaceId, bookId, state: 'OPEN', subjectElementId: { in: [...elementIds] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, kind: true, title: true, subjectElementId: true },
        });
    },
    /** Phase 5.3: some of a book's threads by id (a list of thread links names them), in one read. */
    async byIds(db: Db, workspaceId: string, bookId: string, ids: readonly string[]): Promise<StoryThreadRow[]> {
        if (ids.length === 0) return [];
        return db.storyThread.findMany({ where: { workspaceId, bookId, id: { in: [...ids] } }, take: ids.length, select: THREAD_SELECT });
    },
    async find(db: Db, workspaceId: string, bookId: string, id: string): Promise<StoryThreadRow | null> {
        return db.storyThread.findFirst({ where: { workspaceId, bookId, id }, select: THREAD_SELECT });
    },
    /** A new thread. Its title, note and drop reason are `sanitiseThreadForStorage`'s. */
    async create(
        db: Db,
        workspaceId: string,
        data: { bookId: string; kind: string; title: string; note: string | null; state: string; dropReason: string | null; subjectElementId: string | null; createdById: string },
    ): Promise<StoryThreadRow> {
        return db.storyThread.create({
            data: {
                workspaceId,
                bookId: data.bookId,
                kind: data.kind,
                title: data.title,
                note: data.note,
                state: data.state,
                dropReason: data.dropReason,
                subjectElementId: data.subjectElementId,
                createdById: data.createdById,
                updatedById: data.createdById,
            },
            select: THREAD_SELECT,
        });
    },
    /** Change a thread made against `baseVersion` (false when it moved meanwhile). Its title, note and drop reason are `sanitiseThreadForStorage`'s. */
    async update(
        db: Db,
        workspaceId: string,
        id: string,
        baseVersion: number,
        data: { title: string; note: string | null; state: string; dropReason: string | null; subjectElementId: string | null; updatedById: string },
    ): Promise<boolean> {
        const r = await db.storyThread.updateMany({
            where: { workspaceId, id, version: baseVersion },
            data: { title: data.title, note: data.note, state: data.state, dropReason: data.dropReason, subjectElementId: data.subjectElementId, updatedById: data.updatedById, version: { increment: 1 } },
        });
        return r.count === 1;
    },
    /** A thread's state moved by an accepted proposal (a promise paid off), whatever its version, writing no text. */
    async setState(db: Db, workspaceId: string, id: string, data: { state: string; updatedById: string }): Promise<boolean> {
        const r = await db.storyThread.updateMany({ where: { workspaceId, id, state: 'OPEN' }, data: { state: data.state, updatedById: data.updatedById, version: { increment: 1 } } });
        return r.count === 1;
    },
    async remove(db: Db, workspaceId: string, id: string, baseVersion: number): Promise<boolean> {
        const r = await db.storyThread.deleteMany({ where: { workspaceId, id, version: baseVersion } });
        return r.count === 1;
    },
};

const THREAD_PROPOSAL_SELECT = {
    id: true,
    bookId: true,
    op: true,
    kind: true,
    title: true,
    proposedState: true,
    threadId: true,
    bibleVersionId: true,
    relationVersionId: true,
    quote: true,
    subjectElementId: true,
    flags: true,
    status: true,
    createdAt: true,
} as const satisfies Prisma.StoryThreadProposalSelect;
export type StoryThreadProposalRow = Prisma.StoryThreadProposalGetPayload<{ select: typeof THREAD_PROPOSAL_SELECT }>;

export interface ThreadProposalInsert {
    bookId: string;
    op: 'NEW_THREAD' | 'SET_STATE';
    kind: string;
    title: string | null;
    proposedState: string;
    threadId: string | null;
    extractionId: string;
    bibleVersionId: string | null;
    relationVersionId: string | null;
    quote: string;
    quoteStart: number;
    quoteEnd: number;
    subjectElementId: string | null;
    dedupeKey: string;
    flags: string[];
}

export const StoryThreadProposalRepository = {
    /** Raise proposals, one per claim in a book, ever (a claim already proposed, decided or not, is skipped). Text is `sanitiseThreadProposalForStorage`'s. */
    async raise(db: Db, workspaceId: string, rows: readonly ThreadProposalInsert[]): Promise<number> {
        if (rows.length === 0) return 0;
        const r = await db.storyThreadProposal.createMany({
            data: rows.map((x) => ({
                workspaceId,
                bookId: x.bookId,
                op: x.op,
                kind: x.kind,
                title: x.title,
                proposedState: x.proposedState,
                threadId: x.threadId,
                extractionId: x.extractionId,
                bibleVersionId: x.bibleVersionId,
                relationVersionId: x.relationVersionId,
                quote: x.quote,
                quoteStart: x.quoteStart,
                quoteEnd: x.quoteEnd,
                subjectElementId: x.subjectElementId,
                dedupeKey: x.dedupeKey,
                flags: x.flags,
            })),
            skipDuplicates: true,
        });
        return r.count;
    },
    async listPending(db: Db, workspaceId: string, bookId: string, take: number): Promise<StoryThreadProposalRow[]> {
        return db.storyThreadProposal.findMany({ where: { workspaceId, bookId, status: 'PENDING' }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take, select: THREAD_PROPOSAL_SELECT });
    },
    async countPending(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.storyThreadProposal.count({ where: { workspaceId, bookId, status: 'PENDING' } });
    },
    async find(db: Db, workspaceId: string, bookId: string, id: string): Promise<StoryThreadProposalRow | null> {
        return db.storyThreadProposal.findFirst({ where: { workspaceId, bookId, id }, select: THREAD_PROPOSAL_SELECT });
    },
    /** Decide a PENDING proposal, once; an accepted new thread names the thread it created. */
    async decide(db: Db, workspaceId: string, id: string, data: { status: 'ACCEPTED' | 'REJECTED'; decidedById: string; at: Date; threadId?: string }): Promise<boolean> {
        const r = await db.storyThreadProposal.updateMany({
            where: { workspaceId, id, status: 'PENDING' },
            data: { status: data.status, decidedById: data.decidedById, decidedAt: data.at, threadId: data.threadId ?? undefined },
        });
        return r.count === 1;
    },
    /** Settle the other pending pay-offs of a thread just closed: there is nothing left for them to change. */
    async rejectOpenForThread(db: Db, workspaceId: string, threadId: string, data: { decidedById: string; at: Date }): Promise<number> {
        const r = await db.storyThreadProposal.updateMany({ where: { workspaceId, threadId, op: 'SET_STATE', status: 'PENDING' }, data: { status: 'REJECTED', decidedById: data.decidedById, decidedAt: data.at } });
        return r.count;
    },
};

// ─── Propagation debt ──────────────────────────────────────────────

const STALE_SELECT = {
    id: true,
    bookId: true,
    elementId: true,
    upstreamElementId: true,
    basis: true,
    citedVersionId: true,
    baseVersionId: true,
    upstreamVersionId: true,
    downstreamVersionNumber: true,
    status: true,
    raisedAt: true,
} as const satisfies Prisma.StaleFlagSelect;
export type StaleFlagRow = Prisma.StaleFlagGetPayload<{ select: typeof STALE_SELECT }>;

export const StaleFlagRepository = {
    /** A book's flags still OPEN, newest first (the caller drops those their entry's save has cleared). One more is asked. */
    async listOpen(db: Db, workspaceId: string, bookId: string, take: number, leaveOutKinds: readonly BibleElementKind[] = []): Promise<StaleFlagRow[]> {
        // 12.2: a flag whose entry, or whose change, is of a kind this version does not know cannot be shown.
        const known = leaveOutKinds.length > 0 ? { element: { kind: { notIn: [...leaveOutKinds] } }, upstreamElement: { kind: { notIn: [...leaveOutKinds] } } } : {};
        return db.staleFlag.findMany({ where: { workspaceId, bookId, status: 'OPEN', ...known }, orderBy: [{ raisedAt: 'desc' }, { id: 'asc' }], take, select: STALE_SELECT });
    },
    async find(db: Db, workspaceId: string, bookId: string, id: string): Promise<StaleFlagRow | null> {
        return db.staleFlag.findFirst({ where: { workspaceId, bookId, id }, select: STALE_SELECT });
    },
    /** The newest version number of each of these elements that is not a reorder (a save of it clears its flags). */
    async newestContentVersions(db: Db, workspaceId: string, elementIds: readonly string[]): Promise<Map<string, number>> {
        if (elementIds.length === 0) return new Map();
        const rows = await db.bibleEntryVersion.groupBy({
            by: ['elementId'],
            where: { workspaceId, elementId: { in: [...elementIds] }, movedInOrder: false },
            _max: { versionNumber: true },
            orderBy: { elementId: 'asc' },
            take: elementIds.length,
        });
        return new Map(rows.map((r) => [r.elementId, r._max.versionNumber ?? 0] as const));
    },
    async dismiss(db: Db, workspaceId: string, id: string, data: { dismissedById: string; at: Date }): Promise<boolean> {
        const r = await db.staleFlag.updateMany({ where: { workspaceId, id, status: 'OPEN' }, data: { status: 'DISMISSED', dismissedAt: data.at, dismissedById: data.dismissedById } });
        return r.count === 1;
    },
    /** The nightly sweep: flags a save of their entry has already cleared (read) are written CLEARED, so lists stay short. */
    async markCleared(db: Db, workspaceId: string, ids: readonly string[]): Promise<number> {
        if (ids.length === 0) return 0;
        const r = await db.staleFlag.updateMany({ where: { workspaceId, id: { in: [...ids] }, status: 'OPEN' }, data: { status: 'CLEARED' } });
        return r.count;
    },
};

/** The answers a stale entry's versions cite (`sourceAnswerIds`), with what each answered question was about. Bounded. */
export async function citedAnswersOf(db: Db, workspaceId: string, bookId: string, elementId: string, take: number): Promise<Array<{ answerId: string; questionElementId: string; questionRelationId: string | null; aboutPending: boolean }>> {
    const versions = await db.bibleEntryVersion.findMany({ where: { workspaceId, bookId, elementId, NOT: { sourceAnswerIds: { isEmpty: true } } }, orderBy: { versionNumber: 'desc' }, take, select: { sourceAnswerIds: true } });
    const ids = [...new Set(versions.flatMap((v) => v.sourceAnswerIds))].slice(0, take * 4);
    if (ids.length === 0) return [];
    const answers = await db.answer.findMany({ where: { workspaceId, id: { in: ids } }, take: ids.length, select: { id: true, question: { select: { elementId: true, relationId: true, aboutPending: true } } } });
    return answers.map((a) => ({ answerId: a.id, questionElementId: a.question.elementId, questionRelationId: a.question.relationId, aboutPending: a.question.aboutPending }));
}

/** The fields of an element set by accepted proposals that cite these answers (a stale entry's fields a change may touch). */
export async function acceptedFieldsCiting(db: Db, workspaceId: string, elementId: string, answerIds: readonly string[], take: number): Promise<string[]> {
    if (answerIds.length === 0) return [];
    const rows = await db.enrichmentProposal.findMany({
        where: { workspaceId, elementId, status: { in: ['ACCEPTED', 'EDITED_ACCEPTED'] }, citations: { some: { answerId: { in: [...answerIds] } } } },
        take,
        select: { fieldKey: true },
    });
    return [...new Set(rows.map((r) => r.fieldKey).filter((k): k is string => !!k))];
}

/**
 * A book's "decide later" answers (Phase 4.2: they feed the open questions), newest first: each answer's question,
 * and every revision of those questions' answers (the caller keeps a question only while its LATEST answer is still
 * DECIDE_LATER). Bounded; one more is asked.
 */
export async function decideLaterAnswersOf(db: Db, workspaceId: string, bookId: string, take: number) {
    const rows = await db.answer.findMany({
        where: { workspaceId, status: 'DECIDE_LATER', question: { bookId, aboutPending: false } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take,
        select: { id: true, questionId: true, revision: true, sessionId: true, createdAt: true, question: { select: { id: true, elementId: true, relationId: true, pairElementId: true, targetsFieldKeys: true, text: true, generator: true, angle: true } } },
    });
    const questionIds = [...new Set(rows.map((r) => r.questionId))];
    const revisions = questionIds.length === 0 ? [] : await db.answer.findMany({ where: { workspaceId, questionId: { in: questionIds } }, orderBy: { revision: 'desc' }, take: questionIds.length * 21, select: { questionId: true, revision: true, status: true } });
    return { rows, revisions };
}
