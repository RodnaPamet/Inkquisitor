import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { HSTS_HEADER, SECURITY_HEADERS, STATIC_ASSET_CSP, TLDRAW_WATERMARK_TRACK_URL, UPLOAD_ROUTE_CSP } from '../../src/lib/security/csp';
import { signUp } from './helpers';
import { UPLOAD_ROUTE_TEMPLATES, uploadPathOf } from './upload-paths';

/**
 * Security headers and the content-security policy on EVERY response of the
 * production build (Phase 0.H, brief item 6): pages, the proxy's own
 * redirects and refusals, route handlers, the 404 page, the probes, and the
 * static assets and the upload routes the proxy does not run for
 * (next.config.mjs stamps those: owner decision 10 for the upload routes).
 * The expected values are imported from src/lib/security/csp.ts, so this is
 * also the check that next.config.mjs's copy of the list has not drifted.
 *
 * And the policy WORKS: every script the server emits carries this request's
 * nonce, the nonce changes per request, and a browser walking the product —
 * sign-up included — reports no violation (nothing blocked by COEP either, and
 * the pages are cross-origin isolated) (a page whose scripts the policy
 * blocked would not hydrate, and the sign-up would not land).
 */

type Kind = 'document' | 'static' | 'upload';

function expectHeaders(res: APIResponse, kind: Kind, what: string): string {
    const h = res.headers();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        expect([what, name, h[name.toLowerCase()]]).toEqual([what, name, value]);
    }
    // `next start` is a production server: HSTS on every response.
    expect([what, h[HSTS_HEADER.name.toLowerCase()]]).toEqual([what, HSTS_HEADER.value]);
    const csp = h['content-security-policy'];
    expect([what, typeof csp]).toEqual([what, 'string']);
    if (kind === 'static') {
        expect([what, csp]).toEqual([what, STATIC_ASSET_CSP]);
    } else if (kind === 'upload') {
        expect([what, csp]).toEqual([what, UPLOAD_ROUTE_CSP]);
    } else {
        const scriptSrc = /(?:^|;\s*)script-src ([^;]*)/.exec(csp)?.[1] ?? '';
        expect([what, scriptSrc]).toEqual([what, expect.stringMatching(/'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/)]);
        expect([what, scriptSrc.includes('unsafe-inline'), scriptSrc.includes('unsafe-eval')]).toEqual([what, false, false]);
        expect([what, csp]).toEqual([what, expect.stringContaining("frame-ancestors 'none'")]);
        expect([what, csp]).toEqual([what, expect.stringContaining("object-src 'none'")]);
        // One other origin, one path, one directive: tldraw's watermark-track fetch (D20).
        const connectSrc = /(?:^|;\s*)connect-src ([^;]*)/.exec(csp)?.[1] ?? '';
        expect([what, connectSrc]).toEqual([what, `'self' ${TLDRAW_WATERMARK_TRACK_URL}`]);
        expect([what, csp.split('cdn.tldraw.com').length - 1]).toEqual([what, 1]);
    }
    return csp;
}

const nonceOf = (csp: string) => /'nonce-([A-Za-z0-9+/=]+)'/.exec(csp)?.[1] ?? '';

test('every kind of response carries the headers and a policy', async ({ request }) => {
    // The readiness probe answers 200 or 503 depending on the machine's Redis;
    // its headers are what is checked.
    const responses: Array<[string, () => Promise<APIResponse>, number | 'any']> = [
        ['landing page', () => request.get('/'), 200],
        ['sign-in page', () => request.get('/login'), 200],
        ['sign-up page', () => request.get('/signup'), 200],
        ['no-workspace page', () => request.get('/no-workspace'), 200],
        ['privacy page (7.4)', () => request.get('/privacy'), 200],
        ['terms page (7.4)', () => request.get('/terms'), 200],
        ['sub-processors page (7.4)', () => request.get('/sub-processors'), 200],
        ['AI-use page (7.4)', () => request.get('/ai-use'), 200],
        ['proxy redirect (signed out)', () => request.get('/w/somebody/books', { maxRedirects: 0 }), 307],
        ['proxy 401 (workspace API, signed out)', () => request.get('/api/w/somebody/members'), 401],
        ['route handler 401 (account API)', () => request.get('/api/account/sessions'), 401],
        ['route handler 400 (bad unsubscribe body)', () => request.post('/api/email/unsubscribe', { data: { nope: 1 } }), 400],
        // from another site, which the route is exempt from refusing (its symbol, in the production bundle): still the body's 400, never a 403
        ['route handler 400 (bad unsubscribe body, cross-site)', () => request.post('/api/email/unsubscribe', { data: { nope: 1 }, headers: { 'sec-fetch-site': 'cross-site', origin: 'https://webmail.example' } }), 400],
        ['NextAuth route', () => request.get('/api/auth/csrf'), 200],
        ['liveness probe', () => request.get('/api/health'), 200],
        ['readiness probe', () => request.get('/api/readyz'), 'any'],
        ['404 page', () => request.get('/no/such/page'), 404],
        ['HEAD of a page', () => request.head('/login'), 200],
    ];
    for (const [what, send, status] of responses) {
        const res = await send();
        if (status !== 'any') expect([what, res.status()]).toEqual([what, status]);
        expectHeaders(res, 'document', what);
    }

    // A static chunk the sign-in page loads, and a missing one.
    const html = await (await request.get('/login')).text();
    const chunk = /<script[^>]+src="(\/_next\/static\/[^"]+\.js)"/.exec(html)?.[1];
    expect(chunk).toBeTruthy();
    const asset = await request.get(chunk!);
    expect(asset.status()).toBe(200);
    expectHeaders(asset, 'static', 'static chunk');
    const missing = await request.get('/_next/static/chunks/does-not-exist.js');
    expectHeaders(missing, 'static', 'missing static chunk');
    // The image optimiser's own path (no `url` query: refused), which the proxy skips.
    expectHeaders(await request.get('/_next/image'), 'static', 'image optimiser');
});

