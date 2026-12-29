/**
 * The proxy (Next 16's name for middleware; it runs on the Node.js runtime) —
 * the auth and read rate-limit tiers, the workspace access gate, the request
 * id and the security headers. In that order.
 *
 *   1. THE RATE-LIMIT TIERS, for requests any spelling puts under `/api`
 *      (`isApiPath`). Classified once (`classifyEdgeRequest`) and charged by
 *      one unconditional call (`enforceEdgeRateLimit`):
 *        under /api/auth             → auth tier (authRateLimit.ts)
 *        a canonically spelled probe → exempt
 *        POST/PUT/PATCH/DELETE       → mutation tier, in the route handler
 *        anything else               → read tier (apiReadRateLimit.ts), keyed on
 *                                      the signed-in user when there is one
 *      See src/lib/rate-limit/edge-tier.ts for why every spelling is judged.
 *      Charged BEFORE the gate, so a request the gate refuses has still spent
 *      its budget: probing slugs, or spelling a sign-in so that one of its
 *      spellings names a workspace, is counted like any other request. The
 *      read tier keys a workspace only when the session's claim itself names
 *      it (audit A-78; never a capped claim's deferral, which admits any
 *      well-formed slug): any other request is charged to its address's
 *      no-workspace bucket, so a slug the caller chooses can neither grow the
 *      tier's store nor buy a fresh budget. The key is the claim's WORKSPACE ID,
 *      never a slug, so a renamed workspace (collab-1) has one budget whichever
 *      of its slugs the path names and whichever cookie names it: a cookie from
 *      before the rename claims the old slug as its own, a fresh one claims it
 *      as the alias, and both carry the one id.
 *      Workspace PAGES are not charged: the read tier budgets API reads. The
 *      client address every tier keys on is the X-Forwarded-For entry
 *      `TRUSTED_PROXY_HOPS` from the right (src/lib/http/client-ip.ts).
 *
 *   2. THE WORKSPACE GATE (Phase 0.3). A request any spelling of whose path
 *      names `/w/<slug>/…` or `/api/w/<slug>/…` (`workspaceGateTarget`) needs a
 *      session whose JWT claims a membership in every slug named
 *      (`checkWorkspaceAccess`, src/lib/auth/workspace-gate.ts):
 *        no session        page → /login?callbackUrl=…   API → 401
 *        no membership     page → /no-workspace          API → 403
 *        not this slug     page → /no-workspace          API → 403
 *      The proxy reads the JWT claim only — no database. It is a pre-filter:
 *      the route's own `getWorkspaceCtx` re-checks the membership in the
 *      database, and the `jwt` callback (which the proxy does not run) refuses
 *      a revoked session there. A capped claim list defers a miss to that
 *      server check.
 *
 *   3. THE ENTRY REDIRECTS (issue #121). A document request for `/`, `/login` or `/signup` that carries a
 *      session token, and every `/w/<slug>` (after the gate), is REWRITTEN to `GET /api/entry`, which answers a
 *      bare 307 from the database's answer instead of a page whose render throws `redirect()` after its layout
 *      has streamed (`src/lib/auth/entry-redirect.ts`). A marker query parameter (`?entry=page`) lets a page
 *      render once the route found no session behind the token, or could not ask: a marked request is never
 *      rewritten, so the round trip ends whatever the client stores. It decides nothing about access: the route
 *      asks the database. The rewrite stays inside the server only when `next start` is bound by NAME or to all
 *      interfaces (no `-H`, `0.0.0.0` as the image's HOSTNAME, `localhost`): Next writes any loopback host in
 *      this proxy's URLs as `localhost`, so under a loopback LITERAL (`-H 127.0.0.1`, `::1`) the rewrite names
 *      another origin than the server's and Next proxies it back over HTTP as a new request, which this proxy
 *      strips of the entry header and the route answers 404 (the nightly DAST, 2026-12-16;
 *      tests/e2e/dast-launch.spec.ts).
 *
 *   4. Every response carries `x-request-id`: the caller's own when it has the
 *      safe shape, a new UUID otherwise, forwarded to the handler and named in
 *      every rate-limit log line (issue #7).
 *
 *   5. Every response carries the content-security policy, with a fresh nonce,
 *      and the security headers (src/lib/security/csp.ts) — the proxy's own
 *      refusals and redirects as well as the routes' answers (Phase 0.H). The
 *      policy and the nonce are also set on the forwarded REQUEST: Next reads
 *      the policy there to stamp its own scripts, and the root layout reads
 *      the nonce for the two inline scripts it renders.
 *
 * The matcher is every path except the static assets and the upload routes
 * (owner decision 10), which next.config.mjs gives the same headers: the two
 * are a PARTITION of every path (each path is stamped by exactly one of them),
 * held by tests/unit/platform/proxy-matcher.test.ts. An upload route is outside
 * so that Next never copies its body before the route runs (`config` below).
 *
 * THE GRAPH STAYS RUNTIME-NEUTRAL. Next 16 runs the proxy on Node, but nothing
 * it imports needs Node: Web Crypto, `fetch`-only Upstash, the console logger.
 * `tests/guards/proxy-imports-no-node-only-module.test.ts` walks its import
 * graph, and `scripts/check-build.mjs` reads the bundle the build produces.
 *
 * Shape follows inflect-compliance's `src/middleware.ts` (see
 * docs/carve-manifest.md), cut to these tiers and one gate.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { classifyEdgeRequest, edgePathSpellings, enforceEdgeRateLimit } from '@/lib/rate-limit/edge-tier';
import { authSecret } from '@/lib/auth/auth-secret';
import { checkWorkspaceAccess, claimedSlugs, gateClaimsOf, workspaceGateTarget, type GateClaims } from '@/lib/auth/workspace-gate';
import { ENTRY_HEADER, entryHeaderValue, entryTargetOf, hasEntryMarker, isDocumentRequest, shouldRewriteEntry } from '@/lib/auth/entry-redirect';
import { CSP_HEADER, CSP_NONCE_HEADER, applySecurityHeaders, buildCspHeader, generateNonce } from '@/lib/security/csp';
import { capabilities } from '@/lib/edition';
import { env } from '@/env';

const REQUEST_ID_HEADER = 'x-request-id';
/** Where the entry pages' requests are rewritten (src/app/api/entry/route.ts). */
const ENTRY_ROUTE = '/api/entry';
/** A caller-supplied id is accepted only in this shape, so a header cannot inject into a log line. */
const REQUEST_ID_SHAPE = /^[A-Za-z0-9._:-]{1,128}$/;

