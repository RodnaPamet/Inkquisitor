/**
 * ENTITLEMENTS (Phase 7.1, D43): what a workspace's plan lets it do, asked by the usecases that do it — never by a
 * page alone. Every read is in the caller's transaction (`runInWorkspaceContext`: app_user reads its own account row;
 * or a bypass transaction for a job's discovery), so a decision and the write it guards see one state.
 *
 *   effectivePlanIn        SELFHOSTED: the top plan for every workspace. SAAS: the account's plan, FREE without one.
 *   storedCeilingMicroUsd  THE WORKSPACE'S CEILING the ledger reads (D43 item 2): the account's stored ceiling, else in
 *                          SaaS mode the plan's cap; null in self-hosted mode without one (the caller's default,
 *                          `AI_MONTHLY_CEILING_USD_DEFAULT`, D10). Written with every plan change, so a change moves the
 *                          month's ceiling at once and the spend already made stands.
 *   assertFeature          403 PLAN_FEATURE_REQUIRED naming the feature and the plan that unlocks it
 *   assertWithinLimit      403 PLAN_LIMIT_EXCEEDED naming the limit, what the plan allows, the current figure and the
 *                          lowest plan that takes the request
 *   questionAllowance      the month's generated questions: the plan's allowance (null: unlimited), used, remaining
 *
 * This module imports nothing of the model layer (`src/lib/ai/config.ts` included): the book and export usecases ask
 * it, and D3's guard holds the manuscript writer's import graph clear of every model module. The ceiling with the
 * deployment's default folded in is `workspace-ceiling.ts`.
 *
 * Adapted from inflect-compliance's `src/lib/billing/entitlements.ts` (see docs/carve-manifest.md): the mode split,
 * `assertWithinLimit` at the create site and the refusal naming the plan are inflect's; the plan comes from this
 * product's account row, features join limits, and the module moved to the usecase layer (it reads a repository).
 */
import type { PrismaClient } from '@prisma/client';

import { BillingRepository, UsageRepository } from '@/app-layer/repositories/billing.repository';
import { env } from '@/env';
import { periodStartOf } from '@/lib/ai/call-record';
import { billingMode, planWithoutAccount, type BillingEnvRecord } from '@/lib/billing/billing-config';
import { planFeatureDetails, planLimitDetails } from '@/lib/billing/plan-refusal';
import {
    planAllowing,
    planAllows,
    planCeilingMicroUsd,
    planLimit,
    planUnlocking,
    type Plan,
    type PlanFeature,
    type PlanLimitKey,
} from '@/lib/billing/plans';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ForbiddenError } from '@/lib/errors/types';

type Db = PrismaTx | PrismaClient;
type Env = BillingEnvRecord;

/** The plan the workspace has now. */
export async function effectivePlanIn(db: Db, workspaceId: string, e: Env = env): Promise<Plan> {
    const mode = billingMode(e);
    if (mode === 'SELFHOSTED') return planWithoutAccount(mode);
    return (await BillingRepository.find(db, workspaceId))?.plan ?? planWithoutAccount(mode);
}

/**
 * The workspace's own monthly ceiling, or null for the caller's default (self-hosted with nothing stored). The ledger
 * reads it under its spend lock; a share of the month (the night's, the backfill's) is a share of it.
 */
export async function storedCeilingMicroUsd(db: Db, workspaceId: string, e: Env = env): Promise<number | null> {
    const row = await BillingRepository.find(db, workspaceId);
    if (row?.aiCeilingMicroUsd !== null && row?.aiCeilingMicroUsd !== undefined) return row.aiCeilingMicroUsd;
    const mode = billingMode(e);
    return mode === 'SAAS' ? planCeilingMicroUsd(row?.plan ?? planWithoutAccount(mode)) : null;
}

export async function featureAllowed(db: Db, workspaceId: string, feature: PlanFeature, e: Env = env): Promise<boolean> {
    return planAllows(await effectivePlanIn(db, workspaceId, e), feature);
}

/**
 * Phase 7.3 (D46, the 7.3 review): whether a job acting for a member may still act as them. A full member always may;
 * a COLLABORATOR only while the workspace's plan includes collaborators — the request gate's own rule
 * (`assertCollaboratorPlan`), asked again when a job queued before a downgrade runs. A job that may not act treats
 * the requester as gone (REQUESTER_NOT_PERMITTED, or its own equivalent).
 */
export async function memberMayStillAct(db: Db, ctx: { workspaceId: string; collaboratorKind?: string | null }, e: Env = env): Promise<boolean> {
    return !ctx.collaboratorKind || featureAllowed(db, ctx.workspaceId, 'COLLABORATORS', e);
}

/** Refuse 403 PLAN_FEATURE_REQUIRED unless the workspace's plan includes `feature`. */
export async function assertFeature(db: Db, ctx: { workspaceId: string }, feature: PlanFeature, e: Env = env): Promise<void> {
    const plan = await effectivePlanIn(db, ctx.workspaceId, e);
    if (planAllows(plan, feature)) return;
    throw new ForbiddenError('Your plan does not include this.', planFeatureDetails({ feature, plan, unlockedBy: planUnlocking(feature) }));
}

/**
 * Refuse 403 PLAN_LIMIT_EXCEEDED when `current + additional` would pass the plan's limit `key` (`current` is what the
 * caller counted in the same transaction).
 */
export async function assertWithinLimit(db: Db, ctx: { workspaceId: string }, key: PlanLimitKey, current: number, additional = 1, e: Env = env): Promise<void> {
    const plan = await effectivePlanIn(db, ctx.workspaceId, e);
    const allows = planLimit(plan, key);
    if (allows === null || current + additional <= allows) return;
    throw new ForbiddenError('Your plan does not allow this many.', planLimitDetails({ limit: key, plan, allows, current, unlockedBy: planAllowing(key, current + additional) }));
}

export interface QuestionAllowance {
    readonly plan: Plan;
    /** The month's allowance; null: unlimited (bounded by the AI cap). */
    readonly allowance: number | null;
    readonly used: number;
    /** null: unlimited. */
    readonly remaining: number | null;
    readonly periodStart: Date;
}

/** The month's generated-question allowance as it stands (a read: the meter itself is `UsageRepository.reserveQuestions`). */
export async function questionAllowance(db: Db, workspaceId: string, now: Date = new Date(), e: Env = env): Promise<QuestionAllowance> {
    const plan = await effectivePlanIn(db, workspaceId, e);
    const periodStart = periodStartOf(now);
    const used = (await UsageRepository.month(db, workspaceId, periodStart)).questionsGenerated;
    const allowance = planLimit(plan, 'QUESTIONS_PER_MONTH');
    return { plan, allowance, used, remaining: allowance === null ? null : Math.max(0, allowance - used), periodStart };
}

/** Refuse 403 PLAN_LIMIT_EXCEEDED (QUESTIONS_PER_MONTH) when the month cannot take `needed` more generated questions. */
export function assertQuestionsLeft(a: QuestionAllowance, needed: number): void {
    if (a.remaining === null || needed <= a.remaining) return;
    throw new ForbiddenError(
        'Your plan’s questions for this month are used up.',
        planLimitDetails({ limit: 'QUESTIONS_PER_MONTH', plan: a.plan, allows: a.allowance ?? 0, current: a.used, unlockedBy: planAllowing('QUESTIONS_PER_MONTH', a.used + needed) }),
    );
}
