/**
 * The lifecycle email ledger and what a lifecycle email reads (Phase 7.2, D44). Every method takes the caller's
 * `runInWorkspaceContext` transaction and filters by `workspaceId`; none reads a column an author wrote — dates and
 * counts only.
 */
import { Prisma } from '@prisma/client';
import type { LifecycleEmailCategory, LifecycleEmailReason } from '@/lib/email/vocabulary';
import { MEMBERSHIP_GRANTS_READ_MAX } from './membership.repository';

type Db = Prisma.TransactionClient;

export interface LifecycleEmailRow {
    id: string;
    workspaceId: string;
    userId: string;
    category: string;
    periodKey: string;
    status: string;
    createdAt: Date;
}

const ROW = { id: true, workspaceId: true, userId: true, category: true, periodKey: true, status: true, createdAt: true } as const;

/**
 * A member as the lifecycle emails read one: with, for a collaborator (Phase 7.3, D46 answer 10), the books granted,
 * so the reminder's topic and the weekly note's counts read only those books.
 */
const MEMBER_SELECT = {
    userId: true,
    role: true,
    createdAt: true,
    collaboratorKind: true,
    bookGrants: { select: { bookId: true }, take: MEMBERSHIP_GRANTS_READ_MAX },
} as const;

/** The books a member's lifecycle emails may read: null for a full member (every book), the grants for a collaborator. */
export function lifecycleBookScope(member: { collaboratorKind: string | null; bookGrants: ReadonlyArray<{ bookId: string }> }): string[] | null {
    return member.collaboratorKind === null ? null : member.bookGrants.map((g) => g.bookId);
}

