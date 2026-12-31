/**
 * …/books/:bookId/elements/:elementId/layout/builds (Phase 14.3; `game.run`): the grey shape of one LEVEL, in Blender.
 *
 *   GET    each linked Blender folder: what was last built there, how its last run stands, what was moved by hand
 *   POST   `{ projectLinkId, documentId, buildPartly, handEdits }`: start a run that builds this layout there. Its plan is
 *          said yes to on the Engine page. 409 VERSION_CONFLICT, LAYOUT_PARTLY_SOLVED, LAYOUT_NOT_ASSESSED, and what
 *          starting a run says
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getLevelBuilds, startLevelBuild } from '@/app-layer/usecases/level-builds';

type Params = { workspaceSlug: string; bookId: string; elementId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('game.run', async (_req, { params }, ctx) => NextResponse.json(await getLevelBuilds(ctx, params.bookId, params.elementId))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => NextResponse.json({ run: await startLevelBuild(ctx, params.bookId, params.elementId, await readJsonBody(req)) }, { status: 201 })),
);
