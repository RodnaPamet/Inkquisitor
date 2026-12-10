/**
 * GET  /api/w/:workspaceSlug/invites — the workspace's invitations and collaborators (`members.manage`, the OWNER).
 * POST /api/w/:workspaceSlug/invites { email, kind, bookIds, days? } — invite a collaborator by email (Phase 7.3,
 *      D45; the Pro plan's `COLLABORATORS`). The answer carries the link ONCE: the token is never stored.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { CreateInviteInput } from '@/app-layer/schemas/collaboration';
import { createInvite, listCollaborators, listInvites } from '@/app-layer/usecases/invites';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('members.manage', async (_req, _route, ctx) => NextResponse.json({ ...(await listInvites(ctx)), collaborators: await listCollaborators(ctx) })),
);

export const POST = withApiErrorHandling(
    requirePermission<Params>('members.manage', async (req, _route, ctx) => NextResponse.json(await createInvite(ctx, CreateInviteInput.parse(await readJsonBody(req))), { status: 201 })),
);
