/**
 * GET  …/books/:bookId/milestones — a game's milestones, newest first (Phase 12.9, D74; `bible.view`).
 * POST …/books/:bookId/milestones — mark one (`bible.edit`). Body: `{ stage, title }`. The whole design is recorded as it
 *      stands; 409 `EMPTY_GAME` for a game with no entry of its own, 409 `MILESTONES_FULL` past the bound.
 * A project that is not a game is the 404 a missing one gets.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { listGameMilestones, markGameMilestone } from '@/app-layer/usecases/game-milestones';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await listGameMilestones(ctx, params.bookId))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json({ milestone: await markGameMilestone(ctx, params.bookId, await readJsonBody(req)) }, { status: 201 })),
);
