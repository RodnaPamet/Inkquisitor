/**
 * PUT …/manuscript/prose-checks/style-sheets/:elementId/parts — the parts a part-scoped style sheet covers, replaced
 * whole `{ partIds }` (the owner's decision of 2026-12-03, the D37 addendum A; `bible.edit`). Answers the book's
 * prose-check settings. 404 (the sheet or a part not found), 409 STYLE_SHEET_NOT_PART_SCOPED, 409 STYLE_PART_TAKEN
 * (another sheet covers a part; `partIds` named), 400 INVALID_PARTS.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { setStyleSheetParts } from '@/app-layer/usecases/prose-checks';

type Params = { workspaceSlug: string; bookId: string; elementId: string };

export const PUT = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json(await setStyleSheetParts(ctx, params.bookId, params.elementId, await readJsonBody(req)))),
);
