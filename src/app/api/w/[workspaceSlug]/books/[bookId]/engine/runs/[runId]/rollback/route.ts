/**
 * POST …/books/:bookId/engine/runs/:runId/rollback: go back to the copy from before a change of this run (Phase 13.3, D78;
 * `game.run`). `{ do: 'LOOK' }` asks what that would do; `{ do: 'GO_BACK', … }` is the one approval, to what was shown.
 * The tool host does both, so the answer is the run, with the rollback as it stands. 409 RUN_IN_PROGRESS, ROLLBACK_PENDING,
 * NOTHING_TO_ROLL_BACK, PLAN_CHANGED when it is not what was shown, and ROLLBACK_CONFLICT naming the files that are not as
 * the change left them and have no answer: then nothing is recorded and nothing is changed.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { rollBackRun } from '@/app-layer/usecases/run-rollback';

type Params = { workspaceSlug: string; bookId: string; runId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => NextResponse.json({ run: await rollBackRun(ctx, params.bookId, params.runId, await readJsonBody(req)) }, { status: 202 })),
);
