/**
 * Plans and billing (Phase 7.1, D43): a workspace's `BillingAccount`, the processed Stripe events and the monthly
 * usage counters.
 *
 *   BillingRepository      reads a workspace's account (any client: app_user may SELECT its own row under row-level
 *                          security) and writes it ONLY outside it (`runWithoutRls`, reason `billing`): app_user holds
 *                          no INSERT or UPDATE on the table, so no workspace-context code path can change a plan.
 *   StripeEventRepository  the processed event ids (global, no app_user grant): `claim` is the idempotency of the
 *                          webhook, one INSERT … ON CONFLICT DO NOTHING in the transaction that applies the event.
 *   UsageRepository        the month's counters, written in the workspace's context: `reserveQuestions` is THE meter
 *                          of generated questions — under the month row's lock it grants at most what the plan's
 *                          allowance leaves and adds exactly what it granted, in the transaction that persists them.
 */
import type { PrismaClient } from '@prisma/client';

import type { PrismaTx } from '@/lib/db/rls-middleware';
import { isPaidPlan, isPlan, type PaidPlan, type Plan } from '@/lib/billing/plans';

type Db = PrismaTx | PrismaClient;

export interface BillingAccountRow {
    readonly workspaceId: string;
    readonly plan: Plan;
    readonly status: string;
    readonly stripeCustomerId: string | null;
    readonly stripeSubscriptionId: string | null;
    /** The stored ceiling in micro-dollars, or null (the plan's cap; the deployment's default self-hosted). */
    readonly aiCeilingMicroUsd: number | null;
    readonly currentPeriodEnd: Date | null;
    /** The subscription ends at its period's close (#98: set from Stripe's answer, by the webhook or the call). */
    readonly cancelAtPeriodEnd: boolean;
    /** #98: the cancellation a workspace deletion asked for — `PENDING` until Stripe takes it, `DONE`, or null. */
    readonly deletionCancel: 'PENDING' | 'DONE' | null;
    readonly deletionCancelAttempts: number;
    /** The 7.1 review: the Checkout session this workspace last opened, while one is stored (one open at a time). */
    readonly checkoutSession: StoredCheckoutSession | null;
}

/** A workspace's stored Checkout session: its id, when Stripe expires it, and the plan it buys. */
export interface StoredCheckoutSession {
    readonly id: string;
    readonly expiresAt: Date;
    readonly plan: PaidPlan;
}

const SELECT = {
    workspaceId: true,
    plan: true,
    status: true,
    stripeCustomerId: true,
    stripeSubscriptionId: true,
    aiCeilingMicroUsd: true,
    currentPeriodEnd: true,
    cancelAtPeriodEnd: true,
    deletionCancel: true,
    deletionCancelAttempts: true,
    checkoutSessionId: true,
    checkoutSessionExpiresAt: true,
    checkoutSessionPlan: true,
} as const;

type StoredRow = {
    workspaceId: string;
    plan: string;
    status: string;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    aiCeilingMicroUsd: bigint | null;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    deletionCancel: string | null;
    deletionCancelAttempts: number;
    checkoutSessionId: string | null;
    checkoutSessionExpiresAt: Date | null;
    checkoutSessionPlan: string | null;
};

function rowOf(r: StoredRow | null): BillingAccountRow | null {
    if (!r) return null;
    return {
        workspaceId: r.workspaceId,
        // A plan this build does not know entitles to the least (a CHECK holds the column to the three it knows).
        plan: isPlan(r.plan) ? r.plan : 'FREE',
        status: r.status,
        stripeCustomerId: r.stripeCustomerId,
        stripeSubscriptionId: r.stripeSubscriptionId,
        aiCeilingMicroUsd: r.aiCeilingMicroUsd === null ? null : Number(r.aiCeilingMicroUsd),
        currentPeriodEnd: r.currentPeriodEnd,
        cancelAtPeriodEnd: r.cancelAtPeriodEnd,
        deletionCancel: r.deletionCancel === 'PENDING' || r.deletionCancel === 'DONE' ? r.deletionCancel : null,
        deletionCancelAttempts: r.deletionCancelAttempts,
        // All three or none (CHECK); a plan this build does not sell reads as no session (a new one is opened).
        checkoutSession:
            r.checkoutSessionId && r.checkoutSessionExpiresAt && isPaidPlan(r.checkoutSessionPlan)
                ? { id: r.checkoutSessionId, expiresAt: r.checkoutSessionExpiresAt, plan: r.checkoutSessionPlan }
                : null,
    };
}

