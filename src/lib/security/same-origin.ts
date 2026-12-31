/**
 * The cross-origin check on state-changing requests (audit A-123, owner decision 2026-12-22).
 *
 * The session cookie is NextAuth's default, SameSite=Lax, and SameSite judges by REGISTRABLE DOMAIN, not by origin:
 * every host under the deployment's domain (a staging host, a hosted status page on a CNAME) is same-site with it, so
 * a page there that sends `fetch(…, { method: 'POST', credentials: 'include' })` carries the session. A `text/plain`
 * body needs no CORS preflight. So every POST, PUT, PATCH and DELETE that `withApiErrorHandling` serves is refused
 * 403, `details.reason` `CROSS_ORIGIN_REFUSED`, unless the browser says it came from this origin:
 *
 *   Sec-Fetch-Site present   it must be `same-origin` (`same-site`, `cross-site` and `none` are refused)
 *   absent, Origin present   the Origin must be the deployment's own (`publicBaseUrl`: APP_URL, the request's origin
 *                            only where APP_URL is unset, in development)
 *   neither                  allowed: not a browser's cross-origin request (a server, a mail client, curl, the test
 *                            suites); a browser sends Origin on every cross-origin POST
 *
 * A route that must be called from another site (a provider's webhook, a mail client's one-click unsubscribe, NextAuth's
 * own endpoints, which carry their own CSRF token) opts out with `crossOrigin: CROSS_ORIGIN_ALLOWED`; the routes that
 * do are listed, each with its reason, in tests/guards/cross-origin-exemptions.test.ts, which censuses every module that
 * imports it. The session cookie keeps its name and its SameSite=Lax (no NextAuth `cookies` override: issue #106 item 5).
 *
 * Pure: no imports but the request's shape, so a unit test can hold every case.
 */

/** The `details.reason` of the refusal. */
export const CROSS_ORIGIN_REFUSED = 'CROSS_ORIGIN_REFUSED';

/**
 * The ONE value that opts a route out of the check, `withApiErrorHandling(handler, { crossOrigin: CROSS_ORIGIN_ALLOWED })`
 * (fs review, tests-4). A symbol made here and compared by identity, so it cannot be spelt: no string (a `JSON.parse`
 * result, a key or a value built from pieces) and no other `Symbol(…)` or `Symbol.for(…)` ever equals it, and a route
 * holds it only by importing it from this module, which is what the guard counts.
 */
export const CROSS_ORIGIN_ALLOWED: unique symbol = Symbol('cross-origin-allowed');

const STATE_CHANGING_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * True when `req` is a state-changing request a browser sent from another origin than `appOrigin()` (the deployment's
 * own, scheme + host + port, as `new URL(publicBaseUrl(req)).origin` gives it; asked only when it decides).
 */
export function isCrossOriginMutation(req: { method: string; headers: Headers }, appOrigin: () => string): boolean {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) return false;
    const site = req.headers.get('sec-fetch-site');
    if (site !== null) return site.trim().toLowerCase() !== 'same-origin';
    const origin = req.headers.get('origin');
    if (origin === null) return false;
    // `null` (a sandboxed frame, a cross-origin redirect) is no origin, and so not this one.
    return origin.trim().toLowerCase() !== appOrigin().toLowerCase();
}

/** The `details.reason` of a request that names another host than the server's own (Phase 14.H, H1). */
export const HOST_REFUSED = 'HOST_REFUSED';

const LOOPBACK_NAMES: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * True when `req` names another host than `appOrigin()` in its `Host` (Phase 14.H, H1), for an edition whose server answers on
 * the author's own computer alone (`capabilities().ownHostOnly`). A page of another site whose name was made to lead to
 * this computer (DNS rebinding) is SAME-ORIGIN to the browser, so `Sec-Fetch-Site` and `Origin` say nothing; its `Host` is
 * still its own name. On loopback the three names of this computer pass, at the server's own port. A request with no
 * `Host` is no browser's and passes (a route a test calls directly). Every method is judged: a read too.
 */
export function isForeignHost(req: { headers: Headers }, appOrigin: () => string): boolean {
    const host = req.headers.get('host');
    if (host === null) return false;
    const own = new URL(appOrigin());
    let named: URL;
    try {
        named = new URL(`${own.protocol}//${host.trim()}`);
    } catch {
        return true;
    }
    if (named.host.toLowerCase() === own.host.toLowerCase()) return false;
    return !(LOOPBACK_NAMES.has(own.hostname.toLowerCase()) && LOOPBACK_NAMES.has(named.hostname.toLowerCase()) && named.port === own.port);
}
