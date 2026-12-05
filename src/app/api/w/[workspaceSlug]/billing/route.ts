/**
 * GET /api/w/:workspaceSlug/billing — the Billing page's data: the plan, its state, the month's usage against it and
 * the plans on offer with Stripe's own prices (`workspace.billing`, OWNER; Phase 7.1, D43).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getBillingPage } from '@/app-layer/usecases/billing';

export const GET = withApiErrorHandling(
    requirePermission('workspace.billing', async (_req, _args, ctx) => NextResponse.json(await getBillingPage(ctx), { headers: { 'cache-control': 'no-store' } })),
);
