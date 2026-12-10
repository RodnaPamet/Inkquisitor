/**
 * POST /api/w/:workspaceSlug/onboarding/sample-book — add the sample book to the workspace (`bible.edit`)
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { createSampleBook } from '@/app-layer/usecases/onboarding';

export const POST = withApiErrorHandling(
    requirePermission('books.create', async (_req, _args, ctx) => NextResponse.json(await createSampleBook(ctx), { status: 201 })),
);
