/**
 * …/elements/:elementId/layout/start (Phase 14.3; `bible.edit`).
 *
 *   POST  `{ baseNumber, size? }`: the level's first layout, made from the bible by code; or the one there is, brought up to
 *         date with it. `size` is for this layout alone, when the entry gives none. 400 LEVEL_SIZE_MISSING,
 *         LEVEL_SIZE_OUT_OF_RANGE; 409 VERSION_CONFLICT
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { startLevelLayout } from '@/app-layer/usecases/game-layouts';

type Params = { workspaceSlug: string; bookId: string; elementId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json(await startLevelLayout(ctx, params.bookId, params.elementId, await readJsonBody(req)))));
