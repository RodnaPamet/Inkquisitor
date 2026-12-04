/**
 * GET …/books/:bookId/materials/:kind/versions/:versionNumber — one version of a material, its items and what each
 *     cites (Phase 6.3, D40; `bible.view`).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getMaterialVersion } from '@/app-layer/usecases/materials';
import { kindOfSlug } from '@/lib/materials/vocabulary';

type Params = { workspaceSlug: string; bookId: string; kind: string; versionNumber: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (_req, { params }, ctx) =>
        NextResponse.json(await getMaterialVersion(ctx, params.bookId, kindOfSlug(params.kind) ?? '', /^[1-9][0-9]{0,5}$/.test(params.versionNumber) ? Number(params.versionNumber) : 0)),
    ),
);
