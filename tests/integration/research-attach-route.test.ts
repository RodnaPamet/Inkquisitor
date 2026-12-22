/**
 * The research attach route against a real PostgreSQL (Phase 2.6; issue #41 item 4): a file's name is author text, so
 * it travels in the `x-source-filename` header, percent-encoded, as the source library's does, and never in the URL,
 * whose query string reaches request spans and access logs. A name sent in the query is not read.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));
// The route scans with ClamAV, which a test machine does not run; the scan is not what is under test here.
jest.mock('@/lib/storage/av-scan', () => ({
    ...jest.requireActual('@/lib/storage/av-scan'),
    scanBuffer: async () => ({ status: 'CLEAN', engine: 'test', durationMs: 1 }),
}));

import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createResearchBrief } from '@/app-layer/usecases/research-briefs';
import { listResearchBriefs } from '@/app-layer/usecases/research-pages';
import { POST } from '@/app/api/w/[workspaceSlug]/books/[bookId]/research/briefs/[briefId]/sources/route';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(async () => {
    await prisma.$disconnect();
});

async function setup() {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const bookId = (await createBook(ctx, { title: 'The Mews' })).id;
    const brief = await createResearchBrief(ctx, bookId, { question: 'How did medieval falconers train hawks?', purpose: 'A falconer in my story.', depth: 'QUICK' });
    session.userId = owner.userId;
    return { ctx, bookId, briefId: brief.id, slug: owner.workspaceSlug };
}

function attach(at: { slug: string; bookId: string; briefId: string }, query: string, headers: Record<string, string>) {
    const params = { workspaceSlug: at.slug, bookId: at.bookId, briefId: at.briefId };
    const url = `http://localhost/api/w/${at.slug}/books/${at.bookId}/research/briefs/${at.briefId}/sources${query}`;
    return POST(new NextRequest(url, { method: 'POST', headers: { 'content-type': 'text/plain', 'x-forwarded-for': '198.51.100.82', ...headers }, body: 'Falconers kept hawks hooded in the dark.' }), {
        params: Promise.resolve(params),
    });
}

afterEach(() => {
    session.userId = null;
});

describe('the research attach route', () => {
    it('reads the file name from the x-source-filename header, decoded and stored', async () => {
        const at = await setup();
        const res = await attach(at, '', { 'x-source-filename': encodeURIComponent('Mira poisons the king, ch 12.txt') });
        expect(res.status).toBe(201);
        expect((await res.json()).source.filename).toBe('Mira poisons the king, ch 12.txt');
        const { briefs } = await listResearchBriefs(at.ctx, at.bookId);
        expect(briefs[0].sources.map((s) => s.filename)).toEqual(['Mira poisons the king, ch 12.txt']);
    });

    it('never reads a name from the URL: a query string is ignored, and a file sent without the header is named by default', async () => {
        const at = await setup();
        const res = await attach(at, '?filename=leaked-from-the-url.txt', {});
        expect(res.status).toBe(201);
        expect((await res.json()).source.filename).toBe('source.txt');
    });

    it('a malformed header is no name at all, never a 500', async () => {
        const at = await setup();
        const res = await attach(at, '', { 'x-source-filename': '%E0%A4%A' });
        expect(res.status).toBe(201);
        expect((await res.json()).source.filename).toBe('source.txt');
    });
});
