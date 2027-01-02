/**
 * POST …/patterns/plans/:planId/proposals/:proposalId/accept — accept one proposal (Phase 8.4; `bible.edit`). Body:
 *      `{ name? | title?, act?, beatFunction?, placement?, elementKind?, relationType?, threadKind? }`: what the author
 *      typed, and the choices code made as the author left or changed them. 409 STEP_TAKEN, ROLE_BOUND, SLOT_CHANGED
 *      (with the place as it stands now), PROPOSAL_STALE or PROPOSAL_DECIDED when the plan moved.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { acceptPatternProposal } from '@/app-layer/usecases/pattern-proposals';

type Params = { workspaceSlug: string; bookId: string; planId: string; proposalId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json(await acceptPatternProposal(ctx, params.bookId, params.planId, params.proposalId, await readJsonBody(req)))),
);
