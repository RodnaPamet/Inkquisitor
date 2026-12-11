/**
 * THE STRIPE GATEWAY (Phase 7.1, D43): the ONE module that constructs a Stripe client and speaks to Stripe. Nothing
 * here touches the database: the billing usecases (`src/app-layer/usecases/billing.ts`, `stripe-webhook.ts`) decide,
 * and write through the billing repository.
 *
 *   createCustomer            a Stripe customer for a workspace; the only data sent is the workspace's id, in
 *                             metadata (never its name, a person's name or an email: Checkout collects the payer's
 *                             own details on Stripe's page)
 *   createCheckoutSession     a subscription checkout for one configured price: its id, URL, status and expiry
 *   retrieveCheckoutSession   a checkout session as Stripe holds it now (the 7.1 review: Checkout reuses a workspace's
 *                             session while it is still open); null when Stripe no longer holds it
 *   expireCheckoutSession     expire an open session (a checkout for another plan replaces it, so one stays open)
 *   cancelSubscription        end a subscription NOW (the 7.1 review: the webhook ends a workspace's second active
 *                             subscription, the newer one); null when Stripe no longer holds it
 *   createPortalSession       the customer portal (change plan, payment method, cancel)
 *   retrieveSubscription      the subscription as Stripe holds it NOW (the webhook applies this, never the event's
 *                             snapshot: Stripe delivers events out of order and again); null when Stripe answers that it
 *                             no longer exists; any other failure throws `SubscriptionRefetchError`
 *   retrievePrice             a Price object, for the Billing page's prices (read from Stripe, never hard-coded)
 *   setCancelAtPeriodEnd      end the subscription at its period's close, or keep it (the 7.1 review, #98: a workspace
 *                             deletion asks it, the OWNER's "Keep my subscription" undoes it); null when Stripe answers
 *                             that the subscription no longer exists; any other failure throws `StripeCallError`
 *   deleteCustomer            delete a purged workspace's customer (#98); `GONE` when Stripe answers that it no longer
 *                             exists; any other failure throws `StripeCallError`
 *   constructEvent            a webhook event, after its signature is verified against `STRIPE_WEBHOOK_SECRET` (local
 *                             cryptography: no network)
 *
 * `stripeGateway()` builds the deployment's from `STRIPE_SECRET_KEY` (SaaS mode only; self-hosted mode never builds
 * one). Tests build theirs with `createStripeGateway(new Stripe(key, { httpClient }))` over a scripted fetch
 * (`tests/helpers/fake-stripe.ts`), so no test reaches Stripe.
 *
 * Adapted from inflect-compliance's `src/lib/stripe.ts` (see docs/carve-manifest.md): the client, the price map, the
 * checkout / portal / webhook helpers, the status map and the live re-fetch (#5316) are inflect's; the database writes
 * moved to the usecases and repository (Inkquisitor's layering), the plan is read from the subscription's PRICE (a
 * plan switched in the portal changes the price, not the metadata), and a status that is not a paying one entitles to
 * nothing.
 */
import Stripe from 'stripe';

import { env } from '@/env';
import { DomainError } from '@/lib/errors/types';
import { billingMode, planOfPriceId, type BillingEnvRecord } from '@/lib/billing/billing-config';
import { isPaidPlan, type PaidPlan, type Plan } from '@/lib/billing/plans';

/**
 * The subscription states the account stores (`BillingAccount.status`; CHECK). `PAST_DUE` is a failed renewal Stripe is
 * still retrying (the plan stays); `UNPAID` is one Stripe stopped retrying while keeping the subscription (the workspace
 * is on Free until the invoice is paid; D48, 7.H-a).
 */
export const BILLING_STATUSES = ['NONE', 'ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID', 'CANCELED', 'INCOMPLETE'] as const;
export type BillingStatus = (typeof BILLING_STATUSES)[number];

/** A subscription as the webhook applies it. */
export interface LiveSubscription {
    readonly id: string;
    readonly customerId: string;
    readonly status: BillingStatus;
    /** The plan its price buys (or its metadata names), or null when it names none we sell. */
    readonly paidPlan: PaidPlan | null;
    readonly currentPeriodEnd: Date | null;
    /** The subscription ends at its period's close (Stripe's `cancel_at_period_end`, or a `cancel_at` set). */
    readonly cancelAtPeriodEnd: boolean;
    /** When Stripe created it (its `created`), or null when not reported: which of two is the newer. */
    readonly createdAt: Date | null;
}

