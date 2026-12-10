/**
 * A plan refusal's wire format, in one place for both ends (Phase 7.1, D43 item 3).
 *
 *   PLAN_LIMIT_EXCEEDED    a numeric limit: `limit` (BOOKS, QUESTIONS_PER_MONTH), the workspace's `plan`, what the plan
 *                          `allows`, what the workspace already has (`current`), and `unlockedBy`, the lowest plan
 *                          whose limit takes the request
 *   PLAN_FEATURE_REQUIRED  a feature the plan does not include: `feature`, `plan` and `unlockedBy`
 *   BOOK_READ_ONLY_ON_PLAN a write to a book past the plan's book limit that is not among the writable ones (the 7.1
 *                          review, #97): the `plan`, what it `allows`, the live books (`current`) and `unlockedBy`,
 *                          the lowest plan that holds them all
 *
 * Both are a 403 whose `details.reason` names the code, so a client words it from the catalogue (`billing.refusal`) and
 * never shows the server's sentence. `planRefusalOf` is what a client reads; the server builds the details with
 * `planLimitDetails` / `planFeatureDetails`, so the two ends cannot drift.
 *
 * Adapted from inflect-compliance's `src/lib/billing/plan-limit-message.ts` (see docs/carve-manifest.md): inflect
 * carried the refusal in a machine-shaped MESSAGE parsed back by a pattern; here it is the error's `details`, the
 * convention every refusal in this product follows. Client-safe.
 */
import { isPlan, PLAN_FEATURES, PLAN_LIMIT_KEYS, type Plan, type PlanFeature, type PlanLimitKey } from './plans';

export type PlanRefusal =
    | { reason: 'PLAN_LIMIT_EXCEEDED'; limit: PlanLimitKey; plan: Plan; allows: number; current: number; unlockedBy: Plan }
    | { reason: 'PLAN_FEATURE_REQUIRED'; feature: PlanFeature; plan: Plan; unlockedBy: Plan }
    | { reason: 'BOOK_READ_ONLY_ON_PLAN'; plan: Plan; allows: number; current: number; unlockedBy: Plan };

export function planLimitDetails(r: Omit<Extract<PlanRefusal, { reason: 'PLAN_LIMIT_EXCEEDED' }>, 'reason'>): PlanRefusal {
    return { reason: 'PLAN_LIMIT_EXCEEDED', ...r };
}

export function planFeatureDetails(r: Omit<Extract<PlanRefusal, { reason: 'PLAN_FEATURE_REQUIRED' }>, 'reason'>): PlanRefusal {
    return { reason: 'PLAN_FEATURE_REQUIRED', ...r };
}

export function bookReadOnlyDetails(r: Omit<Extract<PlanRefusal, { reason: 'BOOK_READ_ONLY_ON_PLAN' }>, 'reason'>): PlanRefusal {
    return { reason: 'BOOK_READ_ONLY_ON_PLAN', ...r };
}

/** The refusal in an error's `details`, or null when it is not a plan refusal (or not one this build can read). */
export function planRefusalOf(details: unknown): PlanRefusal | null {
    if (typeof details !== 'object' || details === null) return null;
    const d = details as Record<string, unknown>;
    if (!isPlan(d.plan) || !isPlan(d.unlockedBy)) return null;
    if (d.reason === 'PLAN_LIMIT_EXCEEDED') {
        if (!(PLAN_LIMIT_KEYS as readonly unknown[]).includes(d.limit)) return null;
        if (typeof d.allows !== 'number' || typeof d.current !== 'number') return null;
        return { reason: 'PLAN_LIMIT_EXCEEDED', limit: d.limit as PlanLimitKey, plan: d.plan, allows: d.allows, current: d.current, unlockedBy: d.unlockedBy };
    }
    if (d.reason === 'BOOK_READ_ONLY_ON_PLAN') {
        if (typeof d.allows !== 'number' || typeof d.current !== 'number') return null;
        return { reason: 'BOOK_READ_ONLY_ON_PLAN', plan: d.plan, allows: d.allows, current: d.current, unlockedBy: d.unlockedBy };
    }
    if (d.reason === 'PLAN_FEATURE_REQUIRED') {
        if (!(PLAN_FEATURES as readonly unknown[]).includes(d.feature)) return null;
        return { reason: 'PLAN_FEATURE_REQUIRED', feature: d.feature as PlanFeature, plan: d.plan, unlockedBy: d.unlockedBy };
    }
    return null;
}
