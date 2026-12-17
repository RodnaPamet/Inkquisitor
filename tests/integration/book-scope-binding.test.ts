/**
 * A collaborator's book scope, as the context states it and as `runInWorkspaceContext` binds it (issue #111; Phase
 * 7.3, D46). Deploy 1 of two: the scope is REQUIRED and typed, built from the membership the DATABASE holds, checked
 * again before any transaction opens, and bound beside the workspace as `app.book_scope` and `app.user_id`. The
 * policies that read those settings are deploy 2 (the migration `20261219120000_book_scope_backstop`); this suite
 * needs none of them, so it holds on the release before them too.
 */
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/db';
import { jobScope, runInWorkspaceContext, type WorkspaceScope } from '@/lib/db/rls-middleware';
import { bookIdsIn, booksScope, bookScopeSetting, BookScopeError, fullMemberBookScope, NO_BOOKS, systemBookScope, type BookScope } from '@/lib/db/book-scope';
import { NotFoundError } from '@/lib/errors/types';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { memberContext, membershipBookScope } from '@/app-layer/member-context';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { createShareLink, openShareLink } from '@/app-layer/usecases/share-links';
import { getElement } from '@/app-layer/usecases/bible-elements';
import { deleteBook } from '@/app-layer/usecases/books';
import { purgeDeletedBooks } from '@/app-layer/usecases/book-purge';
import { seedBible, type SeededBible } from '../helpers/bible';
import { withTempStorageRoot } from '../helpers/exports';
import { createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

const restoreStorageRoot = withTempStorageRoot('ink-book-scope-binding-');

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
    const email = uniqueEmail('book-scope-binding');
    const account = await createAccount({ email });
    const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
    const m = await prisma.workspaceMembership.findFirstOrThrow({
        where: { workspaceId: owner.workspaceId, userId: account.userId },
        select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
    });
    return memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
}

/** What a transaction of `scope` has bound: the two book-scope settings, read back inside it. */
async function boundBy(scope: WorkspaceScope): Promise<{ bookScope: string; userId: string }> {
    const [row] = await runInWorkspaceContext(scope, (db) =>
        db.$queryRaw<Array<{ bookScope: string; userId: string }>>`SELECT current_setting('app.book_scope', true) AS "bookScope", current_setting('app.user_id', true) AS "userId"`,
    );
    return row;
}

beforeAll(async () => {
    owner = workspaceCtx(await createAccount({ workspaceName: 'Book scope binding' }));
    granted = await seedBible(owner, 'granted');
    other = await seedBible(owner, 'other');
    coAuthor = await collaborator([granted.bookId]);
}, 60_000);

describe('the scope a context states', () => {
    it("a collaborator's is exactly its grants, read from the membership row; a full member's is every book", () => {
        expect(coAuthor.bookScope).toEqual({ kind: 'BOOKS', ids: [granted.bookId] });
        expect(owner.bookScope).toEqual({ kind: 'ALL_BOOKS', reason: 'FULL_MEMBER' });
        expect(membershipBookScope({ collaboratorKind: 'BETA_READER', bookGrants: [] })).toEqual(NO_BOOKS);
        expect(membershipBookScope({ collaboratorKind: null })).toEqual({ kind: 'ALL_BOOKS', reason: 'FULL_MEMBER' });
    });

    it('every book is never built for a collaborator membership', () => {
        for (const kind of ['CO_AUTHOR', 'EDITOR', 'BETA_READER'] as const) {
            expect(() => fullMemberBookScope({ collaboratorKind: kind })).toThrow(BookScopeError);
        }
    });

    it('the application refuses an ungranted book with the 404 an unknown id gets, and reaches the granted one', async () => {
        expect((await getElement(coAuthor, granted.bookId, granted.characterId)).id).toBe(granted.characterId);
        await expect(getElement(coAuthor, other.bookId, other.characterId)).rejects.toThrow(NotFoundError);
        expect(bookIdsIn(coAuthor.bookScope)).toEqual([granted.bookId]);
    });
});

