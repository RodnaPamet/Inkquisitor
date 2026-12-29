/** POST …/books/:bookId/engine/runs/:runId/stop: stop it now (Phase 13.2; `game.run`). A change already sent becomes UNKNOWN. A run that is over stays as it ended. */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { stopAgentRun } from '@/app-layer/usecases/agent-runs';

type Params = { workspaceSlug: string; bookId: string; runId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('game.run', async (_req, { params }, ctx) => NextResponse.json({ run: await stopAgentRun(ctx, params.bookId, params.runId) })));
