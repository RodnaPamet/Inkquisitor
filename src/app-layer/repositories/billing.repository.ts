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
import { isPlan, type Plan } from '@/lib/billing/plans';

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
}

const SELECT = {
    workspaceId: true,
    plan: true,
    status: true,
    stripeCustomerId: true,
    stripeSubscriptionId: true,
    aiCeilingMicroUsd: true,
    currentPeriodEnd: true,
} as const;

type StoredRow = {
    workspaceId: string;
    plan: string;
    status: string;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    aiCeilingMicroUsd: bigint | null;
    currentPeriodEnd: Date | null;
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
    };
}

/** What a subscription event writes to an account. */
export interface AccountChange {
    readonly plan: Plan;
    readonly status: string;
    readonly stripeSubscriptionId: string | null;
    readonly aiCeilingMicroUsd: number;
    readonly currentPeriodEnd: Date | null;
}

export const BillingRepository = {
    async find(db: Db, workspaceId: string): Promise<BillingAccountRow | null> {
        return rowOf(await db.billingAccount.findUnique({ where: { workspaceId }, select: SELECT }));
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
            },
        });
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
            where: { workspaceId, book: { deletedAt: null } },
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
