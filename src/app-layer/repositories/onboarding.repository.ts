/**
 * One member's onboarding in one workspace (Phase 7.2, D44). Ids, dates and codes only: no column here holds a word
 * an author wrote. Every method takes the usecase's `runInWorkspaceContext` transaction and filters by workspace.
 */
import type { PrismaTx } from '@/lib/db/rls-middleware';

type Db = PrismaTx;

const SELECT = {
    id: true,
    bookId: true,
    premiseElementId: true,
    skippedAt: true,
    tourSeen: true,
    tourDismissedAt: true,
} as const;

export const OnboardingRepository = {
    find(db: Db, workspaceId: string, userId: string) {
        return db.onboardingState.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, select: SELECT });
    },

    /**
     * The member's row, made when there is none. INSERT … ON CONFLICT DO NOTHING, then the read: two requests making
     * the row at once (the tour's two steps, a skip beside a start) both get it. An upsert raised P2002 for the loser
     * of that race, which also aborted its transaction.
     */
    async ensure(db: Db, workspaceId: string, userId: string) {
        await db.onboardingState.createMany({ data: [{ workspaceId, userId }], skipDuplicates: true });
        return db.onboardingState.findUniqueOrThrow({ where: { workspaceId_userId: { workspaceId, userId } }, select: SELECT });
    },

    /**
     * Take the member's row FOR UPDATE. `startOnboarding` writes the row AFTER the bible's own create has appended an
     * audit row (the audit lock is held to commit), while `skipOnboarding` writes the row and THEN audits: taking the
     * row first here gives both the one order, row then audit (CLAUDE.md, "AUDIT LAST"), so the two never deadlock.
     */
    async lock(db: Db, workspaceId: string, userId: string): Promise<void> {
        await db.$queryRaw`SELECT "id" FROM "OnboardingState" WHERE "workspaceId" = ${workspaceId} AND "userId" = ${userId} FOR UPDATE`;
    },

    /** The book the welcome page made and its premise entry; only while the row names no book yet (1 when written). */
    async setBook(db: Db, workspaceId: string, userId: string, bookId: string, premiseElementId: string): Promise<number> {
        const res = await db.onboardingState.updateMany({ where: { workspaceId, userId, bookId: null }, data: { bookId, premiseElementId } });
        return res.count;
    },

    /** A row naming a book that is gone gives it up, so the next start can name a new one. */
    async clearBook(db: Db, workspaceId: string, userId: string): Promise<void> {
        await db.onboardingState.updateMany({ where: { workspaceId, userId }, data: { bookId: null, premiseElementId: null } });
    },

    async setSkipped(db: Db, workspaceId: string, userId: string, at: Date): Promise<number> {
        const res = await db.onboardingState.updateMany({ where: { workspaceId, userId, skippedAt: null }, data: { skippedAt: at } });
        return res.count;
    },

    async setTour(db: Db, workspaceId: string, userId: string, data: { tourSeen?: string[]; tourDismissedAt?: Date }): Promise<void> {
        await db.onboardingState.updateMany({ where: { workspaceId, userId }, data });
    },
};
