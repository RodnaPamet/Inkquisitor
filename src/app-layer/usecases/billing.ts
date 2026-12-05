/**
 * PLANS AND BILLING (Phase 7.1, D43): the Billing page, the month's meter, checkout and the customer portal. The
 * webhook that applies Stripe's answer is `stripe-webhook.ts`; what a plan allows is `entitlements.ts`.
 *
 *   getUsageMeter      the month's figures against the plan (`workspace.view`: the setup sheet shows every member what
 *                      a session will draw on)
 *   getBillingPage     the plan, its state, the meter, the plans on offer with Stripe's own prices (`workspace.billing`,
 *                      OWNER)
 *   startCheckout      a Stripe Checkout for a paid plan (`workspace.billing`); makes the workspace's Stripe customer on
 *                      first use, sending Stripe the workspace's id and nothing else; audited BILLING_CHECKOUT_STARTED
 *   openPortal         the customer portal (`workspace.billing`), where the plan is changed or ended; audited
 *                      BILLING_PORTAL_OPENED
 *
 * Nothing here changes a plan: only the webhook does, from the subscription as Stripe holds it, so the plan a
 * workspace has is always the one it pays for. Self-hosted mode (no `STRIPE_SECRET_KEY`) refuses checkout and the portal
 * 409 BILLING_NOT_CONFIGURED and reports every workspace on the top plan.
 *
 * Adapted from inflect-compliance's billing routes (`src/app/api/t/[tenantSlug]/billing/{checkout,portal}/route.ts`;
 * see docs/carve-manifest.md): the work moved from the routes into this usecase (Inkquisitor's layering).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { AiCallRepository } from '@/app-layer/repositories/ai-call.repository';
import { BillingRepository, UsageRepository } from '@/app-layer/repositories/billing.repository';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { env } from '@/env';
import { periodStartOf, spendPeriod } from '@/lib/ai/call-record';
import { priceFor } from '@/lib/ai/pricing';
import { modelForTier } from '@/lib/ai/tiers';
import { billingMode, priceIdFor, type BillingEnvRecord } from '@/lib/billing/billing-config';
import { PAID_PLANS, PLAN_FEATURES, PLAN_TABLE, PLANS, planCeilingMicroUsd, planLimit, type PaidPlan } from '@/lib/billing/plans';
import type { BillingPageView, PlanAccess, PlanOffer, UsageMeter } from '@/lib/billing/view';
import { runInWorkspaceContext, runWithoutRls, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError } from '@/lib/errors/types';
import { stripeGateway, type PriceView, type StripeGateway } from '@/lib/stripe';
import { effectivePlanIn } from './entitlements';
import { workspaceCeilingMicroUsd } from './workspace-ceiling';

export interface BillingDeps {
    /** The Stripe gateway (default: the deployment's). Tests hand one over a scripted fetch. */
    readonly gateway?: () => StripeGateway;
    /** The environment billing reads (default: the process env). */
    readonly env?: BillingEnvRecord;
    readonly now?: () => Date;
}

/** Prices read from Stripe, kept a while per process (a Price object does not change; a new price is a new id). */
const PRICE_TTL_MS = 10 * 60 * 1000;
const priceCache = new Map<string, { at: number; price: PriceView | null }>();

async function priceOf(gateway: StripeGateway, priceId: string, now: number): Promise<PriceView | null> {
    const hit = priceCache.get(priceId);
    if (hit && now - hit.at < PRICE_TTL_MS) return hit.price;
    const price = await gateway.retrievePrice(priceId);
    // A failed read is not kept: the next page view asks again.
    if (price) priceCache.set(priceId, { at: now, price });
    return price;
}

