/**
 * The entry redirects (issue #121): which page requests the proxy rewrites to `GET /api/entry`, which answers a bare
 * 307 instead of a page whose render threw `redirect()` after its layout had streamed. The JWT is stubbed; the
 * database's answer is the route's (tests/integration/entry-redirect.test.ts).
 */
const tokenBox: { token: Record<string, unknown> | null } = { token: null };
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn(async () => tokenBox.token) }));

import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import {
    ENTRY_HEADER,
    ENTRY_MARKER_PARAM,
    ENTRY_MARKER_VALUE,
    entryHeaderValue,
    entryPagePath,
    entryPageWithMarker,
    entryTargetFromHeader,
    entryTargetOf,
    isDocumentRequest,
    shouldRewriteEntry,
} from '@/lib/auth/entry-redirect';

const MEMBER = { userId: 'user_1', memberships: [{ slug: 'ada', workspaceId: 'ws_1', role: 'OWNER' }], membershipsTruncated: false };

function req(path: string, init: { method?: string; headers?: Record<string, string> } = {}) {
    return new NextRequest(`http://localhost${path}`, {
        method: init.method ?? 'GET',
        headers: { 'x-forwarded-for': '203.0.113.50', 'user-agent': 'jest', ...init.headers },
    });
}

/** Where the proxy rewrote the request, or null when it passed it on unchanged. */
function rewrittenTo(res: Response): URL | null {
    const to = res.headers.get('x-middleware-rewrite');
    return to ? new URL(to) : null;
}

/** The page the proxy named to the entry route (the request header it forwards). */
function namedEntry(res: Response): string | null {
    return res.headers.get(`x-middleware-request-${ENTRY_HEADER}`);
}

beforeEach(() => {
    tokenBox.token = null;
});

