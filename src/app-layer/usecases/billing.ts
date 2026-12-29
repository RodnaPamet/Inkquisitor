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
 *   setWritableBooks   the 7.1 review (#97): which books stay writable when the workspace holds more than its plan
 *                      allows (`workspace.billing`, OWNER); audited BOOK_WRITABLE_CHOSEN (ids and a count)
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
import { BillingRepository, BookWritableChoiceRepository, UsageRepository } from '@/app-layer/repositories/billing.repository';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { env } from '@/env';
import { periodStartOf, spendPeriod } from '@/lib/ai/call-record';
import { priceFor } from '@/lib/ai/pricing';
import { modelForTier } from '@/lib/ai/tiers';
import { mediumOf } from '@/lib/bible/kinds';
import { billingMode, priceIdFor, type BillingEnvRecord } from '@/lib/billing/billing-config';
import { PAID_PLANS, PLAN_FEATURES, PLAN_TABLE, PLANS, planCeilingMicroUsd, planLimit, type PaidPlan } from '@/lib/billing/plans';
import { WRITABLE_BOOKS_LISTED_MAX, type BillingPageView, type PaymentNotice, type PlanAccess, type PlanOffer, type UsageMeter, type WritableBooksView } from '@/lib/billing/view';
import { runInWorkspaceContext, runWithoutRls, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { stripeGateway, type PriceView, type StripeGateway } from '@/lib/stripe';
import { bookWritability } from './book-writability';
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

/**
 * The month's metered figures against the plan (every full member: the setup sheet shows what a session draws on).
 * Not a collaborator's (the 7.3 review): the workspace's usage and plan are its members' business, so the key is
 * `workspace.shared`, and a co-author's setup sheet starts with no meter, as it does when the read fails.
 */
export async function getUsageMeter(ctx: WorkspaceRequestContext, deps: BillingDeps = {}): Promise<UsageMeter> {
    await assertPermission(ctx, 'workspace.shared');
    const now = (deps.now ?? (() => new Date()))();
    return runInWorkspaceContext(ctx, (db) => meterIn(db, ctx.workspaceId, now, deps.env ?? env, ctx.permissions.workspace.billing));
}

/**
 * The workspace's plan for a page's gated controls (every full member; the server refuses whatever the page shows).
 * A collaborator is told no plan (the 7.3 review): null, so its pages draw no plan gate, as for a reader.
 */
export async function getPlanAccess(ctx: WorkspaceRequestContext, deps: Pick<BillingDeps, 'env'> = {}): Promise<PlanAccess | null> {
    await assertPermission(ctx, 'workspace.view');
    if (!ctx.permissions.workspace.shared) return null;
    const plan = await runInWorkspaceContext(ctx, (db) => effectivePlanIn(db, ctx.workspaceId, deps.env ?? env));
    return { plan, canManageBilling: ctx.permissions.workspace.billing };
}

/**
 * The payment banner a workspace page shows its viewer (D48, owner decision 2026-12-11), or null. Only a member who
 * manages billing (`workspace.billing`, the OWNER) is ever told: anyone else gets null without a denial (no AUTHZ_DENIED
 * row — a page asking is not an attempt), so no other member and no collaborator learns the workspace's billing state
 * or a plan's name (D46). SaaS only; read from the stored account, never from Stripe.
 */
export async function getPaymentNotice(ctx: WorkspaceRequestContext, deps: Pick<BillingDeps, 'env'> = {}): Promise<PaymentNotice | null> {
    if (!ctx.permissions.workspace.billing) return null;
    if (billingMode(deps.env ?? env) !== 'SAAS') return null;
    const account = await runInWorkspaceContext(ctx, (db) => BillingRepository.find(db, ctx.workspaceId));
    if (!account?.stripeCustomerId) return null;
    return account.status === 'PAST_DUE' || account.status === 'UNPAID' ? account.status : null;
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
        writableBooks: await writableBooksIn(db, ctx.workspaceId, e),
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
        cancelAtPeriodEnd: mode === 'SAAS' && subscribed && read.account?.cancelAtPeriodEnd === true,
        usage: read.usage,
        books: read.books,
        offers,
        checkoutPlans: mode === 'SAAS' && !subscribed ? PAID_PLANS.filter((p) => priceIdFor(e, p) !== null) : [],
        canManage: mode === 'SAAS' && Boolean(read.account?.stripeCustomerId),
        writableBooks: read.writableBooks,
    };
}

/** The workspace's books against its plan's limit (#97), or null within the plan. */
async function writableBooksIn(db: PrismaTx, workspaceId: string, e: BillingEnvRecord): Promise<WritableBooksView | null> {
    const w = await bookWritability(db, workspaceId, e);
    if (w.withinPlan) return null;
    // The sample book is exempt (D44): read-only for its own reason, never one of the books chosen among, so it is not listed.
    const rows = (await BookRepository.list(db, workspaceId, WRITABLE_BOOKS_LISTED_MAX + 2)).filter((b) => !b.sample).slice(0, WRITABLE_BOOKS_LISTED_MAX + 1);
    const shown = rows.slice(0, WRITABLE_BOOKS_LISTED_MAX);
    // A writable book the list cut is read again, so every writable book is shown.
    const listed = new Set(shown.map((b) => b.id));
    const sample = await BookRepository.findLiveSample(db, workspaceId);
    const missing = [...w.writable].filter((id) => !listed.has(id) && id !== sample?.id);
    const extra = missing.length > 0 ? await BookRepository.titlesOf(db, workspaceId, missing) : [];
    const books = [...shown, ...extra]
        .map((b) => ({ id: b.id, title: b.title, medium: mediumOf(b.medium), writable: w.writable.has(b.id) }))
        .sort((a, b) => Number(b.writable) - Number(a.writable) || a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1));
    return { allows: w.allows, current: w.current, chosen: w.chosen, books, truncated: rows.length > WRITABLE_BOOKS_LISTED_MAX };
}