/** The meter, read in the caller's transaction. */
async function meterIn(db: PrismaTx, workspaceId: string, now: Date, e: BillingEnvRecord, canManageBilling: boolean): Promise<UsageMeter> {
    const plan = await effectivePlanIn(db, workspaceId, e);
    const periodStart = periodStartOf(now);
    const usage = await UsageRepository.month(db, workspaceId, periodStart);
    const allowance = planLimit(plan, 'QUESTIONS_PER_MONTH');
    const dbNow = await AiCallRepository.dbNow(db);
    const spend = await AiCallRepository.monthSpend(db, workspaceId, periodStart, dbNow);
    return {
        mode: billingMode(e),
        plan,
        period: spendPeriod(now),
        questions: { used: usage.questionsGenerated, allowance, remaining: allowance === null ? null : Math.max(0, allowance - usage.questionsGenerated) },
        deepSessions: usage.deepSessions,
        ai: { spentMicroUsd: spend.spentMicroUsd, reservedMicroUsd: spend.reservedMicroUsd, ceilingMicroUsd: await workspaceCeilingMicroUsd(db, workspaceId, e) },
        sessionMicroUsdPerToken: priceFor(modelForTier('balanced')).output / 1_000_000,
        canManageBilling,
    };
}

/** The month's metered figures against the plan (every member: the setup sheet shows what a session draws on). */
export async function getUsageMeter(ctx: WorkspaceRequestContext, deps: BillingDeps = {}): Promise<UsageMeter> {
    await assertPermission(ctx, 'workspace.view');
    const now = (deps.now ?? (() => new Date()))();
    return runInWorkspaceContext(ctx, (db) => meterIn(db, ctx.workspaceId, now, deps.env ?? env, ctx.permissions.workspace.billing));
}

/** The workspace's plan for a page's gated controls (every member; the server refuses whatever the page shows). */
export async function getPlanAccess(ctx: WorkspaceRequestContext, deps: Pick<BillingDeps, 'env'> = {}): Promise<PlanAccess> {
    await assertPermission(ctx, 'workspace.view');
    const plan = await runInWorkspaceContext(ctx, (db) => effectivePlanIn(db, ctx.workspaceId, deps.env ?? env));
    return { plan, canManageBilling: ctx.permissions.workspace.billing };
}

/** The Billing page (OWNER). */
export async function getBillingPage(ctx: WorkspaceRequestContext, deps: BillingDeps = {}): Promise<BillingPageView> {
    await assertPermission(ctx, 'workspace.billing');
    const e = deps.env ?? env;
    const now = (deps.now ?? (() => new Date()))();
    const mode = billingMode(e);
    const read = await runInWorkspaceContext(ctx, async (db) => ({
        account: await BillingRepository.find(db, ctx.workspaceId),
        usage: await meterIn(db, ctx.workspaceId, now, e, true),
        books: await BookRepository.countLive(db, ctx.workspaceId),
    }));
    const prices = new Map<PaidPlan, PriceView | null>();
    if (mode === 'SAAS') {
        const gateway = (deps.gateway ?? stripeGateway)();
        for (const plan of PAID_PLANS) {
            const id = priceIdFor(e, plan);
            prices.set(plan, id ? await priceOf(gateway, id, now.getTime()) : null);
        }
    }
    const offers: PlanOffer[] = PLANS.map((plan) => {
        const price = plan === 'FREE' ? null : (prices.get(plan) ?? null);
        return {
            plan,
            books: planLimit(plan, 'BOOKS'),
            questionsPerMonth: planLimit(plan, 'QUESTIONS_PER_MONTH'),
            aiCapMicroUsd: planCeilingMicroUsd(plan),
            features: PLAN_FEATURES.filter((f) => PLAN_TABLE[plan].features.has(f)),
            price: price ? { unitAmount: price.unitAmount, currency: price.currency, interval: price.interval } : null,
        };
    });
    const subscribed = read.account?.stripeSubscriptionId !== null && read.account?.stripeSubscriptionId !== undefined;
    return {
        mode,
        plan: read.usage.plan,
        status: mode === 'SAAS' ? (read.account?.status ?? 'NONE') : 'NONE',
        currentPeriodEnd: read.account?.currentPeriodEnd?.toISOString() ?? null,
        usage: read.usage,
        books: read.books,
        offers,
        checkoutPlans: mode === 'SAAS' && !subscribed ? PAID_PLANS.filter((p) => priceIdFor(e, p) !== null) : [],
        canManage: mode === 'SAAS' && Boolean(read.account?.stripeCustomerId),
    };
}

