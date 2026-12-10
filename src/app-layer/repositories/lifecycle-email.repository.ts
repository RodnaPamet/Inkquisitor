/**
 * The lifecycle email ledger and what a lifecycle email reads (Phase 7.2, D44). Every method takes the caller's
 * `runInWorkspaceContext` transaction and filters by `workspaceId`; none reads a column an author wrote — dates and
 * counts only.
 */
import type { Prisma } from '@prisma/client';
import type { LifecycleEmailCategory, LifecycleEmailReason } from '@/lib/email/vocabulary';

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

    /** The members a lifecycle email may be about, oldest first (app_user reads a user's id, name and email only). */
    members(db: Db, workspaceId: string, take: number) {
        return db.workspaceMembership.findMany({ where: { workspaceId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: { userId: true, role: true, createdAt: true } });
    },

    membership(db: Db, workspaceId: string, userId: string) {
        return db.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, select: { userId: true, role: true, createdAt: true } });
    },

    /** When `userId` last answered an interview question here (any status of answer), or null. */
    async lastAnswerAt(db: Db, workspaceId: string, userId: string): Promise<Date | null> {
        const row = await db.answer.findFirst({ where: { workspaceId, answeredById: userId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
        return row?.createdAt ?? null;
    },

    /** A week's figures for one member: counts only. */
    async progress(db: Db, workspaceId: string, userId: string, from: Date, to: Date): Promise<{ questionsAnswered: number; bibleChanges: number; scenesSaved: number }> {
        const window = { gte: from, lt: to };
        const [questionsAnswered, bibleChanges, scenesSaved] = await Promise.all([
            db.answer.count({ where: { workspaceId, answeredById: userId, status: 'ANSWERED', createdAt: window } }),
            db.bibleEntryVersion.count({ where: { workspaceId, authorId: userId, createdAt: window } }),
            db.sceneVersion.count({ where: { workspaceId, authorId: userId, createdAt: window } }),
        ]);
        return { questionsAnswered, bibleChanges, scenesSaved };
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