describe('the proxy', () => {
    it('lets a visitor with no session through to /, /login and /signup', async () => {
        for (const path of ['/', '/login', '/signup']) {
            const res = await proxy(req(path));
            expect([path, res.status, rewrittenTo(res)]).toEqual([path, 200, null]);
        }
    });

    it('rewrites a signed-in document request for /, /login and /signup to the entry route', async () => {
        tokenBox.token = MEMBER;
        const home = await proxy(req('/'));
        expect(rewrittenTo(home)!.pathname).toBe('/api/entry');
        expect(namedEntry(home)).toBe('home');
        expect(namedEntry(await proxy(req('/signup')))).toBe('signup');
        const login = await proxy(req('/login?callbackUrl=%2Fw%2Fada%2Fbooks'));
        expect(rewrittenTo(login)!.pathname).toBe('/api/entry');
        expect(namedEntry(login)).toBe('login');
        expect(rewrittenTo(login)!.searchParams.get('callbackUrl')).toBe('/w/ada/books');
    });

    it('rewrites a workspace root after the gate, and still refuses a non-member at the gate', async () => {
        tokenBox.token = MEMBER;
        const ws = await proxy(req('/w/ada'));
        expect(rewrittenTo(ws)!.pathname).toBe('/api/entry');
        expect(namedEntry(ws)).toBe('workspace:ada');
        const other = await proxy(req('/w/other'));
        expect(other.status).toBe(307);
        expect(new URL(other.headers.get('location')!).pathname).toBe('/no-workspace');
        tokenBox.token = null;
        const signedOut = await proxy(req('/w/ada'));
        expect(new URL(signedOut.headers.get('location')!).pathname).toBe('/login');
    });

    it('passes a marked request through to the page, a workspace root included, whatever cookies it carries', async () => {
        tokenBox.token = MEMBER;
        const marker = `${ENTRY_MARKER_PARAM}=${ENTRY_MARKER_VALUE}`;
        for (const path of [`/login?${marker}`, `/?${marker}`, `/signup?${marker}`, `/w/ada?${marker}`, `/login?callbackUrl=%2Fw%2Fada&${marker}`]) {
            const res = await proxy(req(path));
            expect([path, res.status, rewrittenTo(res)]).toEqual([path, 200, null]);
        }
        // Only the exact value marks a request.
        expect(rewrittenTo(await proxy(req(`/login?${ENTRY_MARKER_PARAM}=1`)))).not.toBeNull();
    });

    it('ends the round trip for a client that stores no cookie (the route answers the marked page, the proxy renders it)', async () => {
        // A fixed Cookie header naming a revoked session: every request carries the same readable token.
        tokenBox.token = MEMBER;
        const first = await proxy(req('/login?callbackUrl=%2Fw%2Fada'));
        expect(rewrittenTo(first)).not.toBeNull();
        // The route, finding no session, answers this (the integration test proves it does).
        const back = entryPageWithMarker({ kind: 'login', slug: null }, new URLSearchParams('callbackUrl=%2Fw%2Fada'));
        const second = await proxy(req(back));
        expect([second.status, rewrittenTo(second)]).toEqual([200, null]);
    });

    it('rewrites no client navigation, no other method and no other page', async () => {
        tokenBox.token = MEMBER;
        expect(rewrittenTo(await proxy(req('/', { headers: { rsc: '1' } })))).toBeNull();
        expect(rewrittenTo(await proxy(req('/w/ada', { headers: { rsc: '1' } })))).toBeNull();
        // What the proxy really sees of a router fetch: Next strips `rsc` and `_rsc` before it runs, and leaves the
        // browser's Sec-Fetch-Dest and the router's Next-Url (measured on the production build).
        expect(rewrittenTo(await proxy(req('/', { headers: { 'sec-fetch-dest': 'empty' } })))).toBeNull();
        expect(rewrittenTo(await proxy(req('/', { headers: { 'next-url': '/signup' } })))).toBeNull();
        expect(rewrittenTo(await proxy(req('/w/ada', { headers: { 'sec-fetch-dest': 'empty', 'next-url': '/w/ada/books' } })))).toBeNull();
        // An address bar's request says it is a document, and is rewritten.
        expect(rewrittenTo(await proxy(req('/', { headers: { 'sec-fetch-dest': 'document' } })))).not.toBeNull();
        expect(rewrittenTo(await proxy(req('/login', { method: 'POST' })))).toBeNull();
        expect(rewrittenTo(await proxy(req('/w/ada/books')))).toBeNull();
        expect(rewrittenTo(await proxy(req('/no-workspace')))).toBeNull();
    });

    it('never forwards an entry header a client sent', async () => {
        const res = await proxy(req('/api/entry', { headers: { [ENTRY_HEADER]: 'workspace:ada' } }));
        expect(namedEntry(res)).toBeNull();
        tokenBox.token = MEMBER;
        const page = await proxy(req('/w/ada/books', { headers: { [ENTRY_HEADER]: 'home' } }));
        expect(namedEntry(page)).toBeNull();
    });

    it('stamps the security headers on a rewrite like any other response', async () => {
        tokenBox.token = MEMBER;
        const res = await proxy(req('/'));
        expect(res.headers.get('content-security-policy')).toMatch(/script-src 'self' 'nonce-/);
        expect(res.headers.get('x-request-id')).toBeTruthy();
    });
});

describe('the entry target', () => {
    it('names the four pages exactly, and only for a document GET or HEAD', () => {
        expect(entryTargetOf('GET', '/', true)).toEqual({ kind: 'home', slug: null });
        expect(entryTargetOf('HEAD', '/login', true)).toEqual({ kind: 'login', slug: null });
        expect(entryTargetOf('GET', '/w/my-novel-3a9f', true)).toEqual({ kind: 'workspace', slug: 'my-novel-3a9f' });
        for (const path of ['/w/ada/', '/w/Ada', '/w/ada/books', '/w/%61da', '/login/', '/w/-x', '/w/']) expect([path, entryTargetOf('GET', path, true)]).toEqual([path, null]);
        expect(entryTargetOf('GET', '/', false)).toBeNull();
        expect(entryTargetOf('POST', '/', true)).toBeNull();
        const h = (o: Record<string, string>) => new Headers(o);
        expect(isDocumentRequest(h({}))).toBe(true);
        expect(isDocumentRequest(h({ 'sec-fetch-dest': 'document' }))).toBe(true);
        const fetches: Record<string, string>[] = [{ 'sec-fetch-dest': 'empty' }, { 'sec-fetch-dest': 'iframe' }, { rsc: '1' }, { 'next-url': '/' }, { 'next-router-prefetch': '1' }];
        for (const o of fetches) {
            expect([o, isDocumentRequest(h(o))]).toEqual([o, false]);
        }
    });

    it('rewrites a workspace root always and a page only with a token, and never a marked request', () => {
        const ws = { kind: 'workspace' as const, slug: 'ada' };
        const home = { kind: 'home' as const, slug: null };
        expect(shouldRewriteEntry(ws, false, false)).toBe(true);
        expect(shouldRewriteEntry(ws, true, true)).toBe(false);
        expect(shouldRewriteEntry(home, true, false)).toBe(true);
        expect(shouldRewriteEntry(home, false, false)).toBe(false);
        expect(shouldRewriteEntry(home, true, true)).toBe(false);
    });

    it('names the page in the header and reads back only what the proxy would write', () => {
        expect(entryTargetFromHeader(entryHeaderValue({ kind: 'login', slug: null }))).toEqual({ kind: 'login', slug: null });
        expect(entryTargetFromHeader(entryHeaderValue({ kind: 'workspace', slug: 'ada' }))).toEqual({ kind: 'workspace', slug: 'ada' });
        for (const forged of [null, '', 'elsewhere', 'workspace:', 'workspace:../admin', 'workspace:Ada', 'HOME']) expect([forged, entryTargetFromHeader(forged)]).toEqual([forged, null]);
    });

    it('sends a signed-out visitor back to the page with its own query', () => {
        expect(entryPagePath({ kind: 'login', slug: null }, new URLSearchParams('callbackUrl=%2Fw%2Fada'))).toBe('/login?callbackUrl=%2Fw%2Fada');
        expect(entryPagePath({ kind: 'home', slug: null }, new URLSearchParams())).toBe('/');
        expect(entryPagePath({ kind: 'workspace', slug: 'ada' }, new URLSearchParams())).toBe('/w/ada');
        expect(entryPageWithMarker({ kind: 'login', slug: null }, new URLSearchParams('callbackUrl=%2Fw%2Fada&entry=x'))).toBe('/login?callbackUrl=%2Fw%2Fada&entry=page');
        expect(entryPageWithMarker({ kind: 'home', slug: null }, new URLSearchParams())).toBe('/?entry=page');
    });
});
