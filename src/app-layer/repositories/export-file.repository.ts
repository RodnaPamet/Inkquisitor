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

type Db = Prisma.TransactionClient;

export const EXPORT_SELECT = {
    id: true,
    bookId: true,
    kind: true,
    status: true,
    options: true,
    snapshotId: true,
    coverId: true,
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
    durationMs: true,
    startedAt: true,
    finishedAt: true,
    expiresAt: true,
    createdAt: true,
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
    durationMs: number;
    finishedAt: Date;
    expiresAt: Date;
}

export const ExportFileRepository = {
    create(
        db: Db,
        workspaceId: string,
        input: { bookId: string; kind: ExportKind; options: Prisma.InputJsonValue; requestedById: string; coverId: string | null; snapshotId: string | null; rebuildOfId: string | null },
    ) {
        return db.export.create({
            data: {
                workspaceId,
                bookId: input.bookId,
                kind: input.kind,
                options: input.options,
                requestedById: input.requestedById,
                coverId: input.coverId,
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

    /** The book's exports, newest first (`take` + 1 read by the caller names a cut). */
    list(db: Db, workspaceId: string, bookId: string, take: number): Promise<ExportRow[]> {
        return db.export.findMany({ where: { workspaceId, bookId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: EXPORT_SELECT, take });
    },

    /** Validation sentences of the listed exports (encrypted; decrypted by the extension). */
    messagesOf(db: Db, workspaceId: string, ids: readonly string[]) {
        return db.export.findMany({ where: { workspaceId, id: { in: [...ids] }, validationMessages: { not: null } }, select: { id: true, validationMessages: true }, take: ids.length });
    },

    /** Exports of the book still queued or running (the in-flight bound reads them, then applies the stale rule). */
    listInFlight(db: Db, workspaceId: string, bookId: string, take: number) {
        return db.export.findMany({
            where: { workspaceId, bookId, status: { in: ['QUEUED', 'RUNNING'] } },
            select: { id: true, status: true, failureReason: true, startedAt: true, createdAt: true },
            orderBy: [{ createdAt: 'desc' }],
            take,
        });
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

    /** RUNNING → READY with its file, only if still RUNNING. */
    async markReady(db: Db, workspaceId: string, id: string, w: ReadyWrite): Promise<boolean> {
        const r = await db.export.updateMany({
            where: { workspaceId, id, status: 'RUNNING' },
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

    /** A newer export of the kind is ready: every older ready one of the book is due now (D39: the newest is kept). */
    async expireOlderOfKind(db: Db, workspaceId: string, bookId: string, kind: ExportKind, newerId: string, now: Date): Promise<number> {
        const r = await db.export.updateMany({
            where: { workspaceId, bookId, kind, status: 'READY', id: { not: newerId }, expiresAt: { gt: now } },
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
        const elements = await db.bibleElement.count({ where: { workspaceId, bookId } });
        return { words: words._sum.wordCount ?? 0, scenes, elements };
    },

    /** The requester's display name, the manuscript's byline (app_user reads `User.name`, never more). */
    requesterName(db: Db, userId: string) {
        return db.user.findFirst({ where: { id: userId }, select: { name: true } }).then((row) => row?.name ?? null);
    },
};

/** Snapshots one scene purge deletes at most (a book holds one per distinct content it was exported at). */
export const SNAPSHOTS_PER_PURGE_MAX = 10_000;

export const SNAPSHOT_META_SELECT = { id: true, bookId: true, kind: true, contentHash: true, units: true, createdAt: true } as const satisfies Prisma.ExportSnapshotSelect;

export const ExportSnapshotRepository = {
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
     * Delete every snapshot holding one of `sceneIds` (a purged scene's text must not outlive it, D36): an export that
     * named one keeps its row and reads VERSION_GONE on rebuild (its key is set NULL by the foreign key).
     */
    async deleteHoldingScenes(db: Db, workspaceId: string, bookId: string, sceneIds: readonly string[], now: Date): Promise<{ snapshots: number; exportsDue: number }> {
        if (sceneIds.length === 0) return { snapshots: 0, exportsDue: 0 };
        // Every snapshot of a book is one per distinct content: a few hundred at most, read whole (never cut).
        const held = await db.exportSnapshot.findMany({ where: { workspaceId, bookId, sceneIds: { hasSome: [...sceneIds] } }, select: { id: true }, take: SNAPSHOTS_PER_PURGE_MAX + 1 });
        if (held.length > SNAPSHOTS_PER_PURGE_MAX) throw new Error('export snapshots: more holding a purged scene than one transaction deletes');
        if (held.length === 0) return { snapshots: 0, exportsDue: 0 };
        const ids = held.map((h) => h.id);
        // The files built from them hold the scene too: due now, so the next retention run deletes them.
        const due = await db.export.updateMany({ where: { workspaceId, bookId, snapshotId: { in: ids }, status: 'READY' }, data: { expiresAt: now } });
        const r = await db.exportSnapshot.deleteMany({ where: { workspaceId, bookId, id: { in: ids } } });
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

    /** Remove the book's current cover(s): kept (an export that named one rebuilds with it), no longer the book's. */
    async removeCurrent(db: Db, workspaceId: string, bookId: string, now: Date): Promise<number> {
        const r = await db.exportCover.updateMany({ where: { workspaceId, bookId, removedAt: null }, data: { removedAt: now } });
        return r.count;
    },
};
