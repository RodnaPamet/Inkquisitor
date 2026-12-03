/**
 * GET …/manuscript/deleted — the manuscript's Recently deleted: its parts, chapters and scenes deleted in the last 30
 * days and still restorable, newest first (`bible.view`; Phase 5.H-a, issue #71, and the D36 addendum, decision D).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { listRecentlyDeleted } from '@/app-layer/usecases/manuscript';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await listRecentlyDeleted(ctx, params.bookId))));