/** A Checkout session as Checkout reuses it (the 7.1 review: one open session a workspace). */
export interface CheckoutSessionView {
    readonly id: string;
    /** Stripe's hosted page; null once it is no longer open. */
    readonly url: string | null;
    /** `open`, `complete` or `expired` (Stripe's three); anything else reads as not open. */
    readonly status: 'open' | 'complete' | 'expired';
    /** When Stripe expires it (its `expires_at`). */
    readonly expiresAt: Date;
}

/** A price as the Billing page shows it: Stripe's own amount, currency and interval. */
export interface PriceView {
    readonly id: string;
    /** In the currency's smallest unit (cents), as Stripe holds it; null for a price with no fixed amount. */
    readonly unitAmount: number | null;
    readonly currency: string;
    readonly interval: 'day' | 'week' | 'month' | 'year' | null;
}

export interface StripeGateway {
    createCustomer(input: { workspaceId: string }): Promise<string>;
    createCheckoutSession(input: { customerId: string; priceId: string; plan: PaidPlan; workspaceId: string; successUrl: string; cancelUrl: string }): Promise<CheckoutSessionView & { url: string }>;
    retrieveCheckoutSession(sessionId: string): Promise<CheckoutSessionView | null>;
    expireCheckoutSession(sessionId: string): Promise<CheckoutSessionView | null>;
    cancelSubscription(subscriptionId: string): Promise<LiveSubscription | null>;
    createPortalSession(input: { customerId: string; returnUrl: string }): Promise<string>;
    retrieveSubscription(subscriptionId: string): Promise<LiveSubscription | null>;
    retrievePrice(priceId: string): Promise<PriceView | null>;
    setCancelAtPeriodEnd(subscriptionId: string, cancel: boolean): Promise<LiveSubscription | null>;
    deleteCustomer(customerId: string): Promise<'DELETED' | 'GONE'>;
    /** Verified over the RAW body as received (bytes; a string only in tests that sign one). */
    constructEvent(payload: string | Buffer, signature: string): Stripe.Event;
}

/** The live subscription could not be read (not "it does not exist"): nothing was written; Stripe retries the event. */
export class SubscriptionRefetchError extends DomainError {
    constructor(cause: unknown) {
        super('The subscription could not be read from Stripe.', 'EXTERNAL_SERVICE_ERROR', 503, { reason: 'STRIPE_UNAVAILABLE', cause: errorCodeOf(cause) });
        this.name = 'SubscriptionRefetchError';
    }
}

/** A call to Stripe failed (not "it does not exist"). Carries Stripe's code, never its message. */
export class StripeCallError extends DomainError {
    readonly stripeCode: string;
    constructor(cause: unknown) {
        const code = stripeFailureCode(cause);
        super('Stripe could not be reached.', 'EXTERNAL_SERVICE_ERROR', 503, { reason: 'STRIPE_UNAVAILABLE', cause: code });
        this.name = 'StripeCallError';
        this.stripeCode = code;
    }
}

/** A failure as a stored code (`^[A-Za-z0-9_]{1,64}$`, the columns' CHECK): Stripe's own code, else a generic one. */
export function stripeFailureCode(err: unknown): string {
    if (err instanceof StripeCallError) return err.stripeCode;
    const code = errorCodeOf(err);
    return code && /^[A-Za-z0-9_]{1,64}$/.test(code) ? code : 'stripe_error';
}

/** A string `code` on an error (Stripe's), if it has one. Never its message. */
export function errorCodeOf(err: unknown): string | undefined {
    if (typeof err !== 'object' || err === null) return undefined;
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
}

function isResourceMissing(err: unknown): boolean {
    return errorCodeOf(err) === 'resource_missing';
}

