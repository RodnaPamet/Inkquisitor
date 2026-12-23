/**
 * Where an entry page sends a signed-in person (issue #121) — ONE rule, asked by the entry route (`GET /api/entry`,
 * a bare 307 the proxy rewrites the page requests to) and by each page's own `redirect()`, the backstop for a request
 * the proxy did not rewrite (a client navigation, an odd spelling).
 *
 *   home, signup   the first workspace (oldest membership), or /no-workspace with none
 *   login          the sanitised `callbackUrl`, or the first workspace when it names none
 *   workspace      the books, or the welcome page for someone who may write in a workspace with no book who has not
 *                  skipped it (D44); /login or /no-workspace for a visitor the workspace does not admit
 *
 * `entryRedirectPath` answers null for a page whose visitor is not signed in (the database's answer, not the
 * cookie's): the page renders.
 *
 * THE ADDRESS IS ONE THE SESSION'S OWN GATE ADMITS (collab-1, audit A-118). Each function takes the claims the request's
 * cookie carries (`currentGateClaims`: the route reads them from its request, a page from `next/headers`), because the
 * proxy's workspace gate reads only those. A workspace provisioned before A-118 was renamed to a neutral slug and keeps
 * its old one as its alias; a cookie minted before the rename claims only the old slug, and its gate refuses the new
 * one, so a redirect to the new slug sent every such session to /no-workspace. So a workspace is addressed at
 * `gateAdmittedSlug`'s answer: its own slug when the claims admit it, else the alias they do admit. The workspace
 * layout, reached at the alias, reads the claims again and moves the page to the new slug once a read there passes the
 * gate, and otherwise stays at the alias (`WorkspaceAddressMoved`).
 * Claims that could not be read (null) address the workspace's own slug, as before.
 */
import { admitWorkspacePage, firstWorkspaceSlug, getSessionUser, workspaceAliasOf, workspacePageRefusalPath } from '@/app-layer/context';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { shouldWelcome } from '@/app-layer/usecases/onboarding';
import { APP_ROUTES } from '@/lib/app-routes';
import { postSignInPath } from '@/lib/auth/redirect-path';
import type { EntryTarget } from '@/lib/auth/entry-redirect';
import { checkWorkspaceAccess, gateAdmittedSlug, type GateClaims } from '@/lib/auth/workspace-gate';

/**
 * The slug to address the workspace whose own slug is `slug` at, for a session with these claims: its own when they
 * admit it (no read), else its alias when they admit that (one read, only then).
 */
async function addressedSlug(slug: string, claims: GateClaims | null): Promise<string> {
    if (!claims || checkWorkspaceAccess([slug], claims.memberships, claims.truncated) === 'allow') return slug;
    return gateAdmittedSlug(slug, await workspaceAliasOf(slug), claims);
}

/** A signed-in person's first workspace, or /no-workspace. */
export async function homePathFor(userId: string, claims: GateClaims | null): Promise<string> {
    const slug = await firstWorkspaceSlug(userId);
    return slug ? `/w/${encodeURIComponent(await addressedSlug(slug, claims))}` : '/no-workspace';
}

/**
 * A workspace's root: its books, or the welcome page. `requestedSlug` is the slug `ctx` was resolved from (the
 * workspace's own, or its alias: `findForGate` resolves nothing else), so a request that came in at the alias is
 * answered there while the session's claims admit only the alias.
 */
export async function workspaceHomePath(ctx: WorkspaceRequestContext, at: { requestedSlug: string; claims: GateClaims | null }): Promise<string> {
    const alias = at.requestedSlug !== ctx.workspaceSlug ? at.requestedSlug : null;
    const slug = gateAdmittedSlug(ctx.workspaceSlug, alias, at.claims);
    return (await shouldWelcome(ctx)) ? APP_ROUTES.welcome(slug) : APP_ROUTES.books(slug);
}

/** Where `login` sends a signed-in person: the callback, or their first workspace for none (never a second hop via `/`). */
export async function loginPathFor(userId: string, callbackUrl: string | null, claims: GateClaims | null): Promise<string> {
    const next = postSignInPath(callbackUrl);
    return next === '/' ? homePathFor(userId, claims) : next;
}

/**
 * Where the entry page sends this request, or null when it should render (a visitor who is not signed in). `claims`
 * are the request's own (`currentGateClaims(req)`).
 */
export async function entryRedirectPath(target: EntryTarget, search: URLSearchParams, claims: GateClaims | null): Promise<string | null> {
    if (target.kind === 'workspace') {
        const slug = target.slug ?? '';
        const admission = await admitWorkspacePage(slug);
        if (admission.kind !== 'admitted') return workspacePageRefusalPath(admission, slug);
        return workspaceHomePath(admission.ctx, { requestedSlug: slug, claims });
    }
    const user = await getSessionUser();
    if (!user) return null;
    if (target.kind === 'login') return loginPathFor(user.userId, search.get('callbackUrl'), claims);
    return homePathFor(user.userId, claims);
}
