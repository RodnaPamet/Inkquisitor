/**
 * …/books/:bookId/engine/runs (Phase 13.2; `game.run`).
 *
 *   GET   the game's runs, newest first, or one linked folder's (`?project=<id>`)
 *   POST  `{ projectLinkId }`: start one; the tool host carries it out. 409 RUN_IN_PROGRESS, FOLDER_MISSING, CALL_UNSETTLED
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { RunListQuery } from '@/app-layer/schemas/tools';
import { listAgentRuns, startAgentRun } from '@/app-layer/usecases/agent-runs';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        const { project } = RunListQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
        return NextResponse.json(await listAgentRuns(ctx, params.bookId, project ?? null));
    }),
);

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => NextResponse.json({ run: await startAgentRun(ctx, params.bookId, await readJsonBody(req)) }, { status: 201 })),
);
