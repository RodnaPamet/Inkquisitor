/**
 * POST …/manuscript/deleted-parts/:partId/restore — bring back a part deleted in the last 30 days, whole: the part and
 * the chapters and scenes its deletion hid, at its place or after the last part (`bible.edit`; the D36 addendum,
 * decision D). Past the window, or never deleted, is a 404.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { restorePart } from '@/app-layer/usecases/manuscript';

type Params = { workspaceSlug: string; bookId: string; partId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('bible.edit', async (_req, { params }, ctx) => NextResponse.json(await restorePart(ctx, params.bookId, params.partId))));
