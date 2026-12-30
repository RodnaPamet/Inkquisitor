/**
 * GET  …/game-studies: the workspace's studies of games, newest first (Phase 17.1, D81, D82; `game.study`).
 * POST …/game-studies: declare a study. Body: `{ title, version, platform?, store?, basis, mode }`. 201. 403
 *      STUDY_LOCAL_ONLY anywhere but the author's own computer; 403 with the cell's code for a study of files on a ground
 *      no file may be opened on; 409 STUDIES_FULL.
 *
 * A 404 for whoever may study while studies are not released (`GAME_STUDIES_RELEASED`), except on a test server.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { createGameStudy, listGameStudies } from '@/app-layer/usecases/game-studies';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(requirePermission<Params>('game.study', async (_req, _route, ctx) => NextResponse.json(await listGameStudies(ctx))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, _route, ctx) => NextResponse.json({ study: await createGameStudy(ctx, await readJsonBody(req)) }, { status: 201 })),
);
