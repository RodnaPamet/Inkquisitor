/**
 * GET …/books/:bookId/engine/runs: the game's runs, newest first, or one linked folder's (`?project=<id>`) (Phase 13.2;
 * `game.run`). There is no POST: nothing carries a run out until the tool host is here.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { RunListQuery } from '@/app-layer/schemas/tools';
import { listAgentRuns } from '@/app-layer/usecases/agent-runs';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        const { project } = RunListQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
        return NextResponse.json(await listAgentRuns(ctx, params.bookId, project ?? null));
    }),
);
