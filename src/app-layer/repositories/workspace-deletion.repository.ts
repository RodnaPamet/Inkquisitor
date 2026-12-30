/**
 * Whole-workspace deletion's queries (Phase 5.H-a, D36). No authorization here: `usecases/workspace-deletion.ts` asks
 * permission first. Three kinds of caller:
 *
 *   - inside the workspace's own context (`runInWorkspaceContext`, app_user, its row-level security): marking it
 *     deleted, restoring it, counting what it holds;
 *   - the discovery bypass (`workspace-deletion-discovery`, ids, names and dates only): the account's restorable
 *     workspaces, the purge's due list, the other memberships of an account;
 *   - the purge bypass (`workspace-purge`), as the owning role, in one transaction: lock, delete, the account, the
 *     audit trail and the platform's record of the purge (the D36 addendum, decision A).
 *
 * Every read is bounded. `deletedAt` is stamped by the database's clock for app_user (trigger
 * `workspace_deleted_at_is_now`), so the value this module writes is replaced.
 */
import type { Prisma, PrismaClient } from '@prisma/client';

type Db = Prisma.TransactionClient | PrismaClient;

/** Restorable workspaces an account lists at most (an author has few; the bound is a safety net). */
export const RESTORABLE_WORKSPACES_MAX = 50;
/** Members of one workspace whose account deletion a purge honours at most (a workspace has few members). */
const MEMBERS_ASKING_MAX = 1_000;