describe('what runInWorkspaceContext binds', () => {
    it('a full member: every book, and the person', async () => {
        expect(await boundBy(owner)).toEqual({ bookScope: '*', userId: owner.userId });
    });

    it('a collaborator: its books by id, and the person; none at all is the empty list, never every book', async () => {
        expect(await boundBy(coAuthor)).toEqual({ bookScope: granted.bookId, userId: coAuthor.userId });
        expect(await boundBy({ ...coAuthor, bookScope: NO_BOOKS })).toEqual({ bookScope: '', userId: coAuthor.userId });
    });

    it('a job: every book, and no person', async () => {
        expect(await boundBy(jobScope(owner.workspaceId))).toEqual({ bookScope: '*', userId: '' });
    });

    it('the settings are the transaction\'s own: the next one on the connection binds its own', async () => {
        expect(await boundBy(owner)).toEqual({ bookScope: '*', userId: owner.userId });
        expect(await boundBy(coAuthor)).toEqual({ bookScope: granted.bookId, userId: coAuthor.userId });
        expect(await boundBy(jobScope(owner.workspaceId))).toEqual({ bookScope: '*', userId: '' });
    });

    it("turns JIT off for the transaction (a policy's subqueries must not push a short read into compiling)", async () => {
        const [row] = await runInWorkspaceContext(coAuthor, (db) => db.$queryRaw<Array<{ jit: string }>>`SELECT current_setting('jit') AS "jit"`);
        expect(row.jit).toBe('off');
    });

    it("binds '*' for every book, the ids for a list, and '' for none", () => {
        expect(bookScopeSetting(fullMemberBookScope({ collaboratorKind: null }), { userId: owner.userId })).toBe('*');
        expect(bookScopeSetting(systemBookScope('JOB'))).toBe('*');
        expect(bookScopeSetting(booksScope(['cla', 'clb']))).toBe('cla,clb');
        expect(bookScopeSetting(NO_BOOKS)).toBe('');
    });
});

describe('a malformed scope is refused before any transaction opens', () => {
    /** A client whose transaction records that it was opened, so a refusal can be shown to come first. */
    function watchedClient(): { client: PrismaClient; opened: () => boolean } {
        let opened = false;
        const client = {
            $transaction: async () => {
                opened = true;
                throw new Error('a transaction opened');
            },
        } as unknown as PrismaClient;
        return { client, opened: () => opened };
    }

    it('a context stripped of its scope (a spread, a rebuilt object), or one of an unknown kind or reason', async () => {
        const { bookScope: _dropped, ...stripped } = coAuthor;
        void _dropped;
        const bad: unknown[] = [stripped, { ...coAuthor, bookScope: null }, { ...coAuthor, bookScope: { kind: 'EVERYTHING' } }, { ...coAuthor, bookScope: { kind: 'ALL_BOOKS', reason: 'BECAUSE' } }];
        for (const scope of bad) {
            const watched = watchedClient();
            await expect(runInWorkspaceContext(scope as WorkspaceScope, async () => 'ran', { client: watched.client })).rejects.toThrow(BookScopeError);
            expect(watched.opened()).toBe(false);
        }
    });

    it('a job scope that names a person: a job acting for someone builds their member context', async () => {
        const watched = watchedClient();
        await expect(runInWorkspaceContext({ ...jobScope(owner.workspaceId), userId: coAuthor.userId }, async () => 'ran', { client: watched.client })).rejects.toThrow(/job scope names a user/);
        expect(watched.opened()).toBe(false);
    });

    it("a person's every-book scope bound with no person (it would read as a no-person '*', which the database trusts)", async () => {
        // Only a job and sign-up's provisioning bind no person (the review of #111, SF2).
        for (const reason of ['WORKSPACE_RESTORE'] as const) {
            const watched = watchedClient();
            await expect(runInWorkspaceContext({ workspaceId: owner.workspaceId, requestId: 'r', bookScope: systemBookScope(reason) }, async () => 'ran', { client: watched.client })).rejects.toThrow(/names no user/);
            expect(watched.opened()).toBe(false);
        }
        const member = { workspaceId: owner.workspaceId, requestId: 'r', bookScope: fullMemberBookScope({ collaboratorKind: null }) };
        for (const userId of [undefined, '']) {
            const watched = watchedClient();
            await expect(runInWorkspaceContext({ ...member, userId }, async () => 'ran', { client: watched.client })).rejects.toThrow(/names no user/);
            expect(watched.opened()).toBe(false);
        }
        expect(() => bookScopeSetting(fullMemberBookScope({ collaboratorKind: null }))).toThrow(/names no user/);
        expect(() => bookScopeSetting(systemBookScope('WORKSPACE_PROVISIONING'), { userId: owner.userId })).toThrow(/job scope names a user/);
        expect(bookScopeSetting(systemBookScope('WORKSPACE_PROVISIONING'))).toBe('*');
    });

    it("a crafted id (a comma, the '*' marker, empty, a space), through the constructor or assembled around it", async () => {
        for (const crafted of ['*', 'a,b', `${granted.bookId},${other.bookId}`, '', ' x', 'a*']) {
            expect(() => booksScope([crafted])).toThrow(/not a book id/);
            const forged = { kind: 'BOOKS', ids: [crafted] } as unknown as BookScope;
            expect(() => bookScopeSetting(forged)).toThrow(/not a book id/);
            const watched = watchedClient();
            await expect(runInWorkspaceContext({ ...coAuthor, bookScope: forged }, async () => 'ran', { client: watched.client })).rejects.toThrow(/not a book id/);
            expect(watched.opened()).toBe(false);
        }
    });
});

describe('everyone else is as before', () => {
    it("a job's work across books runs in its own context", async () => {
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
