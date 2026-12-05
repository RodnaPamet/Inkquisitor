/**
 * POST /api/w/:workspaceSlug/billing/checkout — start a Stripe Checkout for a paid plan (`workspace.billing`, OWNER;
 * Phase 7.1, D43). Body: `{ plan: 'AUTHOR' | 'PRO' }`. Answers `{ url }`, Stripe's page; the plan changes only when the
 * webhook applies the subscription. 409 BILLING_NOT_CONFIGURED in self-hosted mode, SUBSCRIPTION_ACTIVE when already
 * subscribed (change the plan in the portal), PLAN_NOT_OFFERED for a plan with no price configured.
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { publicBaseUrl } from '@/lib/http/public-base-url';
import { requirePermission } from '@/lib/security/permission-middleware';
import { PAID_PLANS } from '@/lib/billing/plans';
import { startCheckout } from '@/app-layer/usecases/billing';

const Body = z.object({ plan: z.enum(PAID_PLANS) }).strict();

export const POST = withApiErrorHandling(
    requirePermission('workspace.billing', async (req, _args, ctx) => {
        const { plan } = Body.parse(await readJsonBody(req));
        return NextResponse.json(await startCheckout(ctx, { plan, baseUrl: publicBaseUrl(req) }));
    }),
);
