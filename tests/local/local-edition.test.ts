/**
 * THE LOCAL EDITION, FROM ITS PRODUCTION BUILD (10.3; D69, D70): the server a desktop application will start, on a
 * person's own computer, with a real PostgreSQL and Redis. It starts with no sign-in provider and no model key; it
 * offers nobody a way in but its test lane's (the local owner's comes in 11.3); it never tells the browser to use https;
 * and it refuses by name what the edition refuses. A missing build, database or Redis fails this file, never skips it.
 */
import { refusedLocalServer, startLocalServer, type LocalServer } from '../helpers/local-server';

jest.setTimeout(180_000);

/** A request that keeps no socket open once it is answered. */
const get = (url: string, init: RequestInit = {}) => fetch(url, { redirect: 'manual', ...init, headers: { connection: 'close', ...init.headers } });

describe('as a person runs it', () => {
    let server: LocalServer;
    beforeAll(async () => {
        server = await startLocalServer();
    });
    afterAll(async () => server?.stop());

    it('is ready with no provider and no model key', async () => {
        const res = await get(`${server.url}/api/readyz`);
        expect([res.status, (await res.json()).status]).toEqual([200, 'ready']);
        expect(server.stderr()).not.toContain('[startup] FATAL');
        expect(server.stderr()).not.toContain('AUTH_TEST_SIGN_IN');
    });

    it('registers no way to sign in: no provider, and no test sign-in though it is on loopback', async () => {
        const res = await get(`${server.url}/api/auth/providers`);
        expect([res.status, await res.json()]).toEqual([200, {}]);
    });

    it('tells the browser nothing about https on what the proxy answers, and everything else it tells online', async () => {
        const res = await get(`${server.url}/login`);
        await res.text();
        const csp = res.headers.get('content-security-policy') ?? '';
        expect(csp).toMatch(/default-src 'self'/);
        expect(csp).toMatch(/'nonce-[^']+' 'strict-dynamic'/);
        expect(csp).toMatch(/frame-ancestors 'none'/);
        expect(csp).not.toContain('upgrade-insecure-requests');
        expect(res.headers.has('strict-transport-security')).toBe(false);
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('referrer-policy')).toBeTruthy();
    });

    it('refuses a write another origin’s page sends, as the hosted service does', async () => {
        const res = await get(`${server.url}/api/account/deleted-workspaces/none/restore`, { method: 'POST', headers: { origin: 'https://elsewhere.example', 'content-type': 'application/json' }, body: '{}' });
        const { error } = (await res.json()) as { error: { details?: { reason?: string } } };
        expect([res.status, error.details?.reason]).toEqual([403, 'CROSS_ORIGIN_REFUSED']);
    });
});

describe('in its test lane', () => {
    let server: LocalServer;
    beforeAll(async () => {
        server = await startLocalServer({ INKQUISITOR_LOCAL_TEST_LANE: '1', AUTH_TEST_SIGN_IN: '1', AI_MODEL_STUB: '1' });
    });
    afterAll(async () => server?.stop());

    it('says at start what it is', () => {
        expect(server.stderr()).toMatch(/\[startup\] WARN: AI_MODEL_STUB=1/);
        expect(server.stderr()).toMatch(/\[startup\] WARN: AUTH_TEST_SIGN_IN=1/);
    });

    it('signs somebody in and opens their workspace', async () => {
        const jar = new Map<string, string>();
        const ask = async (path: string, init: RequestInit = {}) => {
            const res = await get(`${server.url}${path}`, { ...init, headers: { ...init.headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
            for (const line of res.headers.getSetCookie()) {
                const pair = line.slice(0, line.indexOf(';'));
                jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
            }
            return res;
        };
        const { csrfToken } = (await (await ask('/api/auth/csrf')).json()) as { csrfToken: string };
        const signedIn = await ask('/api/auth/callback/test-sign-in', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ csrfToken, email: `local-${Date.now()}@example.test`, name: 'Local Writer', callbackUrl: `${server.url}/`, json: 'true' }).toString(),
        });
        await signedIn.text();
        expect(signedIn.status).toBe(200);
        const home = await ask('/', { headers: { 'sec-fetch-dest': 'document' } });
        await home.text();
        const workspace = new URL(home.headers.get('location') ?? '/', server.url);
        expect(workspace.origin).toBe(server.url);
        expect(workspace.pathname).toMatch(/^\/w\/workspace-[0-9a-f]{6}/);
        // the page is drawn inside the workspace layout, which is where the edition's capabilities are handed down
        const slug = workspace.pathname.split('/')[2];
        const books = await ask(`/w/${slug}/welcome`);
        expect([books.status, (await books.text()).includes('Local Writer')]).toEqual([200, true]);
    });
});

describe('it refuses to start', () => {
    it.each([
        ['the test sign-in outside its test lane', { AUTH_TEST_SIGN_IN: '1' }, 'AUTH_TEST_SIGN_IN=1'],
        ['its test lane in a packaged build', { INKQUISITOR_LOCAL_TEST_LANE: '1', INKQUISITOR_PACKAGED: '1' }, 'INKQUISITOR_LOCAL_TEST_LANE=1 is refused in a packaged build'],
        ['an edition that is none', { INKQUISITOR_EDITION: 'desktop' }, 'INKQUISITOR_EDITION must be online or local'],
        ['a mail server', { SMTP_HOST: 'mail.example' }, 'SMTP_HOST is refused in the local edition'],
        ['the hosted edition on the same machine, with the lane set', { INKQUISITOR_EDITION: 'online', INKQUISITOR_LOCAL_TEST_LANE: '1', AI_DISABLED: '1', AUTH_TEST_SIGN_IN: '1' }, 'INKQUISITOR_LOCAL_TEST_LANE belongs to the local edition'],
    ])('%s', async (_name, over, says) => {
        const { code, fatal } = await refusedLocalServer(over);
        expect([code, fatal]).toEqual([1, [expect.stringContaining(says)]]);
    });
});
