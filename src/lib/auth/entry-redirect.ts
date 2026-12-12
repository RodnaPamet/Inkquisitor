/**
 * THE ENTRY REDIRECTS (issue #121) — which page requests the proxy hands to the entry route instead of rendering.
 *
 * Four pages only ever send a signed-in person somewhere else: `/` (to their first workspace), `/login` (on to where
 * they were going), `/signup` (to their first workspace) and a workspace's root `/w/<slug>` (to its books, or the
 * welcome page). A `redirect()` thrown while a page renders is answered with a 3xx whose BODY is the layout Next had
 * already rendered — the whole root layout's data, in a response nobody reads (ZAP 10044, "Big Redirect"). So the
 * proxy REWRITES those requests to `GET /api/entry`, naming the page in a request header (`ENTRY_HEADER`), (`src/app/api/entry/route.ts`), a route handler that renders
 * nothing: it asks the database, as the pages do, and answers a bare 307.
 *
 *   /w/<slug>                 always (the gate has already run): the route answers the books, the welcome page,
 *                             /login or /no-workspace — the page's own rule (`admitWorkspacePage`).
 *   /, /login, /signup        only when the request carries a session token the proxy can read. Signed in in the
 *                             database too → the bare redirect. Not (a revoked or expired session the cookie still
 *                             names) → a 307 back to the same address with the one-shot ENTRY_MARKER_COOKIE, which
 *                             the proxy reads as "already asked": it lets that one request render the page and
 *                             clears the marker. The page keeps its own `redirect()` as the backstop.
 *
 * NOTHING HERE DECIDES ACCESS. The proxy reads only the JWT, which a revoked session still passes; the route asks
 * the database through the same functions the pages use, and every destination checks again. A marker set by hand
 * only makes the page render, which is what it did before this module existed.
 *
 * Only DOCUMENT requests are rewritten (`isDocumentRequest`): a client navigation's or prefetch's RSC request goes
 * to the page as before, whose redirect the router reads from the flight data. The proxy cannot ask for the `rsc`
 * header or the `_rsc` parameter: Next strips both from the request before the proxy runs (its adapter's
 * FLIGHT_HEADERS and `stripInternalSearchParams`). A rewritten RSC fetch followed the bare 307 as a fetch, and
 * the router lost its navigation (measured: the story-map E2E, 2026-12-12). So a request is a document request
 * unless the browser says it is not (`Sec-Fetch-Dest` other than `document`, which every current browser sends) or
 * it carries one of the router's headers Next leaves in place (`Next-Url`). A client that sends neither (curl, a
 * scanner) gets the bare 307, as a browser's address bar does. Exact spellings only; anything else falls through to
 * the page and its backstop.
 *
 * Edge-safe and pure: no Next import, no Node import.
 */

/** The one-shot "the entry route already asked" cookie: the next request for the page renders it. */
export const ENTRY_MARKER_COOKIE = 'inkq_entry_checked';

/** How long the marker lives: long enough for the browser to follow the 307 at once, no longer. */
export const ENTRY_MARKER_MAX_AGE_SECONDS = 30;

/**
 * The request header the proxy names the page in when it rewrites (`home`, `login`, `signup`, `workspace:<slug>`).
 * A header, not a query parameter: a route handler reached by a rewrite sees the ORIGINAL url, so the page's own
 * query (a `callbackUrl`) arrives untouched beside it. The proxy deletes any value a client sent before setting it.
 */
export const ENTRY_HEADER = 'x-inkquisitor-entry';

export type EntryKind = 'home' | 'login' | 'signup' | 'workspace';

export interface EntryTarget {
    readonly kind: EntryKind;
    /** The workspace of `/w/<slug>`; null for the other three. */
    readonly slug: string | null;
}

/** A slug as the product writes one (`slugify`: lower-case letters, digits and hyphens). */
const WORKSPACE_ROOT = /^\/w\/([a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?)$/;

const PAGE_KINDS: Readonly<Record<string, EntryKind>> = { '/': 'home', '/login': 'login', '/signup': 'signup' };

/** The router's request headers, as the proxy may still see them (Next strips `rsc` and the state tree first). */
const ROUTER_HEADERS = ['rsc', 'next-router-state-tree', 'next-router-prefetch', 'next-router-segment-prefetch', 'next-url'] as const;

/** Whether a request is for a document (an address bar, a link followed without the router, curl), not a fetch. */
export function isDocumentRequest(headers: { get(name: string): string | null }): boolean {
    if (ROUTER_HEADERS.some((name) => headers.get(name) !== null)) return false;
    const dest = headers.get('sec-fetch-dest');
    return dest === null || dest === 'document';
}

/**
 * The entry page a request names, or null. `document` is `isDocumentRequest` of the request: a client navigation's
 * or prefetch's fetch is never rewritten.
 */
export function entryTargetOf(method: string, pathname: string, document: boolean): EntryTarget | null {
    if (!document || (method !== 'GET' && method !== 'HEAD')) return null;
    const page = Object.prototype.hasOwnProperty.call(PAGE_KINDS, pathname) ? PAGE_KINDS[pathname] : undefined;
    if (page) return { kind: page, slug: null };
    const m = WORKSPACE_ROOT.exec(pathname);
    return m ? { kind: 'workspace', slug: m[1] } : null;
}

/** Whether the proxy rewrites this target: a workspace root always, the other three only with a session token. */
export function shouldRewriteEntry(target: EntryTarget, hasSessionToken: boolean, markerPresent: boolean): boolean {
    if (target.kind === 'workspace') return true;
    return hasSessionToken && !markerPresent;
}

/** The header value naming a target. */
export function entryHeaderValue(target: EntryTarget): string {
    return target.kind === 'workspace' ? `workspace:${target.slug}` : target.kind;
}

/** The target a header value names, or null for anything the proxy would not have written. */
export function entryTargetFromHeader(value: string | null): EntryTarget | null {
    if (value === 'home' || value === 'login' || value === 'signup') return { kind: value, slug: null };
    if (value?.startsWith('workspace:')) {
        const slug = value.slice('workspace:'.length);
        return WORKSPACE_ROOT.test(`/w/${slug}`) ? { kind: 'workspace', slug } : null;
    }
    return null;
}

/** The page's own address with the query the browser sent, where the entry route sends a visitor it found signed out. */
export function entryPagePath(target: EntryTarget, search: URLSearchParams): string {
    const path = target.kind === 'workspace' ? `/w/${target.slug}` : target.kind === 'home' ? '/' : `/${target.kind}`;
    const query = search.toString();
    return query ? `${path}?${query}` : path;
}
