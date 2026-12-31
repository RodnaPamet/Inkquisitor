/**
 * A FALSE HOST (Phase 14.H, item 1, H1). On the author's own computer a page of another site can be made to reach this
 * server under its own name (DNS rebinding): to the browser that is SAME-ORIGIN, so `Sec-Fetch-Site` and `Origin` pass,
 * and only the `Host` says it. The local edition refuses every request, reads too, that names another host than the
 * server's own; the hosted service, which the edge reaches by name, is not judged by it.
 */
import { NextRequest, NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { HOST_REFUSED, isForeignHost } from '@/lib/security/same-origin';
import { LOCAL_LANE } from '../../helpers/edition';

const OWN = () => 'http://localhost:3110';
const named = (host: string | null) => ({ headers: new Headers(host === null ? {} : { host }) });

describe('isForeignHost', () => {
    it.each(['localhost:3110', 'LOCALHOST:3110', '127.0.0.1:3110', '[::1]:3110', ' localhost:3110 '])('%s is this server', (host) => expect(isForeignHost(named(host), OWN)).toBe(false));
    it.each(['evil.example:3110', 'localhost.evil.example:3110', 'localhost:3111', '127.0.0.1:80', 'localhost', '127.0.0.2:3110', '0.0.0.0:3110', 'localhost:3110@evil.example', 'a b'])('%s is another', (host) => expect(isForeignHost(named(host), OWN)).toBe(true));
    it('a request with no Host is no browser’s', () => expect(isForeignHost(named(null), OWN)).toBe(false));
    it('a named host is judged as it is, never as loopback', () => {
        expect(isForeignHost(named('app.example.com'), () => 'https://app.example.com')).toBe(false);
        expect(isForeignHost(named('localhost'), () => 'https://app.example.com')).toBe(true);
    });
});

describe('withApiErrorHandling', () => {
    const kept = { ...process.env };
    afterEach(() => {
        for (const n of ['INKQUISITOR_EDITION', 'INKQUISITOR_LOCAL_TEST_LANE'] as const) {
            if (kept[n] === undefined) delete process.env[n];
            else process.env[n] = kept[n];
        }
    });
    const handler = withApiErrorHandling(async () => NextResponse.json({ ok: true }));
    const send = (method: string, host: string) => handler(new NextRequest('http://localhost/api/w/x/books/y/assets', { method, headers: { host, 'sec-fetch-site': 'same-origin' } }), {});

    it('in the local edition refuses a read and a write that name another host, before anything else', async () => {
        Object.assign(process.env, { INKQUISITOR_EDITION: LOCAL_LANE.INKQUISITOR_EDITION, INKQUISITOR_LOCAL_TEST_LANE: LOCAL_LANE.INKQUISITOR_LOCAL_TEST_LANE });
        for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
            const res = await send(method, 'rebound.example:3000');
            expect([method, res.status, ((await res.json()) as { error: { details?: { reason?: string } } }).error.details?.reason]).toEqual([method, 403, HOST_REFUSED]);
        }
        // the unit suite sets no APP_URL, so the server's own origin is the request's, http://localhost
        expect((await send('GET', 'localhost')).status).toBe(200);
        expect((await send('POST', '127.0.0.1')).status).toBe(200);
    });

    it('online it is not judged', async () => {
        delete process.env.INKQUISITOR_EDITION;
        expect((await send('GET', 'rebound.example:3000')).status).toBe(200);
    });
});
