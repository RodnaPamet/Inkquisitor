/**
 * The ONE builder of a member's `WorkspaceRequestContext` from a membership row (Phase 7.3, D46): the permission set
 * from the role AND the collaborator kind (`permissionsFor`), and the book scope from the collaborator's grants. The
 * request contexts (`getWorkspaceCtx`, `getWorkspacePageCtx`) and every job that acts as a member (research runs,
 * source ingestion, exports, stress tests, bible fact extraction) build through it, so a collaborator's job is held to
 * the same books as its requests. A job also asks `memberMayStillAct` (entitlements) of the context it builds, so a
 * collaborator whose workspace's plan dropped collaborators since the job was queued no longer acts (the 7.3 review).
 */
import type { WorkspaceRequestContext, WorkspaceRole } from './types';
import { permissionsFor } from '@/lib/permissions';
import { isCollaboratorKind } from '@/lib/collaboration/vocabulary';

export interface MembershipFacts {
    role: WorkspaceRole;
    collaboratorKind?: string | null;
    bookGrants?: ReadonlyArray<{ bookId: string }>;
}

export function memberContext(base: { requestId: string; userId: string; workspaceId: string; workspaceSlug: string }, membership: MembershipFacts): WorkspaceRequestContext {
    const kind = isCollaboratorKind(membership.collaboratorKind) ? membership.collaboratorKind : null;
    if (membership.collaboratorKind && !kind) throw new Error('Unknown collaborator kind on a membership.');
    return {
        ...base,
        role: membership.role,
        permissions: permissionsFor(membership.role, kind),
        collaboratorKind: kind,
        bookScope: kind ? (membership.bookGrants ?? []).map((g) => g.bookId) : null,
    };
}
