/**
 * DELETE …/books/:bookId/milestones/:milestoneId — delete a milestone (Phase 12.9; `books.delete`, the OWNER). Nothing of
 * the game changes; the version it recorded is then kept only as long as any other.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { deleteGameMilestone } from '@/app-layer/usecases/game-milestones';

type Params = { workspaceSlug: string; bookId: string; milestoneId: string };

export const DELETE = withApiErrorHandling(
    requirePermission<Params>('books.delete', async (_req, { params }, ctx) => {
        await deleteGameMilestone(ctx, params.bookId, params.milestoneId);
        return NextResponse.json({ deleted: true });
    }),
);
