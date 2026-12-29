/**
 * GET  …/books/:bookId/engine/projects: the game's linked folders (Phase 13.2, D77; `game.run`), each with its live run
 *      and a change on it nobody has accounted for, if there is one.
 * POST …/books/:bookId/engine/projects: link one. Body: `{ tool, rootPath }`, a full path on this computer. 400
 *      PATH_INVALID naming the problem, 409 FOLDER_LINKED_ELSEWHERE. 201; 200 when it was linked already.
 *
 * A 404 for a novel, and for whoever may run while the tools are not offered.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { linkGameProject, listGameProjects } from '@/app-layer/usecases/game-projects';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('game.run', async (_req, { params }, ctx) => NextResponse.json(await listGameProjects(ctx, params.bookId))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        const { project, created } = await linkGameProject(ctx, params.bookId, await readJsonBody(req));
        return NextResponse.json({ project }, { status: created ? 201 : 200 });
    }),
);
