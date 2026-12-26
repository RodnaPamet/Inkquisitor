/**
 * Building the authorization context (`RequestContext`) for a request.
 *
 *   getUserCtx(req?)                 a signed-in person, no workspace (account routes:
 *                                    their own sessions). 401 without a session.
 *   getWorkspaceCtx(params, req?)    a signed-in person acting in the workspace the URL
 *                                    names. The membership is checked against the
 *                                    DATABASE — the JWT's claims are only the edge's
 *                                    fast path — and the context carries the role's
 *                                    permission set. A workspace that does not exist and
 *                                    one the person does not belong to are the SAME 404,
 *                                    so a non-member cannot probe which slugs exist.
 *   getWorkspacePageCtx(slug)        the page variant: no session → /login, not a member
 *                                    → /no-workspace, instead of throwing.
 *
 * The context is threaded EXPLICITLY into usecases as their first argument;
 * there is no AsyncLocalStorage for it. The session comes from
 * `getServerSession`, which runs the `jwt` callback, so a revoked session is
 * already `null` here (src/lib/auth/session-revoked.ts).
 *
 * Adapted from inflect-compliance's `src/app-layer/context.ts` (see
 * docs/carve-manifest.md): tenants → workspaces; API keys, SSO scope, Entra,
 * MFA and org contexts dropped.
 */
import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { NotFoundError, UnauthorizedError } from '@/lib/errors/types';
import { MAX_JWT_MEMBERSHIPS } from '@/lib/auth/workspace-gate';
import { assertBookInScope } from './policies/book-scope.policy';
import { memberContext } from './member-context';
import { assertFeature } from './usecases/entitlements';
import { getRequestContext, mergeRequestContext } from '@/lib/observability/context';
import { logger } from '@/lib/observability/logger';
import { MembershipRepository } from './repositories/membership.repository';
import type { RequestContext, WorkspaceRequestContext, WorkspaceRole } from './types';

const REQUEST_ID_SHAPE = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * The request's id: inside a route, the one `withApiErrorHandling` chose and stamps on the response (the request's own
 * when it has the safe shape, a new one when it carries none, as an upload route's does, which the proxy does not run
 * for: owner decision 10), so the context, the logs and the answer name one id; otherwise the request's own, else new.
 */
function requestIdOf(req?: NextRequest): string {
    const current = getRequestContext()?.requestId;
    if (current) return current;
    const offered = req?.headers.get('x-request-id');
    return offered && REQUEST_ID_SHAPE.test(offered) ? offered : randomUUID();
}

/** A signed-in person, no workspace. */
export type UserRequestContext = RequestContext & { userId: string };

export interface SessionUser {
    userId: string;
    email: string;
    name: string | null;
}

/** The signed-in person, or null. */
export async function getSessionUser(): Promise<SessionUser | null> {
    const session = await auth();
    const id = session?.user?.id;
    if (!id) return null;
    return { userId: id, email: session.user.email, name: session.user.name ?? null };
}

export async function getUserCtx(req?: NextRequest): Promise<UserRequestContext> {
    const user = await getSessionUser();
    if (!user) throw new UnauthorizedError('Sign in to continue.');
    mergeRequestContext({ userId: user.userId });
    return { requestId: requestIdOf(req), userId: user.userId };
}

export interface ResolvedWorkspace {
    workspaceId: string;
    workspaceSlug: string;
    workspaceName: string;
    role: WorkspaceRole;
    /** Phase 7.3 (D46): a collaborator's kind and granted books; null and [] for a full member. */
    collaboratorKind: string | null;
    bookGrants: Array<{ bookId: string }>;
}

