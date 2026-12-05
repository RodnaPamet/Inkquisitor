/**
 * THE STRIPE WEBHOOK (Phase 7.1, D43 item 4): the one path that changes a workspace's plan.
 *
 *   1. VERIFY   the event's signature over the raw body (`constructEvent`, `STRIPE_WEBHOOK_SECRET`): a missing or bad
 *               signature is 400 INVALID_SIGNATURE and nothing is read from the body.
 *   2. READ     for an event this product applies, the subscription it is about AS STRIPE HOLDS IT NOW
 *               (`retrieveSubscription`): Stripe delivers events late, twice and out of order, so the event's own
 *               snapshot never decides (inflect #5316). A subscription that no longer exists reads as ended. A read that
 *               fails is 503 and nothing is written: Stripe retries the event.
 *   3. APPLY    in ONE transaction outside row-level security (reason `billing`): record the event id
 *               (`StripeEvent`, ON CONFLICT DO NOTHING — a replay finds it and changes nothing), lock the account the
 *               event's customer belongs to, and write the plan, the status and THE CEILING (the plan's cap, D43 item 2:
 *               the current month's ceiling moves at once; the spend already made stands, nothing is refunded or
 *               reset). A subscription or invoice event lands only on the subscription the account holds (a stale event
 *               about a replaced subscription changes nothing); a completed checkout sets it. The audit row
 *               (BILLING_PLAN_CHANGED / BILLING_STATUS_CHANGED: from, to, the event's type and id) is appended under the
 *               workspace's row-level security in the same transaction.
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
import { BillingRepository, StripeEventRepository } from '@/app-layer/repositories/billing.repository';
import { env } from '@/env';
import { billingMode, type BillingEnvRecord } from '@/lib/billing/billing-config';
import { planCeilingMicroUsd } from '@/lib/billing/plans';
import { bindWorkspaceInTransaction, runWithoutRls } from '@/lib/db/rls-middleware';
import { DomainError, NotFoundError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { idOf, planForSubscription, stripeGateway, type LiveSubscription, type StripeGateway } from '@/lib/stripe';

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

export type WebhookOutcome = 'APPLIED' | 'UNCHANGED' | 'REPLAY' | 'IGNORED_TYPE' | 'UNKNOWN_CUSTOMER' | 'STALE_SUBSCRIPTION';

export interface WebhookDeps {
    readonly gateway?: () => StripeGateway;
    readonly env?: BillingEnvRecord;
}

export class InvalidSignatureError extends DomainError {
    constructor() {
        super('The webhook signature is missing or does not verify.', 'CONFIGURATION_ERROR', 400, { reason: 'INVALID_SIGNATURE' });
        this.name = 'InvalidSignatureError';
    }
}

/** The subscription an applied event is about, and whether it may set the account's subscription. */
function subjectOf(event: Stripe.Event): { subscriptionId: string | null; customerId: string | null; setsSubscription: boolean } {
    const obj = event.data.object as unknown as Record<string, unknown>;
    if (event.type === 'checkout.session.completed') {
        return { subscriptionId: idOf(obj.subscription), customerId: idOf(obj.customer), setsSubscription: true };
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
export async function handleStripeWebhook(payload: string, signature: string | null, deps: WebhookDeps = {}): Promise<{ outcome: WebhookOutcome }> {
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

    const applied = (APPLIED_EVENT_TYPES as readonly string[]).includes(event.type);
    const subject = applied ? subjectOf(event) : null;
    // The live read, before any transaction (a network call). A checkout without a subscription (a one-off payment) has
    // nothing to read and changes nothing.
    let live: LiveSubscription | null = null;
    let ended = false;
    if (subject?.subscriptionId) {
        live = await gateway.retrieveSubscription(subject.subscriptionId);
        ended = live === null;
    }

    const outcome = await runWithoutRls({ reason: 'billing' }, (client) =>
        client.$transaction(async (tx): Promise<WebhookOutcome> => {
            if (!(await StripeEventRepository.claim(tx, event.id, event.type))) return 'REPLAY';
            if (!subject || !subject.subscriptionId) return 'IGNORED_TYPE';
            const customerId = live?.customerId ?? subject.customerId;
            if (!customerId) return 'UNKNOWN_CUSTOMER';
            const account = await BillingRepository.lockByCustomer(tx, customerId);
            if (!account) return 'UNKNOWN_CUSTOMER';
            if (!subject.setsSubscription && account.stripeSubscriptionId !== subject.subscriptionId) return 'STALE_SUBSCRIPTION';

            const status = ended ? 'CANCELED' : live!.status;
            const plan = ended ? 'FREE' : planForSubscription(live!);
            const change = {
                plan,
                status,
                // An ended subscription is let go; the next checkout sets a new one.
                stripeSubscriptionId: ended || status === 'CANCELED' ? null : subject.subscriptionId,
                aiCeilingMicroUsd: planCeilingMicroUsd(plan),
                currentPeriodEnd: ended ? null : live!.currentPeriodEnd,
            };
            const same =
                account.plan === change.plan &&
                account.status === change.status &&
                account.stripeSubscriptionId === change.stripeSubscriptionId &&
                account.aiCeilingMicroUsd === change.aiCeilingMicroUsd &&
                (account.currentPeriodEnd?.getTime() ?? null) === (change.currentPeriodEnd?.getTime() ?? null);
            if (same) return 'UNCHANGED';
            await BillingRepository.applyChange(tx, account.workspaceId, change);

            // The audit row, under the workspace's own row-level security, in this transaction.
            const requestId = `stripe:${event.id}`;
            await bindWorkspaceInTransaction(tx, { workspaceId: account.workspaceId, requestId });
            const planChanged = account.plan !== change.plan;
            await logEvent(
                { workspaceId: account.workspaceId, requestId, userId: undefined },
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
            return 'APPLIED';
        }),
    );
    logger.info('billing.webhook', { component: 'billing', eventId: event.id, eventType: event.type, outcome });
    return { outcome };
}