/** Stripe's subscription status → the stored code. A status this build does not know entitles to nothing (#5082). */
export function statusOf(stripeStatus: string): BillingStatus {
    switch (stripeStatus) {
        case 'active':
            return 'ACTIVE';
        case 'trialing':
            return 'TRIALING';
        case 'past_due':
            return 'PAST_DUE';
        // Stripe gave up retrying and kept the subscription (D48: the workspace drops to Free until it is paid).
        case 'unpaid':
            return 'UNPAID';
        case 'canceled':
        case 'incomplete_expired':
            return 'CANCELED';
        default:
            // `incomplete` (the first payment has not succeeded), `paused`, or one added later.
            return 'INCOMPLETE';
    }
}

/**
 * The plan a subscription in this state entitles its workspace to. A paying state (active, trialing, past due — a
 * failed renewal keeps the plan while Stripe retries, D48) keeps the plan its price buys; every other state is FREE,
 * `UNPAID` included (Stripe has stopped retrying: D48, owner decision 2026-12-11). Entitlements read the stored plan alone, so this is what moves a workspace down.
 */
export function planForSubscription(sub: Pick<LiveSubscription, 'status' | 'paidPlan'>): Plan {
    const paying = sub.status === 'ACTIVE' || sub.status === 'TRIALING' || sub.status === 'PAST_DUE';
    return paying && sub.paidPlan ? sub.paidPlan : 'FREE';
}

/** A Stripe reference: an id, or an expanded object carrying one. */
export function idOf(ref: unknown): string | null {
    if (typeof ref === 'string') return ref || null;
    if (typeof ref === 'object' && ref !== null) {
        const id = (ref as { id?: unknown }).id;
        if (typeof id === 'string' && id) return id;
    }
    return null;
}

/** The end of the subscription's current period: on its items since Stripe's 2025 API versions, at the top before. */
function periodEndOf(sub: Record<string, unknown>): Date | null {
    if (typeof sub.current_period_end === 'number') return new Date(sub.current_period_end * 1000);
    const items = sub.items as { data?: Array<{ current_period_end?: unknown }> } | undefined;
    const end = items?.data?.[0]?.current_period_end;
    return typeof end === 'number' ? new Date(end * 1000) : null;
}

/** The plan a subscription buys: by its first item's price, else by the plan its metadata names. */
export function paidPlanOf(sub: Record<string, unknown>, e: BillingEnvRecord): PaidPlan | null {
    const items = sub.items as { data?: Array<{ price?: unknown }> } | undefined;
    const byPrice = planOfPriceId(e, idOf(items?.data?.[0]?.price));
    if (byPrice) return byPrice;
    const meta = (sub.metadata ?? null) as Record<string, unknown> | null;
    return isPaidPlan(meta?.plan) ? meta.plan : null;
}

/** A Stripe subscription object as the webhook applies it. */
export function liveSubscriptionOf(raw: unknown, e: BillingEnvRecord = env): LiveSubscription | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const sub = raw as Record<string, unknown>;
    const id = idOf(sub.id);
    const customerId = idOf(sub.customer);
    if (!id || !customerId || typeof sub.status !== 'string') return null;
    const cancelAtPeriodEnd = sub.cancel_at_period_end === true || typeof sub.cancel_at === 'number';
    const createdAt = typeof sub.created === 'number' ? new Date(sub.created * 1000) : null;
    return { id, customerId, status: statusOf(sub.status), paidPlan: paidPlanOf(sub, e), currentPeriodEnd: periodEndOf(sub), cancelAtPeriodEnd, createdAt };
}

/** A Stripe Checkout session object as Checkout reuses it, or null when it is not one. */
export function checkoutSessionOf(raw: unknown): CheckoutSessionView | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const session = raw as Record<string, unknown>;
    const id = idOf(session.id);
    if (!id || typeof session.expires_at !== 'number') return null;
    const status = session.status === 'open' || session.status === 'complete' || session.status === 'expired' ? session.status : 'expired';
    return { id, url: typeof session.url === 'string' && session.url ? session.url : null, status, expiresAt: new Date(session.expires_at * 1000) };
}

const INTERVALS = ['day', 'week', 'month', 'year'] as const;
function intervalOf(value: unknown): PriceView['interval'] {
    return (INTERVALS as readonly unknown[]).includes(value) ? (value as PriceView['interval']) : null;
}