/**
 * The 7.1 review (#97): choose which books stay writable while the workspace holds more than its plan allows (OWNER).
 * `bookIds` names 1 to the plan's limit live books; the rest are read-only until the next choice or a plan that holds
 * them all. Taken under the workspace's book lock EXCLUSIVE (first in the transaction), so the writes in flight finish
 * first and a write that starts after it sees the new choice. 409 WITHIN_PLAN when nothing is read-only to choose
 * among; 400 TOO_MANY_BOOKS / NO_BOOKS_NAMED; 404 for a book the workspace does not hold live.
 */
export async function setWritableBooks(ctx: WorkspaceRequestContext, input: { bookIds: readonly string[] }, deps: Pick<BillingDeps, 'env'> = {}): Promise<WritableBooksView | null> {
    await assertPermission(ctx, 'workspace.billing');
    const ids = [...new Set(input.bookIds)];
    if (ids.length === 0) throw new ValidationError('Name the books to keep writable.', { reason: 'NO_BOOKS_NAMED' });
    const e = deps.env ?? env;
    return runInWorkspaceContext(ctx, async (db) => {
        await BookRepository.lockBookCount(db, ctx.workspaceId);
        const before = await bookWritability(db, ctx.workspaceId, e);
        if (before.withinPlan) throw new ConflictError('Every book is writable on your plan.', { reason: 'WITHIN_PLAN' });
        if (ids.length > before.allows) throw new ValidationError('Your plan keeps fewer books writable.', { reason: 'TOO_MANY_BOOKS', allows: before.allows });
        const live = await BookRepository.titlesOf(db, ctx.workspaceId, ids);
        if (live.length !== ids.length) throw new NotFoundError('Book not found.');
        // The sample book is read-only on every plan and is not one of the books chosen among (D44).
        const sample = await BookRepository.findLiveSample(db, ctx.workspaceId);
        if (sample && ids.includes(sample.id)) throw new ValidationError('The sample book is not one of the books to choose among.', { reason: 'SAMPLE_BOOK_NOT_CHOSEN' });
        await BookWritableChoiceRepository.replace(db, ctx.workspaceId, ids);
        // AUDIT LAST: ids and a count.
        await logEvent(ctx, { action: 'BOOK_WRITABLE_CHOSEN', entityType: 'Workspace', entityId: ctx.workspaceId, details: { bookIds: ids, count: ids.length, allows: before.allows } }, { db });
        return writableBooksIn(db, ctx.workspaceId, e);
    });
}

function billingUrls(slug: string, base: string): { success: string; cancel: string; portalReturn: string } {
    const page = `${base}/w/${encodeURIComponent(slug)}/settings/billing`;
    return { success: `${page}?checkout=success`, cancel: `${page}?checkout=cancelled`, portalReturn: page };
}

function notConfigured(): ConflictError {
    return new ConflictError('Billing is not configured on this deployment.', { reason: 'BILLING_NOT_CONFIGURED' });
}

/**
 * A stored Checkout session is reused only while it has at least this long before Stripe expires it: a page opened in
 * its last minutes would expire under the payer. One in its last minutes is expired, never left open beside a new one.
 */
export const CHECKOUT_REUSE_MARGIN_MS = 5 * 60_000;

/** Checkout's transaction holds the account's lock across its Stripe calls (Stripe's client: 20 s, two retries each). */
export const CHECKOUT_TX_TIMEOUT_MS = 90_000;

