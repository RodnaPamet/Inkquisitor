/**
 * EXPORTS (Phase 6.2, D39): the export rows, their recorded versions (snapshots) and the book's cover images.
 * Workspace-scoped: every query runs inside `runInWorkspaceContext` (the `workspace_isolation` policy) AND filters by
 * `workspaceId`; the retention's cross-workspace discovery (`listExpiredWorkspaces`, `listExpired`) reads ids only,
 * under its closed bypass. No authorization here (the usecase asks first). Every list is bounded.
 *
 * The ONE writer of the three tables' encrypted columns (`ExportSnapshot.payload`, `Export.fileKey` and
 * `validationMessages`, `ExportCover.fileKey`): `ExportSnapshotRepository.create`, `ExportFileRepository.markReady`,
 * `ExportCoverRepository.create` (the encrypted-field guard holds it).
 */
import type { ExportKind, ExportSnapshotKind, Prisma } from '@prisma/client';
import { SHIPPED_GAME_KINDS, UNKNOWN_KINDS } from '@/lib/bible/kinds';
import { COVERS_KEPT_PER_BOOK_MAX, EXPORT_QUEUED_STALE_MS, EXPORT_RUNNING_STALE_MS, SPEC_KINDS } from '@/lib/export/options';

type Db = Prisma.TransactionClient;

/** The stale rule's two edges at `now`: a QUEUED row made before the first, a RUNNING one started before the second, is lost. */
function inFlightEdges(now: Date): { queuedEdge: Date; runningEdge: Date } {
    return { queuedEdge: new Date(now.getTime() - EXPORT_QUEUED_STALE_MS), runningEdge: new Date(now.getTime() - EXPORT_RUNNING_STALE_MS) };
}

/**
 * `effectiveExportState`'s stale rule as a filter: a QUEUED row past `EXPORT_QUEUED_STALE_MS` since it was made, a
 * RUNNING one past `EXPORT_RUNNING_STALE_MS` since it started (or was made, when it never says). `stale: false` is
 * every in-flight row the rule leaves live.
 */
function inFlightWhere(now: Date, stale: boolean): Prisma.ExportWhereInput {
    const { queuedEdge, runningEdge } = inFlightEdges(now);
    return stale
        ? {
              OR: [
                  { status: 'QUEUED', createdAt: { lt: queuedEdge } },
                  { status: 'RUNNING', startedAt: { lt: runningEdge } },
                  { status: 'RUNNING', startedAt: null, createdAt: { lt: runningEdge } },
              ],
          }
        : {
              OR: [
                  { status: 'QUEUED', createdAt: { gte: queuedEdge } },
                  { status: 'RUNNING', startedAt: { gte: runningEdge } },
                  { status: 'RUNNING', startedAt: null, createdAt: { gte: runningEdge } },
              ],
          };
}

export const EXPORT_SELECT = {
    id: true,
    bookId: true,
    kind: true,
    status: true,
    options: true,
    snapshotId: true,
    coverId: true,
    coverGone: true,
    fromMilestone: true,
    rebuildOfId: true,
    requestedById: true,
    failureReason: true,
    validation: true,
    storeReady: true,
    storeReadyReasons: true,
    objectKey: true,
    fileName: true,
    contentType: true,
    sizeBytes: true,
    sha256: true,
    scanStatus: true,
    pages: true,
    warnings: true,
    uncoveredGlyphs: true,
    inkBlanks: true,
    windowsReservedQuestIds: true,
    windowsReservedNames: true,
    durationMs: true,
    startedAt: true,
    finishedAt: true,
    expiresAt: true,
    createdAt: true,
    /** When its recorded version was last named by an export (it is kept `EXPORT_SNAPSHOT_RETENTION_DAYS` from then, #88). */
    snapshot: { select: { lastUsedAt: true } },
} as const satisfies Prisma.ExportSelect;

export type ExportRow = Prisma.ExportGetPayload<{ select: typeof EXPORT_SELECT }>;

export interface ReadyWrite {
    objectKey: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    sha256: string;
    scanStatus: string;
    fileKey: string;
    validation: Prisma.InputJsonValue | null;
    validationMessages: string | null;
    storeReady: boolean;
    storeReadyReasons: string[];
    pages: number | null;
    /** Non-failing warnings (codes) and, with GLYPHS_NOT_COVERED, the count (6.H-b). */
    warnings: string[];
    uncoveredGlyphs: number | null;
    /** 12.9: the blanks a game's ink source holds; null for every other kind. */
    inkBlanks?: number | null;
    /** 12.9, with WINDOWS_RESERVED_NAME: the quests whose file Windows cannot open, by id. */
    windowsReservedQuestIds?: readonly string[];
    /** Beside each id, the device name its file holds in this export (`con`), one of Windows' names in lower case. */
    windowsReservedNames?: readonly string[];
    durationMs: number;
    finishedAt: Date;
    expiresAt: Date;
}

