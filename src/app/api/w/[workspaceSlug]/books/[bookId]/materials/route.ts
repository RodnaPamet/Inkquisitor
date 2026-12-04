/**
 * GET …/books/:bookId/materials — the Materials page (Phase 6.3, D40; `bible.view`): every material's interview,
 *     newest version with what it cites, whether a draft can be made and at most for how much; the per-agent query
 *     letters; the store validator's results; the workspace's author bio.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getMaterialsPage } from '@/app-layer/usecases/materials';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await getMaterialsPage(ctx, params.bookId))));
