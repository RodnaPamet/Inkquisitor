/**
 * A WORKSPACE'S SUBSCRIPTION WHEN THE WORKSPACE IS DELETED (the 7.1 review, issue #98; owner decision 2026-12-05).
 *
 *   cancelSubscriptionForDeletion   a deletion request asks Stripe to end the subscription at the close of the period
 *                                   already paid for (`cancel_at_period_end`), so the workspace is not charged again
 *   retryDeletionCancellations      the daily purge asks again for every deleted workspace whose cancellation has not
 *                                   reached Stripe (a failed call, or one never made)
 *   offerToKeepSubscription         a restore: whether the Billing page should offer to keep the subscription (it is
 *                                   ending); the abandoned cancellation is forgotten. NEVER renews anything by itself.
 *   keepSubscription                the OWNER's "Keep my subscription" (`workspace.billing`): Stripe is asked to renew
 *   deletePurgedCustomers           after a purge commits, its workspace's Stripe customer is deleted at Stripe
 *
 * A STRIPE FAILURE NEVER BLOCKS THE REQUEST OR THE PURGE: the call is made after the deletion (or the purge) has
 * committed, its failure is recorded on the row as a code (`deletionCancelError`, `StripeCustomerCleanup.lastError`;
 * never a message), counted, logged with ids and the code, retried by the next daily purge, and said on the page
 * (`/no-workspace` lists the workspace with "the subscription could not be cancelled yet"). Nothing here throws to the
 * deletion or the purge.
 *
 * Every write is the billing usecases' own, outside row-level security as the owning role (reason `billing`; app_user
 * holds no write on `BillingAccount` and no grant on `StripeCustomerCleanup`). No call to Stripe is made inside a
 * transaction: the row is read and marked, the call made, and its answer written in a second transaction that reads
 * the row again under its lock (a restore or a webhook in between is respected: the answer is written only where it
 * still applies).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BillingRepository, StripeCustomerCleanupRepository } from '@/app-layer/repositories/billing.repository';
import { env } from '@/env';
import { billingMode, type BillingEnvRecord } from '@/lib/billing/billing-config';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { ConflictError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { safeErrorMessage } from '@/lib/observability/safe-error';
import { stripeFailureCode, stripeGateway, StripeCallError, type StripeGateway } from '@/lib/stripe';

export interface BillingDeletionDeps {
    /** The Stripe gateway (default: the deployment's). Tests hand one over a scripted fetch. */
    readonly gateway?: () => StripeGateway;
    readonly env?: BillingEnvRecord;
}

/**
 * What a deletion request did to the subscription: none to cancel (no subscription, or self-hosted), it now ends at its
 * period's close, or the cancellation has not reached Stripe yet (it is tried again every day).
 */
export type DeletionSubscriptionState = 'NONE' | 'ENDS_AT_PERIOD_END' | 'CANCELLATION_PENDING';

/** Deleted workspaces' cancellations retried per purge run, and purged customers deleted per run. */
export const DELETION_CANCEL_RETRY_BATCH = 50;
export const CUSTOMER_CLEANUP_BATCH = 50;

/**
 * End a deleted workspace's subscription at its period's close. Never throws: a Stripe failure (or a database one) is
 * recorded where it can be and answered CANCELLATION_PENDING, and the daily purge tries again. A workspace restored
 * before it runs is left alone (NONE), and one restored while Stripe is asked has the cancellation forgotten.
 */
