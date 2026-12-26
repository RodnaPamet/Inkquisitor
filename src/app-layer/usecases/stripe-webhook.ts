/**
 * THE STRIPE WEBHOOK (Phase 7.1, D43 item 4): the one path that changes a workspace's plan.
 *
 *   1. VERIFY   the event's signature over the raw body (`constructEvent`, `STRIPE_WEBHOOK_SECRET`): a missing or bad
 *               signature is 400 INVALID_SIGNATURE and nothing is read from the body.
 *   1b. AGE     an event Stripe created more than `STRIPE_EVENT_MAX_AGE_DAYS` (60) ago is acknowledged (TOO_OLD) and
 *               neither recorded nor applied: processed ids are deleted after `STRIPE_EVENT_RETENTION_DAYS` (90; the
 *               daily `data-retention` job), and this keeps every event the webhook still applies inside that window.
 *   2. CLAIM    in ONE transaction outside row-level security (reason `billing`): record the event id
 *               (`StripeEvent`, ON CONFLICT DO NOTHING — a replay finds it and changes nothing) and lock the account the
 *               event's customer belongs to.
 *   3. READ     UNDER THAT LOCK, for an event this product applies, the subscription it is about AS STRIPE HOLDS IT NOW
 *               (`retrieveSubscription`): Stripe delivers events late, twice and out of order, so the event's own
 *               snapshot never decides (inflect #5316), and two deliveries about one customer read Stripe one after the
 *               other, so an earlier read is never written over a later one (7.1 review). A subscription that no longer
 *               exists reads as ended. A read that fails is 503 and the claim rolls back: Stripe retries the event.
 *   4. APPLY    in the same transaction, write the plan, the status and THE CEILING (the plan's cap, D43 item 2:
 *               the current month's ceiling moves at once; the spend already made stands, nothing is refunded or
 *               reset). A subscription or invoice event lands only on the subscription the account holds (a stale event
 *               about a replaced subscription changes nothing); a completed checkout sets it, but never replaces a held
 *               subscription with one that is not live (it is answered STALE_SUBSCRIPTION). The audit row
 *               (BILLING_PLAN_CHANGED / BILLING_STATUS_CHANGED: from, to, the event's type and id) is appended under the
 *               workspace's row-level security in the same transaction. A plan change also takes the workspace's
 *               book lock and clears the OWNER's choice of writable books (#97; `book-writability.ts`).
 *   5. ONE SUBSCRIPTION (the 7.1 review; owner decision 2026-12-05): a completed checkout forgets the account's stored
 *               Checkout session (Checkout reuses it while it is open), and when it brings a second ACTIVE subscription
 *               beside the one the account holds, the NEWER of the two is ended at Stripe at once
 *               (`cancelSubscription`), the older kept and applied, and the BILLING_DUPLICATE_SUBSCRIPTION_CANCELLED row
 *               written (codes only). A cancellation Stripe refuses rolls the claim back: Stripe retries the event.
 *
 * An event for a customer no account holds, or of a type this product does not apply, is answered 200 and recorded,
 * so Stripe stops sending it. Logs carry the event id, its type and codes only: never a customer's details, an amount
 * or the payload.
 *
 * Adapted from inflect-compliance's `src/lib/stripe.ts` `handleWebhookEvent` / `applySubscriptionEvent` and
 * `src/app/api/stripe/webhook/route.ts` (see docs/carve-manifest.md).
 */
import type Stripe from 'stripe';