/** The gateway over a Stripe client (the deployment's, or a test's over a scripted fetch). */
export function createStripeGateway(stripe: Stripe, e: BillingEnvRecord & { STRIPE_WEBHOOK_SECRET?: string | undefined } = env): StripeGateway {
    return {
        async createCustomer({ workspaceId }) {
            const customer = await stripe.customers.create({ metadata: { workspaceId } });
            return customer.id;
        },
        async createCheckoutSession({ customerId, priceId, plan, workspaceId, successUrl, cancelUrl }) {
            const session = await stripe.checkout.sessions.create({
                customer: customerId,
                mode: 'subscription',
                line_items: [{ price: priceId, quantity: 1 }],
                success_url: successUrl,
                cancel_url: cancelUrl,
                client_reference_id: workspaceId,
                metadata: { workspaceId, plan },
                subscription_data: { metadata: { workspaceId, plan } },
            });
            const view = checkoutSessionOf(session);
            if (!view || !view.url) throw new SubscriptionRefetchError({ code: 'checkout_without_url' });
            return { ...view, url: view.url };
        },
        async retrieveCheckoutSession(sessionId) {
            try {
                return checkoutSessionOf(await stripe.checkout.sessions.retrieve(sessionId));
            } catch (err) {
                if (isResourceMissing(err)) return null;
                throw new StripeCallError(err);
            }
        },
        async expireCheckoutSession(sessionId) {
            try {
                return checkoutSessionOf(await stripe.checkout.sessions.expire(sessionId));
            } catch (err) {
                if (isResourceMissing(err)) return null;
                throw new StripeCallError(err);
            }
        },
        async cancelSubscription(subscriptionId) {
            try {
                return liveSubscriptionOf(await stripe.subscriptions.cancel(subscriptionId), e);
            } catch (err) {
                if (isResourceMissing(err)) return null;
                throw new StripeCallError(err);
            }
        },
        async createPortalSession({ customerId, returnUrl }) {
            const session = await stripe.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl });
            return session.url;
        },
        async retrieveSubscription(subscriptionId) {
            try {
                return liveSubscriptionOf(await stripe.subscriptions.retrieve(subscriptionId), e);
            } catch (err) {
                if (isResourceMissing(err)) return null;
                throw new SubscriptionRefetchError(err);
            }
        },
        async retrievePrice(priceId) {
            try {
                const price = await stripe.prices.retrieve(priceId);
                return {
                    id: price.id,
                    unitAmount: typeof price.unit_amount === 'number' ? price.unit_amount : null,
                    currency: price.currency,
                    interval: intervalOf(price.recurring?.interval),
                };
            } catch {
                return null;
            }
        },
        async setCancelAtPeriodEnd(subscriptionId, cancel) {
            try {
                return liveSubscriptionOf(await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: cancel }), e);
            } catch (err) {
                if (isResourceMissing(err)) return null;
                throw new StripeCallError(err);
            }
        },
        async deleteCustomer(customerId) {
            try {
                await stripe.customers.del(customerId);
                return 'DELETED';
            } catch (err) {
                if (isResourceMissing(err)) return 'GONE';
                throw new StripeCallError(err);
            }
        },
        constructEvent(payload, signature) {
            const secret = e.STRIPE_WEBHOOK_SECRET;
            if (!secret) throw new Error('STRIPE_WEBHOOK_SECRET is not configured');
            return stripe.webhooks.constructEvent(payload, signature, secret);
        },
    };
}

let deploymentGateway: StripeGateway | null = null;

/** The deployment's gateway (SaaS mode only), built once per process from `STRIPE_SECRET_KEY`. */
export function stripeGateway(): StripeGateway {
    if (deploymentGateway) return deploymentGateway;
    if (billingMode(env) !== 'SAAS' || !env.STRIPE_SECRET_KEY) throw new Error('stripeGateway: no STRIPE_SECRET_KEY (self-hosted mode)');
    deploymentGateway = createStripeGateway(new Stripe(env.STRIPE_SECRET_KEY, { maxNetworkRetries: 2, timeout: 20_000 }));
    return deploymentGateway;
}
