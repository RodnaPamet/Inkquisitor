/** PUT /api/w/:workspaceSlug/collaborators/:membershipId/books { bookIds } — the books a collaborator reaches (`members.manage`; Phase 7.3, D45). */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { CollaboratorBooksInput } from '@/app-layer/schemas/collaboration';
import { setCollaboratorBooks } from '@/app-layer/usecases/invites';

type Params = { workspaceSlug: string; membershipId: string };

export const PUT = withApiErrorHandling(
    requirePermission<Params>('members.manage', async (req, { params }, ctx) => NextResponse.json(await setCollaboratorBooks(ctx, params.membershipId, CollaboratorBooksInput.parse(await readJsonBody(req)).bookIds))),
);