export const LifecycleEmailRepository = {
    /**
     * Record that `category` is due to `userId` for `periodKey`, once: the unique (workspace, user, category, period)
     * makes a second dispatch of the same period write nothing. Answers the row's id only when THIS call made it.
     */
    async claim(db: Db, key: { workspaceId: string; userId: string; category: LifecycleEmailCategory; periodKey: string }): Promise<string | null> {
        const made = await db.lifecycleEmail.createMany({ data: [key], skipDuplicates: true });
        if (made.count !== 1) return null;
        const row = await db.lifecycleEmail.findUnique({
            where: { workspaceId_userId_category_periodKey: key },
            select: { id: true },
        });
        return row?.id ?? null;
    },

    find(db: Db, workspaceId: string, id: string): Promise<LifecycleEmailRow | null> {
        return db.lifecycleEmail.findFirst({ where: { workspaceId, id }, select: ROW });
    },

    /** Settle a QUEUED row (and only a QUEUED one: a row is settled once); true when this call did. */
    async settle(db: Db, workspaceId: string, id: string, outcome: { status: 'SENT' } | { status: 'SKIPPED' | 'FAILED'; reason: LifecycleEmailReason }, at: Date): Promise<boolean> {
        const r = await db.lifecycleEmail.updateMany({
            where: { workspaceId, id, status: 'QUEUED' },
            data: { status: outcome.status, reason: outcome.status === 'SENT' ? null : outcome.reason, settledAt: at },
        });
        return r.count === 1;
    },

    /**
     * A row claimed SENT that reached nobody after all: its send threw (FAILED, SEND_FAILED) or went to the console
     * sink (SKIPPED, NOT_DELIVERED). It is not tried again.
     */
    async unsend(db: Db, workspaceId: string, id: string, outcome: { status: 'FAILED'; reason: 'SEND_FAILED' } | { status: 'SKIPPED'; reason: 'NOT_DELIVERED' }, at: Date): Promise<void> {
        await db.lifecycleEmail.updateMany({ where: { workspaceId, id, status: 'SENT' }, data: { status: outcome.status, reason: outcome.reason, settledAt: at } });
    },

    /** Rows still QUEUED from before `before` (their job was lost, or the queue was down), oldest first. */
    listQueuedBefore(db: Db, workspaceId: string, before: Date, take: number): Promise<LifecycleEmailRow[]> {
        return db.lifecycleEmail.findMany({ where: { workspaceId, status: 'QUEUED', createdAt: { lt: before } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: ROW });
    },

    /**
     * A page of the members a lifecycle email may be about (issue #106 item 2): in membership id order, after `afterId`
     * (`''` is the start), at most `take` (the caller asks one more, so a cut is a fact it holds). Read through the
     * unique `[workspaceId, id]`. app_user reads a user's id, name and email only.
     */
    membersAfter(db: Db, workspaceId: string, afterId: string, take: number) {
        return db.workspaceMembership.findMany({
            where: { workspaceId, ...(afterId ? { id: { gt: afterId } } : {}) },
            orderBy: { id: 'asc' },
            take,
            select: { id: true, ...MEMBER_SELECT },
        });
    },

    /**
     * Record that a member's week held nothing to report (issue #106 item 1): a SETTLED row (SKIPPED, NO_ACTIVITY), so
     * later ticks of the week find the period in the ledger and count nothing again. Never queued, never sent. A week
     * already holding a row (claimed, or recorded before) is left as it is.
     */
    async recordNothingToReport(db: Db, key: { workspaceId: string; userId: string; category: LifecycleEmailCategory; periodKey: string }, at: Date): Promise<boolean> {
        const made = await db.lifecycleEmail.createMany({ data: [{ ...key, status: 'SKIPPED', reason: 'NO_ACTIVITY' satisfies LifecycleEmailReason, settledAt: at }], skipDuplicates: true });
        return made.count === 1;
    },

    membership(db: Db, workspaceId: string, userId: string) {
        return db.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, select: MEMBER_SELECT });
    },

    /**
     * When `userId` last SAVED anything here (owner decision 2026-12-10, D44: the reminder's idle clock counts any
     * save, not only answers), or null when they never saved anything. The newest of:
     * an answer, a bible entry version, a relation version, a scene / scene-note / scene-card version, a map save, a
     * material answer, a material version and a change to a story plan (8.3: the plan's `editedById`, `updatedAt`). Each is one probe of its `[workspaceId, author, createdAt]` index, newest
     * first; one statement. THE SAMPLE BOOK IS LEFT OUT: its versions were written by the product when it was added
     * (a sample book takes no other write), so a table keyed by book skips the rows of a sample book.
     */
    async lastSaveAt(db: Db, workspaceId: string, userId: string): Promise<Date | null> {
        const rows = await db.$queryRaw<Array<{ at: Date | null }>>`
            SELECT (SELECT max(x.at) FROM (
                       (SELECT a."createdAt" AS at FROM "Answer" a
                         WHERE a."workspaceId" = ${workspaceId} AND a."answeredById" = ${userId}
                         ORDER BY a."createdAt" DESC LIMIT 1)
                       UNION ALL
                       (SELECT v."createdAt" FROM "BibleEntryVersion" v
                         WHERE v."workspaceId" = ${workspaceId} AND v."authorId" = ${userId}
                           AND NOT EXISTS (SELECT 1 FROM "Book" b WHERE b."id" = v."bookId" AND b."sample")
                         ORDER BY v."createdAt" DESC LIMIT 1)
                       UNION ALL
                       (SELECT v."createdAt" FROM "BibleRelationVersion" v
                         WHERE v."workspaceId" = ${workspaceId} AND v."authorId" = ${userId}
                           AND NOT EXISTS (SELECT 1 FROM "Book" b WHERE b."id" = v."bookId" AND b."sample")
                         ORDER BY v."createdAt" DESC LIMIT 1)
                       UNION ALL
                       (SELECT v."createdAt" FROM "SceneVersion" v
                         WHERE v."workspaceId" = ${workspaceId} AND v."authorId" = ${userId}
                         ORDER BY v."createdAt" DESC LIMIT 1)
                       UNION ALL
                       (SELECT v."createdAt" FROM "SceneNoteVersion" v
                         WHERE v."workspaceId" = ${workspaceId} AND v."authorId" = ${userId}
                         ORDER BY v."createdAt" DESC LIMIT 1)
                       UNION ALL
                       (SELECT v."createdAt" FROM "SceneCardVersion" v
                         WHERE v."workspaceId" = ${workspaceId} AND v."authorId" = ${userId}
                         ORDER BY v."createdAt" DESC LIMIT 1)
                       UNION ALL
                       (SELECT m."createdAt" FROM "MapSnapshot" m
                         WHERE m."workspaceId" = ${workspaceId} AND m."createdById" = ${userId}
                         ORDER BY m."createdAt" DESC LIMIT 1)
                       UNION ALL
                       (SELECT m."createdAt" FROM "MaterialAnswer" m
                         WHERE m."workspaceId" = ${workspaceId} AND m."createdById" = ${userId}
                         ORDER BY m."createdAt" DESC LIMIT 1)
                       UNION ALL
                       (SELECT m."createdAt" FROM "MaterialVersion" m
                         WHERE m."workspaceId" = ${workspaceId} AND m."createdById" = ${userId}
                         ORDER BY m."createdAt" DESC LIMIT 1)
                       UNION ALL
                       (SELECT p."updatedAt" FROM "RecombinationPlan" p
                         WHERE p."workspaceId" = ${workspaceId} AND p."editedById" = ${userId}
                         ORDER BY p."updatedAt" DESC LIMIT 1)
                   ) x) AS "at"`;
        return rows[0]?.at ?? null;
    },

    /** The ledger rows `userIds` already hold for `periodKey`, as `userId\u0000category`: a period claimed is not computed again. */
    async claimedFor(db: Db, workspaceId: string, userIds: readonly string[], periodKey: string): Promise<Set<string>> {
        if (userIds.length === 0) return new Set();
        const rows = await db.lifecycleEmail.findMany({ where: { workspaceId, userId: { in: [...userIds] }, periodKey }, select: { userId: true, category: true }, take: userIds.length * 4 });
        return new Set(rows.map((r) => `${r.userId}\u0000${r.category}`));
    },

    /** Whether the workspace is live (a deleted one is sent nothing, even for a row queued before its deletion). */
    async workspaceIsLive(db: Db, workspaceId: string): Promise<boolean> {
        return (await db.workspace.count({ where: { id: workspaceId, deletedAt: null } })) === 1;
    },

    /**
     * A week's figures for one member: counts only, each by its `[workspaceId, author, createdAt]` index. The sample
     * book's versions (the product's, written when it was added) are never counted as the member's changes.
     *
     * `bookScope` (Phase 7.3, D46 answer 10): a collaborator's granted books — only their rows are counted, so a book the
     * collaborator no longer reaches never shapes their note; null (a full member) counts every book, as before.
     */
    async progress(db: Db, workspaceId: string, userId: string, from: Date, to: Date, bookScope: readonly string[] | null = null): Promise<{ questionsAnswered: number; bibleChanges: number; scenesSaved: number }> {
        const window = { gte: from, lt: to };
        const inScope = bookScope === null ? {} : { bookId: { in: [...bookScope] } };
        const [questionsAnswered, bibleChanges, scenesSaved] = await Promise.all([
            LifecycleEmailRepository.questionsAnswered(db, workspaceId, userId, from, to, bookScope),
            db.bibleEntryVersion.count({ where: { workspaceId, authorId: userId, createdAt: window, book: { sample: false }, ...inScope } }),
            db.sceneVersion.count({ where: { workspaceId, authorId: userId, createdAt: window, ...inScope } }),
        ]);
        return { questionsAnswered, bibleChanges, scenesSaved };
    },

    /**
     * The QUESTIONS the member answered in the window, each once: an answer is append-only, so every re-answer while its
     * round is open is a new ANSWERED row (the next revision) of the same question, never another question answered.
     * One statement over the `[workspaceId, answeredById, createdAt]` index; a collaborator's through its granted books.
     */
    async questionsAnswered(db: Db, workspaceId: string, userId: string, from: Date, to: Date, bookScope: readonly string[] | null): Promise<number> {
        const inScope =
            bookScope === null
                ? Prisma.empty
                : Prisma.sql`AND EXISTS (SELECT 1 FROM "Question" q WHERE q."id" = a."questionId" AND q."bookId" = ANY(${[...bookScope]}::text[]))`;
        const rows = await db.$queryRaw<Array<{ n: number }>>`
            SELECT count(DISTINCT a."questionId")::int AS "n" FROM "Answer" a
             WHERE a."workspaceId" = ${workspaceId} AND a."answeredById" = ${userId} AND a."status" = 'ANSWERED'
               AND a."createdAt" >= ${from} AND a."createdAt" < ${to} ${inScope}`;
        return rows[0]?.n ?? 0;
    },
};

/** Live workspaces in id order after (or up to) a cursor: the dispatcher's discovery, outside row-level security. Ids only. */
export const LifecycleDiscoveryRepository = {
    after(db: Prisma.TransactionClient, cursor: string, take: number): Promise<Array<{ workspaceId: string }>> {
        return db.workspace
            .findMany({ where: { deletedAt: null, ...(cursor ? { id: { gt: cursor } } : {}) }, orderBy: { id: 'asc' }, take, select: { id: true } })
            .then((rows) => rows.map((r) => ({ workspaceId: r.id })));
    },
    upTo(db: Prisma.TransactionClient, cursor: string, take: number): Promise<Array<{ workspaceId: string }>> {
        return db.workspace
            .findMany({ where: { deletedAt: null, id: { lte: cursor } }, orderBy: { id: 'asc' }, take, select: { id: true } })
            .then((rows) => rows.map((r) => ({ workspaceId: r.id })));
    },
};