export const ExportFileRepository = {
    create(
        db: Db,
        workspaceId: string,
        input: {
            bookId: string;
            kind: ExportKind;
            options: Prisma.InputJsonValue;
            requestedById: string;
            coverId: string | null;
            /** The cover the export it rebuilds carried was deleted (owner decision 2026-12-22): `coverId` is then null. */
            coverGone?: boolean;
            /** 12.9: asked from a milestone (its recorded version is then `snapshotId`, named at the request). */
            fromMilestone?: boolean;
            snapshotId: string | null;
            rebuildOfId: string | null;
        },
    ) {
        return db.export.create({
            data: {
                workspaceId,
                bookId: input.bookId,
                kind: input.kind,
                options: input.options,
                requestedById: input.requestedById,
                coverId: input.coverId,
                coverGone: input.coverGone ?? false,
                fromMilestone: input.fromMilestone ?? false,
                snapshotId: input.snapshotId,
                rebuildOfId: input.rebuildOfId,
            },
            select: EXPORT_SELECT,
        });
    },

    find(db: Db, workspaceId: string, bookId: string, id: string): Promise<ExportRow | null> {
        return db.export.findFirst({ where: { workspaceId, bookId, id }, select: EXPORT_SELECT });
    },

    /** The row by id alone, with its file key (the build and the download; the key is decrypted by the extension). */
    findWithKey(db: Db, workspaceId: string, id: string) {
        return db.export.findFirst({ where: { workspaceId, id }, select: { ...EXPORT_SELECT, fileKey: true } });
    },

    /**
     * The FAILED `COVER_GONE` rebuild of `rebuildOfId` already written, if there is one: a rebuild of an export whose
     * cover is gone writes that row once, and every later rebuild of it answers the same row (the final review's
     * exports-4). Read under the book's request lock, which every rebuild takes first.
     */
    findCoverGoneRebuild(db: Db, workspaceId: string, bookId: string, rebuildOfId: string): Promise<ExportRow | null> {
        return db.export.findFirst({
            where: { workspaceId, bookId, rebuildOfId, status: 'FAILED', failureReason: 'COVER_GONE', coverGone: true },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: EXPORT_SELECT,
        });
    },

    /** The book's exports, newest first (`take` + 1 read by the caller names a cut). */
    list(db: Db, workspaceId: string, bookId: string, take: number): Promise<ExportRow[]> {
        return db.export.findMany({ where: { workspaceId, bookId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: EXPORT_SELECT, take });
    },

    /** Validation sentences of the listed exports (encrypted; decrypted by the extension). */
    messagesOf(db: Db, workspaceId: string, ids: readonly string[]) {
        return db.export.findMany({ where: { workspaceId, id: { in: [...ids] }, validationMessages: { not: null } }, select: { id: true, validationMessages: true }, take: ids.length });
    },

    /**
     * Serialise the book's export requests (and rebuilds) to commit: the in-flight bound counts and then inserts, and
     * under READ COMMITTED two requests that both counted four would both insert (review of 6.2). Taken first in the
     * request's transaction, before the count.
     */
    async lockRequests(db: Db, bookId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'export-requests:' + bookId}))`;
    },

    /**
     * Serialise the WORKSPACE's export requests and rebuilds to commit (A-59): the workspace's in-flight bound counts
     * across its books and then inserts. Taken BEFORE the book's `lockRequests`, always (no path takes it after one).
     */
    async lockWorkspaceRequests(db: Db, workspaceId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'export-requests-workspace:' + workspaceId}))`;
    },

    /** The book's exports queued or running and not yet past the stale rule (the in-flight bound counts them). */
    countInFlight(db: Db, workspaceId: string, bookId: string, now: Date): Promise<number> {
        return db.export.count({ where: { workspaceId, bookId, ...inFlightWhere(now, false) } });
    },

    /**
     * The workspace's exports queued or running, EVERY book's, under the same stale rule (A-59). Not a `count` in the
     * caller's transaction: there a collaborator sees only its granted books' rows (the RESTRICTIVE `book_scope` on
     * `Export`), so a co-author would be held to the bound by its own books alone. The SECURITY DEFINER function
     * `export_workspace_in_flight` (migration 20261223020100) counts the bound workspace's rows in this same
     * transaction (no second connection while the workspace's lock is held), answers one integer, and refuses any
     * workspace but the bound one.
     */
    async countInFlightInWorkspace(db: Db, workspaceId: string, now: Date): Promise<number> {
        const { queuedEdge, runningEdge } = inFlightEdges(now);
        const [row] = await db.$queryRaw<Array<{ n: number }>>`
            SELECT export_workspace_in_flight(${workspaceId}, ${queuedEdge}::timestamp, ${runningEdge}::timestamp) AS "n"`;
        return Number(row.n);
    },

    /** Workspaces holding an export its exporter lost (ids only; the retention's discovery). */
    async listStaleWorkspaces(db: Db, now: Date, take: number): Promise<string[]> {
        const rows = await db.export.groupBy({ by: ['workspaceId'], where: inFlightWhere(now, true), orderBy: { workspaceId: 'asc' }, take });
        return rows.map((r) => r.workspaceId);
    },

    /** A workspace's exports its exporter lost, oldest first (ids, the book and the kind only). */
    listStale(db: Db, workspaceId: string, now: Date, take: number) {
        return db.export.findMany({
            where: { workspaceId, ...inFlightWhere(now, true) },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, bookId: true, kind: true },
            take,
        });
    },

    /** A lost export (still past the stale rule) → FAILED INTERRUPTED, as it already reads. */
    async markInterrupted(db: Db, workspaceId: string, id: string, now: Date): Promise<boolean> {
        const r = await db.export.updateMany({ where: { workspaceId, id, ...inFlightWhere(now, true) }, data: { status: 'FAILED', failureReason: 'INTERRUPTED', finishedAt: now } });
        return r.count === 1;
    },

    /** QUEUED → RUNNING, only if still QUEUED (of two exporters, one claims it). */
    async claim(db: Db, workspaceId: string, id: string, now: Date): Promise<boolean> {
        const r = await db.export.updateMany({ where: { workspaceId, id, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: now } });
        return r.count === 1;
    },

    async setSnapshot(db: Db, workspaceId: string, id: string, snapshotId: string): Promise<boolean> {
        const r = await db.export.updateMany({ where: { workspaceId, id, status: 'RUNNING' }, data: { snapshotId } });
        return r.count === 1;
    },

    /**
     * Serialise the READY step of the book's exports of one kind to commit. `expireOlderOfKind` only sees exports
     * already READY when its statement starts, so two builds of a kind finishing together each missed the other and
     * both were kept (review of 6.2). Taken first in the READY transaction.
     */
    async lockKind(db: Db, bookId: string, kind: ExportKind): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'export-kind:' + bookId + ':' + kind}))`;
    },

    /**
     * RUNNING → READY with its file, only if still RUNNING and its recorded version still stands: the scene purge
     * deletes a version holding a purged scene (its `snapshotId` set NULL), and a build that read it before then must
     * not keep that text for another 30 days (review of 6.2).
     */
    async markReady(db: Db, workspaceId: string, id: string, w: ReadyWrite): Promise<boolean> {
        const r = await db.export.updateMany({
            where: { workspaceId, id, status: 'RUNNING', snapshotId: { not: null } },
            data: {
                status: 'READY',
                objectKey: w.objectKey,
                fileName: w.fileName,
                contentType: w.contentType,
                sizeBytes: w.sizeBytes,
                sha256: w.sha256,
                scanStatus: w.scanStatus,
                fileKey: w.fileKey,
                validation: w.validation ?? undefined,
                validationMessages: w.validationMessages,
                storeReady: w.storeReady,
                storeReadyReasons: w.storeReadyReasons,
                pages: w.pages,
                warnings: w.warnings,
                uncoveredGlyphs: w.uncoveredGlyphs,
                inkBlanks: w.inkBlanks ?? null,
                windowsReservedQuestIds: [...(w.windowsReservedQuestIds ?? [])],
                windowsReservedNames: [...(w.windowsReservedNames ?? [])],
                durationMs: w.durationMs,
                finishedAt: w.finishedAt,
                expiresAt: w.expiresAt,
            },
        });
        return r.count === 1;
    },

    /** QUEUED or RUNNING → FAILED with its reason (and what the build learned: its validation, its duration). */
    async markFailed(db: Db, workspaceId: string, id: string, failureReason: string, finishedAt: Date, durationMs: number | null): Promise<boolean> {
        const r = await db.export.updateMany({
            where: { workspaceId, id, status: { in: ['QUEUED', 'RUNNING'] } },
            data: { status: 'FAILED', failureReason, finishedAt, durationMs },
        });
        return r.count === 1;
    },

    /**
     * A newer export of the kind is ready: every older ready one of the book IN ITS GROUP is due now (D39: the newest is
     * kept). The group is the kind for an export of the book as it stands. A spec made FROM A MILESTONE (12.9; owner,
     * 2026-12-30) is a group of its own with the other specs of the same recorded version (`snapshotId`, which is how a
     * row names its milestone: the row holds no milestone id, and two milestones of one version give the same bytes),
     * so a spec of the game now never makes a milestone's due, nor the other way round, nor one milestone's another's.
     */
    async expireOlderOfKind(db: Db, workspaceId: string, bookId: string, kind: ExportKind, newer: { id: string; fromMilestone: boolean; snapshotId: string }, now: Date): Promise<number> {
        const r = await db.export.updateMany({
            where: {
                workspaceId,
                bookId,
                kind,
                status: 'READY',
                id: { not: newer.id },
                expiresAt: { gt: now },
                fromMilestone: newer.fromMilestone,
                ...(newer.fromMilestone ? { snapshotId: newer.snapshotId } : {}),
            },
            data: { expiresAt: now },
        });
        return r.count;
    },

    /** Workspaces holding a ready export past its expiry (ids only; the retention's discovery). */
    async listExpiredWorkspaces(db: Db, now: Date, take: number): Promise<string[]> {
        const rows = await db.export.groupBy({
            by: ['workspaceId'],
            where: { status: 'READY', expiresAt: { lte: now } },
            orderBy: { workspaceId: 'asc' },
            take,
        });
        return rows.map((r) => r.workspaceId);
    },

    /** A workspace's ready exports past their expiry, oldest first (ids, the book and the key only). */
    listExpired(db: Db, workspaceId: string, now: Date, take: number) {
        return db.export.findMany({
            where: { workspaceId, status: 'READY', expiresAt: { lte: now } },
            orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
            select: { id: true, bookId: true, objectKey: true },
            take,
        });
    },

    /** READY → EXPIRED once its file is deleted, only if still due. The row stays: it is rebuilt from its snapshot. */
    async markExpired(db: Db, workspaceId: string, id: string, now: Date): Promise<boolean> {
        const r = await db.export.updateMany({ where: { workspaceId, id, status: 'READY', expiresAt: { lte: now } }, data: { status: 'EXPIRED', objectKey: null } });
        return r.count === 1;
    },
};

/** What a book holds for an export, by aggregate (nothing decrypted): the request refuses at zero (rule 6). */
export const ExportReadRepository = {
    async holds(db: Db, workspaceId: string, bookId: string): Promise<{ words: number; scenes: number; elements: number }> {
        const words = await db.manuscriptScene.aggregate({ where: { workspaceId, bookId, deletedAt: null }, _sum: { wordCount: true } });
        const scenes = await db.manuscriptScene.count({ where: { workspaceId, bookId, deletedAt: null, wordCount: { gt: 0 } } });
        // The entries an export would hold: one of a kind this version does not know is in none (12.2).
        const elements = await db.bibleElement.count({ where: { workspaceId, bookId, kind: { notIn: [...UNKNOWN_KINDS] } } });
        return { words: words._sum.wordCount ?? 0, scenes, elements };
    },

    /** The game's own entries (12.4), counted: what a spec has a row for. */
    gameEntries(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.bibleElement.count({ where: { workspaceId, bookId, kind: { in: [...SHIPPED_GAME_KINDS] } } });
    },

    /** The game's encounters (12.9), counted: what its ink source has a knot for. */
    encounters(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.bibleElement.count({ where: { workspaceId, bookId, kind: 'ENCOUNTER' } });
    },

    /** Whether some spec export of this game was asked for by someone who had seen what the file holds (12.4). `options` holds codes and the language's code alone. */
    async specNoticeSeen(db: Db, workspaceId: string, bookId: string): Promise<boolean> {
        return (await db.export.findFirst({ where: { workspaceId, bookId, kind: { in: [...SPEC_KINDS] }, options: { path: ['noticeSeen'], equals: true } }, select: { id: true } })) !== null;
    },

    /**
     * The workspace OWNER's account name, the byline when the book has no pen name (owner decision 2026-12-04: never
     * the requester's, so an EDITOR's export carries the author's name). The oldest OWNER membership; app_user reads
     * `User.name`, never more.
     */
    ownerName(db: Db, workspaceId: string): Promise<string | null> {
        return db.workspaceMembership
            .findFirst({ where: { workspaceId, role: 'OWNER' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { user: { select: { name: true } } } })
            .then((row) => row?.user.name ?? null);
    },
};

/** Snapshots one scene purge deletes at most (a book holds one per distinct content it was exported at). */
export const SNAPSHOTS_PER_PURGE_MAX = 10_000;

export const SNAPSHOT_META_SELECT = { id: true, bookId: true, kind: true, contentHash: true, units: true, createdAt: true, lastUsedAt: true } as const satisfies Prisma.ExportSnapshotSelect;

/**
 * A recorded version last used before `cutoff` (#88: an export naming it renews its year) that no UNEXPIRED export names: one queued or running (a lost one too: the
 * job writes it FAILED first), or ready with its file kept. A version an expired or failed export names goes; that
 * export can then no longer be rebuilt. Never one a milestone names (12.9): the foreign key refuses that delete too.
 */
function snapshotDueWhere(cutoff: Date, now: Date): Prisma.ExportSnapshotWhereInput {
    return {
        lastUsedAt: { lt: cutoff },
        exports: { none: { OR: [{ status: { in: ['QUEUED', 'RUNNING'] } }, { status: 'READY', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }] } },
        // 12.9: a version a game's milestone recorded is kept while that milestone stands, however long nobody exports it.
        milestones: { none: {} },
    };
}

export const ExportSnapshotRepository = {
    /**
     * Serialise "find the recorded version, else record it" for one content: two first builds of the same book read
     * the same content, both missed the other's uncommitted row, and the second insert failed the unique key, ending
     * that export INTERNAL_ERROR (review of 6.2). Taken first, before `findByHash`.
     */
    async lockContent(db: Db, bookId: string, kind: ExportSnapshotKind, contentHash: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'export-snapshot:' + bookId + ':' + kind + ':' + contentHash}))`;
    },

    /**
     * The workspaces holding a recorded version past its year that no unexpired export names (ids only, under the
     * retention's closed bypass), a bounded number.
     */
    async listDueWorkspaces(db: Db, cutoff: Date, now: Date, take: number): Promise<string[]> {
        const rows = await db.exportSnapshot.groupBy({ by: ['workspaceId'], where: snapshotDueWhere(cutoff, now), orderBy: { workspaceId: 'asc' }, take });
        return rows.map((r) => r.workspaceId);
    },

    /** One workspace's due versions, least recently used first (ids, the book, the kind and the key the build's lock names). */
    listDue(db: Db, workspaceId: string, cutoff: Date, now: Date, take: number) {
        return db.exportSnapshot.findMany({
            where: { workspaceId, ...snapshotDueWhere(cutoff, now) },
            orderBy: [{ lastUsedAt: 'asc' }, { id: 'asc' }],
            select: { id: true, bookId: true, kind: true, contentHash: true },
            take,
        });
    },

    /**
     * Delete one version if it is still due. Under the book's request lock (a rebuild naming it inserts under the same
     * lock: it either commits first, so the export it made holds the version, or it reads the export's key cleared
     * and refuses NOT_REBUILDABLE) and its content lock (a first build that found it by its hash links it under the
     * same lock), then asked again in the statement itself, so a version an export took meanwhile is kept.
     */
    async deleteIfDue(db: Db, workspaceId: string, snap: { id: string; bookId: string; kind: ExportSnapshotKind; contentHash: string }, cutoff: Date, now: Date): Promise<boolean> {
        await ExportFileRepository.lockRequests(db, snap.bookId);
        await ExportSnapshotRepository.lockContent(db, snap.bookId, snap.kind, snap.contentHash);
        const r = await db.exportSnapshot.deleteMany({ where: { workspaceId, id: snap.id, ...snapshotDueWhere(cutoff, now) } });
        return r.count === 1;
    },

    /**
     * #88: an export names this version, so its year starts again (the database's clock). Call it under the version's
     * content lock (`lockContent`), which the retention's delete takes too, in the transaction that names it.
     */
    async markUsed(db: Db, workspaceId: string, id: string): Promise<boolean> {
        const n = await db.$executeRaw`UPDATE "ExportSnapshot" SET "lastUsedAt" = now() WHERE "workspaceId" = ${workspaceId} AND "id" = ${id}`;
        return n === 1;
    },

    /** The version an export names, for its content lock (a rebuild's), or null when it is gone. */
    findMeta(db: Db, workspaceId: string, id: string) {
        return db.exportSnapshot.findFirst({ where: { workspaceId, id }, select: SNAPSHOT_META_SELECT });
    },

    findByHash(db: Db, workspaceId: string, bookId: string, kind: ExportSnapshotKind, contentHash: string) {
        return db.exportSnapshot.findFirst({ where: { workspaceId, bookId, kind, contentHash }, select: SNAPSHOT_META_SELECT });
    },

    /** The snapshot with its payload (decrypted by the extension). */
    findWithPayload(db: Db, workspaceId: string, id: string) {
        return db.exportSnapshot.findFirst({ where: { workspaceId, id }, select: { ...SNAPSHOT_META_SELECT, payload: true } });
    },

    create(db: Db, workspaceId: string, input: { bookId: string; kind: ExportSnapshotKind; contentHash: string; payload: string; sceneIds: string[]; units: number }) {
        return db.exportSnapshot.create({
            data: { workspaceId, bookId: input.bookId, kind: input.kind, contentHash: input.contentHash, payload: input.payload, sceneIds: input.sceneIds, units: input.units },
            select: SNAPSHOT_META_SELECT,
        });
    },

    /**
     * What a version holds NOW (A-61, A-62): the scenes, and the parts and chapters, of the reading that recorded or
     * found it — replaced, never merged, so a version first recorded from rows since deleted (their text now held by
     * live rows that read the same) is not taken by those rows' purge. Under the version's content lock.
     * `structureIds` is set in SQL beside the typed `sceneIds`; it is read only by `deleteHoldingScenes`.
     */
    async setHolds(db: Db, workspaceId: string, id: string, holds: { sceneIds: readonly string[]; structureIds: readonly string[] }): Promise<void> {
        await db.$executeRaw`UPDATE "ExportSnapshot" SET "sceneIds" = ${[...holds.sceneIds]}::text[], "structureIds" = ${[...holds.structureIds]}::text[] WHERE "workspaceId" = ${workspaceId} AND "id" = ${id}`;
    },

    /**
     * Delete every snapshot holding one of `sceneIds`, or one of `structureIds` (a purged part's or chapter's id: its
     * title is in the payload, A-62) — a purged row's text must not outlive it (D36): an export that named one keeps its
     * row and reads VERSION_GONE on rebuild (its key is set NULL by the foreign key).
     *
     * A version a build is re-holding meanwhile is kept (A-61, second review). A build that found it by its content
     * replaces what it holds (`setHolds`) under its content lock, which this does not take; so the read LOCKS the
     * versions it finds, in id order, and PostgreSQL asks the holds again of each one as it stands once its lock is
     * granted (READ COMMITTED's re-check of a locked row): one re-held by a build that committed while this waited is
     * left out. The rows stay locked to commit, and the update and the delete ask the holds again besides, so neither
     * acts on a version the read did not find holding a purged row.
     */
    async deleteHoldingScenes(db: Db, workspaceId: string, bookId: string, sceneIds: readonly string[], now: Date, structureIds: readonly string[] = []): Promise<{ snapshots: number; exportsDue: number }> {
        if (sceneIds.length === 0 && structureIds.length === 0) return { snapshots: 0, exportsDue: 0 };
        // Every snapshot of a book is one per distinct content: a few hundred at most, read whole (never cut).
        const held = await db.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "ExportSnapshot"
            WHERE "workspaceId" = ${workspaceId} AND "bookId" = ${bookId}
              AND ("sceneIds" && ${[...sceneIds]}::text[] OR "structureIds" && ${[...structureIds]}::text[])
            ORDER BY "id"
            LIMIT ${SNAPSHOTS_PER_PURGE_MAX + 1}
            FOR UPDATE`;
        if (held.length > SNAPSHOTS_PER_PURGE_MAX) throw new Error('export snapshots: more holding a purged scene than one transaction deletes');
        if (held.length === 0) return { snapshots: 0, exportsDue: 0 };
        const ids = held.map((h) => h.id);
        const holds: Prisma.ExportSnapshotWhereInput = {
            OR: [...(sceneIds.length > 0 ? [{ sceneIds: { hasSome: [...sceneIds] } }] : []), ...(structureIds.length > 0 ? [{ structureIds: { hasSome: [...structureIds] } }] : [])],
        };
        // The files built from them hold the scene too: due now, so the next retention run deletes them.
        const due = await db.export.updateMany({ where: { workspaceId, bookId, snapshotId: { in: ids }, status: 'READY', snapshot: { is: holds } }, data: { expiresAt: now } });
        const r = await db.exportSnapshot.deleteMany({ where: { workspaceId, bookId, id: { in: ids }, ...holds } });
        return { snapshots: r.count, exportsDue: due.count };
    },
};

export const COVER_SELECT = {
    id: true,
    bookId: true,
    mediaType: true,
    width: true,
    height: true,
    sizeBytes: true,
    sha256: true,
    scanStatus: true,
    objectKey: true,
    removedAt: true,
    createdAt: true,
} as const satisfies Prisma.ExportCoverSelect;

export type CoverRow = Prisma.ExportCoverGetPayload<{ select: typeof COVER_SELECT }>;

/**
 * A REMOVED cover no export naming it can still rebuild (owner decision 2026-12-22): every export naming it is settled
 * (none queued or running, none ready with its file kept) and its recorded version is gone or unused since `cutoff`
 * (`EXPORT_SNAPSHOT_RETENTION_DAYS` before the run). The retention runs it after deleting the year-old versions, so a
 * due cover's exports normally name no version at all. Never the book's current cover (`removedAt` NULL).
 */
function coverDueWhere(cutoff: Date, now: Date): Prisma.ExportCoverWhereInput {
    return {
        removedAt: { not: null },
        exports: {
            none: {
                OR: [
                    { status: { in: ['QUEUED', 'RUNNING'] } },
                    { status: 'READY', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
                    { snapshot: { is: { lastUsedAt: { gte: cutoff } } } },
                ],
            },
        },
    };
}

/**
 * A removed cover the upload's cap may delete (owner decision 2026-12-22): any removed one, the oldest first, but never
 * one a LIVE build names (queued or running inside the stale rule): that build reads it. A book holds at most
 * `EXPORTS_IN_FLIGHT_MAX` live builds, so at most that many removed covers are held back, and the cap is met.
 */
function coverTrimmableWhere(now: Date): Prisma.ExportCoverWhereInput {
    return { removedAt: { not: null }, exports: { none: inFlightWhere(now, false) } };
}

export const ExportCoverRepository = {
    create(
        db: Db,
        workspaceId: string,
        input: { id: string; bookId: string; mediaType: string; width: number; height: number; sizeBytes: number; sha256: string; scanStatus: string; objectKey: string; fileKey: string; uploadedById: string },
    ) {
        return db.exportCover.create({
            data: {
                id: input.id,
                workspaceId,
                bookId: input.bookId,
                mediaType: input.mediaType,
                width: input.width,
                height: input.height,
                sizeBytes: input.sizeBytes,
                sha256: input.sha256,
                scanStatus: input.scanStatus,
                objectKey: input.objectKey,
                fileKey: input.fileKey,
                uploadedById: input.uploadedById,
            },
            select: COVER_SELECT,
        });
    },

    /** The book's cover: the newest one not removed. */
    current(db: Db, workspaceId: string, bookId: string): Promise<CoverRow | null> {
        return db.exportCover.findFirst({ where: { workspaceId, bookId, removedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: COVER_SELECT });
    },

    /** A cover by id, removed or not, with its file key (the build reads the one its export named). */
    findWithKey(db: Db, workspaceId: string, id: string) {
        return db.exportCover.findFirst({ where: { workspaceId, id }, select: { ...COVER_SELECT, fileKey: true } });
    },

    /**
     * The book's current cover(s) stop being its cover (a replacement or a removal, A-60): one NO export names is deleted
     * (its row here; the caller deletes the returned objects after commit), one an export names is kept, stamped removed
     * (a rebuild of that export carries it while it is stored: the upload's cap, `trimToCap`, and the daily retention,
     * `export-retention.ts` step 5, delete a removed cover later, owner decision 2026-12-22, and its exports then read
     * `coverGone`). Call under the book's export request lock (`lockRequests`), so a request
     * naming the current cover either commits first, and keeps it, or reads the next one. Each statement asks again.
     */
    async retireCurrent(db: Db, workspaceId: string, bookId: string, now: Date): Promise<{ retired: number; deletedObjectKeys: string[] }> {
        // A book holds one current cover (two only after a race the lock now prevents): a few rows, read whole.
        const unused = await db.exportCover.findMany({ where: { workspaceId, bookId, removedAt: null, exports: { none: {} } }, select: { id: true, objectKey: true }, take: COVERS_RETIRED_MAX });
        let gone: typeof unused = [];
        if (unused.length > 0) {
            const ids = unused.map((c) => c.id);
            await db.exportCover.deleteMany({ where: { workspaceId, bookId, id: { in: ids }, exports: { none: {} } } });
            // Only the rows that went lose their object: one an export named meanwhile is kept (stamped below).
            const left = new Set((await db.exportCover.findMany({ where: { workspaceId, id: { in: ids } }, select: { id: true }, take: ids.length })).map((c) => c.id));
            gone = unused.filter((c) => !left.has(c.id));
        }
        const kept = await db.exportCover.updateMany({ where: { workspaceId, bookId, removedAt: null }, data: { removedAt: now } });
        return { retired: gone.length + kept.count, deletedObjectKeys: gone.map((c) => c.objectKey) };
    },

    /**
     * Delete removed covers by id, the exports naming them told first (owner decision 2026-12-22): each one's `coverId`
     * is set NULL and `coverGone` set in ONE statement (CHECK `Export_cover_gone_names_no_cover`), so its rebuild fails
     * COVER_GONE rather than build an EPUB without the cover (what the foreign key's SET NULL alone would read as). Both
     * statements ask again that the cover is removed: the current cover is never deleted. The caller holds the book's
     * request lock and has asked its own rule; it deletes the objects (the retention before this, the cap after commit).
     */
    async deleteRemoved(db: Db, workspaceId: string, ids: readonly string[]): Promise<{ deleted: number; exportsMarked: number }> {
        if (ids.length === 0) return { deleted: 0, exportsMarked: 0 };
        const marked = await db.export.updateMany({ where: { workspaceId, coverId: { in: [...ids] }, cover: { is: { removedAt: { not: null } } } }, data: { coverId: null, coverGone: true } });
        const deleted = await db.exportCover.deleteMany({ where: { workspaceId, id: { in: [...ids] }, removedAt: { not: null } } });
        return { deleted: deleted.count, exportsMarked: marked.count };
    },

    /**
     * The upload's cap (owner decision 2026-12-22): with the new cover in, a book keeps at most
     * `COVERS_KEPT_PER_BOOK_MAX`; past it the oldest removed covers go (`coverTrimmableWhere`), at most
     * `COVERS_TRIMMED_MAX` an upload (a book stays at the cap from the first upload under it: one goes each time). Call
     * under the book's request lock, after the new cover is created. Returns the deleted covers' ids and objects (the
     * caller deletes the objects after commit) and how many exports now read their cover gone.
     */
    async trimToCap(db: Db, workspaceId: string, bookId: string, now: Date): Promise<{ deleted: Array<{ id: string; objectKey: string }>; exportsMarked: number }> {
        const held = await db.exportCover.count({ where: { workspaceId, bookId } });
        const excess = held - COVERS_KEPT_PER_BOOK_MAX;
        if (excess <= 0) return { deleted: [], exportsMarked: 0 };
        const oldest = await db.exportCover.findMany({
            where: { workspaceId, bookId, ...coverTrimmableWhere(now) },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, objectKey: true },
            take: Math.min(excess, COVERS_TRIMMED_MAX),
        });
        const { exportsMarked } = await ExportCoverRepository.deleteRemoved(db, workspaceId, oldest.map((c) => c.id));
        // Only the rows that went lose their object (each statement asked again).
        const left = new Set((await db.exportCover.findMany({ where: { workspaceId, id: { in: oldest.map((c) => c.id) } }, select: { id: true }, take: oldest.length })).map((c) => c.id));
        return { deleted: oldest.filter((c) => !left.has(c.id)), exportsMarked };
    },

    /** The workspaces holding a removed cover the retention may delete (ids only, under its closed bypass), bounded. */
    async listDueWorkspaces(db: Db, cutoff: Date, now: Date, take: number): Promise<string[]> {
        const rows = await db.exportCover.groupBy({ by: ['workspaceId'], where: coverDueWhere(cutoff, now), orderBy: { workspaceId: 'asc' }, take });
        return rows.map((r) => r.workspaceId);
    },

    /** One workspace's removed covers the retention may delete, the longest removed first (ids and the book only). */
    listDue(db: Db, workspaceId: string, cutoff: Date, now: Date, take: number) {
        return db.exportCover.findMany({
            where: { workspaceId, ...coverDueWhere(cutoff, now) },
            orderBy: [{ removedAt: 'asc' }, { id: 'asc' }],
            select: { id: true, bookId: true },
            take,
        });
    },

    /**
     * The retention's claim of one removed cover: under the book's request lock (a rebuild names a cover only under it,
     * and a request only the current one), the cover's row is locked (an insert naming it waits on its foreign key), then
     * the rule is asked again as the row stands. Its object when it is still due, else null.
     */
    async lockIfDue(db: Db, workspaceId: string, cover: { id: string; bookId: string }, cutoff: Date, now: Date): Promise<{ objectKey: string } | null> {
        await ExportFileRepository.lockRequests(db, cover.bookId);
        const locked = await db.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ExportCover" WHERE "workspaceId" = ${workspaceId} AND "id" = ${cover.id} FOR UPDATE`;
        if (locked.length === 0) return null;
        return db.exportCover.findFirst({ where: { workspaceId, id: cover.id, ...coverDueWhere(cutoff, now) }, select: { objectKey: true } });
    },
};

/** Current covers one replacement or removal reads at most (a book holds one). */
const COVERS_RETIRED_MAX = 50;
/** Removed covers one upload's cap deletes at most (one, once a book is at the cap). */
const COVERS_TRIMMED_MAX = 50;