/** What a subscription event writes to an account. */
export interface AccountChange {
    readonly plan: Plan;
    readonly status: string;
    readonly stripeSubscriptionId: string | null;
    readonly aiCeilingMicroUsd: number;
    readonly currentPeriodEnd: Date | null;
    readonly cancelAtPeriodEnd: boolean;
}

export const BillingRepository = {
    async find(db: Db, workspaceId: string): Promise<BillingAccountRow | null> {
        return rowOf(await db.billingAccount.findUnique({ where: { workspaceId }, select: SELECT }));
    },

    /**
     * Outside row-level security only, on an account the caller holds locked (the 7.1 review): the Checkout session
     * the workspace has open now, or none.
     */
    async setCheckoutSession(db: PrismaTx, workspaceId: string, session: StoredCheckoutSession | null): Promise<void> {
        await db.billingAccount.update({
            where: { workspaceId },
            data: { checkoutSessionId: session?.id ?? null, checkoutSessionExpiresAt: session?.expiresAt ?? null, checkoutSessionPlan: session?.plan ?? null },
        });
    },

    /** Outside row-level security only: forget the stored session when it is this one (the webhook, on its completion). */
    async clearCheckoutSession(db: PrismaTx, workspaceId: string, sessionId: string): Promise<boolean> {
        const r = await db.billingAccount.updateMany({
            where: { workspaceId, checkoutSessionId: sessionId },
            data: { checkoutSessionId: null, checkoutSessionExpiresAt: null, checkoutSessionPlan: null },
        });
        return r.count > 0;
    },

    /** Outside row-level security only: the account a Stripe customer belongs to, its row locked for the change. */
    async lockByCustomer(db: PrismaTx, stripeCustomerId: string): Promise<BillingAccountRow | null> {
        const ids = await db.$queryRaw<{ workspaceId: string }[]>`
            SELECT "workspaceId" FROM "BillingAccount" WHERE "stripeCustomerId" = ${stripeCustomerId} FOR UPDATE`;
        if (ids.length === 0) return null;
        return rowOf(await db.billingAccount.findUnique({ where: { workspaceId: ids[0].workspaceId }, select: SELECT }));
    },

    /**
     * Outside row-level security only: record the workspace's Stripe customer, creating its account (FREE, no
     * subscription) when it has none. A customer already recorded is never replaced (it is unique and holds the
     * subscriptions): the stored one is returned, and the caller uses it.
     */
    async attachCustomer(db: PrismaTx, workspaceId: string, stripeCustomerId: string): Promise<string> {
        await db.$executeRaw`
            INSERT INTO "BillingAccount" ("id", "workspaceId", "stripeCustomerId", "updatedAt")
            VALUES (${`ba_${workspaceId}`}, ${workspaceId}, ${stripeCustomerId}, now())
            ON CONFLICT ("workspaceId") DO UPDATE
               SET "stripeCustomerId" = COALESCE("BillingAccount"."stripeCustomerId", EXCLUDED."stripeCustomerId"), "updatedAt" = now()`;
        const row = await db.billingAccount.findUnique({ where: { workspaceId }, select: { stripeCustomerId: true } });
        return row?.stripeCustomerId ?? stripeCustomerId;
    },

    /** Outside row-level security only: write a subscription's state to an account the caller holds locked. */
    async applyChange(db: PrismaTx, workspaceId: string, change: AccountChange): Promise<void> {
        await db.billingAccount.update({
            where: { workspaceId },
            data: {
                plan: change.plan,
                status: change.status,
                stripeSubscriptionId: change.stripeSubscriptionId,
                aiCeilingMicroUsd: BigInt(change.aiCeilingMicroUsd),
                currentPeriodEnd: change.currentPeriodEnd,
                cancelAtPeriodEnd: change.cancelAtPeriodEnd,
            },
        });
    },

    /** Outside row-level security only: a workspace's account, its row locked (#98). */
    async lockForWorkspace(db: PrismaTx, workspaceId: string): Promise<BillingAccountRow | null> {
        const ids = await db.$queryRaw<{ workspaceId: string }[]>`
            SELECT "workspaceId" FROM "BillingAccount" WHERE "workspaceId" = ${workspaceId} FOR UPDATE`;
        if (ids.length === 0) return null;
        return rowOf(await db.billingAccount.findUnique({ where: { workspaceId }, select: SELECT }));
    },

    /**
     * Outside row-level security only (#98; the audit, A-12): whether the workspace is deleted now (not restored, not
     * gone). Read by the deletion's cancellation under the account's lock, which a restore's offer also takes, so a
     * restore that committed first is seen and one that commits after finds the state this transaction leaves.
     */
    async workspaceDeleted(db: PrismaTx, workspaceId: string): Promise<boolean> {
        const row = await db.workspace.findUnique({ where: { id: workspaceId }, select: { deletedAt: true } });
        return row?.deletedAt != null;
    },

    /** Outside row-level security only (#98): the deletion's cancellation state, and Stripe's answer when one came. */
    async setDeletionCancel(db: PrismaTx, workspaceId: string, state: 'PENDING' | 'DONE' | null, cancelAtPeriodEnd?: boolean): Promise<void> {
        await db.billingAccount.update({
            where: { workspaceId },
            data: {
                deletionCancel: state,
                ...(state === 'PENDING' ? {} : { deletionCancelError: null }),
                ...(state === null ? { deletionCancelAttempts: 0 } : {}),
                ...(cancelAtPeriodEnd === undefined ? {} : { cancelAtPeriodEnd }),
            },
        });
    },

    /** Outside row-level security only (#98): a failed cancellation call, counted, its code kept (never a message). */
    async recordDeletionCancelFailure(db: PrismaTx, workspaceId: string, code: string): Promise<void> {
        await db.billingAccount.update({ where: { workspaceId }, data: { deletionCancelAttempts: { increment: 1 }, deletionCancelError: code } });
    },

    /** Outside row-level security only (#98): Stripe's answer about whether the subscription ends at its period's close. */
    async setCancelAtPeriodEnd(db: PrismaTx, workspaceId: string, cancelAtPeriodEnd: boolean): Promise<void> {
        await db.billingAccount.update({ where: { workspaceId }, data: { cancelAtPeriodEnd } });
    },

    /**
     * Outside row-level security only (#98): deleted workspaces holding a subscription whose cancellation has not
     * reached Stripe — a failed call (`PENDING`), or one the request could not even mark (NULL) — oldest first.
     */
    async pendingDeletionCancels(db: Db, take: number): Promise<string[]> {
        const rows = await db.billingAccount.findMany({
            where: {
                stripeSubscriptionId: { not: null },
                OR: [{ deletionCancel: 'PENDING' }, { deletionCancel: null }],
                workspace: { deletedAt: { not: null } },
            },
            orderBy: [{ updatedAt: 'asc' }, { workspaceId: 'asc' }],
            take,
            select: { workspaceId: true },
        });
        return rows.map((r) => r.workspaceId);
    },
};

