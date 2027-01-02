/**
 * THE PLAN TABLE (Phase 7.1, decision D43): every plan's limits, its monthly AI spend cap and the features it unlocks,
 * in ONE code table. Nothing else spells a plan's number: the entitlements (`src/app-layer/usecases/entitlements.ts`)
 * enforce it, the Billing page and the setup sheet's meter show it, the help page states it.
 *
 *   plan     books      generated questions a month           AI spend cap a month
 *   FREE     1          150                                    $2
 *   AUTHOR   5          2,000                                  $25
 *   PRO      unlimited  unlimited (bounded by the AI cap)      $100
 *
 * A month is a calendar month in UTC, as the ledger's (`AiSpendMonth`). "Questions generated" counts every Question row
 * an interview round persists, whatever generator worded it, and every rephrase ("Ask me this differently"). Self-hosted
 * mode (no `STRIPE_SECRET_KEY`) resolves every workspace to the top plan (PRO) and keeps the deployment's ceiling
 * (`AI_MONTHLY_CEILING_USD_DEFAULT`, D10) unless the workspace's stored ceiling is set.
 *
 * FEATURES (D43 item 3, as the roadmap maps them):
 *
 *   EXPORTS_ALL     every export kind beyond the Markdown manuscript, the bible's Markdown bundle and
 *                   a game's Markdown design document (owner, 2026-12-30)                             AUTHOR, PRO
 *   DEEP_TIER       a deep-tier model call: the nightly deep continuity check, a deep-tier material
 *                   draft (the synopsis)                                                               AUTHOR, PRO
 *   STRESS_TEST     the book-level stress test (4.3)                                                   PRO
 *   PANEL           the persona panel preset (4.3)                                                     PRO
 *   COLLABORATORS   inviting collaborators, and a collaborator's every request (7.3, D46)            PRO
 *   SHARE_LINKS     read-only share links to a book's bible or a map (7.3, D46 answer 2: the Author
 *                   and Pro plans, not Pro only)                                                       AUTHOR, PRO
 *   PATTERN_PLANS   a book's recombination plans and their proposals (8.3, D58); after a downgrade a
 *                   plan stays readable and nothing is changed or proposed                             AUTHOR, PRO
 *
 * Client-safe: no server import, so the Billing page, the setup sheet and the refusal wording read the same table.
 * Adapted from inflect-compliance's `src/lib/billing/entitlements.ts` PLAN_LIMITS (see docs/carve-manifest.md).
 */

export const PLANS = ['FREE', 'AUTHOR', 'PRO'] as const;
export type Plan = (typeof PLANS)[number];

/** The plans a checkout may buy (FREE is what a workspace has without one). */
export const PAID_PLANS = ['AUTHOR', 'PRO'] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];

/** The plan self-hosted mode resolves every workspace to (D43 item 1). */
export const TOP_PLAN: Plan = 'PRO';

export const PLAN_LIMIT_KEYS = ['BOOKS', 'QUESTIONS_PER_MONTH'] as const;
export type PlanLimitKey = (typeof PLAN_LIMIT_KEYS)[number];

export const PLAN_FEATURES = ['EXPORTS_ALL', 'DEEP_TIER', 'STRESS_TEST', 'PANEL', 'COLLABORATORS', 'SHARE_LINKS', 'PATTERN_PLANS'] as const;
export type PlanFeature = (typeof PLAN_FEATURES)[number];

export interface PlanRow {
    /** `null`: unlimited. */
    readonly limits: Readonly<Record<PlanLimitKey, number | null>>;
    /** The workspace's monthly AI spend cap under the plan, in US dollars (D43 item 2). */
    readonly aiCapUsd: number;
    readonly features: ReadonlySet<PlanFeature>;
}

export const PLAN_TABLE: Readonly<Record<Plan, PlanRow>> = Object.freeze({
    FREE: { limits: { BOOKS: 1, QUESTIONS_PER_MONTH: 150 }, aiCapUsd: 2, features: new Set<PlanFeature>() },
    AUTHOR: { limits: { BOOKS: 5, QUESTIONS_PER_MONTH: 2_000 }, aiCapUsd: 25, features: new Set<PlanFeature>(['EXPORTS_ALL', 'DEEP_TIER', 'SHARE_LINKS', 'PATTERN_PLANS']) },
    PRO: { limits: { BOOKS: null, QUESTIONS_PER_MONTH: null }, aiCapUsd: 100, features: new Set<PlanFeature>(PLAN_FEATURES) },
});

export function isPlan(value: unknown): value is Plan {
    return typeof value === 'string' && (PLANS as readonly string[]).includes(value);
}

export function isPaidPlan(value: unknown): value is PaidPlan {
    return typeof value === 'string' && (PAID_PLANS as readonly string[]).includes(value);
}

export function planLimit(plan: Plan, key: PlanLimitKey): number | null {
    return PLAN_TABLE[plan].limits[key];
}

export function planAllows(plan: Plan, feature: PlanFeature): boolean {
    return PLAN_TABLE[plan].features.has(feature);
}

/** The plan's AI cap in micro-dollars (the ledger's unit). */
export function planCeilingMicroUsd(plan: Plan): number {
    return Math.round(PLAN_TABLE[plan].aiCapUsd * 1_000_000);
}

/** The lowest plan that unlocks `feature` (the plan a refusal names). */
export function planUnlocking(feature: PlanFeature): Plan {
    return PLANS.find((p) => planAllows(p, feature)) ?? TOP_PLAN;
}

/** The lowest plan whose limit takes `needed` (the plan a limit refusal names); the top plan when none does. */
export function planAllowing(key: PlanLimitKey, needed: number): Plan {
    return PLANS.find((p) => {
        const limit = planLimit(p, key);
        return limit === null || needed <= limit;
    }) ?? TOP_PLAN;
}

/** Where a plan stands, for "is this an upgrade?" (FREE < AUTHOR < PRO). */
export function planRank(plan: Plan): number {
    return PLANS.indexOf(plan);
}

/**
 * The export kinds every plan may build (D43 item 3): the Markdown manuscript and the bible's Markdown bundle, and a
 * game's design document as Markdown (12.9; owner, 2026-12-30: free as a novel's Markdown is). Every other kind needs
 * `EXPORTS_ALL` (the design document's Word and PDF forms and the game spec among them). The full workspace export
 * (5.H-a, the author's own data) is never gated.
 */
export const FREE_EXPORT_KINDS: readonly string[] = ['MANUSCRIPT_MARKDOWN', 'BIBLE_MARKDOWN', 'GDD_MARKDOWN'];

export function exportKindFeature(kind: string): PlanFeature | null {
    return FREE_EXPORT_KINDS.includes(kind) ? null : 'EXPORTS_ALL';
}
