/**
 * POST /api/w/:workspaceSlug/onboarding/tour — a guided tour step seen, or the tour dismissed (`bible.view`; the member's own row)
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { markTour } from '@/app-layer/usecases/onboarding';

export const POST = withApiErrorHandling(
    requirePermission('bible.view', async (req, _args, ctx) => NextResponse.json({ tour: await markTour(ctx, await readJsonBody(req)) })),
);
