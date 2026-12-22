/**
 * The request id on a route the proxy does not run for (owner decision 10). The proxy stamps `x-request-id` on every
 * request it forwards; an upload route is outside its matcher, so its requests carry the caller's id or none. The route
 * layer supplies one then: `withApiErrorHandling` chooses it (the caller's when it has the safe shape, a new one
 * otherwise), stamps it on the response, and the route's context (`getUserCtx`, `getWorkspaceCtx`) carries the SAME
 * id, so an audit row, a log line and the answer the author quotes name one request.
 */
jest.mock('@/auth', () => ({ auth: jest.fn(async () => ({ user: { id: 'user-1', email: 'author@example.test', name: 'Author' } })) }));
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn(async () => null) }));

import { NextRequest, NextResponse } from 'next/server';
import { getUserCtx } from '@/app-layer/context';
import { withApiErrorHandling } from '@/lib/errors/api';
import { getRequestId } from '@/lib/observability/context';

const handler = withApiErrorHandling(async (req: NextRequest) => {
    const ctx = await getUserCtx(req);
    return NextResponse.json({ ctx: ctx.requestId, logs: getRequestId() });
});

function post(headers: Record<string, string> = {}) {
    return new NextRequest('http://localhost/api/w/workspace-3fa9c1/books/b/sources/upload', { method: 'POST', headers });
}

describe('a route’s request id when the request carries none (an upload route: owner decision 10)', () => {
    it('is supplied by the route layer, and the context, the logs and the answer name the same one', async () => {
        const res = await handler(post(), {});
        const id = res.headers.get('x-request-id');
        expect(id).toMatch(/^[0-9a-f-]{36}$/);
        expect(await res.json()).toEqual({ ctx: id, logs: id });
    });

    it('is the caller’s own when it has the safe shape, everywhere', async () => {
        const res = await handler(post({ 'x-request-id': 'req-42.a' }), {});
        expect(res.headers.get('x-request-id')).toBe('req-42.a');
        expect(await res.json()).toEqual({ ctx: 'req-42.a', logs: 'req-42.a' });
    });

    it('replaces one that is not, everywhere alike', async () => {
        const res = await handler(post({ 'x-request-id': 'two words' }), {});
        const id = res.headers.get('x-request-id');
        expect(id).toMatch(/^[0-9a-f-]{36}$/);
        expect(await res.json()).toEqual({ ctx: id, logs: id });
    });
});
