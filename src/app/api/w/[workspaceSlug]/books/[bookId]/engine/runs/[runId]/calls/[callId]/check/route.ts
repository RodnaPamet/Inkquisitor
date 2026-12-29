/**
 * POST …/books/:bookId/engine/runs/:runId/calls/:callId/check: "Check what happened" (Phase 13.2, D77; `game.run`). 202:
 * the tool host reads the change back from the project, and changes nothing. What it finds is on the call afterwards.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { checkUnknownCall } from '@/app-layer/usecases/agent-runs';

type Params = { workspaceSlug: string; bookId: string; runId: string; callId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (_req, { params }, ctx) => {
        await checkUnknownCall(ctx, params.bookId, params.runId, params.callId);
        return NextResponse.json({ sent: true }, { status: 202 });
    }),
);
