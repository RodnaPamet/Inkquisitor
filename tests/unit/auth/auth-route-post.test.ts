/**
 * What the NextAuth route hands NextAuth (audit A-2): its client-log beacon (`_log`, no session, no CSRF token) is
 * answered unread and never reaches NextAuth, which would log the body's `code` at the level the body names; every
 * other POST body is read to a bound first, and a longer one is refused 413 before NextAuth parses it.
 */
import { NextRequest } from 'next/server';

const seen: Array<{ method: string; body: string }> = [];
const nextAuthHandler = jest.fn(async (req: NextRequest) => {
    seen.push({ method: req.method, body: await req.text() });
    return new Response('next-auth', { status: 200 });
});
jest.mock('next-auth', () => ({ __esModule: true, default: () => nextAuthHandler }));
jest.mock('@/auth', () => ({ authOptions: {} }));
jest.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => `t:${key}` }));

import { POST } from '@/app/api/auth/[...nextauth]/route';
import { AUTH_POST_BODY_MAX_BYTES, isClientLogBeacon } from '@/lib/auth/credential-post';

const JSON_TYPE = 'application/json';

function post(segments: string[], body: string, headers: Record<string, string> = {}) {
    const req = new NextRequest(`http://localhost/api/auth/${segments.join('/')}`, {
        method: 'POST',
        headers: { 'content-type': JSON_TYPE, 'sec-fetch-site': 'same-origin', ...headers },
        body,
    });
    return POST(req, { params: Promise.resolve({ nextauth: segments }) });
}

beforeEach(() => {
    nextAuthHandler.mockClear();
    seen.length = 0;
});

it('answers the client-log beacon 204 without reading it or calling NextAuth, in any case', async () => {
    for (const action of ['_log', '_LOG']) {
        const res = await post([action], JSON.stringify({ level: 'error', code: 'X'.repeat(100_000) }));
        expect(res.status).toBe(204);
        expect(await res.text()).toBe('');
    }
    expect(nextAuthHandler).not.toHaveBeenCalled();
    expect(isClientLogBeacon(['_log'])).toBe(true);
    expect(isClientLogBeacon(['signout'])).toBe(false);
    expect(isClientLogBeacon(undefined)).toBe(false);
});

it("refuses a POST body past the bound, unread by NextAuth, whether it declares its length or not", async () => {
    const big = 'x'.repeat(AUTH_POST_BODY_MAX_BYTES + 1);
    const declared = await post(['signout'], big, { 'content-length': String(big.length) });
    expect(declared.status).toBe(413);
    // A body that names no length is read as a stream and cut off at the bound.
    const streamed = new NextRequest('http://localhost/api/auth/session', {
        method: 'POST',
        headers: { 'content-type': JSON_TYPE },
        body: new ReadableStream({
            start(c) {
                c.enqueue(new TextEncoder().encode(big));
                c.close();
            },
        }),
        duplex: 'half',
    } as unknown as ConstructorParameters<typeof NextRequest>[1]);
    const chunked = await POST(streamed, { params: Promise.resolve({ nextauth: ['session'] }) });
    expect(chunked.status).toBe(413);
    expect(nextAuthHandler).not.toHaveBeenCalled();
});

it('hands a body within the bound to NextAuth as it was sent', async () => {
    const body = JSON.stringify({ csrfToken: 'c'.repeat(64), callbackUrl: '/w/ada' });
    const res = await post(['signout'], body);
    expect(await res.text()).toBe('next-auth');
    expect(seen).toEqual([{ method: 'POST', body }]);
});
