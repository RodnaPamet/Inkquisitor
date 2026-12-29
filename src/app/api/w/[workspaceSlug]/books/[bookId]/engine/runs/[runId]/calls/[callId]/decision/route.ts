/**
 * POST …/books/:bookId/engine/runs/:runId/calls/:callId/decision: the author's yes or no to one call (Phase 13.2, D77;
 * `game.run`). Body: `{ decision, commandSha256, stateSha256, forRun? }`, the hashes the page showed. 409 PLAN_CHANGED when
 * the stored call holds others, APPROVAL_EXPIRED when its earlier yes lapsed, CALL_UNSETTLED while an earlier change on
 * the project is not accounted for. A yes lives an hour (`APPROVAL_LIFETIME_MS`) and is used once; `forRun` is for a build alone.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { decideToolCall } from '@/app-layer/usecases/agent-runs';

type Params = { workspaceSlug: string; bookId: string; runId: string; callId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => NextResponse.json({ run: await decideToolCall(ctx, params.bookId, params.runId, params.callId, await readJsonBody(req)) })),
);
