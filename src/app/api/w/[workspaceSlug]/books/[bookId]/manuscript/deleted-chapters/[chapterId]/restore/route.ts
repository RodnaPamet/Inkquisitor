/**
 * POST …/manuscript/deleted-chapters/:chapterId/restore — bring back a chapter deleted in the last 30 days, whole: the
 * chapter and the scenes its deletion hid, at its place or at the end of its part (`bible.edit`; the D36 addendum,
 * decision D). Past the window, or never deleted, is a 404; its part deleted too is 409 PARENT_DELETED.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { restoreChapter } from '@/app-layer/usecases/manuscript';

type Params = { workspaceSlug: string; bookId: string; chapterId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('bible.edit', async (_req, { params }, ctx) => NextResponse.json(await restoreChapter(ctx, params.bookId, params.chapterId))));
