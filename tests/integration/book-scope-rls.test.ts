/**
 * The database backstop for a collaborator's book scope (issue #111; Phase 7.3, D46).
 *
 * The application holds a collaborator to its granted books (`getWorkspaceCtx`, `requireBook` and its siblings). This
 * suite proves the DATABASE holds it too: a usecase that forgot to ask — modelled here by calling the repositories
 * and the transaction client directly, inside the collaborator's own `runInWorkspaceContext` — reads nothing of an
 * ungranted book and cannot write into one, while a full member, a job acting for the workspace, a share link and the
 * series library are exactly as before. The per-table proof (every book-scoped table, from the schema) is in
 * tests/integration/rls-coverage.test.ts.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { ALL_BOOKS_SCOPE, bookScopeSetting, runInWorkspaceContext, type WorkspaceScope } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { memberContext } from '@/app-layer/member-context';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { createShareLink, openShareLink } from '@/app-layer/usecases/share-links';
import { getElement } from '@/app-layer/usecases/bible-elements';
import { deleteBook } from '@/app-layer/usecases/books';
import { purgeDeletedBooks } from '@/app-layer/usecases/book-purge';
import { seedBible, type SeededBible } from '../helpers/bible';
import { seedSourceLibrary } from '../helpers/sources';
import { withTempStorageRoot } from '../helpers/exports';
import { createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

const restoreStorageRoot = withTempStorageRoot('ink-book-scope-');

afterAll(async () => {
    restoreStorageRoot();
    await prisma.$disconnect();
});

let owner: WorkspaceRequestContext;
let granted: SeededBible;
let other: SeededBible;
let coAuthor: WorkspaceRequestContext;

/** A CO_AUTHOR on `bookIds`, made through the product's own invitation and redemption, its context as the gate builds it. */
async function collaborator(bookIds: string[]): Promise<WorkspaceRequestContext> {
    const email = uniqueEmail('book-scope');
    const account = await createAccount({ email });
    const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
    const m = await prisma.workspaceMembership.findFirstOrThrow({
        where: { workspaceId: owner.workspaceId, userId: account.userId },
        select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
    });
    return memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
}