test('every upload route answers with the headers and its own policy, though the proxy does not run for it (owner decision 10)', async ({ request }) => {
    for (const template of UPLOAD_ROUTE_TEMPLATES) {
        const path = uploadPathOf(template, { workspaceSlug: 'somebody' });
        // The route's own refusal (no session), stamped by next.config.mjs, with the route layer's request id.
        const refused = await request.post(path, { data: Buffer.from('x'), headers: { 'content-type': 'application/octet-stream' } });
        expect([path, refused.status()]).toEqual([path, 401]);
        expectHeaders(refused, 'upload', `${path} (POST, signed out)`);
        expect([path, refused.headers()['x-request-id']]).toEqual([path, expect.stringMatching(/^[0-9a-f-]{36}$/)]);
        // A read there is Next's own 405: no handler, and the same headers.
        const read = await request.get(path, { maxRedirects: 0 });
        expect([path, read.status()]).toEqual([path, 405]);
        expectHeaders(read, 'upload', `${path} (GET)`);
        // Spelt in another case it is the proxy's, as every path but the canonical one is (the matcher, the header
        // sources and the app's routes are all case-sensitive): its policy, with a nonce.
        const shouted = await request.post(path.toUpperCase(), { data: Buffer.from('x') });
        expectHeaders(shouted, 'document', `${path.toUpperCase()} (POST)`);
    }
    // A spelling the matcher does not skip (an encoded letter) is the proxy's: its policy, with a nonce.
    const encoded = uploadPathOf(UPLOAD_ROUTE_TEMPLATES[0], { workspaceSlug: 'somebody' }).replace(/cover$/, '%63over');
    expectHeaders(await request.post(encoded, { data: Buffer.from('x') }), 'document', `${encoded} (POST)`);
});

