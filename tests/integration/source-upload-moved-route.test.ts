/**
 * Where an upload was sent before owner decision 10 (the final review). The library's uploads moved to paths of their own
 * (`…/sources/upload`, `…/series/sources/upload`, outside the proxy), and the old `POST …/sources` was removed outright,
 * so a page loaded before the release posted there and got an empty 405, worded "That did not work" on every attempt
 * until it was reloaded. For one release the old POST answers a 307 to the upload's own path, the body unread: the
 * browser sends the file again there (a 307 keeps the method, the body and the name header), where it is admitted and
 * read. Against a real PostgreSQL, the route handlers called as Next calls them.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));
// The upload is scanned with ClamAV, which a test machine does not run; the scan is not what is under test here.
jest.mock('@/lib/storage/av-scan', () => ({
    ...jest.requireActual('@/lib/storage/av-scan'),
    scanBuffer: async () => ({ status: 'CLEAN', engine: 'test', durationMs: 1 }),
}));

import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { createBook, deleteBook } from '@/app-layer/usecases/books';
import { listBookSources, listSeriesSources } from '@/app-layer/usecases/source-library';
import { POST as oldBookPost } from '@/app/api/w/[workspaceSlug]/books/[bookId]/sources/route';
import { POST as oldSeriesPost } from '@/app/api/w/[workspaceSlug]/series/sources/route';
import { POST as bookUpload } from '@/app/api/w/[workspaceSlug]/books/[bookId]/sources/upload/route';
import { POST as seriesUpload } from '@/app/api/w/[workspaceSlug]/series/sources/upload/route';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(async () => {
    await prisma.$disconnect();
});

afterEach(() => {
    session.userId = null;
});

const FILE = 'Wren never learned to swim. The lock keeper taught her to float.';
const NAME = encodeURIComponent('Lock keeper notes, ch 3.txt');

/** An upload as the old page sent it, its body counting how often it is pulled: a redirected one reads none of it. */
function oldUpload(url: string, headers: Record<string, string> = {}): { req: NextRequest; pulls: () => number } {
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>(
        {
            pull(controller) {
                pulls++;
                controller.enqueue(new TextEncoder().encode(FILE));
                controller.close();
            },
        },
        { highWaterMark: 0 },
    );
    const req = new NextRequest(`http://localhost${url}`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain', 'content-length': String(new TextEncoder().encode(FILE).byteLength), 'x-source-filename': NAME, 'x-forwarded-for': '198.51.100.83', ...headers },
        body,
        duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);
    return { req, pulls: () => pulls };
}

/** The request the browser sends after the 307: the same method, headers and file, at the location. */
function followed(location: string): NextRequest {
    return new NextRequest(`http://localhost${location}`, { method: 'POST', headers: { 'content-type': 'text/plain', 'x-source-filename': NAME, 'x-forwarded-for': '198.51.100.83' }, body: FILE });
}

describe('an upload sent where uploads went before owner decision 10', () => {
    it('to a book’s library: a 307 to its upload path, the body unread and nothing written; followed, the file is read there', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const bookId = (await createBook(ctx, { title: 'The Lock Keeper' })).id;
        session.userId = owner.userId;
        const sent = oldUpload(`/api/w/${owner.workspaceSlug}/books/${bookId}/sources`);
        const res = await oldBookPost(sent.req, { params: Promise.resolve({ workspaceSlug: owner.workspaceSlug, bookId }) });
        expect(res.status).toBe(307);
        const location = res.headers.get('location');
        expect(location).toBe(`/api/w/${owner.workspaceSlug}/books/${bookId}/sources/upload`);
        expect(sent.pulls()).toBe(0);
        expect((await listBookSources(ctx, bookId)).sources).toEqual([]);
        // The browser sends it again to the location, where it is admitted and read as any upload.
        const read = await bookUpload(followed(location!), { params: Promise.resolve({ workspaceSlug: owner.workspaceSlug, bookId }) });
        expect(read.status).toBe(201);
        expect((await read.json()).source.filename).toBe('Lock keeper notes, ch 3.txt');
        expect((await listBookSources(ctx, bookId)).sources.map((s) => s.filename)).toEqual(['Lock keeper notes, ch 3.txt']);
    });

    it('to the series library: a 307 to its upload path, the body unread; followed, the file is read there', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        session.userId = owner.userId;
        const sent = oldUpload(`/api/w/${owner.workspaceSlug}/series/sources`);
        const res = await oldSeriesPost(sent.req, { params: Promise.resolve({ workspaceSlug: owner.workspaceSlug }) });
        expect([res.status, res.headers.get('location'), sent.pulls()]).toEqual([307, `/api/w/${owner.workspaceSlug}/series/sources/upload`, 0]);
        const read = await seriesUpload(followed(res.headers.get('location')!), { params: Promise.resolve({ workspaceSlug: owner.workspaceSlug }) });
        expect(read.status).toBe(201);
        expect((await listSeriesSources(ctx)).sources.map((s) => s.filename)).toEqual(['Lock keeper notes, ch 3.txt']);
    });

    it('sends nobody else on: signed out 401, a cross-site post 403, never a 307', async () => {
        const owner = await createAccount();
        const bookId = (await createBook(workspaceCtx(owner), { title: 'The Lock Keeper' })).id;
        const params = { params: Promise.resolve({ workspaceSlug: owner.workspaceSlug, bookId }) };
        const url = `/api/w/${owner.workspaceSlug}/books/${bookId}/sources`;
        expect((await oldBookPost(oldUpload(url).req, params)).status).toBe(401);
        session.userId = owner.userId;
        const crossSite = await oldBookPost(oldUpload(url, { 'sec-fetch-site': 'cross-site' }).req, params);
        expect([crossSite.status, crossSite.headers.get('location')]).toEqual([403, null]);
    });

    it('sends on only for a live book: a deleted book, or one the workspace does not hold, is the 404 every route under it answers, the body unread', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const bookId = (await createBook(ctx, { title: 'The Lock Keeper' })).id;
        await deleteBook(ctx, bookId);
        session.userId = owner.userId;
        for (const id of [bookId, 'cl0000000000000000000000x']) {
            const sent = oldUpload(`/api/w/${owner.workspaceSlug}/books/${id}/sources`);
            const res = await oldBookPost(sent.req, { params: Promise.resolve({ workspaceSlug: owner.workspaceSlug, bookId: id }) });
            expect([res.status, res.headers.get('location'), sent.pulls()]).toEqual([404, null, 0]);
        }
    });
});
