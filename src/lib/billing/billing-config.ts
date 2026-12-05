/**
 * The billing configuration, in one place (Phase 7.1, D43): SAAS or SELFHOSTED, the Stripe key, the webhook secret and
 * the two plans' price ids. Pure functions of an environment record, so the start-up check and the unit tests read the
 * same rule the runtime does.
 *
 *   STRIPE_SECRET_KEY      set → SAAS mode (plans from `BillingAccount`, checkout, portal, webhook); unset → SELFHOSTED
 *                          (every workspace on the top plan, no Stripe call ever made)
 *   STRIPE_WEBHOOK_SECRET  the endpoint's signing secret (`whsec_…`); the webhook verifies every event with it
 *   STRIPE_PRICE_AUTHOR    the Price a checkout for AUTHOR buys (`price_…`); also how a subscription is read back
 *   STRIPE_PRICE_PRO       the same for PRO
 *
 * The mode is read on every call (never at module load): the environment does not change while a process runs, and a
 * test may set a key around a case. Production with a key refuses to start without the other three (the start-up
 * check, `src/lib/startup-checks.ts`); a key that is not a secret key (`sk_…` / `rk_…`) is refused everywhere.
 *
 * Adapted from inflect-compliance's `src/lib/billing/billing-mode.ts` (see docs/carve-manifest.md).
 */
import type { PaidPlan, Plan } from './plans';

export type BillingMode = 'SAAS' | 'SELFHOSTED';

/** The variables this file reads (`env`, `process.env` or a test's object). */
export type BillingEnvRecord = {
    readonly [K in 'STRIPE_SECRET_KEY' | 'STRIPE_WEBHOOK_SECRET' | 'STRIPE_PRICE_AUTHOR' | 'STRIPE_PRICE_PRO' | 'NODE_ENV']?: string | undefined;
};

const present = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '';

export const STRIPE_SECRET_KEY_PATTERN = /^(sk|rk)_(test|live)_[A-Za-z0-9]{8,}$/;
export const STRIPE_WEBHOOK_SECRET_PATTERN = /^whsec_[A-Za-z0-9+/=]{8,}$/;
export const STRIPE_PRICE_PATTERN = /^price_[A-Za-z0-9]{4,}$/;

export function billingMode(e: BillingEnvRecord): BillingMode {
    return present(e.STRIPE_SECRET_KEY) ? 'SAAS' : 'SELFHOSTED';
}

/** The configured price id of a paid plan, or null. */
export function priceIdFor(e: BillingEnvRecord, plan: PaidPlan): string | null {
    const raw = plan === 'AUTHOR' ? e.STRIPE_PRICE_AUTHOR : e.STRIPE_PRICE_PRO;
    return present(raw) && STRIPE_PRICE_PATTERN.test(raw.trim()) ? raw.trim() : null;
}

/** The paid plan a configured price id buys, or null when the id is not one of ours. */
export function planOfPriceId(e: BillingEnvRecord, priceId: string | null | undefined): PaidPlan | null {
    if (!priceId) return null;
    if (priceIdFor(e, 'AUTHOR') === priceId) return 'AUTHOR';
    if (priceIdFor(e, 'PRO') === priceId) return 'PRO';
    return null;
}

/** Every reason this billing configuration is unfit, in production or anywhere (a malformed key). */
export function billingConfigProblems(e: BillingEnvRecord): string[] {
    const problems: string[] = [];
    if (!present(e.STRIPE_SECRET_KEY)) return problems;
    if (!STRIPE_SECRET_KEY_PATTERN.test(e.STRIPE_SECRET_KEY.trim())) {
        problems.push('STRIPE_SECRET_KEY must be a Stripe secret or restricted key (sk_… or rk_…), never a publishable key.');
    }
    if (e.NODE_ENV !== 'production') return problems;
    if (!present(e.STRIPE_WEBHOOK_SECRET) || !STRIPE_WEBHOOK_SECRET_PATTERN.test(e.STRIPE_WEBHOOK_SECRET.trim())) {
        problems.push('STRIPE_WEBHOOK_SECRET is required with STRIPE_SECRET_KEY (whsec_…): the webhook verifies every event with it.');
    }
    for (const [name, value] of [
        ['STRIPE_PRICE_AUTHOR', e.STRIPE_PRICE_AUTHOR],
        ['STRIPE_PRICE_PRO', e.STRIPE_PRICE_PRO],
    ] as const) {
        if (!present(value) || !STRIPE_PRICE_PATTERN.test(value.trim())) {
            problems.push(`${name} is required with STRIPE_SECRET_KEY (price_…): a checkout buys it and a subscription is read back by it.`);
        }
    }
    if (present(e.STRIPE_PRICE_AUTHOR) && e.STRIPE_PRICE_AUTHOR.trim() === e.STRIPE_PRICE_PRO?.trim()) {
        problems.push('STRIPE_PRICE_AUTHOR and STRIPE_PRICE_PRO must be different prices.');
    }
    return problems;
}

/** The plan a workspace has when it holds no account row: FREE in SaaS mode, the top plan self-hosted. */
export function planWithoutAccount(mode: BillingMode): Plan {
    return mode === 'SAAS' ? 'FREE' : 'PRO';
}