/** The workspace `slug` names and `userId`'s role in it, from the database; null when either is missing. */
export async function resolveWorkspaceMembership(userId: string, slug: string): Promise<ResolvedWorkspace | null> {
    if (!slug) return null;
    const row = await runWithoutRls({ reason: 'workspace-discovery' }, (db) => MembershipRepository.findForGate(db, slug, userId));
    const membership = row?.memberships[0];
    if (!row || !membership) return null;
    return {
        workspaceId: row.id,
        workspaceSlug: row.slug,
        workspaceName: row.name,
        role: membership.role,
        collaboratorKind: membership.collaboratorKind,
        bookGrants: membership.bookGrants,
    };
}

/**
 * Phase 7.3 (D46): a COLLABORATOR's access is the Pro plan's `COLLABORATORS` feature. On a plan without it (a downgrade)
 * a collaborator is refused 403 PLAN_FEATURE_REQUIRED — the membership stays, and is honoured again the moment the plan
 * includes it. A full member is never asked. The plan is read outside row-level security under its own closed reason,
 * `collaborator-plan` (the billing account only). (Owner question: whether collaborators keep READ access past a
 * downgrade.)
 */
async function assertCollaboratorPlan(resolved: Pick<ResolvedWorkspace, 'workspaceId' | 'collaboratorKind'>): Promise<void> {
    if (!resolved.collaboratorKind) return;
    await runWithoutRls({ reason: 'collaborator-plan' }, (db) => assertFeature(db, { workspaceId: resolved.workspaceId }, 'COLLABORATORS'));
}

type SlugParams = { workspaceSlug: string; bookId?: string };

export async function getWorkspaceCtx(
    params: SlugParams | Promise<SlugParams>,
    req?: NextRequest,
): Promise<WorkspaceRequestContext> {
    const resolvedParams = await params;
    const { workspaceSlug } = resolvedParams;
    const requestId = requestIdOf(req);
    const user = await getSessionUser();
    if (!user) throw new UnauthorizedError('Sign in to continue.');
    const resolved = await resolveWorkspaceMembership(user.userId, workspaceSlug);
    if (!resolved) {
        logger.warn('workspace-ctx.access_denied', { component: 'workspace-ctx', requestId });
        throw new NotFoundError('Workspace not found or access not permitted.');
    }
    mergeRequestContext({ userId: user.userId, workspaceId: resolved.workspaceId });
    await assertCollaboratorPlan(resolved);
    const ctx = memberContext({ requestId, userId: user.userId, workspaceId: resolved.workspaceId, workspaceSlug: resolved.workspaceSlug }, resolved);
    // Phase 7.3 (D46): a route whose URL names a book is closed, before its handler runs, to a collaborator who was not
    // granted that book — the same 404 a missing book gets.
    const bookId = resolvedParams.bookId;
    if (typeof bookId === 'string') assertBookInScope(ctx, bookId);
    return ctx;
}

/** What a workspace page's request is: a signed-out visitor, someone the workspace does not admit, or a member. */
export type WorkspacePageAdmission =
    | { kind: 'signed-out' }
    | { kind: 'not-admitted' }
    | { kind: 'admitted'; ctx: WorkspaceRequestContext; workspaceName: string; userName: string | null };

/**
 * `getWorkspacePageCtx`'s rule without its redirects, for a caller that answers with a redirect of its own (the entry
 * route, issue #121): the session, the database membership, and a collaborator only while the plan includes
 * collaborators. The SAME rule — `getWorkspacePageCtx` is this plus `redirect()`.
 */
export async function admitWorkspacePage(workspaceSlug: string): Promise<WorkspacePageAdmission> {
    const user = await getSessionUser();
    if (!user) return { kind: 'signed-out' };
    const resolved = await resolveWorkspaceMembership(user.userId, workspaceSlug);
    if (!resolved) return { kind: 'not-admitted' };
    mergeRequestContext({ userId: user.userId, workspaceId: resolved.workspaceId });
    // Phase 7.3: a collaborator on a plan that no longer includes collaborators is sent where a non-member is.
    try {
        await assertCollaboratorPlan(resolved);
    } catch {
        return { kind: 'not-admitted' };
    }
    return {
        kind: 'admitted',
        ctx: memberContext({ requestId: randomUUID(), userId: user.userId, workspaceId: resolved.workspaceId, workspaceSlug: resolved.workspaceSlug }, resolved),
        workspaceName: resolved.workspaceName,
        userName: user.name,
    };
}

