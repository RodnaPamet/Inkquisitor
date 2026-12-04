/**
 * GET  …/books/:bookId/materials/:kind/versions[?before=<n>] — a page of a material's versions, newest first, without
 *      their content (Phase 6.3, D40; `bible.view`); `nextBefore` reads the next, older page.
 * POST …/books/:bookId/materials/:kind/versions — save the author's edit `{ baseVersion, items: [{ id?, text, para? }] }`
 *      (`bible.edit`) as the next version, by the stable sentence-id rule. 409 NO_DRAFT, VERSION_CONFLICT
 *      (`currentVersion`), VERSIONS_SPENT; 400 ITEM_UNKNOWN, ITEM_DUPLICATE, ITEM_INVALID, TOO_MANY_ITEMS, EDIT_EMPTY.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { MaterialEditInput, MaterialVersionsQuery } from '@/app-layer/schemas/materials';
import { editMaterial, listMaterialVersions } from '@/app-layer/usecases/materials';
import { kindOfSlug } from '@/lib/materials/vocabulary';

type Params = { workspaceSlug: string; bookId: string; kind: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (req, { params }, ctx) =>
        NextResponse.json(await listMaterialVersions(ctx, params.bookId, kindOfSlug(params.kind) ?? '', MaterialVersionsQuery.parse(Object.fromEntries(new URL(req.url).searchParams)))),
    ),
);

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) =>
        NextResponse.json(await editMaterial(ctx, params.bookId, kindOfSlug(params.kind) ?? '', MaterialEditInput.parse(await readJsonBody(req)))),
    ),
);
