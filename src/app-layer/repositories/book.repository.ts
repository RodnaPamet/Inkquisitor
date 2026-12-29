/**
 * Books. Workspace-scoped: every query runs inside `runInWorkspaceContext`
 * (the `workspace_isolation` policy) AND filters by `workspaceId` (defence in
 * depth). No authorization here; the usecases ask first.
 *
 * `logline` and `penName` are encrypted at rest by the field-encryption extension; this
 * module reads and writes plaintext and never filters on it.
 *
 * A DELETED BOOK (`deletedAt` set, Phase 1.H) is invisible to every read and
 * write here but the recently-deleted ones (`listDeleted`, `restore`) and the
 * purge's (`listPurgeDue`, `lockPurgeDue`, `purge`): `find` and `list` carry
 * `deletedAt: null`, so every usecase that starts from `requireBook` answers
 * 404 for it.
 */
import type { BookStage, Prisma, PublishingPath } from '@prisma/client';
import type { ProjectMedium } from '@/lib/bible/kinds';
import { roundRobin } from './job-cursor.repository';

type Db = Prisma.TransactionClient;

export const BOOK_SELECT = {
    id: true,
    title: true,
    /** 12.1 (D74): BOOK or GAME (`mediumOf`), fixed when the project is made. */
    medium: true,
    logline: true,
    penName: true,
    genre: true,
    audience: true,
    targetLength: true,
    stage: true,
    version: true,
    sample: true,
    createdAt: true,
    updatedAt: true,
} as const satisfies Prisma.BookSelect;

export interface BookWrite {
    title?: string;
    logline?: string | null;
    penName?: string | null;
    genre?: string | null;
    audience?: string | null;
    targetLength?: number | null;
    stage?: BookStage;
}

