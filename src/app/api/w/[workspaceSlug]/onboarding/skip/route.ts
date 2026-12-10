/**
 * POST /api/w/:workspaceSlug/onboarding/skip — "skip for now": the workspace's root opens Books from here on (`bible.view`; the member's own row)
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { skipOnboarding } from '@/app-layer/usecases/onboarding';

export const POST = withApiErrorHandling(
    requirePermission('bible.view', async (_req, _args, ctx) => {
        await skipOnboarding(ctx);
        return NextResponse.json({ skipped: true });
    }),
);
