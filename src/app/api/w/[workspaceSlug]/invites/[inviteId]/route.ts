/** DELETE /api/w/:workspaceSlug/invites/:inviteId — revoke an open invitation (`members.manage`; Phase 7.3, D45). */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { revokeInvite } from '@/app-layer/usecases/invites';

type Params = { workspaceSlug: string; inviteId: string };

export const DELETE = withApiErrorHandling(requirePermission<Params>('members.manage', async (_req, { params }, ctx) => NextResponse.json(await revokeInvite(ctx, params.inviteId))));
