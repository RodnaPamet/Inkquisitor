/**
 * THE DAILY DATA RETENTION (owner decisions of 2026-12-12: issues #123, #115 and #79; the `data-retention` job).
 *
 *   1. ENDED ROWS, deleted by the database's clock (`src/lib/data-retention.ts` holds the windows):
 *        invitations  30 days after they were accepted, revoked or expired;
 *        share links  30 days after they were revoked or expired;
 *        sessions     90 days after they were revoked or expired (a live session is never touched; a deleted row is
 *                     refused as `missing` by the jwt callback, exactly as a revoked one);
 *        notifications 90 days after they were made, read or not (issue #110);
 *        Stripe ids   90 days after the event was processed (the webhook applies no event Stripe created more than
 *                     `STRIPE_EVENT_MAX_AGE_DAYS` ago, so a delivery of an event whose id is gone is refused, never
 *                     applied twice; and an applied event re-reads the subscription from Stripe under the account's
 *                     lock anyway).
 *      Each table in bounded statements (`DATA_RETENTION_BATCH` rows, at most `DATA_RETENTION_BATCHES` a run), outside
 *      row-level security as the owning role (reason `data-retention`; app_user holds no DELETE on any of them), like
 *      the call-log retention. A backlog is worked through over the following days. `PurgedWorkspace` is kept.
 *
 *   2. ACCOUNTS THAT ASKED TO BE DELETED (#79): an account whose own request (`User.deletionRequestedAt`) stands and
 *      which holds NO membership — its last one ended without a workspace purge (someone holding `members.manage` removed it) — is
 *      deleted, each in its own transaction under its row lock (`deleteAccountIfUnheld`, reason `account-purge`). A
 *      membership in a deleted workspace still in its restore window still counts, so that workspace's purge (or its
 *      restore, which cancels the request) decides; an invitation accepted meanwhile DELAYS the deletion and never
 *      cancels it. The account's sessions and sign-in links go by cascade.
 *
 * Nothing here is audited: the rows deleted are ended records of a workspace's own audited acts (the invitation, the
 * share link) or carry no workspace at all, and an account with no membership has no audit trail to write to. The run's
 * counts go to the job's result and one log line (counts only). Idempotent: a deleted row is not found again.
 */
import { DataRetentionRepository } from '@/app-layer/repositories/data-retention.repository';
import { WorkspaceDeletionRepository } from '@/app-layer/repositories/workspace-deletion.repository';
import {
    ACCOUNT_PURGE_BATCH,
    ACCOUNT_PURGE_PAGES,
    DATA_RETENTION_BATCH,
    DATA_RETENTION_BATCHES,
    ENDED_INVITE_RETENTION_DAYS,
    ENDED_SESSION_RETENTION_DAYS,
    ENDED_SHARE_LINK_RETENTION_DAYS,
    NOTIFICATION_RETENTION_DAYS,
    STRIPE_EVENT_RETENTION_DAYS,
} from '@/lib/data-retention';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { logger } from '@/lib/observability/logger';
import { safeErrorMessage } from '@/lib/observability/safe-error';
import type { PrismaClient } from '@prisma/client';
import type { UserRequestContext } from '@/app-layer/context';

export interface DataRetentionResult {
    invitesDeleted: number;
    shareLinksDeleted: number;
    sessionsDeleted: number;
    stripeEventsDeleted: number;
    notificationsDeleted: number;
    accountsDeleted: number;
    /** Accounts found due but whose deletion threw (logged by id; due again tomorrow). */
    accountsFailed: number;
    /** True when a table, or the accounts, stopped at the run's bound with rows possibly left. */
    more: boolean;
}

export interface DataRetentionOptions {
    batch?: number;
    batches?: number;
    accounts?: number;
}

type Deleter = (db: PrismaClient, days: number, batch: number) => Promise<number>;

async function drain(deleteBatch: Deleter, days: number, batch: number, batches: number): Promise<{ deleted: number; more: boolean }> {
    let deleted = 0;
    for (let i = 0; i < batches; i++) {
        const n = await runWithoutRls({ reason: 'data-retention' }, (db) => deleteBatch(db, days, batch));
        deleted += n;
        if (n < batch) return { deleted, more: false };
    }
    return { deleted, more: true };
}

