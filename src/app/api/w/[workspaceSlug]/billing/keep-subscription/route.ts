/**
 * POST /api/w/:workspaceSlug/billing/keep-subscription — "Keep my subscription" (`workspace.billing`, OWNER; the 7.1
 * review, #98): a subscription that ends at its period's close (a workspace deletion asked it, or the portal) is asked
 * to renew. Answers `{ cancelAtPeriodEnd }`. 409 BILLING_NOT_CONFIGURED in self-hosted mode, NOT_ENDING when nothing is
 * ending; 503 STRIPE_UNAVAILABLE when Stripe cannot be reached (nothing written).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { keepSubscription } from '@/app-layer/usecases/billing-deletion';

export const POST = withApiErrorHandling(requirePermission('workspace.billing', async (_req, _args, ctx) => NextResponse.json(await keepSubscription(ctx))));