/** Where a workspace page sends a visitor it does not admit. */
export function workspacePageRefusalPath(admission: Exclude<WorkspacePageAdmission, { kind: 'admitted' }>, workspaceSlug: string): string {
    return admission.kind === 'signed-out' ? `/login?callbackUrl=${encodeURIComponent(`/w/${workspaceSlug}`)}` : '/no-workspace';
}

/** The page variant: the context, plus the names the shell shows. Redirects instead of throwing. */
export async function getWorkspacePageCtx(
    workspaceSlug: string,
): Promise<{ ctx: WorkspaceRequestContext; workspaceName: string; userName: string | null }> {
    const admission = await admitWorkspacePage(workspaceSlug);
    if (admission.kind !== 'admitted') redirect(workspacePageRefusalPath(admission, workspaceSlug));
    return { ctx: admission.ctx, workspaceName: admission.workspaceName, userName: admission.userName };
}

/**
 * Whether the user holds a membership the workspace layout would ADMIT (`getWorkspacePageCtx`'s rule: a live workspace,
 * and a collaborator only while the plan includes collaborators, `assertCollaboratorPlan`), among their oldest
 * `MAX_JWT_MEMBERSHIPS`. A full member answers at once; each collaborator membership costs one plan read. The
 * no-workspace page asks it before refreshing the session's claims (issue #12), so a collaborator past a downgrade does
 * not send an explicit update on every visit.
 */
export async function holdsAdmittedWorkspace(userId: string): Promise<boolean> {
    const rows = await runWithoutRls({ reason: 'workspace-discovery' }, (db) => MembershipRepository.listForUser(db, userId, MAX_JWT_MEMBERSHIPS));
    if (rows.some((r) => !r.collaboratorKind)) return true;
    for (const r of rows) {
        if (await layoutAdmits(r)) return true;
    }
    return false;
}

/** Whether the workspace layout admits this membership: a full member always, a collaborator only on a plan with collaborators. */
async function layoutAdmits(r: { workspace: { id: string }; collaboratorKind: ResolvedWorkspace['collaboratorKind'] }): Promise<boolean> {
    try {
        await assertCollaboratorPlan({ workspaceId: r.workspace.id, collaboratorKind: r.collaboratorKind });
        return true;
    } catch {
        // Refused as the layout refuses it: not a workspace this person reaches.
        return false;
    }
}

/**
 * collab-1: the alias (its slug from before A-118) of the live workspace whose own slug is `slug`, or null when it has
 * none. Read before any workspace context exists, as the gate's lookup is.
 */
export async function workspaceAliasOf(slug: string): Promise<string | null> {
    if (!slug) return null;
    return runWithoutRls({ reason: 'workspace-discovery' }, (db) => MembershipRepository.aliasOfSlug(db, slug));
}

/**
 * The slug of the user's first workspace the layout ADMITS (oldest membership first, among their oldest
 * `MAX_JWT_MEMBERSHIPS`), or null when it admits none. Home and the post-sign-in redirect go here, so it asks the
 * layout's rule (`assertCollaboratorPlan`): the oldest membership alone could be a collaborator seat past a downgrade,
 * which the layout refuses to /no-workspace, whose Home link came back here — a loop that never reached a workspace the
 * person does hold (audit A-5).
 */
export async function firstWorkspaceSlug(userId: string): Promise<string | null> {
    const rows = await runWithoutRls({ reason: 'workspace-discovery' }, (db) => MembershipRepository.listForUser(db, userId, MAX_JWT_MEMBERSHIPS));
    for (const r of rows) {
        if (await layoutAdmits(r)) return r.workspace.slug;
    }
    return null;
}
