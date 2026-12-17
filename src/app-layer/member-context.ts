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
import { isCollaboratorKind, type CollaboratorKind } from '@/lib/collaboration/vocabulary';
import { booksScope, fullMemberBookScope, type BookScope } from '@/lib/db/book-scope';
import type { WorkspaceScope } from '@/lib/db/rls-middleware';

export interface MembershipFacts {
    role: WorkspaceRole;
    collaboratorKind?: string | null;
    bookGrants?: ReadonlyArray<{ bookId: string }>;
}

function collaboratorKindOf(membership: Pick<MembershipFacts, 'collaboratorKind'>): CollaboratorKind | null {
    const kind = isCollaboratorKind(membership.collaboratorKind) ? membership.collaboratorKind : null;
    if (membership.collaboratorKind && !kind) throw new Error('Unknown collaborator kind on a membership.');
    return kind;
}

/**
 * The book scope of a membership row as read (issue #111): every book only for a row that names no collaborator kind;
 * a collaborator's grants otherwise, and a collaborator whose grants were not read reaches none (never every book).
 */
export function membershipBookScope(membership: Pick<MembershipFacts, 'collaboratorKind' | 'bookGrants'>): BookScope {
    return collaboratorKindOf(membership) ? booksScope((membership.bookGrants ?? []).map((g) => g.bookId)) : fullMemberBookScope(membership);
}

/**
 * A transaction scope acting for a member, for a job that reads on one member's behalf without a full context (the
 * lifecycle email's reminder): the member's own book scope, and the member as the acting person, whom the database
 * holds that scope to.
 */
export function memberScope(base: { requestId: string; userId: string; workspaceId: string }, membership: Pick<MembershipFacts, 'collaboratorKind' | 'bookGrants'>): WorkspaceScope {
    return { ...base, bookScope: membershipBookScope(membership) };
}

export function memberContext(base: { requestId: string; userId: string; workspaceId: string; workspaceSlug: string }, membership: MembershipFacts): WorkspaceRequestContext {
    const kind = collaboratorKindOf(membership);
    return {
        ...base,
        role: membership.role,
        permissions: permissionsFor(membership.role, kind),
        collaboratorKind: kind,
        bookScope: membershipBookScope(membership),
    };
}