/** What a scope sees of the workspace's books, by raw SQL with no filter of its own. */
async function booksSeenBy(scope: WorkspaceScope): Promise<string[]> {
    const rows = await runInWorkspaceContext(scope, (db) => db.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Book" ORDER BY "id"`);
    return rows.map((r) => r.id);
}

beforeAll(async () => {
    owner = workspaceCtx(await createAccount({ workspaceName: 'Book scope' }));
    granted = await seedBible(owner, 'granted');
    other = await seedBible(owner, 'other');
    await seedSourceLibrary(owner, granted.bookId, 'granted');
    coAuthor = await collaborator([granted.bookId]);
    expect(coAuthor.bookScope).toEqual([granted.bookId]);
}, 60_000);

describe('a collaborator context whose usecase forgot to ask the scope', () => {
    it('reads nothing of an ungranted book through a repository that takes an id', async () => {
        const seen = await runInWorkspaceContext(coAuthor, async (db) => ({
            book: await BookRepository.find(db, coAuthor.workspaceId, other.bookId),
            element: await BibleElementRepository.find(db, coAuthor.workspaceId, other.bookId, other.characterId),
            // The read the issue names: by id across the workspace, no book named at all.
            byIdAlone: await BibleElementRepository.findInWorkspace(db, coAuthor.workspaceId, other.characterId),
            ownElement: await BibleElementRepository.findInWorkspace(db, coAuthor.workspaceId, granted.characterId),
        }));
        expect(seen.book).toBeNull();
        expect(seen.element).toBeNull();
        expect(seen.byIdAlone).toBeNull();
        expect(seen.ownElement?.id).toBe(granted.characterId);
    });

    it('reads nothing of it through the transaction client either: rows with a bookId and rows reached through a parent', async () => {
        const seen = await runInWorkspaceContext(coAuthor, async (db) => ({
            elementBooks: [...new Set((await db.bibleElement.findMany({ where: { workspaceId: coAuthor.workspaceId }, select: { bookId: true }, take: 100 })).map((e) => e.bookId))],
            // BibleField has no bookId: its element's book decides.
            otherFields: await db.bibleField.count({ where: { elementId: other.characterId } }),
            ownFields: await db.bibleField.count({ where: { elementId: granted.characterId } }),
            otherRelationFields: await db.bibleRelationField.count({ where: { relationId: other.relationId } }),
            otherVersions: await db.bibleEntryVersion.count({ where: { bookId: other.bookId } }),
            raw: await db.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "BibleElement" WHERE "bookId" = ${other.bookId}`,
        }));
        expect(seen.elementBooks).toEqual([granted.bookId]);
        expect(seen.otherFields).toBe(0);
        expect(seen.ownFields).toBeGreaterThan(0);
        expect(seen.otherRelationFields).toBe(0);
        expect(seen.otherVersions).toBe(0);
        expect(seen.raw[0].n).toBe(0);
    });

    it('cannot write into an ungranted book: an insert is refused by row-level security, an update or delete touches nothing', async () => {
        await expect(
            runInWorkspaceContext(coAuthor, (db) =>
                db.bibleElement.create({ data: { workspaceId: coAuthor.workspaceId, bookId: other.bookId, kind: 'CHARACTER', name: 'Intruder', slug: `intruder-${randomUUID()}` } }),
            ),
        ).rejects.toThrow(/row-level security/);
        await expect(
            runInWorkspaceContext(coAuthor, (db) => db.bibleField.create({ data: { workspaceId: coAuthor.workspaceId, elementId: other.characterId, key: 'wound', value: '"x"', order: 0 } })),
        ).rejects.toThrow(/row-level security/);
        // Moving a granted row into the other book is refused too (WITH CHECK on the new row).
        await expect(
            runInWorkspaceContext(coAuthor, (db) => db.$executeRaw`UPDATE "BibleElement" SET "bookId" = ${other.bookId} WHERE "id" = ${granted.factionId}`),
        ).rejects.toThrow(/row-level security/);
        const touched = await runInWorkspaceContext(coAuthor, async (db) => ({
            updated: (await db.book.updateMany({ where: { id: other.bookId }, data: { title: 'Taken' } })).count,
            deleted: (await db.bibleField.deleteMany({ where: { elementId: other.characterId } })).count,
        }));
        expect(touched).toEqual({ updated: 0, deleted: 0 });
        const after = await prisma.book.findUniqueOrThrow({ where: { id: other.bookId }, select: { title: true } });
        expect(after.title).toBe('Book other');
        expect(await prisma.bibleField.count({ where: { elementId: other.characterId } })).toBeGreaterThan(0);
    });

    it('still reaches its granted book through the usecases, and the series library (bookId NULL) as before', async () => {
        expect((await getElement(coAuthor, granted.bookId, granted.characterId)).id).toBe(granted.characterId);
        const series = await runInWorkspaceContext(coAuthor, async (db) => ({
            libraries: await db.sourceLibrary.count({ where: { workspaceId: coAuthor.workspaceId, bookId: null } }),
            sources: await db.source.count({ where: { workspaceId: coAuthor.workspaceId, library: { bookId: null } } }),
            chunks: await db.sourceChunk.count({ where: { workspaceId: coAuthor.workspaceId, source: { library: { bookId: null } } } }),
        }));
        expect(series.libraries).toBe(1);
        expect(series.sources).toBeGreaterThan(0);
        expect(series.chunks).toBeGreaterThan(0);
    });

    it('a collaborator with no grant reaches no book (zero is never everything)', async () => {
        const none = memberContext(
            { requestId: randomUUID(), userId: coAuthor.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug },
            { role: 'EDITOR', collaboratorKind: 'CO_AUTHOR', bookGrants: [] },
        );
        expect(none.bookScope).toEqual([]);
        expect(await booksSeenBy(none)).toEqual([]);
    });
});

describe('everyone else is as before', () => {
    it('a full member sees every book', async () => {
        expect(await booksSeenBy(owner)).toEqual([granted.bookId, other.bookId].sort());
    });

    it("a job's context (no book scope, as every dispatcher builds it) sees every book, and a job's work across books runs", async () => {
        expect(await booksSeenBy({ workspaceId: owner.workspaceId, requestId: randomUUID() })).toEqual([granted.bookId, other.bookId].sort());
        // The daily purge acts on a book no collaborator holds, in its own context.
        const spare = await seedBible(owner, 'spare');
        await deleteBook(owner, spare.bookId);
        await prisma.book.update({ where: { id: spare.bookId }, data: { deletedAt: new Date(Date.now() - 31 * 86_400_000) } });
        await purgeDeletedBooks();
        expect(await prisma.book.count({ where: { id: spare.bookId } })).toBe(0);
    });

    it('a share link opens its book, whichever book it is (its context is scoped to that book)', async () => {
        for (const book of [granted, other]) {
            const { url } = await createShareLink(owner, book.bookId, { subject: 'BIBLE' });
            const view = await openShareLink(randomUUID(), url.split('#t=')[1]);
            expect(view.subject).toBe('BIBLE');
            if (view.subject !== 'BIBLE') continue;
            expect(view.elements.length).toBeGreaterThan(0);
        }
    });
});

describe('the setting', () => {
    it("binds '*' for a context with no scope, the ids for a scoped one, and '' for none", () => {
        expect(bookScopeSetting(null)).toBe(ALL_BOOKS_SCOPE);
        expect(bookScopeSetting(undefined)).toBe('*');
        expect(bookScopeSetting(['cla', 'clb'])).toBe('cla,clb');
        expect(bookScopeSetting([])).toBe('');
    });

    it('refuses an id that could widen the scope (the marker, a comma) rather than bind it', async () => {
        for (const bad of ['*', 'a,b', '', ' x']) expect(() => bookScopeSetting([bad])).toThrow(/not a book id/);
        await expect(booksSeenBy({ ...coAuthor, bookScope: [`${granted.bookId},${other.bookId}`] })).rejects.toThrow(/not a book id/);
    });

    it('a transaction that switched to app_user without the setting sees no book row (it fails closed)', async () => {
        const n = await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SET LOCAL ROLE app_user`;
            await tx.$executeRaw`SELECT set_config('app.workspace_id', ${owner.workspaceId}, true)`;
            return tx.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "Book"`;
        });
        expect(n[0].n).toBe(0);
    });
});
