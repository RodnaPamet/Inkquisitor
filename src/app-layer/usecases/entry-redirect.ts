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
 */
import { admitWorkspacePage, firstWorkspaceSlug, getSessionUser, workspacePageRefusalPath } from '@/app-layer/context';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { shouldWelcome } from '@/app-layer/usecases/onboarding';
import { APP_ROUTES } from '@/lib/app-routes';
import { postSignInPath } from '@/lib/auth/redirect-path';
import type { EntryTarget } from '@/lib/auth/entry-redirect';

/** A signed-in person's first workspace, or /no-workspace. */
export async function homePathFor(userId: string): Promise<string> {
    const slug = await firstWorkspaceSlug(userId);
    return slug ? `/w/${encodeURIComponent(slug)}` : '/no-workspace';
}

/** A workspace's root: its books, or the welcome page. */
export async function workspaceHomePath(ctx: WorkspaceRequestContext): Promise<string> {
    return (await shouldWelcome(ctx)) ? APP_ROUTES.welcome(ctx.workspaceSlug) : APP_ROUTES.books(ctx.workspaceSlug);
}

/** Where `login` sends a signed-in person: the callback, or their first workspace for none (never a second hop via `/`). */
export async function loginPathFor(userId: string, callbackUrl: string | null): Promise<string> {
    const next = postSignInPath(callbackUrl);
    return next === '/' ? homePathFor(userId) : next;
}

/** Where the entry page sends this request, or null when it should render (a visitor who is not signed in). */
export async function entryRedirectPath(target: EntryTarget, search: URLSearchParams): Promise<string | null> {
    if (target.kind === 'workspace') {
        const slug = target.slug ?? '';
        const admission = await admitWorkspacePage(slug);
        if (admission.kind !== 'admitted') return workspacePageRefusalPath(admission, slug);
        return workspaceHomePath(admission.ctx);
    }
    const user = await getSessionUser();
    if (!user) return null;
    if (target.kind === 'login') return loginPathFor(user.userId, search.get('callbackUrl'));
    return homePathFor(user.userId);
}