/**
 * Start a Stripe Checkout for a paid plan (OWNER). The URL of Stripe's page is returned; the plan changes only when the
 * webhook applies the subscription Stripe then holds, and a workspace already subscribed changes plan in the portal
 * (409 SUBSCRIPTION_ACTIVE). ONE OPEN SESSION A WORKSPACE (the 7.1 review; owner decision
 * 2026-12-05): under the billing account's lock, a session the account stored that Stripe still holds open (not
 * completed, not expired) is returned again rather than a second one opened — two open sessions could each be paid,
 * and a workspace would hold two subscriptions. A stored session that is not returned (for ANOTHER plan, or in its
 * last `CHECKOUT_REUSE_MARGIN_MS`) is expired first, so one still stays open. A session that has completed means the
 * subscription is being set (the webhook): 409 SUBSCRIPTION_ACTIVE. The new session's id, expiry and plan are stored
 * on the account; the webhook clears them when it completes. Should a second subscription arise all the same, the
 * webhook ends the newer one (`stripe-webhook.ts`).
 */
export async function startCheckout(ctx: WorkspaceRequestContext, input: { plan: PaidPlan; baseUrl: string }, deps: BillingDeps = {}): Promise<{ url: string; reused: boolean }> {
    await assertPermission(ctx, 'workspace.billing');
    const e = deps.env ?? env;
    if (billingMode(e) !== 'SAAS') throw notConfigured();
    const priceId = priceIdFor(e, input.plan);
    if (!priceId) throw new ConflictError('That plan has no price configured.', { reason: 'PLAN_NOT_OFFERED', plan: input.plan });
    const account = await runInWorkspaceContext(ctx, (db) => BillingRepository.find(db, ctx.workspaceId));
    if (account?.stripeSubscriptionId) throw subscriptionActive();
    const gateway = (deps.gateway ?? stripeGateway)();
    if (!account?.stripeCustomerId) {
        // The customer is made outside any transaction (a network call); attaching it keeps the first one recorded,
        // so a concurrent checkout uses the stored customer and the other is left unused at Stripe (no subscription).
        const made = await gateway.createCustomer({ workspaceId: ctx.workspaceId });
        await runWithoutRls({ reason: 'billing' }, (client) => client.$transaction((tx) => BillingRepository.attachCustomer(tx, ctx.workspaceId, made)));
    }
    const urls = billingUrls(ctx.workspaceSlug, input.baseUrl);
    const opened = await runWithoutRls({ reason: 'billing' }, (client) =>
        client.$transaction(
            async (tx): Promise<{ url: string; reused: boolean }> => {
                // THE ACCOUNT'S LOCK: two checkouts for one workspace run one after the other, and the second sees the
                // session the first stored (and the webhook, which takes the same lock, sees it complete in order).
                const locked = await BillingRepository.lockForWorkspace(tx, ctx.workspaceId);
                if (!locked?.stripeCustomerId) throw new ConflictError('This workspace has no billing account yet.', { reason: 'NO_BILLING_ACCOUNT' });
                if (locked.stripeSubscriptionId) throw subscriptionActive();
                const stored = locked.checkoutSession;
                // Every stored session Stripe may still hold open is read (the audit, A-11): one in its last minutes is
                // not REUSED, but it is still payable, so it is expired like one for another plan before a new one is
                // opened, and one that completed meanwhile refuses.
                if (stored && stored.expiresAt.getTime() > Date.now()) {
                    const live = await gateway.retrieveCheckoutSession(stored.id);
                    if (live?.status === 'complete') throw subscriptionActive();
                    if (live?.status === 'open') {
                        if (live.url && stored.plan === input.plan && stored.expiresAt.getTime() - Date.now() > CHECKOUT_REUSE_MARGIN_MS) return { url: live.url, reused: true };
                        const expired = await gateway.expireCheckoutSession(stored.id);
                        if (expired?.status === 'complete') throw subscriptionActive();
                    }
                }
                const session = await gateway.createCheckoutSession({ customerId: locked.stripeCustomerId, priceId, plan: input.plan, workspaceId: ctx.workspaceId, successUrl: urls.success, cancelUrl: urls.cancel });
                await BillingRepository.setCheckoutSession(tx, ctx.workspaceId, { id: session.id, expiresAt: session.expiresAt, plan: input.plan });
                return { url: session.url, reused: false };
            },
            { maxWait: 10_000, timeout: CHECKOUT_TX_TIMEOUT_MS },
        ),
    );
    await logEvent(ctx, { action: 'BILLING_CHECKOUT_STARTED', entityType: 'BillingAccount', entityId: ctx.workspaceId, details: { plan: input.plan, reused: opened.reused } });
    return opened;
}

function subscriptionActive(): ConflictError {
    return new ConflictError('This workspace already has a subscription.', { reason: 'SUBSCRIPTION_ACTIVE' });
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
