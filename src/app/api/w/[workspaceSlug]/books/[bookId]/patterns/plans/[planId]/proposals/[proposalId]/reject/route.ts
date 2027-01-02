/**
 * POST …/patterns/plans/:planId/proposals/:proposalId/reject — turn one proposal down (Phase 8.4; `bible.edit`): it is
 *      not made again while its step, role or tie is as it is. 409 PROPOSAL_DECIDED when it was decided already.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { rejectPatternProposal } from '@/app-layer/usecases/pattern-proposals';

type Params = { workspaceSlug: string; bookId: string; planId: string; proposalId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('bible.edit', async (_req, { params }, ctx) => NextResponse.json(await rejectPatternProposal(ctx, params.bookId, params.planId, params.proposalId))));
