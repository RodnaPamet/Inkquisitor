/**
 * GET …/author-bio/versions/:versionNumber — one version of the bio and what each sentence cites (Phase 6.3, D40;
 *     `bible.view`).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getAuthorBioVersion } from '@/app-layer/usecases/materials';

type Params = { workspaceSlug: string; versionNumber: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await getAuthorBioVersion(ctx, /^[1-9][0-9]{0,5}$/.test(params.versionNumber) ? Number(params.versionNumber) : 0))),
);
