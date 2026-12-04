/**
 * GET  …/author-bio/versions[?before=<n>] — a page of the bio's versions (Phase 6.3, D40; `bible.view`).
 * POST …/author-bio/versions — save the author's edit `{ baseVersion, items }` (`authorBio.edit`), by the stable
 *      sentence-id rule; the refusals are the book materials'.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { MaterialEditInput, MaterialVersionsQuery } from '@/app-layer/schemas/materials';
import { editAuthorBio, listAuthorBioVersions } from '@/app-layer/usecases/materials';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (req, _route, ctx) => NextResponse.json(await listAuthorBioVersions(ctx, MaterialVersionsQuery.parse(Object.fromEntries(new URL(req.url).searchParams))))),
);

export const POST = withApiErrorHandling(requirePermission<Params>('authorBio.edit', async (req, _route, ctx) => NextResponse.json(await editAuthorBio(ctx, MaterialEditInput.parse(await readJsonBody(req))))));