export function requestIdFor(req: NextRequest): string {
    const offered = req.headers.get(REQUEST_ID_HEADER);
    return offered && REQUEST_ID_SHAPE.test(offered) ? offered : crypto.randomUUID();
}

/** What every response of one request carries: its id and the security headers. */
interface ResponseStamp {
    requestId: string;
    csp: string;
}

function stamp(res: NextResponse, s: ResponseStamp): NextResponse {
    res.headers.set(REQUEST_ID_HEADER, s.requestId);
    applySecurityHeaders(res.headers, s.csp, env.NODE_ENV === 'production' && capabilities().transportSecurity);
    return res;
}

/** True when any spelling Next could route the path by is under `/api`. */
export function isApiPath(rawPathname: string): boolean {
    const spelt = edgePathSpellings(rawPathname);
    return [spelt.raw, spelt.decoded, spelt.resolved].some((p) => p === '/api' || p.startsWith('/api/'));
}

function refuse(kind: 'page' | 'api', status: 401 | 403, req: NextRequest, s: ResponseStamp): NextResponse {
    if (kind === 'api') {
        const code = status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN';
        const message = status === 401 ? 'Sign in to continue.' : 'You do not have access to this workspace.';
        return stamp(NextResponse.json({ error: { code, message, requestId: s.requestId } }, { status }), s);
    }
    const url = req.nextUrl.clone();
    if (status === 401) {
        url.pathname = '/login';
        url.search = `?callbackUrl=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
    } else {
        url.pathname = '/no-workspace';
        url.search = '';
    }
    return stamp(NextResponse.redirect(url), s);
}

/**
 * The workspace whose read budget `slug` spends (A-78): the WORKSPACE ID of the session's claim that names `slug` — as
 * its slug, or as its alias from before A-118 (collab-1) — or null, which charges the address's no-workspace bucket.
 * Only a slug the claim itself names keys a budget of its own, so the tier's keys are bounded by the claim (at most
 * `MAX_JWT_MEMBERSHIPS` a session), whatever the path says. The key is the id, never a slug: a cookie minted before the
 * rename claims `{ slug: <old> }` and a fresh one `{ slug: <new>, previousSlug: <old> }`, so a slug would key the old
 * address on `<old>` for one cookie and on `<new>` for the other, two budgets for one workspace; both carry its id. A
 * claim with no id (none the `jwt` callback writes) keys no budget of its own.
 */
function readBudgetWorkspaceId(userId: string | null, claims: GateClaims | null, slug: string | null): string | null {
    if (!userId || slug === null || !claims || !Array.isArray(claims.memberships)) return null;
    const claim = claims.memberships.find((m) => claimedSlugs(m).includes(slug));
    return claim && typeof claim.workspaceId === 'string' && claim.workspaceId !== '' ? claim.workspaceId : null;
}

async function readToken(req: NextRequest) {
    try {
        return await getToken({ req, secret: authSecret() });
    } catch {
        // An unreadable cookie is no session.
        return null;
    }
}

export async function proxy(req: NextRequest): Promise<NextResponse> {
    const requestId = requestIdFor(req);
    const nonce = generateNonce();
    const s: ResponseStamp = { requestId, csp: buildCspHeader(nonce, env.NODE_ENV === 'development', capabilities().transportSecurity) };
    const pathname = req.nextUrl.pathname;
    const gate = workspaceGateTarget(pathname);
    const api = isApiPath(pathname);
    const entry = api ? null : entryTargetOf(req.method, pathname, isDocumentRequest(req.headers));
    const token = gate || api || entry ? await readToken(req) : null;
    const userId = typeof token?.userId === 'string' ? token.userId : null;
    const claims = token ? gateClaimsOf(token) : null;

    const access = gate && userId ? checkWorkspaceAccess(gate.slugs, claims?.memberships, claims?.truncated ?? false) : null;

    if (api) {
        const classified = classifyEdgeRequest(req.method, pathname);
        // A-78: a workspace's own read budget only for a slug the session's claim itself names; otherwise the
        // address's `none`. Never by the gate's answer: a capped claim's deferral admits any well-formed slug to the
        // gate (the server decides), and must not buy that slug a budget of its own. Keyed on the claim's workspace
        // id, so both slugs of a renamed workspace (collab-1), named by a cookie from before the rename or after it,
        // spend that workspace's one budget.
        const tier =
            classified.kind === 'read' ? { ...classified, budgetWorkspaceId: readBudgetWorkspaceId(userId, claims, classified.workspaceSlug) } : classified;
        const verdict = await enforceEdgeRateLimit(req, tier, { userId, requestId });
        if (!verdict.ok) return stamp(verdict.response, s);
    }

    if (gate) {
        if (!userId) return refuse(gate.kind, 401, req, s);
        if (access !== 'allow') return refuse(gate.kind, 403, req, s);
    }

    const headers = new Headers(req.headers);
    headers.set(REQUEST_ID_HEADER, requestId);
    headers.set(CSP_NONCE_HEADER, nonce);
    headers.set(CSP_HEADER, s.csp);
    // Only the proxy names an entry page to the entry route; a value a client sent is never forwarded.
    headers.delete(ENTRY_HEADER);

    if (entry && shouldRewriteEntry(entry, userId !== null, hasEntryMarker(req.nextUrl.searchParams))) {
        const url = req.nextUrl.clone();
        url.pathname = ENTRY_ROUTE;
        headers.set(ENTRY_HEADER, entryHeaderValue(entry));
        return stamp(NextResponse.rewrite(url, { request: { headers } }), s);
    }
    return stamp(NextResponse.next({ request: { headers } }), s);
}

/**
 * Every path except the static assets and the upload routes (next.config.mjs stamps those): pages, every other API
 * route, the 404 page, the probes. A path the proxy does not run for would answer without a policy.
 *
 * The static-asset exclusion is anchored at a segment boundary. It used to be `(?!_next/static|_next/image)`, a bare
 * prefix, so `/_next/imagefoo`, `/_next/image_`, `/_next/static-x` and `/_next/staticx/a` skipped the proxy and
 * rendered the 404 page with no policy, no headers and un-nonced scripts. Now only a path INSIDE `/_next/static/` (at
 * least one character after the slash) and the image optimiser's own path, exactly `/_next/image` (its input is the
 * query string, which the matcher never sees), are skipped.
 *
 * THE UPLOAD ROUTES (owner decision 10). Under `next start` Next copies the body of every non-GET request the proxy
 * runs for, before the proxy runs, and holds all of it until it has arrived (next.config.mjs, "THE PROXY'S COPY"). So
 * the routes that read a large body are skipped, exactly these paths and nothing else (S is one dynamic segment,
 * `[0-9A-Za-z-]+`):
 *
 *   api/w/S/books/S/sources/upload                api/w/S/series/sources/upload
 *   api/w/S/books/S/manuscript/import             api/w/S/books/S/manuscript/import/preview
 *   api/w/S/books/S/research/briefs/S/sources     api/w/S/books/S/import/bundle
 *   api/w/S/books/S/import/concept-note           api/w/S/books/S/exports/cover
 *
 * written below in exact lower case. This matcher is case-sensitive, and so are next.config.mjs's header sources since
 * `experimental.caseSensitiveRoutes` (they used to match without regard to case, so this exclusion was once spelt with
 * each letter as `[xX]`): a case variant of an upload path (`…/exports/Cover`) RUNS the proxy, which stamps it and
 * charges its tiers. That matters because the app's routes are case-sensitive too: `…/exports/Cover` is not the cover
 * route but its dynamic sibling, `exports/[exportId]`, a GET, which must keep the read tier and this gate (the review
 * of owner decision 10 found the case-insensitive exclusion sending it there with neither). A path is skipped only
 * when the raw path matches, which holds no `%` (Next runs the proxy when the raw OR the decoded path matches the
 * matcher, so every encoded, dot-segment or trailing-slash spelling still runs it), and Next sends `//` and `\` to a
 * redirect before either. What the proxy did for these paths, each route does for itself: the database's membership
 * check and the permission (`requirePermission` → `getWorkspaceCtx`: the gate here is only a pre-filter), the upload's
 * admission (`withSourceUpload`), the cross-origin check and the mutation tier (`withApiErrorHandling`, which also
 * supplies the `x-request-id`). Neither rate-limit tier the proxy charges applies to them: the auth tier is
 * `/api/auth` only, and each holds only POST (and the cover's DELETE), the mutation tier, which the route charges; a
 * GET or HEAD there is Next's own 405. tests/unit/platform/proxy-matcher.test.ts finds the routes by what they call and
 * holds the partition, spellings included, and that every path the proxy skips is served by its upload route or by no
 * route at all (Next's own route matching, static before dynamic).
 */
export const config = {
    matcher: ['/((?!_next/static/.|_next/image$|api/w/[0-9A-Za-z-]+/(?:series/sources/upload|books/[0-9A-Za-z-]+/(?:sources/upload|manuscript/import(?:/preview)?|research/briefs/[0-9A-Za-z-]+/sources|import/(?:bundle|concept-note)|exports/cover))$).*)'],
};
