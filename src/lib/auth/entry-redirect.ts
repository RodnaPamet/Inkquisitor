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
 *                             names) → a 307 back to the same address with the marker parameter added
 *                             (`?entry=page`, `ENTRY_MARKER_PARAM`), which the proxy reads as "already asked" and
 *                             lets render. The page keeps its own `redirect()` as the backstop.
 *
 * THE MARKER IS IN THE URL, NOT A COOKIE, so the round trip ends even for a client that stores no cookie (curl with a
 * fixed `-b`, a scanner replaying one Cookie header after a session was revoked mid-scan): a cookie marker such a
 * client never sent back made the route answer 307 again on every request, for ever. With the parameter the second
 * request is the page, whatever the client keeps. The route also falls back to it when its own read fails (a
 * database outage): the page renders, or fails, as it did before this module existed, never a JSON 500 for a
 * document. A marked request is never rewritten, a workspace root's included.
 *
 * NOTHING HERE DECIDES ACCESS. The proxy reads only the JWT, which a revoked session still passes; the route asks
 * the database through the same functions the pages use, and every destination checks again. A marker typed by hand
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

/** The "the entry route already asked" query parameter and its one value: a request carrying it renders the page. */
export const ENTRY_MARKER_PARAM = 'entry';
export const ENTRY_MARKER_VALUE = 'page';

/** Whether a query carries the marker, exactly as the entry route writes it. */
export function hasEntryMarker(search: URLSearchParams): boolean {
    return search.get(ENTRY_MARKER_PARAM) === ENTRY_MARKER_VALUE;
}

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

/**
 * Whether the proxy rewrites this target: never a marked request; else a workspace root always, the other three only
 * with a session token.
 */
export function shouldRewriteEntry(target: EntryTarget, hasSessionToken: boolean, markerPresent: boolean): boolean {
    if (markerPresent) return false;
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

/** The page's own address with the query the browser sent. */
export function entryPagePath(target: EntryTarget, search: URLSearchParams): string {
    const path = target.kind === 'workspace' ? `/w/${target.slug}` : target.kind === 'home' ? '/' : `/${target.kind}`;
    const query = search.toString();
    return query ? `${path}?${query}` : path;
}

/** The page's own address with the browser's query and the marker: where the entry route sends a request to render. */
export function entryPageWithMarker(target: EntryTarget, search: URLSearchParams): string {
    const marked = new URLSearchParams(search);
    marked.set(ENTRY_MARKER_PARAM, ENTRY_MARKER_VALUE);
    return entryPagePath(target, marked);
}