/**
 * #98: purged workspaces' Stripe customers still to be deleted at Stripe. GLOBAL (no workspace: the workspace is gone),
 * written and read only outside row-level security by the workspace purge (app_user holds no grant).
 */
export const StripeCustomerCleanupRepository = {
    async add(db: PrismaTx, stripeCustomerId: string): Promise<void> {
        await db.$executeRaw`
            INSERT INTO "StripeCustomerCleanup" ("stripeCustomerId", "updatedAt") VALUES (${stripeCustomerId}, now())
            ON CONFLICT ("stripeCustomerId") DO NOTHING`;
    },

    /** The customers still to delete, oldest first. */
    async listDue(db: Db, take: number): Promise<string[]> {
        const rows = await db.stripeCustomerCleanup.findMany({ orderBy: [{ createdAt: 'asc' }, { stripeCustomerId: 'asc' }], take, select: { stripeCustomerId: true } });
        return rows.map((r) => r.stripeCustomerId);
    },

    async recordFailure(db: Db, stripeCustomerId: string, code: string): Promise<void> {
        await db.stripeCustomerCleanup.updateMany({ where: { stripeCustomerId }, data: { attempts: { increment: 1 }, lastError: code } });
    },

    async remove(db: Db, stripeCustomerId: string): Promise<void> {
        await db.stripeCustomerCleanup.deleteMany({ where: { stripeCustomerId } });
    },
};

export const StripeEventRepository = {
    /** Record an event as processed. False when it already was (a replay: the caller changes nothing). */
    async claim(db: PrismaTx, id: string, type: string): Promise<boolean> {
        const inserted = await db.$executeRaw`INSERT INTO "StripeEvent" ("id", "type") VALUES (${id}, ${type}) ON CONFLICT ("id") DO NOTHING`;
        return inserted === 1;
    },
};