import { logEvent } from '@/app-layer/events/audit';
import { BillingRepository, BookWritableChoiceRepository, StripeEventRepository } from '@/app-layer/repositories/billing.repository';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { env } from '@/env';
import { billingMode, type BillingEnvRecord } from '@/lib/billing/billing-config';
import { planCeilingMicroUsd } from '@/lib/billing/plans';
import { STRIPE_EVENT_MAX_AGE_DAYS } from '@/lib/data-retention';
import { bindWorkspaceInTransaction, runWithoutRls } from '@/lib/db/rls-middleware';
import { DomainError, NotFoundError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { idOf, planForSubscription, stripeGateway, type StripeGateway } from '@/lib/stripe';

/** The events this product applies. Every other type is acknowledged and recorded, never acted on. */
export const APPLIED_EVENT_TYPES = [
    'checkout.session.completed',
    'customer.subscription.created',
    'customer.subscription.updated',
    'customer.subscription.deleted',
    'invoice.paid',
    'invoice.payment_failed',
] as const;

/** The largest webhook body read (Stripe's events are a few KiB; a subscription with many items stays far below). */
export const STRIPE_WEBHOOK_MAX_BYTES = 256 * 1024;

/** The webhook's transaction holds the account's lock across the live read (Stripe's client: 20 s, two retries). */
export const WEBHOOK_TX_TIMEOUT_MS = 90_000;

export type WebhookOutcome = 'APPLIED' | 'UNCHANGED' | 'REPLAY' | 'TOO_OLD' | 'IGNORED_TYPE' | 'UNKNOWN_CUSTOMER' | 'STALE_SUBSCRIPTION' | 'DUPLICATE_CANCELLED';

/** The subscription states that bill a workspace: two of these for one workspace is one too many. */
const LIVE_STATUSES: ReadonlySet<string> = new Set(['ACTIVE', 'TRIALING', 'PAST_DUE']);

export interface WebhookDeps {
    readonly gateway?: () => StripeGateway;
    readonly env?: BillingEnvRecord;
    /** The clock the event's age is judged by (tests). */
    readonly now?: () => Date;
}

/** Whether Stripe created this event more than `STRIPE_EVENT_MAX_AGE_DAYS` before `now` (an event with no date is not). */
export function eventTooOld(event: Pick<Stripe.Event, 'created'>, now: Date): boolean {
    if (typeof event.created !== 'number' || !Number.isFinite(event.created)) return false;
    return now.getTime() - event.created * 1000 > STRIPE_EVENT_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}

export class InvalidSignatureError extends DomainError {
    constructor() {
        super('The webhook signature is missing or does not verify.', 'CONFIGURATION_ERROR', 400, { reason: 'INVALID_SIGNATURE' });
        this.name = 'InvalidSignatureError';
    }
}

/** The subscription an applied event is about, and whether it may set the account's subscription. */
function subjectOf(event: Stripe.Event): { subscriptionId: string | null; customerId: string | null; setsSubscription: boolean; checkoutSessionId?: string | null } {
    const obj = event.data.object as unknown as Record<string, unknown>;
    if (event.type === 'checkout.session.completed') {
        return { subscriptionId: idOf(obj.subscription), customerId: idOf(obj.customer), setsSubscription: true, checkoutSessionId: idOf(obj.id) };
    }
    if (event.type.startsWith('customer.subscription.')) {
        return { subscriptionId: idOf(obj.id), customerId: idOf(obj.customer), setsSubscription: false };
    }
    // invoice.*: the subscription is on the invoice's parent (current API versions) or the invoice itself (older ones).
    const parent = obj.parent as { subscription_details?: { subscription?: unknown } } | null | undefined;
    const sub = idOf(parent?.subscription_details?.subscription) ?? idOf(obj.subscription);
    return { subscriptionId: sub, customerId: idOf(obj.customer), setsSubscription: false };
}

/**
 * Verify and apply one webhook delivery. Throws `InvalidSignatureError` (400), `SubscriptionRefetchError` (503) or a
 * NotFoundError in self-hosted mode (the endpoint does not exist there).
 */
export async function handleStripeWebhook(payload: string | Buffer, signature: string | null, deps: WebhookDeps = {}): Promise<{ outcome: WebhookOutcome }> {
    const e = deps.env ?? env;
    if (billingMode(e) !== 'SAAS') throw new NotFoundError('Not found.');
    const gateway = (deps.gateway ?? stripeGateway)();
    if (!signature) throw new InvalidSignatureError();
    let event: Stripe.Event;
    try {
        event = gateway.constructEvent(payload, signature);
    } catch {
        throw new InvalidSignatureError();
    }

    // RETENTION (owner decision 2026-12-12, #123): processed ids are kept STRIPE_EVENT_RETENTION_DAYS, so an event
    // Stripe created longer ago than STRIPE_EVENT_MAX_AGE_DAYS (well inside it) is acknowledged and neither recorded nor
    // applied: no delivery can arrive after its id is gone and be applied a second time. Stripe retries for three days
    // and resends by hand within thirty, so no real delivery should be this old (UNVERIFIED against Stripe's docs).
    if (eventTooOld(event, (deps.now ?? (() => new Date()))())) {
        logger.warn('stripe.webhook_event_too_old', { component: 'stripe-webhook', eventId: event.id, eventType: event.type });
        return { outcome: 'TOO_OLD' };
    }

    const applied = (APPLIED_EVENT_TYPES as readonly string[]).includes(event.type);
    const subject = applied ? subjectOf(event) : null;

    const outcome = await runWithoutRls({ reason: 'billing' }, (client) =>
        client.$transaction(
            async (tx): Promise<WebhookOutcome> => {
                if (!(await StripeEventRepository.claim(tx, event.id, event.type))) return 'REPLAY';
                if (!subject || !subject.subscriptionId) return 'IGNORED_TYPE';
                if (!subject.customerId) return 'UNKNOWN_CUSTOMER';
                const account = await BillingRepository.lockByCustomer(tx, subject.customerId);
                if (!account) return 'UNKNOWN_CUSTOMER';
                if (!subject.setsSubscription && account.stripeSubscriptionId !== subject.subscriptionId) return 'STALE_SUBSCRIPTION';
                // THE LIVE READ, UNDER THE ACCOUNT'S LOCK (7.1 review): two deliveries about one customer read Stripe one
                // after the other, each after the previous one committed, so an earlier read can never be written over a
                // later one (a read made before the lock could be: event A reads AUTHOR, the plan moves to PRO, event B
                // reads PRO and commits, then A commits AUTHOR). A failed read throws, rolling the claim back: 503.
                const incoming = await gateway.retrieveSubscription(subject.subscriptionId);
                // A subscription is its customer's for life: one that names another customer is not this account's.
                if (incoming && incoming.customerId !== account.stripeCustomerId) return 'UNKNOWN_CUSTOMER';
                // A completed checkout: the account's stored session (Checkout reuses it while open) is done with.
                if (subject.checkoutSessionId) await BillingRepository.clearCheckoutSession(tx, account.workspaceId, subject.checkoutSessionId);
                // A CHECKOUT NEVER REPLACES A HELD SUBSCRIPTION WITH ONE THAT IS NOT LIVE (the audit, A-9). Stripe delivers
                // late and retries: a checkout whose subscription has ended since, never became live or is gone (a late
                // delivery, or the retry of one whose duplicate cancellation took effect before its transaction rolled
                // back) is an earlier fact about a subscription the account does not hold, like any stale event. The
                // one held stays, with its plan and status, and keeps receiving its own events.
                if (subject.setsSubscription && account.stripeSubscriptionId && account.stripeSubscriptionId !== subject.subscriptionId && !(incoming && LIVE_STATUSES.has(incoming.status))) {
                    return 'STALE_SUBSCRIPTION';
                }

                // ONE SUBSCRIPTION A WORKSPACE (owner decision 2026-12-05; defence in depth behind Checkout's lock): a
                // checkout bringing a second live subscription beside the one the account holds ends the NEWER one now.
                let live = incoming;
                let subscriptionId = subject.subscriptionId;
                let duplicate: { cancelled: 'INCOMING' | 'HELD' } | null = null;
                if (subject.setsSubscription && incoming && LIVE_STATUSES.has(incoming.status) && account.stripeSubscriptionId && account.stripeSubscriptionId !== incoming.id) {
                    const held = await gateway.retrieveSubscription(account.stripeSubscriptionId);
                    if (held && held.customerId === account.stripeCustomerId && LIVE_STATUSES.has(held.status)) {
                        // The newer by Stripe's `created`; a tie (or no date) ends the one this event brings.
                        const incomingIsNewer = (incoming.createdAt?.getTime() ?? Number.POSITIVE_INFINITY) >= (held.createdAt?.getTime() ?? Number.NEGATIVE_INFINITY);
                        const newer = incomingIsNewer ? incoming : held;
                        // A refusal throws (StripeCallError, 503): the claim rolls back and Stripe retries the event.
                        await gateway.cancelSubscription(newer.id);
                        live = incomingIsNewer ? held : incoming;
                        subscriptionId = live.id;
                        duplicate = { cancelled: incomingIsNewer ? 'INCOMING' : 'HELD' };
                    }
                }
                const ended = live === null;

                const status = ended ? 'CANCELED' : live!.status;
                const plan = ended ? 'FREE' : planForSubscription(live!);
                const change = {
                    plan,
                    status,
                    // An ended subscription is let go; the next checkout sets a new one.
                    stripeSubscriptionId: ended || status === 'CANCELED' ? null : subscriptionId,
                    aiCeilingMicroUsd: planCeilingMicroUsd(plan),
                    currentPeriodEnd: ended ? null : live!.currentPeriodEnd,
                    // #98: whether it ends at its period's close (the Billing page then offers to keep it).
                    cancelAtPeriodEnd: ended ? false : live!.cancelAtPeriodEnd,
                };
                const same =
                    account.plan === change.plan &&
                    account.status === change.status &&
                    account.stripeSubscriptionId === change.stripeSubscriptionId &&
                    account.aiCeilingMicroUsd === change.aiCeilingMicroUsd &&
                    (account.currentPeriodEnd?.getTime() ?? null) === (change.currentPeriodEnd?.getTime() ?? null) &&
                    account.cancelAtPeriodEnd === change.cancelAtPeriodEnd;
                const planChanged = account.plan !== change.plan;
                if (!same) {
                    // The 7.1 review (#97): a plan change moves which books are writable, so it takes the workspace's
                    // book lock EXCLUSIVE (after the live read: no write waits on Stripe), waits for the writes in
                    // flight, and forgets the OWNER's choice of writable books (an upgrade makes them all writable; a
                    // later downgrade starts again from the most recently worked on).
                    if (planChanged) {
                        await BookRepository.lockBookCount(tx, account.workspaceId);
                        await BookWritableChoiceRepository.clear(tx, account.workspaceId);
                    }
                    await BillingRepository.applyChange(tx, account.workspaceId, change);
                }
                if (same && !duplicate) return 'UNCHANGED';

                // The audit rows, under the workspace's own row-level security, in this transaction.
                const requestId = `stripe:${event.id}`;
                await bindWorkspaceInTransaction(tx, { workspaceId: account.workspaceId, requestId });
                const actor = { workspaceId: account.workspaceId, requestId, userId: undefined };
                if (duplicate) {
                    await logEvent(
                        actor,
                        {
                            action: 'BILLING_DUPLICATE_SUBSCRIPTION_CANCELLED',
                            entityType: 'BillingAccount',
                            entityId: account.workspaceId,
                            details: { reason: 'SECOND_ACTIVE_SUBSCRIPTION', cancelled: 'NEWER', which: duplicate.cancelled, eventType: event.type, eventId: event.id },
                        },
                        { db: tx, actorType: 'SYSTEM' },
                    );
                }
                if (!same) {
                    await logEvent(
                        actor,
                        {
                            action: planChanged ? 'BILLING_PLAN_CHANGED' : 'BILLING_STATUS_CHANGED',
                            entityType: 'BillingAccount',
                            entityId: account.workspaceId,
                            details: {
                                fromPlan: account.plan,
                                toPlan: change.plan,
                                fromStatus: account.status,
                                toStatus: change.status,
                                ceilingMicroUsd: change.aiCeilingMicroUsd,
                                eventType: event.type,
                                eventId: event.id,
                            },
                        },
                        { db: tx, actorType: 'SYSTEM' },
                    );
                }
                return duplicate ? 'DUPLICATE_CANCELLED' : 'APPLIED';
            },
            // The live read is inside: Stripe's client gives up after its timeout and two retries, well inside this.
            { maxWait: 10_000, timeout: WEBHOOK_TX_TIMEOUT_MS },
        ),
    );
    logger.info('billing.webhook', { component: 'billing', eventId: event.id, eventType: event.type, outcome });
    return { outcome };
}
