/**
 * Where an explained fact comes from (reasoning roadmap I4.H, the residual of the explanation): the read the Continuity
 * page makes of a pair's facts returns, beside each statement, its source — a bible entry, a relation, a source file
 * (the book's or the series'), a manuscript scene, the author's resolution — through ONE read with its relations,
 * under row-level security and the book scope. Names only: no field value, quote or note.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { ContinuityFactRepository } from '@/app-layer/repositories/continuity.repository';
import { memberContext } from '@/app-layer/member-context';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createBook } from '@/app-layer/usecases/books';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { seedSelection } from '../helpers/continuity';
import { seedSourceLibrary } from '../helpers/sources';
import { createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

let owner: WorkspaceRequestContext;
let bookId: string;
let adaId: string;
let bibleFactId: string;
let bookSourceFactId: string;
let seriesSourceFactId: string;

const read = (ctx: WorkspaceRequestContext, ids: string[]) => runInWorkspaceContext(ctx, (db) => ContinuityFactRepository.liveStatements(db, ctx.workspaceId, ids));

beforeAll(async () => {
    owner = workspaceCtx(await createAccount({ workspaceName: 'Sourced' }));
    bookId = (await createBook(owner, { title: 'Sourced' })).id;
    adaId = (await seedSelection(owner, bookId, 'Ada')).elementId;
    const { bookSourceId, seriesSourceId } = await seedSourceLibrary(owner, bookId, 'Quill');
    const ids = await runWithoutRls({ reason: 'test' }, async (db) => ({
        bible: (await db.storyFact.findFirstOrThrow({ where: { bookId, elementId: adaId, sourceKind: 'BIBLE_VERSION', supersededAt: null }, select: { id: true } })).id,
        book: (await db.storyFact.findFirstOrThrow({ where: { sourceId: bookSourceId, supersededAt: null }, select: { id: true } })).id,
        series: (await db.storyFact.findFirstOrThrow({ where: { sourceId: seriesSourceId, supersededAt: null }, select: { id: true } })).id,
    }));
    bibleFactId = ids.bible;
    bookSourceFactId = ids.book;
    seriesSourceFactId = ids.series;
}, 180_000);

it('names a bible fact by its entry, and a source fact by its file and library', async () => {
    const facts = await read(owner, [bibleFactId, bookSourceFactId, seriesSourceFactId]);
    expect(facts.get(bibleFactId)?.source).toEqual({ kind: 'ELEMENT', elementId: adaId, name: 'Ada' });
    // The file name is stored encrypted: the read returns it decrypted, as the Sources page shows it.
    expect(facts.get(bookSourceFactId)?.source).toEqual({ kind: 'SOURCE', filename: 'draft-Quill.txt', series: false });
    expect(facts.get(seriesSourceFactId)?.source).toEqual({ kind: 'SOURCE', filename: 'book-one-Quill.txt', series: true });
    for (const f of facts.values()) expect(typeof f.statement).toBe('string');
});

it('asks nothing for no ids, and leaves out an id it cannot see', async () => {
    expect((await read(owner, [])).size).toBe(0);
    expect((await read(owner, ['c' + 'x'.repeat(24)])).size).toBe(0);
});

it('another workspace reads none of these facts, nor their sources', async () => {
    const stranger = workspaceCtx(await createAccount({ workspaceName: 'Elsewhere' }));
    expect((await read(stranger, [bibleFactId, bookSourceFactId, seriesSourceFactId])).size).toBe(0);
});

it('a collaborator granted another book reads none of this book\'s facts; the owner reads them (control)', async () => {
    const otherBook = (await createBook(owner, { title: 'Other' })).id;
    const email = uniqueEmail('sourced');
    const account = await createAccount({ email });
    const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds: [otherBook] }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
    const m = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: account.userId }, select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } } });
    const coAuthor = memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
    expect((await read(coAuthor, [bibleFactId, bookSourceFactId])).size).toBe(0);
    expect((await read(owner, [bibleFactId, bookSourceFactId])).size).toBe(2);
});
