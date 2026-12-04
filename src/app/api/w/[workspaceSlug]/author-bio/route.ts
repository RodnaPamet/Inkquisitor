/**
 * GET …/author-bio — the workspace's author bio (Phase 6.3, D40; `bible.view`: every member reads it): its interview,
 *     newest version with what it cites, whether a draft can be made. Stored once a workspace, reused by every book.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getAuthorBio } from '@/app-layer/usecases/materials';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, _route, ctx) => NextResponse.json(await getAuthorBio(ctx))));
