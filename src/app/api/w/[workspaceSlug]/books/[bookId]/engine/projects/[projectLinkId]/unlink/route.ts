/**
 * POST …/books/:bookId/engine/projects/:projectLinkId/unlink: let a folder go (Phase 13.2; `game.run`). Nothing in it
 * is touched and its runs stay. 409 RUN_IN_PROGRESS, CALL_UNSETTLED.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { unlinkGameProject } from '@/app-layer/usecases/game-projects';

type Params = { workspaceSlug: string; bookId: string; projectLinkId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (_req, { params }, ctx) => {
        await unlinkGameProject(ctx, params.bookId, params.projectLinkId);
        return NextResponse.json({ unlinked: true });
    }),
);
