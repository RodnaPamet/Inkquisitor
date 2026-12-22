/**
 * In-app notifications (issue #110). Workspace-scoped (row-level security, the book scope on `bookId`), every query
 * also filtered by `workspaceId`, and every read and update of a person's notifications by their `userId`: the
 * database admits any member's row to the workspace's context, so the person is the repository's filter, never the
 * caller's. Writes run in the transaction of the act that caused them, under its context.
 */
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { BACKGROUND_REFUSED_COUNT_MAX, type NotificationKind } from '@/lib/notifications/vocabulary';

type Db = Prisma.TransactionClient;

export interface NotificationWrite {
    workspaceId: string;
    userId: string;
    kind: NotificationKind;
    actorId: string | null;
    bookId?: string;
    threadId?: string;
    commentId?: string;
    editorQuestionId?: string;
    membershipId?: string;
}

const NOTIFICATION_READ = {
    id: true,
    kind: true,
    createdAt: true,
    readAt: true,
    bookId: true,
    membershipId: true,
    refusedCount: true,
    actor: { select: { name: true } },
    book: { select: { title: true, deletedAt: true } },
    editorQuestion: { select: { sessionId: true } },
} as const;

export const NotificationRepository = {
    /**
     * The collaborators who hold a grant for `bookId` (`MembershipBookGrant`; only a collaborator's membership holds
     * one), user ids only. Read outside row-level security, before the act's transaction opens (`readBookReach`).
     */
    collaboratorsGrantedBook(db: Db, workspaceId: string, bookId: string, take: number) {
        return db.workspaceMembership.findMany({
            where: { workspaceId, collaboratorKind: { not: null }, bookGrants: { some: { bookId } } },
            select: { userId: true },
            take,
        });
    },

    /** The memberships here of `userIds` (role and kind); anyone without one here is not returned. */
    memberships(db: Db, workspaceId: string, userIds: readonly string[]) {
        return db.workspaceMembership.findMany({
            where: { workspaceId, userId: { in: [...userIds] } },
            select: { userId: true, role: true, collaboratorKind: true },
            take: userIds.length,
        });
    },

    /** The workspace's full OWNERs (never a collaborator). */
    ownerUserIds(db: Db, workspaceId: string, take: number) {
        return db.workspaceMembership.findMany({ where: { workspaceId, role: 'OWNER', collaboratorKind: null }, select: { userId: true }, orderBy: { createdAt: 'asc' }, take });
    },

    /** The editor question a question was asked from, if it was one. */
    editorQuestionFor(db: Db, workspaceId: string, sessionId: string, questionId: string) {
        return db.editorQuestion.findUnique({ where: { workspaceId_sessionId_questionId: { workspaceId, sessionId, questionId } }, select: { id: true, askedById: true } });
    },

    /** Who among `userIds` turned `kind` off here. */
    async turnedOff(db: Db, workspaceId: string, kind: NotificationKind, userIds: readonly string[]): Promise<Set<string>> {
        if (userIds.length === 0) return new Set();
        const rows = await db.notificationPreference.findMany({ where: { workspaceId, kind, enabled: false, userId: { in: [...userIds] } }, select: { userId: true }, take: userIds.length });
        return new Set(rows.map((r) => r.userId));
    },

    /** One a person and subject: a repeat (an answer's revision, a retried act) adds nothing. */
    async createMany(db: Db, rows: readonly NotificationWrite[]): Promise<number> {
        if (rows.length === 0) return 0;
        return (await db.notification.createMany({ data: [...rows], skipDuplicates: true })).count;
    },

    /**
     * A background pass's notice (#122): one a person, book and UTC day. A later pass that day adds its count, marks it
     * unread again and moves its time to this raise (so the bell dates and lists it as new, the review's
     * background-refusals/U-3; for app_user the database's clock, trigger `notification_created_at_is_a_raise`), in ONE
     * statement (`ON CONFLICT` on the unique key), so two passes at once never clash.
     */
    async addBackgroundRefusals(db: Db, input: { workspaceId: string; bookId: string; period: string; count: number; userIds: readonly string[] }): Promise<number> {
        if (input.userIds.length === 0 || input.count < 1) return 0;
        const count = Math.min(Math.trunc(input.count), BACKGROUND_REFUSED_COUNT_MAX);
        const values = input.userIds.map(
            (userId) => Prisma.sql`(${randomUUID()}, ${input.workspaceId}, ${userId}, 'BACKGROUND_REFUSED', ${input.bookId}, ${input.period}, ${count})`,
        );
        return db.$executeRaw`
            INSERT INTO "Notification" ("id", "workspaceId", "userId", "kind", "bookId", "period", "refusedCount")
            VALUES ${Prisma.join(values)}
            ON CONFLICT ("workspaceId", "userId", "bookId", "period") DO UPDATE
               SET "refusedCount" = LEAST("Notification"."refusedCount" + EXCLUDED."refusedCount", ${BACKGROUND_REFUSED_COUNT_MAX}),
                   "readAt" = NULL,
                   "createdAt" = EXCLUDED."createdAt"`;
    },

    /** A person's notifications, newest first (`take` is one more than shown, to say it was cut). */
    listForUser(db: Db, workspaceId: string, userId: string, take: number) {
        return db.notification.findMany({ where: { workspaceId, userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: NOTIFICATION_READ });
    },

    /** A person's unread notifications, counted up to `take`. */
    countUnread(db: Db, workspaceId: string, userId: string, take: number) {
        return db.notification.count({ where: { workspaceId, userId, readAt: null }, take });
    },

    /** Mark a person's own notifications read: the ids named, or every unread one. */
    async markRead(db: Db, workspaceId: string, userId: string, ids: readonly string[] | null, now: Date): Promise<number> {
        const where = ids === null ? { workspaceId, userId, readAt: null } : { workspaceId, userId, readAt: null, id: { in: [...ids] } };
        return (await db.notification.updateMany({ where, data: { readAt: now } })).count;
    },

    listPreferences(db: Db, workspaceId: string, userId: string, take: number) {
        return db.notificationPreference.findMany({ where: { workspaceId, userId }, select: { kind: true, enabled: true }, take });
    },

    setPreference(db: Db, workspaceId: string, userId: string, kind: NotificationKind, enabled: boolean) {
        return db.notificationPreference.upsert({
            where: { workspaceId_userId_kind: { workspaceId, userId, kind } },
            create: { workspaceId, userId, kind, enabled },
            update: { enabled },
            select: { kind: true },
        });
    },
};