export interface UsageFigures {
    readonly questionsGenerated: number;
    readonly deepSessions: number;
}

export const UsageRepository = {
    async month(db: Db, workspaceId: string, periodStart: Date): Promise<UsageFigures> {
        const row = await db.usageMonth.findUnique({
            where: { workspaceId_periodStart: { workspaceId, periodStart } },
            select: { questionsGenerated: true, deepSessions: true },
        });
        return { questionsGenerated: row?.questionsGenerated ?? 0, deepSessions: row?.deepSessions ?? 0 };
    },

    /**
     * THE METER: grant up to `wanted` generated questions against `allowance` (null: unlimited) for the month, under the
     * month row's lock, and add exactly what was granted. Called in the transaction that persists the questions, so a
     * count is never added for a question that was not stored, nor a question stored past the allowance.
     */
    async reserveQuestions(db: PrismaTx, workspaceId: string, periodStart: Date, allowance: number | null, wanted: number): Promise<{ granted: number; usedBefore: number }> {
        await db.$executeRaw`
            INSERT INTO "UsageMonth" ("workspaceId", "periodStart", "updatedAt") VALUES (${workspaceId}, ${periodStart}::date, now())
            ON CONFLICT ("workspaceId", "periodStart") DO NOTHING`;
        const rows = await db.$queryRaw<{ questionsGenerated: number }[]>`
            SELECT "questionsGenerated" FROM "UsageMonth" WHERE "workspaceId" = ${workspaceId} AND "periodStart" = ${periodStart}::date FOR UPDATE`;
        const used = Number(rows[0]?.questionsGenerated ?? 0);
        const granted = wanted <= 0 ? 0 : allowance === null ? wanted : Math.max(0, Math.min(wanted, allowance - used));
        if (granted > 0) {
            await db.$executeRaw`
                UPDATE "UsageMonth" SET "questionsGenerated" = "questionsGenerated" + ${granted}, "updatedAt" = now()
                 WHERE "workspaceId" = ${workspaceId} AND "periodStart" = ${periodStart}::date`;
        }
        return { granted, usedBefore: used };
    },

    /** Count one deep session (a stress test sent, a night's deep continuity calls, a deep-tier material draft). */
    async addDeepSession(db: PrismaTx, workspaceId: string, periodStart: Date): Promise<void> {
        await db.$executeRaw`
            INSERT INTO "UsageMonth" ("workspaceId", "periodStart", "deepSessions", "updatedAt") VALUES (${workspaceId}, ${periodStart}::date, 1, now())
            ON CONFLICT ("workspaceId", "periodStart") DO UPDATE SET "deepSessions" = "UsageMonth"."deepSessions" + 1, "updatedAt" = now()`;
    },
};

/**
 * 7.1 review (#97): the books an OWNER chose to keep writable past the plan's book limit. Read and written in the
 * workspace's context, under the workspace's book lock (`BookRepository.lockBookCount`); a plan change clears them
 * outside it (the webhook, as the owning role).
 */
export const BookWritableChoiceRepository = {
    /** The chosen LIVE books, newest choice first, at most `take`. */
    async chosenLive(db: Db, workspaceId: string, take: number): Promise<string[]> {
        if (take <= 0) return [];
        const rows = await db.bookWritableChoice.findMany({
            // The sample book takes no writable place (D44): a choice naming it is not counted.
            where: { workspaceId, book: { deletedAt: null, sample: false } },
            orderBy: [{ chosenAt: 'desc' }, { bookId: 'asc' }],
            take,
            select: { bookId: true },
        });
        return rows.map((r) => r.bookId);
    },

    /** Replace the workspace's choice with `bookIds` (the caller holds the book lock and checked them). */
    async replace(db: PrismaTx, workspaceId: string, bookIds: readonly string[]): Promise<void> {
        await db.bookWritableChoice.deleteMany({ where: { workspaceId } });
        if (bookIds.length > 0) await db.bookWritableChoice.createMany({ data: bookIds.map((bookId) => ({ workspaceId, bookId })) });
    },

    /** Forget the workspace's choice (a plan change: the next downgrade starts again from the most recently updated). */
    async clear(db: PrismaTx, workspaceId: string): Promise<number> {
        return (await db.bookWritableChoice.deleteMany({ where: { workspaceId } })).count;
    },
};
