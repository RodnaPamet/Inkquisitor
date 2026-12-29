/**
 * GET …/books/:bookId/engine/runs/:runId: one run with its calls (Phase 13.2; `game.run`): what each would change, what
 * was answered and what was read back. The tool's words in it are untrusted: draw them as text.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getAgentRun } from '@/app-layer/usecases/agent-runs';

type Params = { workspaceSlug: string; bookId: string; runId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('game.run', async (_req, { params }, ctx) => NextResponse.json({ run: await getAgentRun(ctx, params.bookId, params.runId) })));
