/**
 * The materials API's version numbers, through the routes (A-74): every one that reaches an Int column is bounded to
 * PostgreSQL's integer, so a number past it is a 400 the request schema refuses, never a query error answered 500.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

afterAll(() => prisma.$disconnect());

const PAST_INT4 = '99999999999';

function request(url: string, init: { method: string; body?: unknown }) {
    return new NextRequest(url, {
        method: init.method,
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.74' },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
}

describe('a version number past PostgreSQL’s integer is a 400 (A-74)', () => {
    it('?before on the book materials’ and the author bio’s version pages, and expectedVersion on a query letter', async () => {
        const account = await createAccount();
        session.userId = account.userId;
        const slug = account.workspaceSlug;
        const bookId = (await createBook(workspaceCtx(account), { title: 'Bounded' })).id;

        const materials = await import('@/app/api/w/[workspaceSlug]/books/[bookId]/materials/[kind]/versions/route');
        for (const before of [PAST_INT4, String(2 ** 31)]) {
            const res = await materials.GET(request(`http://localhost/api/w/${slug}/books/${bookId}/materials/synopsis/versions?before=${before}`, { method: 'GET' }), {
                params: Promise.resolve({ workspaceSlug: slug, bookId, kind: 'synopsis' }),
            });
            expect(res.status).toBe(400);
        }
        // The bound is the integer's, not lower: its largest value is a page like any other.
        const largest = await materials.GET(request(`http://localhost/api/w/${slug}/books/${bookId}/materials/synopsis/versions?before=${2 ** 31 - 1}`, { method: 'GET' }), {
            params: Promise.resolve({ workspaceSlug: slug, bookId, kind: 'synopsis' }),
        });
        expect(largest.status).toBe(200);

        const bio = await import('@/app/api/w/[workspaceSlug]/author-bio/versions/route');
        const bioRes = await bio.GET(request(`http://localhost/api/w/${slug}/author-bio/versions?before=${PAST_INT4}`, { method: 'GET' }), { params: Promise.resolve({ workspaceSlug: slug }) });
        expect(bioRes.status).toBe(400);

        const edit = await materials.POST(request(`http://localhost/api/w/${slug}/books/${bookId}/materials/synopsis/versions`, { method: 'POST', body: { baseVersion: 2 ** 31, items: [] } }), {
            params: Promise.resolve({ workspaceSlug: slug, bookId, kind: 'synopsis' }),
        });
        expect(edit.status).toBe(400);

        const variant = await import('@/app/api/w/[workspaceSlug]/books/[bookId]/materials/query-letters/[variantId]/route');
        const patched = await variant.PATCH(
            request(`http://localhost/api/w/${slug}/books/${bookId}/materials/query-letters/clvariantnotthere0000000`, { method: 'PATCH', body: { expectedVersion: 2 ** 31, agentName: 'An agent', personalLine: '' } }),
            { params: Promise.resolve({ workspaceSlug: slug, bookId, variantId: 'clvariantnotthere0000000' }) },
        );
        expect(patched.status).toBe(400);
    });
});
