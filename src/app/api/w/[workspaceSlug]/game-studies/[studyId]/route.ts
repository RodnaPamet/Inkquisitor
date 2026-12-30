/**
 * GET    …/game-studies/:studyId: one study, what is declared of it and how much it holds (Phase 17.1; `game.study`).
 * DELETE …/game-studies/:studyId: delete it: its folder, its rows and its key. The audit rows stay. 204.
 *
 * A 404 for an unknown study, and for whoever may study while studies are not released.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { deleteGameStudy, getGameStudy } from '@/app-layer/usecases/game-studies';

type Params = { workspaceSlug: string; studyId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('game.study', async (_req, { params }, ctx) => NextResponse.json({ study: await getGameStudy(ctx, params.studyId) })));

export const DELETE = withApiErrorHandling(
    requirePermission<Params>('game.study', async (_req, { params }, ctx) => {
        await deleteGameStudy(ctx, params.studyId);
        return new NextResponse(null, { status: 204 });
    }),
);
