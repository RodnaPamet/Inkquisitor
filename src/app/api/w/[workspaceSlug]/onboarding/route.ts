/**
 * GET  /api/w/:workspaceSlug/onboarding — the member's onboarding as it stands (`bible.view`)
 * POST /api/w/:workspaceSlug/onboarding — the welcome page's action: a book and its premise entry from a concept (`bible.edit`)
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getOnboarding, startOnboarding } from '@/app-layer/usecases/onboarding';

export const GET = withApiErrorHandling(
    requirePermission('workspace.shared', async (_req, _args, ctx) => NextResponse.json(await getOnboarding(ctx))),
);

export const POST = withApiErrorHandling(
    requirePermission('books.create', async (req, _args, ctx) => NextResponse.json(await startOnboarding(ctx, await readJsonBody(req)), { status: 201 })),
);
