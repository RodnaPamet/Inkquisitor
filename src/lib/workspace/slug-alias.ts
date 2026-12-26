/**
 * A workspace's slug and the alias it may carry (collab-1, audit A-118). Client-safe: no imports.
 *
 * A slug is in every path, so it reaches the request log's `route`, the span's `http.route`, Sentry's route tag and the
 * return addresses handed to Stripe. Every slug is NEUTRAL (`NEUTRAL_WORKSPACE_SLUG`): provisioning makes
 * `workspace-<6 hex>` (`PROVISIONED_SLUG_BASE`, src/app-layer/usecases/sign-up.ts), and the database rewrites any
 * other slug a writer gives it (trigger `workspace_slug_neutral`). A workspace provisioned before A-118 had a slug built
 * from its owner's name (`ada-quill-s-workspace`); migration 20261226050000 gave each such workspace a neutral slug and
 * kept the old one as its ALIAS (`WorkspaceSlugAlias`), so an old link, bookmark or Stripe return address still
 * reaches it:
 *
 *   the edge       a session's claim carries the alias (`MembershipClaim.previousSlug`) and the gate admits it;
 *   the server     `MembershipRepository.findForGate` resolves an alias to its workspace, so a route's context, and
 *                  every address built from it, carries the NEW slug;
 *   the entry      `/`, `/login`, `/signup` and a workspace's root address the workspace at a slug the session's own
 *                  claims admit (`gateAdmittedSlug`): the alias for a cookie minted before the rename, which claims
 *                  only the old slug and whose gate refuses the new one;
 *   the browser    the workspace layout, reached at an alias, reads the session's claims again and, once a read at the
 *                  new slug passes the gate, moves the page to the same place there (`movedWorkspaceAddress`,
 *                  `WorkspaceAddressMoved`); until then the page stays at the alias, which the cookie's gate admits.
 *
 * The read tier keys a workspace's budget on the id its claim carries, never on a slug (src/proxy.ts), so a workspace has
 * one read budget whichever of its slugs it is read at and whichever cookie, minted before the rename or after it,
 * names it.
 *
 * An alias is never neutral (CHECK `WorkspaceSlugAlias_not_neutral`), so it never names another workspace.
 */

/**
 * Every slug's shape: `workspace`, or `workspace-` and six lower-case hex digits. The migration's SQL spells the same
 * pattern (`tests/unit/workspace-slug-alias.test.ts` holds them equal).
 */
export const NEUTRAL_WORKSPACE_SLUG = /^workspace(-[0-9a-f]{6})?$/;

/** Whether `slug` can only be a workspace's own slug, never an alias: an alias is never neutral. */
export function isNeutralWorkspaceSlug(slug: string): boolean {
    return NEUTRAL_WORKSPACE_SLUG.test(slug);
}

function decodeSegment(segment: string): string | null {
    try {
        return decodeURIComponent(segment);
    } catch {
        return null;
    }
}

/**
 * The address a page reached at its workspace's alias moves to: the same path, query and fragment, with the
 * workspace segment (`/w/<from>/…`) replaced by `to`. Null when the path does not name `from` there (nothing to move).
 */
export function movedWorkspaceAddress(location: { pathname: string; search: string; hash: string }, from: string, to: string): string | null {
    const segments = location.pathname.split('/');
    // ['', 'w', '<slug>', …]
    if (segments.length < 3 || segments[0] !== '' || segments[1]?.toLowerCase() !== 'w') return null;
    if (decodeSegment(segments[2] ?? '') !== from || from === to) return null;
    segments[2] = encodeURIComponent(to);
    return `${segments.join('/')}${location.search}${location.hash}`;
}
