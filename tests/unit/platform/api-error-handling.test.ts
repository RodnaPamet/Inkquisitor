/**
 * withApiErrorHandling: the error envelope, the request id, the mutation
 * rate-limit tier, and that no request body reaches a log line.
 */
import { NextRequest, NextResponse } from 'next/server';
import { encode } from 'next-auth/jwt';
import { z } from 'zod';
import { authSecret } from '@/lib/auth/auth-secret';
import { CROSS_ORIGIN_ALLOWED, CROSS_ORIGIN_REFUSED, isCrossOriginMutation } from '@/lib/security/same-origin';
import { retryAfterSecondsOf, withApiErrorHandling, type ApiWrapperOptions } from '@/lib/errors/api';
import { NotFoundError, ForbiddenError, ConflictError, InternalError, RateLimitedError, toApiErrorResponse } from '@/lib/errors/types';
import { pinoInstance } from '@/lib/observability/logger';
import { clearAllRateLimits, API_MUTATION_LIMIT } from '@/lib/security/rate-limit';

const AUTHOR_TEXT = 'The lighthouse keeper had buried the letters under the third step';

function req(method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
    return new NextRequest('http://localhost/api/thing', {
        method,
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7', ...headers },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
}

describe('toApiErrorResponse', () => {
    it.each([
        [new NotFoundError(), 404, 'NOT_FOUND'],
        [new ForbiddenError(), 403, 'FORBIDDEN'],
        [new ConflictError(), 409, 'CONFLICT'],
    ])('maps %p to its status and code', (err, status, code) => {
        const r = toApiErrorResponse(err, 'rid');
        expect(r.status).toBe(status);
        expect(r.payload.error.code).toBe(code);
        expect(r.payload.error.requestId).toBe('rid');
    });

    it('never exposes the message of a non-exposed or unknown error', () => {
        expect(toApiErrorResponse(new InternalError('db password is hunter2')).payload.error.message).toBe('An error occurred');
        const unknown = toApiErrorResponse(new Error('connection to 10.0.0.5:5432 refused'));
        expect(unknown.status).toBe(500);
        expect(JSON.stringify(unknown.payload)).not.toContain('10.0.0.5');
    });

    it('a ZodError is a 400 with the issues', () => {
        const parsed = z.object({ n: z.number() }).safeParse({ n: 'x' });
        const r = toApiErrorResponse(parsed.error);
        expect(r.status).toBe(400);
        expect(r.payload.error.code).toBe('VALIDATION_ERROR');
    });

    it('maps Prisma unique and not-found codes', () => {
        expect(toApiErrorResponse({ code: 'P2002', meta: { target: ['slug'] } }).status).toBe(409);
        expect(toApiErrorResponse({ code: 'P2025' }).status).toBe(404);
    });
});

describe('withApiErrorHandling', () => {
    const logged: string[] = [];
    beforeEach(() => {
        logged.length = 0;
        for (const level of ['debug', 'info', 'warn', 'error'] as const) {
            jest.spyOn(pinoInstance, level).mockImplementation(((obj: unknown, msg?: string) => {
                logged.push(JSON.stringify([obj, msg]));
            }) as never);
        }
        clearAllRateLimits();
    });
    afterEach(() => {
        jest.restoreAllMocks();
        delete process.env.RATE_LIMIT_ENABLED;
    });

    it('stamps the incoming x-request-id on the response', async () => {
        const handler = withApiErrorHandling(async () => NextResponse.json({ ok: true }));
        const res = await handler(req('GET', undefined, { 'x-request-id': 'abc-123' }), {});
        expect(res.headers.get('x-request-id')).toBe('abc-123');
    });

    it('replaces a request id that is not in the safe shape', async () => {
        const handler = withApiErrorHandling(async () => NextResponse.json({ ok: true }));
        const res = await handler(req('GET', undefined, { 'x-request-id': '<script>alert(1)</script>' }), {});
        expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('shapes a thrown AppError into the envelope', async () => {
        const handler = withApiErrorHandling(async () => {
            throw new NotFoundError('No such book');
        });
        const res = await handler(req(), {});
        expect(res.status).toBe(404);
        const body = await res.json();
        expect(body.error).toMatchObject({ code: 'NOT_FOUND', message: 'No such book' });
        expect(body.error.requestId).toBe(res.headers.get('x-request-id'));
    });

    it('never logs the request body, on success or on failure', async () => {
        const ok = withApiErrorHandling(async (r: NextRequest) => {
            await r.json();
            return NextResponse.json({ ok: true });
        });
        const failing = withApiErrorHandling(async (r: NextRequest) => {
            await r.json();
            throw new Error('boom');
        });
        await ok(req('POST', { answer: AUTHOR_TEXT }), {});
        const res = await failing(req('POST', { answer: AUTHOR_TEXT }), {});
        expect(res.status).toBe(500);
        expect(logged.length).toBeGreaterThan(0);
        expect(logged.join('\n')).not.toContain('lighthouse keeper');
    });

    it('rate-limits mutations at API_MUTATION_LIMIT per IP when enabled', async () => {
        process.env.RATE_LIMIT_ENABLED = '1';
        const handler = withApiErrorHandling(async () => NextResponse.json({ ok: true }));
        for (let i = 0; i < API_MUTATION_LIMIT.maxAttempts; i++) {
            expect((await handler(req('POST', {}), {})).status).toBe(200);
        }
        const blocked = await handler(req('POST', {}), {});
        expect(blocked.status).toBe(429);
        expect(blocked.headers.get('Retry-After')).toBeTruthy();
        expect(blocked.headers.get('x-request-id')).toBeTruthy();
        // GETs are not the mutation tier's.
        expect((await handler(req('GET'), {})).status).toBe(200);
        // Another IP has its own budget.
        expect((await handler(req('POST', {}, { 'x-forwarded-for': '198.51.100.9' }), {})).status).toBe(200);
    });

    it('is bypassed under test unless the suite opts in', async () => {
        const handler = withApiErrorHandling(async () => NextResponse.json({ ok: true }));
        for (let i = 0; i < API_MUTATION_LIMIT.maxAttempts + 5; i++) {
            expect((await handler(req('POST', {}), {})).status).toBe(200);
        }
    });

    it('rateLimit: false opts a route out', async () => {
        process.env.RATE_LIMIT_ENABLED = '1';
        const handler = withApiErrorHandling(async () => NextResponse.json({ ok: true }), { rateLimit: false });
        for (let i = 0; i < API_MUTATION_LIMIT.maxAttempts + 5; i++) {
            expect((await handler(req('POST', {}), {})).status).toBe(200);
        }
    });

    it('keys the budget on the user when the route resolves one', async () => {
        process.env.RATE_LIMIT_ENABLED = '1';
        let user = 'u1';
        const handler = withApiErrorHandling(async () => NextResponse.json({ ok: true }), {
            rateLimit: { config: { maxAttempts: 2, windowMs: 60_000 }, scope: 'test', getUserId: () => user },
        });
        expect((await handler(req('POST', {}), {})).status).toBe(200);
        expect((await handler(req('POST', {}), {})).status).toBe(200);
        expect((await handler(req('POST', {}), {})).status).toBe(429);
        user = 'u2';
        expect((await handler(req('POST', {}), {})).status).toBe(200);
    });
});

describe('Retry-After on a thrown 429 (7.H-b)', () => {
    it('reads the wait a refusal names, in whole seconds, at least 1; nothing otherwise', () => {
        expect(retryAfterSecondsOf(new RateLimitedError('x', { reason: 'STREAM_CAPACITY', retryAfterSeconds: 5 }))).toBe(5);
        expect(retryAfterSecondsOf(new RateLimitedError('x', { reason: 'MODEL_RATE_LIMITED', retryAfterMs: 1_200 }))).toBe(2);
        expect(retryAfterSecondsOf(new RateLimitedError('x', { retryAfterMs: 10 }))).toBe(1);
        expect(retryAfterSecondsOf(new RateLimitedError('x', { reason: 'SOMETHING' }))).toBeNull();
        expect(retryAfterSecondsOf(new RateLimitedError('x', { retryAfterSeconds: Number.NaN }))).toBeNull();
        expect(retryAfterSecondsOf(new ConflictError('x', { retryAfterSeconds: 5 }))).toBeNull();
    });

    it('sets the header on the response, and leaves it off every other error', async () => {
        const refused = await withApiErrorHandling(async () => {
            throw new RateLimitedError('busy', { reason: 'STREAM_CAPACITY', retryAfterSeconds: 5 });
        })(req('GET'), {});
        expect(refused.status).toBe(429);
        expect(refused.headers.get('retry-after')).toBe('5');
        const other = await withApiErrorHandling(async () => {
            throw new ConflictError('no');
        })(req('GET'), {});
        expect(other.headers.get('retry-after')).toBeNull();
    });
});

describe('the mutation budget is per (address, signed-in user) (audit A-79)', () => {
    /** A session cookie the proxy and the wrapper both read (`getToken`), for `userId`. */
    async function cookieFor(userId: string): Promise<string> {
        return `next-auth.session-token=${await encode({ token: { userId, sub: userId }, secret: authSecret() })}`;
    }
    beforeEach(() => {
        clearAllRateLimits();
        process.env.RATE_LIMIT_ENABLED = '1';
    });
    afterEach(() => {
        delete process.env.RATE_LIMIT_ENABLED;
    });

    it('gives each signed-in person behind one address their own budget, and anonymous traffic one shared bucket', async () => {
        const handler = withApiErrorHandling(async () => NextResponse.json({ ok: true }));
        const ada = { cookie: await cookieFor('user-ada') };
        const cal = { cookie: await cookieFor('user-cal') };
        for (let i = 0; i < API_MUTATION_LIMIT.maxAttempts; i++) {
            expect((await handler(req('POST', {}, ada), {})).status).toBe(200);
        }
        expect((await handler(req('POST', {}, ada), {})).status).toBe(429);
        // A co-author on the same network is untouched by Ada's saves…
        expect((await handler(req('POST', {}, cal), {})).status).toBe(200);
        // …and so is the address's anonymous bucket, which is one bucket for everybody signed out.
        for (let i = 0; i < API_MUTATION_LIMIT.maxAttempts; i++) {
            expect((await handler(req('POST', {}, i % 2 ? { cookie: 'next-auth.session-token=not-a-token' } : {}), {})).status).toBe(200);
        }
        expect((await handler(req('POST', {}), {})).status).toBe(429);
    });

    it('a route that names its actor keeps it: `getUserId: () => null` keys on the address alone', async () => {
        const handler = withApiErrorHandling(async () => NextResponse.json({ ok: true }), {
            rateLimit: { config: { maxAttempts: 1, windowMs: 60_000 }, scope: 'per-address', getUserId: () => null },
        });
        expect((await handler(req('POST', {}, { cookie: await cookieFor('user-ada') }), {})).status).toBe(200);
        expect((await handler(req('POST', {}, { cookie: await cookieFor('user-cal') }), {})).status).toBe(429);
    });
});

describe('the cross-origin check on state-changing requests (audit A-123)', () => {
    const APP = 'https://app.example';
    beforeEach(() => {
        process.env.APP_URL = APP;
        clearAllRateLimits();
    });
    afterEach(() => {
        delete process.env.APP_URL;
        delete process.env.RATE_LIMIT_ENABLED;
    });

    const ran = jest.fn();
    const handler = withApiErrorHandling(async () => {
        ran();
        return NextResponse.json({ ok: true });
    });
    beforeEach(() => ran.mockClear());

    async function reasonOf(res: Response): Promise<unknown> {
        return ((await res.json()) as { error: { details?: { reason?: unknown } } }).error.details?.reason;
    }

    it.each([
        ['a same-site sibling host', { 'sec-fetch-site': 'same-site', origin: 'https://staging.app.example' }],
        ['another site', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }],
        ['a navigation the person did not make from here', { 'sec-fetch-site': 'none' }],
        ['an old browser naming another origin', { origin: 'https://staging.app.example' }],
        ['an opaque origin', { origin: 'null' }],
    ])('refuses %s, before the handler runs, with a named 403', async (_label, headers) => {
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
            const res = await handler(req(method, {}, headers), {});
            expect(res.status).toBe(403);
            expect(await reasonOf(res)).toBe(CROSS_ORIGIN_REFUSED);
        }
        expect(ran).not.toHaveBeenCalled();
    });

    it('serves this origin, a request no browser sent, and every read', async () => {
        expect((await handler(req('POST', {}, { 'sec-fetch-site': 'same-origin', origin: APP }), {})).status).toBe(200);
        // A same-origin form post under `no-referrer` names its origin `null`; the fetch site still says it is ours.
        expect((await handler(req('POST', {}, { 'sec-fetch-site': 'same-origin', origin: 'null' }), {})).status).toBe(200);
        expect((await handler(req('POST', {}, { origin: APP }), {})).status).toBe(200);
        // No header at all: a server, a mail client, curl, the test suites.
        expect((await handler(req('POST', {}), {})).status).toBe(200);
        // A read changes nothing, wherever it came from.
        expect((await handler(req('GET', undefined, { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }), {})).status).toBe(200);
        expect(ran).toHaveBeenCalledTimes(5);
    });

    it("compares the Origin with the deployment's own address, never the request's host", async () => {
        // The request reached the app as http://localhost (behind the proxy); the browser's origin is APP_URL's.
        expect((await handler(req('POST', {}, { origin: 'http://localhost' }), {})).status).toBe(403);
        delete process.env.APP_URL;
        // With no APP_URL (development), the request's own origin is the deployment's.
        expect((await handler(req('POST', {}, { origin: 'http://localhost' }), {})).status).toBe(200);
    });

    it('lets a route that must be called cross-site opt out (`crossOrigin: CROSS_ORIGIN_ALLOWED`)', async () => {
        const webhook = withApiErrorHandling(async () => NextResponse.json({ received: true }), { crossOrigin: CROSS_ORIGIN_ALLOWED });
        expect((await webhook(req('POST', {}, { 'sec-fetch-site': 'cross-site', origin: 'https://hooks.example' }), {})).status).toBe(200);
    });

    it('opts nothing out for a value that is not the symbol itself: another symbol, its description (fs review, tests-4)', async () => {
        // the review's own plants (a key built from a template, a JSON.parse result) are tests/guards/cross-origin-exemptions.test.ts's
        const spelt: ReadonlyArray<readonly [string, ApiWrapperOptions]> = [
            ['a symbol of the same description', { crossOrigin: Symbol('cross-origin-allowed') } as unknown as ApiWrapperOptions],
            ['a registered symbol', { crossOrigin: Symbol.for('cross-origin-allowed') } as unknown as ApiWrapperOptions],
            ['the symbol’s own description', { crossOrigin: CROSS_ORIGIN_ALLOWED.description } as unknown as ApiWrapperOptions],
        ];
        for (const [what, options] of spelt) {
            const route = withApiErrorHandling(async () => {
                ran();
                return NextResponse.json({ ok: true });
            }, options);
            const res = await route(req('POST', {}, { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }), {});
            expect([what, res.status, await reasonOf(res)]).toEqual([what, 403, CROSS_ORIGIN_REFUSED]);
        }
        expect(ran).not.toHaveBeenCalled();
    });

    it("spends nobody's budget: a forged request is refused before the mutation tier counts it", async () => {
        process.env.RATE_LIMIT_ENABLED = '1';
        for (let i = 0; i < API_MUTATION_LIMIT.maxAttempts + 5; i++) {
            expect((await handler(req('POST', {}, { 'sec-fetch-site': 'cross-site' }), {})).status).toBe(403);
        }
        expect((await handler(req('POST', {}, { 'sec-fetch-site': 'same-origin' }), {})).status).toBe(200);
    });

    it('isCrossOriginMutation reads the fetch site first, then the Origin, in any case', () => {
        const at = (method: string, headers: Record<string, string>) => isCrossOriginMutation({ method, headers: new Headers(headers) }, () => APP);
        expect(at('post', { 'sec-fetch-site': 'Same-Origin' })).toBe(false);
        expect(at('POST', { 'sec-fetch-site': 'same-site', origin: APP })).toBe(true);
        expect(at('POST', { origin: APP.toUpperCase() })).toBe(false);
        expect(at('HEAD', { 'sec-fetch-site': 'cross-site' })).toBe(false);
        expect(at('OPTIONS', { origin: 'https://evil.example' })).toBe(false);
        const appOrigin = jest.fn(() => APP);
        isCrossOriginMutation({ method: 'POST', headers: new Headers({ 'sec-fetch-site': 'cross-site' }) }, appOrigin);
        isCrossOriginMutation({ method: 'POST', headers: new Headers() }, appOrigin);
        // The deployment's address is read only when an Origin alone decides.
        expect(appOrigin).not.toHaveBeenCalled();
    });
});
