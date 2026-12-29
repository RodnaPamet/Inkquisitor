/**
 * …/books/:bookId/elements/:elementId/layout (Phase 14.3): the layout of one LEVEL of a game.
 *
 *   GET   `bible.view`: the newest one, whether it is out of date, and what of the bible it may name
 *   PUT   `bible.edit`: `{ baseNumber, seed, pieces, markers, rules }`, worked out and kept as the next number.
 *         409 VERSION_CONFLICT, LAYOUT_NOT_STARTED; 400 LAYOUT_REFUSED, LAYOUT_NAMES_UNKNOWN
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getLevelLayout, saveLevelLayout } from '@/app-layer/usecases/game-layouts';

type Params = { workspaceSlug: string; bookId: string; elementId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await getLevelLayout(ctx, params.bookId, params.elementId))));

export const PUT = withApiErrorHandling(requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json(await saveLevelLayout(ctx, params.bookId, params.elementId, await readJsonBody(req)))));