function billingUrls(slug: string, base: string): { success: string; cancel: string; portalReturn: string } {
    const page = `${base}/w/${encodeURIComponent(slug)}/settings/billing`;
    return { success: `${page}?checkout=success`, cancel: `${page}?checkout=cancelled`, portalReturn: page };
}

function notConfigured(): ConflictError {
    return new ConflictError('Billing is not configured on this deployment.', { reason: 'BILLING_NOT_CONFIGURED' });
}

/**
 * Start a Stripe Checkout for `plan` (OWNER). The URL of Stripe's page is returned; the plan changes only when the
 * webhook applies the subscription Stripe then holds. A workspace already subscribed changes plan in the portal
 * (409 SUBSCRIPTION_ACTIVE), so two subscriptions never bill one workspace.
 */
export async function startCheckout(ctx: WorkspaceRequestContext, input: { plan: PaidPlan; baseUrl: string }, deps: BillingDeps = {}): Promise<{ url: string }> {
    await assertPermission(ctx, 'workspace.billing');
    const e = deps.env ?? env;
    if (billingMode(e) !== 'SAAS') throw notConfigured();
    const priceId = priceIdFor(e, input.plan);
    if (!priceId) throw new ConflictError('That plan has no price configured.', { reason: 'PLAN_NOT_OFFERED', plan: input.plan });
    const account = await runInWorkspaceContext(ctx, (db) => BillingRepository.find(db, ctx.workspaceId));
    if (account?.stripeSubscriptionId) throw new ConflictError('This workspace already has a subscription.', { reason: 'SUBSCRIPTION_ACTIVE' });
    const gateway = (deps.gateway ?? stripeGateway)();
    let customerId = account?.stripeCustomerId ?? null;
    if (!customerId) {
        // The customer is made outside any transaction (a network call); attaching it keeps the first one recorded,
        // so a concurrent checkout uses the stored customer and the other is left unused at Stripe (no subscription).
        const made = await gateway.createCustomer({ workspaceId: ctx.workspaceId });
        customerId = await runWithoutRls({ reason: 'billing' }, (client) => client.$transaction((tx) => BillingRepository.attachCustomer(tx, ctx.workspaceId, made)));
    }
    const urls = billingUrls(ctx.workspaceSlug, input.baseUrl);
    const url = await gateway.createCheckoutSession({ customerId, priceId, plan: input.plan, workspaceId: ctx.workspaceId, successUrl: urls.success, cancelUrl: urls.cancel });
    await logEvent(ctx, { action: 'BILLING_CHECKOUT_STARTED', entityType: 'BillingAccount', entityId: ctx.workspaceId, details: { plan: input.plan } });
    return { url };
}

/** Open the Stripe customer portal (OWNER): change the plan, the payment method, or end the subscription. */
export async function openPortal(ctx: WorkspaceRequestContext, input: { baseUrl: string }, deps: BillingDeps = {}): Promise<{ url: string }> {
    await assertPermission(ctx, 'workspace.billing');
    const e = deps.env ?? env;
    if (billingMode(e) !== 'SAAS') throw notConfigured();
    const account = await runInWorkspaceContext(ctx, (db) => BillingRepository.find(db, ctx.workspaceId));
    if (!account?.stripeCustomerId) throw new ConflictError('This workspace has no billing account yet.', { reason: 'NO_BILLING_ACCOUNT' });
    const gateway = (deps.gateway ?? stripeGateway)();
    const url = await gateway.createPortalSession({ customerId: account.stripeCustomerId, returnUrl: billingUrls(ctx.workspaceSlug, input.baseUrl).portalReturn });
    await logEvent(ctx, { action: 'BILLING_PORTAL_OPENED', entityType: 'BillingAccount', entityId: ctx.workspaceId, details: {} });
    return { url };
}
