/**
 * THE WORKSPACE'S MONTHLY AI CEILING (Phase 7.1, D43 item 2), with the deployment's default folded in: the stored
 * ceiling (the plan's cap since its last change), else in SaaS mode the plan's cap, else self-hosted
 * `AI_MONTHLY_CEILING_USD_DEFAULT` (D10). Apart from `entitlements.ts` because it reads the model layer's config, which
 * the manuscript writer's import graph must not reach (D3's guard).
 */
import type { PrismaClient } from '@prisma/client';

import { env } from '@/env';
import { monthlyCeilingMicroUsd, type AiSettingsRecord } from '@/lib/ai/config';
import type { BillingEnvRecord } from '@/lib/billing/billing-config';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { storedCeilingMicroUsd } from './entitlements';

/** The workspace's monthly ceiling in micro-dollars (its own, else the deployment's default). */
export async function workspaceCeilingMicroUsd(db: PrismaTx | PrismaClient, workspaceId: string, e: BillingEnvRecord & AiSettingsRecord = env): Promise<number> {
    return (await storedCeilingMicroUsd(db, workspaceId, e)) ?? monthlyCeilingMicroUsd(e);
}
