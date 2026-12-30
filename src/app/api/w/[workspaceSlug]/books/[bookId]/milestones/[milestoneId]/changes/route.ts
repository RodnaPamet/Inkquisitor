/**
 * GET …/books/:bookId/milestones/:milestoneId/changes — what changed in the game since the milestone (Phase 12.9;
 * `bible.view`): entries and links added, removed and changed, by name, the version left out of the comparison.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getMilestoneChanges } from '@/app-layer/usecases/game-milestones';

type Params = { workspaceSlug: string; bookId: string; milestoneId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await getMilestoneChanges(ctx, params.bookId, params.milestoneId))));