/**
 * Delete the accounts that asked for it and hold no membership left (#79). Pages of `take`, at most `pages` a run, from
 * a keyset cursor: a backlog drains in one run up to `ACCOUNT_PURGE_BATCH × ACCOUNT_PURGE_PAGES`, and an account whose
 * deletion failed is not read again until tomorrow.
 */
export async function purgeAccountsAskingDeletion(options: { take?: number; pages?: number } = {}): Promise<{ deleted: number; failed: number; more: boolean }> {
    const take = options.take ?? ACCOUNT_PURGE_BATCH;
    const pages = options.pages ?? ACCOUNT_PURGE_PAGES;
    let deleted = 0;
    let failed = 0;
    let after: { requestedAt: Date; id: string } | null = null;
    for (let page = 0; page < pages; page++) {
        const cursor = after;
        const due: Array<{ id: string; requestedAt: Date }> = await runWithoutRls({ reason: 'account-purge' }, (db) => WorkspaceDeletionRepository.listAccountsDueForDeletion(db, take + 1, cursor));
        for (const account of due.slice(0, take)) {
            try {
                const gone: boolean = await runWithoutRls({ reason: 'account-purge' }, (db) =>
                    db.$transaction((tx) => WorkspaceDeletionRepository.deleteAccountIfUnheld(tx, account.id, { requireRequest: true })),
                );
                if (gone) {
                    deleted++;
                    logger.info('account deleted at its own request', { component: 'data-retention', userId: account.id });
                }
            } catch (err) {
                failed++;
                logger.error('account deletion failed for one account', { component: 'data-retention', userId: account.id, error: safeErrorMessage(err) });
            }
            after = { requestedAt: account.requestedAt, id: account.id };
        }
        if (due.length <= take) return { deleted, failed, more: false };
    }
    return { deleted, failed, more: true };
}

export async function runDataRetention(options: DataRetentionOptions = {}): Promise<DataRetentionResult> {
    const batch = options.batch ?? DATA_RETENTION_BATCH;
    const batches = options.batches ?? DATA_RETENTION_BATCHES;
    const invites = await drain(DataRetentionRepository.deleteEndedInvites, ENDED_INVITE_RETENTION_DAYS, batch, batches);
    const shareLinks = await drain(DataRetentionRepository.deleteEndedShareLinks, ENDED_SHARE_LINK_RETENTION_DAYS, batch, batches);
    const sessions = await drain(DataRetentionRepository.deleteEndedSessions, ENDED_SESSION_RETENTION_DAYS, batch, batches);
    const stripeEvents = await drain(DataRetentionRepository.deleteOldStripeEvents, STRIPE_EVENT_RETENTION_DAYS, batch, batches);
    const notifications = await drain(DataRetentionRepository.deleteOldNotifications, NOTIFICATION_RETENTION_DAYS, batch, batches);
    const accounts = await purgeAccountsAskingDeletion({ take: options.accounts });
    const result: DataRetentionResult = {
        invitesDeleted: invites.deleted,
        shareLinksDeleted: shareLinks.deleted,
        sessionsDeleted: sessions.deleted,
        stripeEventsDeleted: stripeEvents.deleted,
        notificationsDeleted: notifications.deleted,
        accountsDeleted: accounts.deleted,
        accountsFailed: accounts.failed,
        more: invites.more || shareLinks.more || sessions.more || stripeEvents.more || notifications.more || accounts.more,
    };
    logger.info('data retention done', { component: 'data-retention', ...result });
    return result;
}

/** Whether the signed-in person's own account deletion request stands (#79: the invitation page says so). */
export async function accountDeletionPending(ctx: Pick<UserRequestContext, 'userId'>): Promise<boolean> {
    return runWithoutRls({ reason: 'account-deletion-request' }, (db) => WorkspaceDeletionRepository.accountDeletionRequested(db, ctx.userId));
}
