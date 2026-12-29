/**
 * Element names never travel in a request URL (audit A-117; rule 4: author text is private data everywhere but the
 * model's fenced input). A URL is not private: Next's own request span records `http.target` with its query string,
 * and a proxy's access log the URI. Two ways it did:
 *
 *   - the board's "show more" cursor was the last row's name in base64 (`?after=`): it is now SEALED for its
 *     workspace and book, so it reads as noise, and a cursor of another book, or a changed one, does not open;
 *   - the pickers sent what the author typed as `?q=`: the list's GET now refuses a `q` (400 `QUERY_IN_URL`), and
 *     the search is the body of POST `…/elements/page`.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { BOARD_ENTRIES_PER_KIND, getBookBoard, listElements } from '@/app-layer/usecases/bible-elements';
import { createBook } from '@/app-layer/usecases/books';
import { GET as listRoute } from '@/app/api/w/[workspaceSlug]/books/[bookId]/elements/route';
import { POST as pageRoute } from '@/app/api/w/[workspaceSlug]/books/[bookId]/elements/page/route';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const SECRET = 'Mira Blackwood (secret twin)';

let owner: Awaited<ReturnType<typeof createAccount>>;
let ctx: ReturnType<typeof workspaceCtx>;
let bookId: string;
let otherBookId: string;

beforeAll(async () => {
    owner = await createAccount();
    session.userId = owner.userId;
    ctx = workspaceCtx(owner);
    bookId = (await createBook(ctx, { title: 'Names' })).id;
    otherBookId = (await createBook(ctx, { title: 'Other' })).id;
    // The secret name is the LAST of the first page, so the cursor names it.
    const names = Array.from({ length: BOARD_ENTRIES_PER_KIND - 1 }, (_, i) => `Aaron ${String(i).padStart(2, '0')}`).concat([SECRET, 'Zed', 'Zora']);
    await prisma.bibleElement.createMany({
        data: names.map((name, i) => ({ workspaceId: owner.workspaceId, bookId, kind: 'CHARACTER' as const, name, slug: `c-${i}` })),
    });
});

/** Every way a cursor could still carry the name a reader could recover without the key. */
function carriesName(cursor: string): boolean {
    const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
    return cursor.includes(SECRET) || decoded.includes(SECRET) || decoded.includes('Mira');
}

const request = (path: string, init: { method?: string; body?: unknown } = {}) =>
    new NextRequest(`http://localhost/api/w/${owner.workspaceSlug}/books/${bookId}${path}`, {
        method: init.method ?? 'GET',
        headers: { 'x-forwarded-for': '198.51.100.41', ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
const params = () => ({ params: Promise.resolve({ workspaceSlug: owner.workspaceSlug, bookId }) });

describe('the page cursor', () => {
    it('names its place without its name, and still continues the list from it', async () => {
        const board = (await getBookBoard(ctx, bookId)).kinds;
        const characters = board.find((k) => k.kind === 'CHARACTER')!;
        expect(characters.entries.at(-1)!.name).toBe(SECRET);
        const cursor = characters.nextCursor!;
        expect(carriesName(cursor)).toBe(false);
        const next = await listElements(ctx, bookId, { kind: 'CHARACTER', after: cursor });
        expect(next.elements.map((e) => e.name)).toEqual(['Zed', 'Zora']);

        const first = await listElements(ctx, bookId, { kind: 'CHARACTER', take: BOARD_ENTRIES_PER_KIND });
        expect(first.elements.at(-1)!.name).toBe(SECRET);
        expect(carriesName(first.nextCursor!)).toBe(false);
    });

    it('opens only for the book and workspace it was given for, and not changed in transit', async () => {
        const cursor = (await listElements(ctx, bookId, { kind: 'CHARACTER', take: 3 })).nextCursor!;
        await expect(listElements(ctx, otherBookId, { kind: 'CHARACTER', after: cursor })).rejects.toMatchObject({ details: { reason: 'CURSOR_INVALID' } });
        const stranger = workspaceCtx(await createAccount());
        const theirs = (await createBook(stranger, { title: 'Theirs' })).id;
        await expect(listElements(stranger, theirs, { after: cursor })).rejects.toMatchObject({ details: { reason: 'CURSOR_INVALID' } });
        const flipped = `${cursor.slice(0, 20)}${cursor[20] === 'A' ? 'B' : 'A'}${cursor.slice(21)}`;
        await expect(listElements(ctx, bookId, { after: flipped })).rejects.toMatchObject({ details: { reason: 'CURSOR_INVALID' } });
        // The base64 of the name and id, which the cursor used to be, is no cursor at all.
        const old = Buffer.from(JSON.stringify([SECRET, 'x']), 'utf8').toString('base64url');
        await expect(listElements(ctx, bookId, { after: old })).rejects.toMatchObject({ details: { reason: 'CURSOR_INVALID' } });
    });
});

describe('the name search', () => {
    it('is refused in the list’s address, 400 QUERY_IN_URL, and answered from the page route’s body', async () => {
        const refused = await listRoute(request(`/elements?kind=CHARACTER&q=${encodeURIComponent('Mira')}`), params());
        expect(refused.status).toBe(400);
        expect((await refused.json()).error.details).toMatchObject({ reason: 'QUERY_IN_URL' });

        const page = await pageRoute(request('/elements/page', { method: 'POST', body: { kinds: ['CHARACTER'], q: 'mira', take: 5 } }), params());
        expect(page.status).toBe(200);
        const body = (await page.json()) as { elements: Array<{ name: string }>; nextCursor: string | null };
        expect(body.elements.map((e) => e.name)).toEqual([SECRET]);

        // The list's GET still pages without a search.
        const listed = await listRoute(request('/elements?kind=CHARACTER&take=2'), params());
        expect(listed.status).toBe(200);
    });
});