export const BookRepository = {
    /**
     * Serialise every bundle import into one book (Phase 1.3): a
     * transaction-scoped advisory lock, held to commit, so two imports of
     * one book queue rather than race for the same slugs.
     */
    async lockForImport(db: Db, bookId: string) {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bible-import:' + bookId}))`;
    },

    /**
     * Phase 7.1 (D43): serialise the creates and restores of one workspace's books, so a plan's book limit is counted
     * and held under one lock (two creates at once cannot both pass the last free place).
     */
    async lockBookCount(db: Db, workspaceId: string) {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'workspace-books:' + workspaceId}))`;
    },

    /**
     * 7.1 review (#97): the same lock, SHARED, taken FIRST by every write to a book (`assertBookWritable`): writes run
     * side by side, while a create, a restore, a change of which books are writable and a plan change (each EXCLUSIVE,
     * each first in its own transaction) wait for the writes in flight and are waited on by the next. So a book a swap
     * or a downgrade makes read-only takes no write that started after it.
     */
    async lockBookCountShared(db: Db, workspaceId: string) {
        await db.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${'workspace-books:' + workspaceId}))`;
    },

    /**
     * 7.1 review (#97): the live books, most recently worked on first, outside `exclude`, at most `take` ids. A book's
     * last work is the latest of its own row's change, its newest bible version and its most recently saved scene (each
     * an index probe: `[workspaceId, bookId, createdAt]`, `[workspaceId, bookId, updatedAt]`), so a book written in
     * every day but never renamed counts as recent. A deletion is not work (the audit, A-10): a scene's soft delete
     * leaves its `updatedAt` (`ManuscriptSceneRepository.softDelete` / `softDeleteWith`), and an element's or a
     * relation's deletion writes no version, so deleting part of a book, as a plan-read-only book allows, moves no book
     * in this order.
     */
    async mostRecentlyWorkedIds(db: Db, workspaceId: string, exclude: readonly string[], take: number): Promise<string[]> {
        if (take <= 0) return [];
        const rows = await db.$queryRaw<Array<{ id: string }>>`
            SELECT b."id"
              FROM "Book" b
              LEFT JOIN LATERAL (SELECT v."createdAt" AS at FROM "BibleEntryVersion" v
                                  WHERE v."workspaceId" = b."workspaceId" AND v."bookId" = b."id"
                                  ORDER BY v."createdAt" DESC LIMIT 1) lv ON true
              LEFT JOIN LATERAL (SELECT s."updatedAt" AS at FROM "ManuscriptScene" s
                                  WHERE s."workspaceId" = b."workspaceId" AND s."bookId" = b."id"
                                  ORDER BY s."updatedAt" DESC LIMIT 1) ls ON true
             WHERE b."workspaceId" = ${workspaceId} AND b."deletedAt" IS NULL AND NOT b."sample" AND NOT (b."id" = ANY(${[...exclude]}::text[]))
             ORDER BY GREATEST(b."updatedAt", lv.at, ls.at) DESC, b."id" ASC
             LIMIT ${take}`;
        return rows.map((r) => r.id);
    },

    /** 7.1 review (#97): the live books among `ids`, with their titles. */
    titlesOf(db: Db, workspaceId: string, ids: readonly string[]): Promise<Array<{ id: string; title: string; medium: string }>> {
        if (ids.length === 0) return Promise.resolve([]);
        return db.book.findMany({ where: { workspaceId, deletedAt: null, id: { in: [...ids] } }, select: { id: true, title: true, medium: true }, take: ids.length });
    },

    /**
     * Phase 7.1 (D43): how many live books the workspace holds AGAINST ITS PLAN (a plan's BOOKS limit counts these).
     * The sample book is EXEMPT (owner decision 2026-12-10, D44): it never counts and takes no writable place (it is
     * read-only for its own reason, on every plan: `book-writability.ts`).
     */
    countLive(db: Db, workspaceId: string): Promise<number> {
        return db.book.count({ where: { workspaceId, deletedAt: null, sample: false } });
    },

    /** Whether the book (live or deleted) is the workspace's sample book; false for a book that is not there. A primary-key probe. */
    async isSample(db: Db, workspaceId: string, bookId: string): Promise<boolean> {
        const row = await db.book.findFirst({ where: { id: bookId, workspaceId }, select: { sample: true } });
        return row?.sample === true;
    },

    /** Every live book, the sample book included (whether the workspace holds any book at all). */
    countLiveWithSample(db: Db, workspaceId: string): Promise<number> {
        return db.book.count({ where: { workspaceId, deletedAt: null } });
    },

    /** Whether a book deleted after `since` (still restorable) is the sample book; null when there is no such book. */
    async deletedIsSample(db: Db, workspaceId: string, bookId: string, since: Date): Promise<boolean | null> {
        const row = await db.book.findFirst({ where: { id: bookId, workspaceId, deletedAt: { gt: since } }, select: { sample: true } });
        return row ? row.sample : null;
    },

    /** The workspace's live books, most recently updated first (`take` of them). */
    /** Live books, newest work first. Phase 7.3: `ids` limits it to a collaborator's granted books (null: every book). */
    list(db: Db, workspaceId: string, take: number, ids: readonly string[] | null = null) {
        return db.book.findMany({ where: { workspaceId, deletedAt: null, ...(ids ? { id: { in: [...ids] } } : {}) }, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take, select: BOOK_SELECT });
    },

    /** Phase 6.1 (D38): a live book's publishing path (TRADITIONAL, SELF_PUBLISHING or NULL); false when no live book matched. Writes no text. */
    async setPublishingPath(db: Db, workspaceId: string, bookId: string, path: PublishingPath | null): Promise<boolean> {
        const r = await db.book.updateMany({ where: { workspaceId, id: bookId, deletedAt: null }, data: { publishingPath: path } });
        return r.count === 1;
    },

    /** A live book of the workspace; a deleted one is not found. */
    find(db: Db, workspaceId: string, bookId: string) {
        return db.book.findFirst({ where: { id: bookId, workspaceId, deletedAt: null }, select: BOOK_SELECT });
    },

    /**
     * A live book of the workspace, its row held FOR SHARE to commit (4.H-a, #57 item 4): a write that hangs rows off
     * the book (a source library) re-checks the book IN ITS OWN transaction, and a soft delete (an UPDATE) waits for
     * it, so the write never lands under a book deleted between an earlier check and it.
     */
    async findLiveForShare(db: Db, workspaceId: string, bookId: string): Promise<boolean> {
        const rows = await db.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Book" WHERE id = ${bookId} AND "workspaceId" = ${workspaceId} AND "deletedAt" IS NULL FOR SHARE`;
        return rows.length === 1;
    },

    /** The workspace's books deleted after `since` (still restorable), newest deletion first. */
    listDeleted(db: Db, workspaceId: string, since: Date, take: number) {
        return db.book.findMany({
            where: { workspaceId, deletedAt: { gt: since } },
            orderBy: [{ deletedAt: 'desc' }, { id: 'asc' }],
            take,
            select: { id: true, title: true, medium: true, deletedAt: true },
        });
    },

    /** Mark a live book deleted; 1 when it was. */
    async softDelete(db: Db, workspaceId: string, bookId: string, at: Date) {
        const res = await db.book.updateMany({ where: { id: bookId, workspaceId, deletedAt: null }, data: { deletedAt: at } });
        return res.count;
    },

    /** Bring back a book deleted after `since`; 1 when it was. */
    async restore(db: Db, workspaceId: string, bookId: string, since: Date) {
        const res = await db.book.updateMany({ where: { id: bookId, workspaceId, deletedAt: { gt: since } }, data: { deletedAt: null } });
        return res.count;
    },

    /**
     * Books of EVERY workspace deleted at or before `cutoff` (the purge's
     * discovery; the caller holds a row-level-security bypass), SHARED FAIRLY
     * between workspaces (4.H-b, the 4.H-a review): the DISTINCT workspaces
     * with due books (oldest due book first, at most `take` of them) each get
     * up to an even share of `take`, oldest first within, interleaved
     * round-robin. It read the `take` oldest books, so one workspace holding
     * that many books it could not purge (each failing, due again every day)
     * filled every run and no other workspace's book was ever purged.
     */
    async listPurgeDue(db: Db, cutoff: Date, take: number, workspaceIds?: readonly string[]): Promise<Array<{ id: string; workspaceId: string }>> {
        const groups = workspaceIds
            ? workspaceIds.map((workspaceId) => ({ workspaceId }))
            : await db.book.groupBy({
                  by: ['workspaceId'],
                  where: { deletedAt: { lte: cutoff } },
                  _min: { deletedAt: true },
                  orderBy: [{ _min: { deletedAt: 'asc' } }, { workspaceId: 'asc' }],
                  take,
              });
        if (groups.length === 0) return [];
        const share = Math.max(1, Math.ceil(take / groups.length));
        const lists: Array<Array<{ id: string; workspaceId: string }>> = [];
        for (const g of groups) {
            lists.push(await db.book.findMany({ where: { workspaceId: g.workspaceId, deletedAt: { lte: cutoff } }, orderBy: [{ deletedAt: 'asc' }, { id: 'asc' }], take: share, select: { id: true, workspaceId: true } }));
        }
        return roundRobin(lists, take);
    },

    /**
     * The workspaces holding a book due for purge, in workspace-id order AFTER `after` (or up to and including `upTo`,
     * for the wrap), at most `take`: the purge's round-robin discovery from its `JobCursor` (5.H-b, issue #69 item 1).
     */
    async listPurgeDueWorkspaces(db: Db, cutoff: Date, bound: { after?: string; upTo?: string; workspaceIds?: readonly string[] }, take: number): Promise<Array<{ workspaceId: string }>> {
        const range = bound.upTo !== undefined ? { lte: bound.upTo } : { gt: bound.after ?? '' };
        const where = { deletedAt: { lte: cutoff }, workspaceId: bound.workspaceIds ? { ...range, in: [...bound.workspaceIds] } : range };
        const groups = await db.book.groupBy({ by: ['workspaceId'], where, orderBy: [{ workspaceId: 'asc' }], take });
        return groups.map((g) => ({ workspaceId: g.workspaceId }));
    },

    /** Lock a book that is due for purge (deleted at or before `cutoff`) to commit; false when it is not (restored, or gone). */
    async lockPurgeDue(db: Db, workspaceId: string, bookId: string, cutoff: Date): Promise<boolean> {
        const rows = await db.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "Book" WHERE "id" = ${bookId} AND "workspaceId" = ${workspaceId} AND "deletedAt" <= ${cutoff} FOR UPDATE`;
        return rows.length === 1;
    },

    /**
     * Delete a book due for purge, for good: its elements, fields, relations,
     * versions and vectors go by cascade. Only a book deleted at or before
     * `cutoff`: a live or restorable book is never purged here.
     */
    async purge(db: Db, workspaceId: string, bookId: string, cutoff: Date) {
        const res = await db.book.deleteMany({ where: { id: bookId, workspaceId, deletedAt: { lte: cutoff } } });
        return res.count;
    },

    /** `sample` (Phase 7.2, D44) labels the sample book's row; only `createSampleBook` passes it. */
    create(db: Db, workspaceId: string, data: BookWrite & { title: string }, options: { sample?: boolean; medium?: ProjectMedium } = {}) {
        return db.book.create({ data: { ...data, workspaceId, sample: options.sample === true, medium: options.medium ?? 'BOOK' }, select: BOOK_SELECT });
    },

    /** The workspace's live sample book, if it has one (at most one: `createSampleBook` asks under the book lock). */
    findLiveSample(db: Db, workspaceId: string) {
        return db.book.findFirst({ where: { workspaceId, sample: true, deletedAt: null }, select: { id: true } });
    },

    /**
     * Phase 6.H-a (#82): the book details' lock. Every change of a book's details (the PATCH and the bundle import's
     * book details) takes it, then reads the book, then compares and writes: a version read before it is never trusted.
     */
    async lockDetails(db: Db, bookId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'book-details:' + bookId}))`;
    },

    /** A change of the book's details, bumping its version (#82). Call it under `lockDetails`, with what differs only. */
    async update(db: Db, workspaceId: string, bookId: string, data: BookWrite) {
        const res = await db.book.updateMany({ where: { id: bookId, workspaceId, deletedAt: null }, data: { ...data, version: { increment: 1 } } });
        return res.count;
    },

    /** The project and its medium, by an id the caller already holds of it (12.2: a job's row, a session's), deleted or not; null once it is purged. */
    async withMedium(db: Db, workspaceId: string, bookId: string): Promise<{ id: string; medium: string } | null> {
        return db.book.findFirst({ where: { workspaceId, id: bookId }, select: { id: true, medium: true } });
    },

    /** What a book holds, for the deletion's audit row (counts only). */
    async contents(db: Db, workspaceId: string, bookId: string) {
        // One after another: a transaction's client runs one query at a time.
        const elements = await db.bibleElement.count({ where: { workspaceId, bookId } });
        const relations = await db.bibleRelation.count({ where: { workspaceId, bookId } });
        const versions = await db.bibleEntryVersion.count({ where: { workspaceId, bookId } });
        return { elements, relations, versions };
    },
};