test('a case variant of the cover’s path is the GET of exports/[exportId], and the proxy runs for it (the review of owner decision 10)', async ({ request }) => {
    // App Router serves `…/exports/Cover` by its dynamic sibling, a read: it must keep the proxy's read tier and its
    // workspace gate. Signed out, the proxy's gate answers it (401, the proxy's policy); outside the proxy it was the
    // route's own 401 under the upload routes' policy.
    const cover = uploadPathOf('/api/w/[workspaceSlug]/books/[bookId]/exports/cover', { workspaceSlug: 'somebody' });
    for (const variant of ['Cover', 'COVER', 'cOVER']) {
        const p = cover.replace(/cover$/, variant);
        const res = await request.get(p, { maxRedirects: 0 });
        expect([p, res.status()]).toEqual([p, 401]);
        expectHeaders(res, 'document', `${p} (GET, signed out)`);
    }
});

test('the neighbours of the static paths are the proxy’s: the 404 page with a policy, never with none', async ({ request }) => {
    // The matcher's exclusion used to be a bare prefix, so these skipped the
    // proxy, matched no header source and rendered the 404 page with no
    // policy and no security headers (tests/unit/platform/proxy-matcher.test.ts).
    for (const p of ['/_next/imagefoo', '/_next/image_', '/_next/static-x', '/_next/staticx/a', '/_next/static', '/_next/image/x']) {
        const res = await request.get(p, { maxRedirects: 0 });
        expect([p, res.status()]).toEqual([p, 404]);
        const csp = expectHeaders(res, 'document', p);
        // Every script the 404 page emits carries this request's nonce.
        const nonce = nonceOf(csp);
        const tags = [...(await res.text()).matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
        expect([p, tags.length > 0]).toEqual([p, true]);
        const executable = tags.filter((t) => !/type="application\/(?:ld\+)?json"/i.test(t));
        expect([p, executable.filter((t) => !t.includes(`nonce="${nonce}"`))]).toEqual([p, []]);
    }
});

test('every script the server emits carries this request’s nonce, and the nonce is fresh per request', async ({ request }) => {
    const nonces = new Set<string>();
    for (const path of ['/', '/login', '/signup']) {
        const res = await request.get(path);
        const nonce = nonceOf(expectHeaders(res, 'document', path));
        nonces.add(nonce);
        const tags = [...(await res.text()).matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
        expect([path, tags.length > 3]).toEqual([path, true]);
        const executable = tags.filter((t) => !/type="application\/(?:ld\+)?json"/i.test(t));
        const wrong = executable.filter((t) => !t.includes(`nonce="${nonce}"`));
        expect([path, wrong]).toEqual([path, []]);
    }
    expect(nonces.size).toBe(3);
});

function watchViolations(page: Page): string[] {
    const seen: string[] = [];
    page.on('console', (msg) => {
        // A subresource COEP blocks is logged as `net::ERR_BLOCKED_BY_RESPONSE.…Coep` (or names the policy).
        if (/Content[- ]Security[- ]Policy|Refused to (?:execute|load|apply|connect)|Cross-Origin-Embedder-Policy|ERR_BLOCKED_BY_RESPONSE/i.test(msg.text())) seen.push(msg.text());
    });
    return seen;
}

test('a browser walking the product sees no policy violation, and the pages hydrate', async ({ page }) => {
    const violations = watchViolations(page);
    await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (e) => {
            (window as unknown as { __cspViolations: string[] }).__cspViolations ??= [];
            (window as unknown as { __cspViolations: string[] }).__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`);
        });
    });
    await page.goto('/');
    for (const legal of ['/privacy', '/terms', '/sub-processors', '/ai-use']) await page.goto(legal);
    await page.goto('/login');
    // Sign-up is a client form: it lands only if the page's scripts ran.
    const slug = await signUp(page);
    await page.goto(`/w/${slug}/settings`);
    await expect(page.locator('#settings-sessions')).toContainText('This browser');
    // COOP same-origin + COEP require-corp: the page is cross-origin isolated (ZAP 90004, 2026-12-12).
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
    const fromEvents = await page.evaluate(() => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? []);
    expect({ console: violations, events: fromEvents }).toEqual({ console: [], events: [] });
});
