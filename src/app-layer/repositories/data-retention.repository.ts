/**
 * The daily data retention's deletes (owner decisions 2026-12-12, issues #123 and #115; `usecases/data-retention.ts`).
 *
 * Every method runs OUTSIDE row-level security as the owning role (`runWithoutRls`, reason `data-retention`): app_user
 * holds no DELETE on any of these tables (`WorkspaceInvite`, `ShareLink`: revoked in the 7.3 migration; `UserSession`,
 * `StripeEvent`: no grant at all). Each delete is one bounded statement, and every age is the DATABASE's clock
 * (`now() AT TIME ZONE 'UTC'`, the columns being UTC without a zone). A row is deleted only once it has ENDED, and only
 * when its end is at least the window ago, so an open invitation, a live share link and a live session are never
 * candidates, whatever their age. Rows of a deleted workspace are left to its purge (a deleted workspace is closed to
 * every background job).
 */
import type { PrismaClient } from '@prisma/client';

export const DataRetentionRepository = {
    /** Invitations accepted, revoked or expired `days` or more ago (whichever came first). Returns the rows deleted. */
    async deleteEndedInvites(db: PrismaClient, days: number, batch: number): Promise<number> {
        return db.$executeRaw`
            DELETE FROM "WorkspaceInvite" WHERE "id" IN (
                SELECT i."id" FROM "WorkspaceInvite" i JOIN "Workspace" w ON w."id" = i."workspaceId"
                WHERE w."deletedAt" IS NULL
                  AND LEAST(i."expiresAt", i."acceptedAt", i."revokedAt") <= (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}::int)
                LIMIT ${batch}::int)`;
    },

    /** Share links revoked or expired `days` or more ago (whichever came first). */
    async deleteEndedShareLinks(db: PrismaClient, days: number, batch: number): Promise<number> {
        return db.$executeRaw`
            DELETE FROM "ShareLink" WHERE "id" IN (
                SELECT s."id" FROM "ShareLink" s JOIN "Workspace" w ON w."id" = s."workspaceId"
                WHERE w."deletedAt" IS NULL
                  AND LEAST(s."expiresAt", s."revokedAt") <= (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}::int)
                LIMIT ${batch}::int)`;
    },

    /**
     * Sessions revoked or expired `days` or more ago. A session whose `expiresAt` has passed is ended whether or not a
     * request has stamped `revokedAt` yet (`verifySession` refuses it either way), and a deleted row is refused as
     * `missing`: deleting an ended row can sign nobody in, and nobody out who was not already out.
     */
    async deleteEndedSessions(db: PrismaClient, days: number, batch: number): Promise<number> {
        return db.$executeRaw`
            DELETE FROM "UserSession" WHERE "id" IN (
                SELECT "id" FROM "UserSession"
                WHERE LEAST("expiresAt", "revokedAt") <= (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}::int)
                LIMIT ${batch}::int)`;
    },

    /** Processed Stripe event ids recorded `days` or more ago (global: no workspace). */
    /** In-app notifications made `days` or more ago, read or not (issue #110). */
    async deleteOldNotifications(db: PrismaClient, days: number, batch: number): Promise<number> {
        return db.$executeRaw`
            DELETE FROM "Notification" WHERE "id" IN (
                SELECT "id" FROM "Notification"
                WHERE "createdAt" <= (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}::int)
                LIMIT ${batch}::int)`;
    },

    async deleteOldStripeEvents(db: PrismaClient, days: number, batch: number): Promise<number> {
        return db.$executeRaw`
            DELETE FROM "StripeEvent" WHERE "id" IN (
                SELECT "id" FROM "StripeEvent"
                WHERE "processedAt" <= (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}::int)
                LIMIT ${batch}::int)`;
    },
};
