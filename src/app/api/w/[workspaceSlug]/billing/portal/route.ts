/**
 * POST /api/w/:workspaceSlug/billing/portal — open the Stripe customer portal (`workspace.billing`, OWNER; Phase 7.1,
 * D43): change the plan, the payment method, or end the subscription. Answers `{ url }`. 409 BILLING_NOT_CONFIGURED in
 * self-hosted mode, NO_BILLING_ACCOUNT before the first checkout.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { publicBaseUrl } from '@/lib/http/public-base-url';
import { requirePermission } from '@/lib/security/permission-middleware';
import { openPortal } from '@/app-layer/usecases/billing';

export const POST = withApiErrorHandling(
    requirePermission('workspace.billing', async (req, _args, ctx) => NextResponse.json(await openPortal(ctx, { baseUrl: publicBaseUrl(req) }))),
);