export async function cancelSubscriptionForDeletion(workspaceId: string, deps: BillingDeletionDeps = {}): Promise<DeletionSubscriptionState> {
    const e = deps.env ?? env;
    if (billingMode(e) !== 'SAAS') return 'NONE';
    let subscriptionId: string | null;
    try {
        const marked = await runWithoutRls({ reason: 'billing' }, (client) =>
            client.$transaction(async (tx) => {
                const account = await BillingRepository.lockForWorkspace(tx, workspaceId);
                if (!account?.stripeSubscriptionId) return { subscriptionId: null, done: false };
                // RESTORED MEANWHILE (the audit, A-12): between the deletion's commit and this call, or the purge's
                // listing and it. Nothing is marked and Stripe is not asked: a live workspace's subscription is never
                // ended by a deletion that was undone. Read under the account's lock, which the restore's offer takes too.
                if (!(await BillingRepository.workspaceDeleted(tx, workspaceId))) return { subscriptionId: null, done: false };
                // DONE holds only while the subscription is still ending: one renewed since (a stale DONE a restore did
                // not clear, then the portal) is asked again.
                if (account.deletionCancel === 'DONE' && account.cancelAtPeriodEnd) return { subscriptionId: null, done: true };
                if (account.deletionCancel !== 'PENDING') await BillingRepository.setDeletionCancel(tx, workspaceId, 'PENDING');
                return { subscriptionId: account.stripeSubscriptionId, done: false };
            }),
        );
        if (marked.done) return 'ENDS_AT_PERIOD_END';
        subscriptionId = marked.subscriptionId;
    } catch (err) {
        logger.warn('billing: a deletion’s cancellation was not recorded (the purge asks again)', { component: 'billing', workspaceId, error: safeErrorMessage(err) });
        return 'CANCELLATION_PENDING';
    }
    if (!subscriptionId) return 'NONE';

    let answer: { ok: true; cancelAtPeriodEnd: boolean } | { ok: false; code: string };
    try {
        const live = await (deps.gateway ?? stripeGateway)().setCancelAtPeriodEnd(subscriptionId, true);
        // A subscription Stripe no longer holds has nothing left to charge.
        answer = { ok: true, cancelAtPeriodEnd: live?.cancelAtPeriodEnd ?? false };
    } catch (err) {
        answer = { ok: false, code: stripeFailureCode(err) };
    }

    try {
        return await runWithoutRls({ reason: 'billing' }, (client) =>
            client.$transaction(async (tx): Promise<DeletionSubscriptionState> => {
                const account = await BillingRepository.lockForWorkspace(tx, workspaceId);
                // The account let the subscription go meanwhile (a webhook): nothing of this answer applies.
                if (!account || account.stripeSubscriptionId !== subscriptionId) return 'NONE';
                // Restored meanwhile (the audit, A-12): the cancellation the deletion asked for is forgotten here too
                // (the restore's offer forgets it, but a failed offer leaves it), so DONE is only ever a deleted
                // workspace's.
                const stillDeleted = await BillingRepository.workspaceDeleted(tx, workspaceId);
                if (!answer.ok) {
                    if (!stillDeleted) {
                        if (account.deletionCancel !== null) await BillingRepository.setDeletionCancel(tx, workspaceId, null);
                        return 'NONE';
                    }
                    if (account.deletionCancel === 'PENDING') await BillingRepository.recordDeletionCancelFailure(tx, workspaceId, answer.code);
                    logger.warn('billing: a deletion’s cancellation did not reach Stripe (the purge asks again)', { component: 'billing', workspaceId, code: answer.code });
                    return account.deletionCancel === 'PENDING' ? 'CANCELLATION_PENDING' : 'NONE';
                }
                // Restored meanwhile (the cancellation was forgotten): Stripe's answer is still the subscription's state.
                if (account.deletionCancel === null) await BillingRepository.setCancelAtPeriodEnd(tx, workspaceId, answer.cancelAtPeriodEnd);
                else await BillingRepository.setDeletionCancel(tx, workspaceId, stillDeleted ? 'DONE' : null, answer.cancelAtPeriodEnd);
                logger.info('billing: a deleted workspace’s subscription ends at its period’s close', { component: 'billing', workspaceId });
                return answer.cancelAtPeriodEnd ? 'ENDS_AT_PERIOD_END' : 'NONE';
            }),
        );
    } catch (err) {
        logger.warn('billing: a deletion’s cancellation answer was not recorded (the purge asks again)', { component: 'billing', workspaceId, error: safeErrorMessage(err) });
        return 'CANCELLATION_PENDING';
    }
}

/**
 * The purge's daily retry: every deleted workspace whose subscription's cancellation has not reached Stripe, oldest
 * first, at most `DELETION_CANCEL_RETRY_BATCH` a run. Never throws.
 */
export async function retryDeletionCancellations(deps: BillingDeletionDeps = {}): Promise<{ cancelled: number; pending: number }> {
    const result = { cancelled: 0, pending: 0 };
    if (billingMode(deps.env ?? env) !== 'SAAS') return result;
    let due: string[];
    try {
        due = await runWithoutRls({ reason: 'billing' }, (db) => BillingRepository.pendingDeletionCancels(db, DELETION_CANCEL_RETRY_BATCH));
    } catch (err) {
        logger.warn('billing: the deletions’ cancellations could not be listed', { component: 'billing', error: safeErrorMessage(err) });
        return result;
    }
    for (const workspaceId of due) {
        const state = await cancelSubscriptionForDeletion(workspaceId, deps);
        if (state === 'ENDS_AT_PERIOD_END') result.cancelled++;
        if (state === 'CANCELLATION_PENDING') result.pending++;
    }
    return result;
}

/**
 * A restore (an OWNER, in the restore's own flow): forget the cancellation the deletion asked for, and say whether the
 * subscription is ending, so the Billing page can offer to keep it. Nothing is renewed here (owner decision: never
 * automatically). Never throws: a failure only loses the offer, and the Billing page shows the same state.
 */
