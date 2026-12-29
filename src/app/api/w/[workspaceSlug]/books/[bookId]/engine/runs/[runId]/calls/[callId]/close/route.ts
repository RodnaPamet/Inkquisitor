/**
 * POST …/books/:bookId/engine/runs/:runId/calls/:callId/close: "I have looked" (Phase 13.2; `game.run`). A call nobody can
 * account for stays UNKNOWN and no longer holds the project. Any other call is answered as it is.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { closeUnknownCall } from '@/app-layer/usecases/agent-runs';

type Params = { workspaceSlug: string; bookId: string; runId: string; callId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('game.run', async (_req, { params }, ctx) => NextResponse.json({ run: await closeUnknownCall(ctx, params.bookId, params.runId, params.callId) })));