export const WorkspaceDeletionRepository = {
    async dbNow(db: Db): Promise<Date> {
        const [{ now }] = await db.$queryRaw<Array<{ now: Date }>>`SELECT now() AS "now"`;
        return now;
    },

    /** The account's memberships in workspaces other than `workspaceId` that are not deleted (an account still in use elsewhere). */
    async countOtherMemberships(db: Db, userId: string, workspaceId: string): Promise<number> {
        return db.workspaceMembership.count({ where: { userId, workspaceId: { not: workspaceId }, workspace: { deletedAt: null } } });
    },

    async findLive(db: Db, workspaceId: string) {
        return db.workspace.findFirst({ where: { id: workspaceId, deletedAt: null }, select: { id: true, name: true } });
    },

    /** Mark a live workspace deleted (inside its context); null when it was not live. */
    async markDeleted(db: Db, workspaceId: string, data: { deletedById: string; purgeAccountOfId: string | null }): Promise<{ deletedAt: Date } | null> {
        const r = await db.workspace.updateMany({ where: { id: workspaceId, deletedAt: null }, data: { deletedAt: new Date(), deletedById: data.deletedById, purgeAccountOfId: data.purgeAccountOfId } });
        if (r.count !== 1) return null;
        const row = await db.workspace.findFirst({ where: { id: workspaceId }, select: { deletedAt: true } });
        return row?.deletedAt ? { deletedAt: row.deletedAt } : null;
    },

    /** Every book of a workspace, deleted ones included, in id order after `after` (13.2: whose files the purge removes). */
    async bookIds(db: Db, workspaceId: string, after: string, take: number): Promise<string[]> {
        return (await db.book.findMany({ where: { workspaceId, id: { gt: after } }, orderBy: { id: 'asc' }, take, select: { id: true } })).map((b) => b.id);
    },

    /**
     * 17.1: the folders of a workspace's studies of games (`<app data>/evidence/<folderId>/`), in id order after `after`. The
     * purge's one reading of the evidence room, outside row-level security: two random ids a row, never a sealed column.
     */
    async evidenceFolders(db: Db, workspaceId: string, after: string, take: number): Promise<Array<{ id: string; folderId: string }>> {
        return db.evidenceStudy.findMany({ where: { workspaceId, id: { gt: after } }, orderBy: { id: 'asc' }, take, select: { id: true, folderId: true } });
    },

    /** What a workspace holds, counted (an audit row's details: counts only). */
    async contents(db: Db, workspaceId: string): Promise<{ bookCount: number; memberCount: number }> {
        const [bookCount, memberCount] = [await db.book.count({ where: { workspaceId } }), await db.workspaceMembership.count({ where: { workspaceId } })];
        return { bookCount, memberCount };
    },

    /** The account's deleted workspaces it is an OWNER of, deleted after `since` (still restorable), newest first. */
    async restorableForOwner(db: Db, userId: string, since: Date) {
        const rows = await db.workspaceMembership.findMany({
            where: { userId, role: 'OWNER', workspace: { deletedAt: { gt: since } } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: RESTORABLE_WORKSPACES_MAX,
            select: { workspace: { select: { id: true, name: true, slug: true, deletedAt: true, purgeAccountOfId: true } } },
        });
        return rows.map((r) => r.workspace);
    },

    /** Restore a workspace deleted after `since` (inside its context): its slug, or null when it is not restorable. */
    async restore(db: Db, workspaceId: string, since: Date): Promise<string | null> {
        const r = await db.workspace.updateMany({ where: { id: workspaceId, deletedAt: { gt: since } }, data: { deletedAt: null, deletedById: null, purgeAccountOfId: null } });
        if (r.count !== 1) return null;
        return (await db.workspace.findFirst({ where: { id: workspaceId }, select: { slug: true } }))?.slug ?? null;
    },

    /**
     * Workspaces deleted at or before `cutoff`, in id order past `after` (and at or before `upTo`, on the sweep's wrap),
     * at most `take` (the purge's discovery, A-65: `sweepRing`). Ids only. `workspaceIds` narrows it (tests).
     */
    async listPurgeDue(db: Db, cutoff: Date, bound: { after: string; upTo?: string; workspaceIds?: readonly string[] }, take: number): Promise<Array<{ id: string }>> {
        const range = bound.upTo !== undefined ? { gt: bound.after, lte: bound.upTo } : { gt: bound.after };
        return db.workspace.findMany({
            where: { deletedAt: { lte: cutoff }, id: bound.workspaceIds ? { ...range, in: [...bound.workspaceIds] } : range },
            orderBy: { id: 'asc' },
            select: { id: true },
            take,
        });
    },

    /** Lock a workspace still due for purge to commit; what the purge needs of it, or null (restored, or gone). */
    async lockPurgeDue(db: Db, workspaceId: string, cutoff: Date): Promise<{ purgeAccountOfId: string | null } | null> {
        const rows = await db.$queryRaw<Array<{ purgeAccountOfId: string | null }>>`
            SELECT "purgeAccountOfId" FROM "Workspace" WHERE "id" = ${workspaceId} AND "deletedAt" IS NOT NULL AND "deletedAt" <= ${cutoff} FOR UPDATE`;
        return rows[0] ?? null;
    },

    /** Delete a workspace due for purge, for good: its cascade takes every workspace-scoped row. */
    async purge(db: Db, workspaceId: string, cutoff: Date): Promise<number> {
        return db.$executeRaw`DELETE FROM "Workspace" WHERE "id" = ${workspaceId} AND "deletedAt" IS NOT NULL AND "deletedAt" <= ${cutoff}`;
    },

    /**
     * Delete a PURGED workspace's audit trail (the D36 addendum, decision A), after its row: the append-only trigger
     * admits these deletes only for a workspace whose row is gone and which this transaction names in the
     * transaction-local `inkquisitor.workspace_purge` setting, and only for a role other than app_user. The trail's own
     * lock first, so an append that raced the purge either lands before this delete (and goes with it) or is refused
     * after it (an audit row for a workspace that does not exist is refused by trigger). Returns the rows deleted.
     */
    async deleteAuditTrail(db: Db, workspaceId: string): Promise<number> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'audit:' + workspaceId}))`;
        await db.$executeRaw`SELECT set_config('inkquisitor.workspace_purge', ${workspaceId}, true)`;
        const deleted = await db.$executeRaw`DELETE FROM "AuditLog" WHERE "workspaceId" = ${workspaceId}`;
        await db.$executeRaw`SELECT set_config('inkquisitor.workspace_purge', '', true)`;
        return deleted;
    },

    /** The platform's one record of a purge: the workspace's id and the date (nothing else; never read by a request). */
    async recordPurged(db: Db, workspaceId: string): Promise<void> {
        await db.$executeRaw`INSERT INTO "PurgedWorkspace" ("purgedWorkspaceId", "purgedAt") VALUES (${workspaceId}, (now() AT TIME ZONE 'UTC')) ON CONFLICT ("purgedWorkspaceId") DO NOTHING`;
    },

    /**
     * Record the account's own deletion request (5.H-b, issue #77 item 2), by the database's clock; a request already
     * recorded keeps its time.
     */
    async requestAccountDeletion(db: Db, userId: string): Promise<void> {
        await db.$executeRaw`UPDATE "User" SET "deletionRequestedAt" = (now() AT TIME ZONE 'UTC') WHERE "id" = ${userId} AND "deletionRequestedAt" IS NULL`;
    },

    /** Cancel it, unless another deleted workspace still carries the same request for this account. */
    async cancelAccountDeletion(db: Db, userId: string): Promise<void> {
        await db.$executeRaw`UPDATE "User" SET "deletionRequestedAt" = NULL WHERE "id" = ${userId}
            AND NOT EXISTS (SELECT 1 FROM "Workspace" w WHERE w."purgeAccountOfId" = ${userId} AND w."deletedAt" IS NOT NULL)`;
    },

    /**
     * The workspace's members whose account asked to be deleted (5.H-b): read before the row goes, so the purge that
     * removes an account's LAST membership honours the request whichever workspace it was asked with. Bounded: a
     * workspace has few members.
     */
    async membersAskingDeletion(db: Db, workspaceId: string): Promise<string[]> {
        const rows = await db.$queryRaw<Array<{ id: string }>>`
            SELECT u."id" FROM "WorkspaceMembership" m JOIN "User" u ON u."id" = m."userId"
            WHERE m."workspaceId" = ${workspaceId} AND u."deletionRequestedAt" IS NOT NULL
            ORDER BY u."id" LIMIT ${MEMBERS_ASKING_MAX}`;
        return rows.map((r) => r.id);
    },

    /**
     * Delete an account ONLY while it holds no membership, in the caller's transaction (#79): its sessions and sign-in
     * links go by cascade, and the rows it authored keep NULL as their author. The account's row is
     * locked FOR UPDATE first, then its memberships counted: an invitation being redeemed at the same moment inserts a
     * membership under a KEY SHARE lock on the same row, so either the redemption commits first and the count sees its
     * membership (the account is kept: accepting delays the deletion), or this lock comes first and the redemption's
     * foreign key finds the account gone. Never a count read before the lock, which a delete could then cascade past.
     * `requireRequest`: only an account whose own deletion request (`deletionRequestedAt`) stands. True when deleted.
     */
    async deleteAccountIfUnheld(db: Db, userId: string, options: { requireRequest: boolean }): Promise<boolean> {
        const locked = options.requireRequest
            ? await db.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "User" WHERE "id" = ${userId} AND "deletionRequestedAt" IS NOT NULL FOR UPDATE`
            : await db.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
        if (locked.length === 0) return false;
        if ((await db.workspaceMembership.count({ where: { userId } })) > 0) return false;
        return (await db.$executeRaw`DELETE FROM "User" WHERE "id" = ${userId}`) === 1;
    },

    /**
     * Accounts that asked to be deleted and hold no membership at all — live, deleted or in a workspace's restore
     * window (#79: the last membership ended without a purge, the person removed). Ids and request times only, oldest
     * request first, from a keyset cursor (`after`) so a run that drains several pages never reads an account twice.
     */
    async listAccountsDueForDeletion(db: Db, take: number, after: { requestedAt: Date; id: string } | null = null): Promise<Array<{ id: string; requestedAt: Date }>> {
        return after
            ? db.$queryRaw<Array<{ id: string; requestedAt: Date }>>`
                SELECT u."id", u."deletionRequestedAt" AS "requestedAt" FROM "User" u
                WHERE u."deletionRequestedAt" IS NOT NULL
                  AND (u."deletionRequestedAt", u."id") > (${after.requestedAt}::timestamp, ${after.id})
                  AND NOT EXISTS (SELECT 1 FROM "WorkspaceMembership" m WHERE m."userId" = u."id")
                ORDER BY u."deletionRequestedAt", u."id" LIMIT ${take}::int`
            : db.$queryRaw<Array<{ id: string; requestedAt: Date }>>`
                SELECT u."id", u."deletionRequestedAt" AS "requestedAt" FROM "User" u
                WHERE u."deletionRequestedAt" IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM "WorkspaceMembership" m WHERE m."userId" = u."id")
                ORDER BY u."deletionRequestedAt", u."id" LIMIT ${take}::int`;
    },

    /** Whether this account's own deletion request stands (the invitation page says accepting does not cancel it). */
    async accountDeletionRequested(db: Db, userId: string): Promise<boolean> {
        const rows = await db.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "User" WHERE "id" = ${userId} AND "deletionRequestedAt" IS NOT NULL`;
        return rows.length === 1;
    },
};