export async function offerToKeepSubscription(workspaceId: string, deps: BillingDeletionDeps = {}): Promise<boolean> {
    if (billingMode(deps.env ?? env) !== 'SAAS') return false;
    try {
        return await runWithoutRls({ reason: 'billing' }, (client) =>
            client.$transaction(async (tx) => {
                const account = await BillingRepository.lockForWorkspace(tx, workspaceId);
                if (!account) return false;
                if (account.deletionCancel !== null) await BillingRepository.setDeletionCancel(tx, workspaceId, null);
                return account.stripeSubscriptionId !== null && account.cancelAtPeriodEnd;
            }),
        );
    } catch (err) {
        logger.warn('billing: a restore’s subscription offer was not read', { component: 'billing', workspaceId, error: safeErrorMessage(err) });
        return false;
    }
}

/**
 * "Keep my subscription" (OWNER, `workspace.billing`): a subscription that ends at its period's close is asked to renew.
 * 409 BILLING_NOT_CONFIGURED in self-hosted mode, NOT_ENDING when it is not ending (or there is none); 503
 * STRIPE_UNAVAILABLE when Stripe cannot be reached (nothing written). Audited BILLING_SUBSCRIPTION_KEPT.
 */
export async function keepSubscription(ctx: WorkspaceRequestContext, deps: BillingDeletionDeps = {}): Promise<{ cancelAtPeriodEnd: boolean }> {
    await assertPermission(ctx, 'workspace.billing');
    if (billingMode(deps.env ?? env) !== 'SAAS') throw new ConflictError('Billing is not configured on this server.', { reason: 'BILLING_NOT_CONFIGURED' });
    const account = await runInWorkspaceContext(ctx, (db) => BillingRepository.find(db, ctx.workspaceId));
    if (!account?.stripeSubscriptionId || !account.cancelAtPeriodEnd) throw new ConflictError('The subscription is not ending.', { reason: 'NOT_ENDING' });
    const subscriptionId = account.stripeSubscriptionId;
    const live = await (deps.gateway ?? stripeGateway)().setCancelAtPeriodEnd(subscriptionId, false);
    if (!live) throw new ConflictError('The subscription is not ending.', { reason: 'NOT_ENDING' });
    await runWithoutRls({ reason: 'billing' }, (client) =>
        client.$transaction(async (tx) => {
            const locked = await BillingRepository.lockForWorkspace(tx, ctx.workspaceId);
            if (locked?.stripeSubscriptionId === subscriptionId) await BillingRepository.setDeletionCancel(tx, ctx.workspaceId, null, live.cancelAtPeriodEnd);
        }),
    );
    await logEvent(ctx, { action: 'BILLING_SUBSCRIPTION_KEPT', entityType: 'BillingAccount', entityId: ctx.workspaceId, details: { cancelAtPeriodEnd: live.cancelAtPeriodEnd } });
    return { cancelAtPeriodEnd: live.cancelAtPeriodEnd };
}

/**
 * After a purge: delete the purged workspaces' Stripe customers (`StripeCustomerCleanup`, written in each purge's
 * transaction), oldest first, at most `CUSTOMER_CLEANUP_BATCH` a run. A deleted one (or one Stripe no longer holds)
 * leaves the list; a failure stays on it with its code, and the next purge tries again. Never throws. Self-hosted mode
 * makes no call (the rows wait for a deployment with Stripe configured).
 */
export async function deletePurgedCustomers(deps: BillingDeletionDeps = {}): Promise<{ deleted: number; failed: number }> {
    const result = { deleted: 0, failed: 0 };
    if (billingMode(deps.env ?? env) !== 'SAAS') return result;
    let due: string[];
    try {
        due = await runWithoutRls({ reason: 'workspace-purge' }, (db) => StripeCustomerCleanupRepository.listDue(db, CUSTOMER_CLEANUP_BATCH));
    } catch (err) {
        logger.warn('billing: the purged customers could not be listed', { component: 'billing', error: safeErrorMessage(err) });
        return result;
    }
    for (const customerId of due) {
        try {
            try {
                await (deps.gateway ?? stripeGateway)().deleteCustomer(customerId);
            } catch (err) {
                const code = err instanceof StripeCallError ? err.stripeCode : stripeFailureCode(err);
                await runWithoutRls({ reason: 'workspace-purge' }, (db) => StripeCustomerCleanupRepository.recordFailure(db, customerId, code));
                result.failed++;
                logger.warn('billing: a purged workspace’s Stripe customer was not deleted (the next purge tries again)', { component: 'billing', code });
                continue;
            }
            await runWithoutRls({ reason: 'workspace-purge' }, (db) => StripeCustomerCleanupRepository.remove(db, customerId));
            result.deleted++;
        } catch (err) {
            result.failed++;
            logger.warn('billing: a purged customer’s cleanup row was not updated', { component: 'billing', error: safeErrorMessage(err) });
        }
    }
    return result;
}
