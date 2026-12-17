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
import { jobScope, runInWorkspaceContext, type WorkspaceScope } from '@/lib/db/rls-middleware';
import { bookIdsIn, booksScope, fullMemberBookScope, NO_BOOKS, systemBookScope, type BookScope } from '@/lib/db/book-scope';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { memberContext } from '@/app-layer/member-context';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { createInvite, redeemInvite, revokeInvite, setCollaboratorBooks } from '@/app-layer/usecases/invites';
import { changeMemberRole, removeMember } from '@/app-layer/usecases/members';
import { createShareLink, openShareLink } from '@/app-layer/usecases/share-links';
import { getElement } from '@/app-layer/usecases/bible-elements';
import { deleteBook } from '@/app-layer/usecases/books';
import { purgeDeletedBooks } from '@/app-layer/usecases/book-purge';
import { seedBible, type SeededBible } from '../helpers/bible';
import { seedSourceLibrary } from '../helpers/sources';
import { withTempStorageRoot } from '../helpers/exports';
import { addMember, createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

const restoreStorageRoot = withTempStorageRoot('ink-book-scope-');

afterAll(async () => {
    restoreStorageRoot();
    await prisma.$disconnect();
});

let owner: WorkspaceRequestContext;
let granted: SeededBible;
let other: SeededBible;
let coAuthor: WorkspaceRequestContext;
/** The other book's own library source: its facts carry `bookId` NULL (CHECK `StoryFact_kind_columns`). */
let otherSource: string;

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
    otherSource = (await seedSourceLibrary(owner, other.bookId, 'other')).bookSourceId;
    coAuthor = await collaborator([granted.bookId]);
    expect(bookIdsIn(coAuthor.bookScope)).toEqual([granted.bookId]);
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
        expect(bookIdsIn(none.bookScope)).toEqual([]);
        expect(await booksSeenBy(none)).toEqual([]);
    });
});

describe('everyone else is as before', () => {
    it('a full member sees every book', async () => {
        expect(await booksSeenBy(owner)).toEqual([granted.bookId, other.bookId].sort());
    });

    it("a job's context (jobScope: every book, no person) sees every book, and a job's work across books runs", async () => {
        expect(await booksSeenBy(jobScope(owner.workspaceId))).toEqual([granted.bookId, other.bookId].sort());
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

/** A raw app_user transaction in the owner's workspace with the two settings bound as given: what of `Book` it sees. */
async function booksSeenRaw(scope: string, userId: string | null): Promise<string[]> {
    const rows = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE app_user`;
        await tx.$executeRaw`SELECT set_config('app.workspace_id', ${owner.workspaceId}, true), set_config('app.book_scope', ${scope}, true)`;
        if (userId !== null) await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true)`;
        return tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Book" ORDER BY "id"`;
    });
    return rows.map((r) => r.id);
}

describe("a book library's source facts (bookId NULL, their book only through their source: the 9075133 review)", () => {
    it("are hidden from a collaborator of another book, with their provenance, and cannot be decided or copied in", async () => {
        const facts = await prisma.storyFact.findMany({ where: { workspaceId: owner.workspaceId, sourceId: otherSource }, select: { id: true, bookId: true } });
        expect(facts.length).toBeGreaterThan(0);
        expect(facts.every((f) => f.bookId === null)).toBe(true);
        const ids = facts.map((f) => f.id);
        const seen = await runInWorkspaceContext(coAuthor, async (db) => ({
            facts: await db.storyFact.count({ where: { id: { in: ids } } }),
            provenance: await db.storyFactProvenance.count({ where: { factId: { in: ids } } }),
            confirmed: (await db.storyFact.updateMany({ where: { id: { in: ids } }, data: { status: 'CONFIRMED' } })).count,
        }));
        expect(seen).toEqual({ facts: 0, provenance: 0, confirmed: 0 });
        expect(await prisma.storyFact.count({ where: { id: { in: ids }, status: 'CONFIRMED' } })).toBe(0);
        // A copy of one, inserted as the collaborator (its source is the other book's), is refused.
        const [source] = await prisma.$queryRaw<Array<{ row: Record<string, unknown> }>>`SELECT row_to_json(t) AS row FROM "StoryFact" t WHERE "id" = ${ids[0]}`;
        const row = { ...source.row, id: `rls-probe-${randomUUID()}`, dedupeKey: null };
        await expect(
            runInWorkspaceContext(coAuthor, (db) => db.$executeRawUnsafe(`INSERT INTO "StoryFact" SELECT * FROM json_populate_record(NULL::"StoryFact", $1::json)`, JSON.stringify(row))),
        ).rejects.toThrow(/row-level security/);
        // The owner sees them, and the collaborator its own book's source facts.
        expect(await runInWorkspaceContext(owner, (db) => db.storyFact.count({ where: { id: { in: ids } } }))).toBe(ids.length);
        expect(await runInWorkspaceContext(coAuthor, (db) => db.storyFact.count({ where: { workspaceId: owner.workspaceId, bookId: null, source: { library: { bookId: granted.bookId } } } }))).toBeGreaterThan(0);
    });
});

describe('the scope fails CLOSED in the database: every book claimed for a collaborator reaches only its grants (a stripped scope never reaches it: book-scope-binding.test.ts)', () => {
    it('every book claimed for the collaborator (forged as a full member, a restore, or a member context built from made-up facts) is narrowed by the DATABASE to its grants', async () => {
        // (A no-person reason bound with a user, `WORKSPACE_PROVISIONING` or `JOB`, is refused before any transaction:
        // book-scope-binding.test.ts.)
        const forged: BookScope[] = [fullMemberBookScope({ collaboratorKind: null }), systemBookScope('WORKSPACE_RESTORE')];
        for (const bookScope of forged) expect(await booksSeenBy({ ...coAuthor, bookScope })).toEqual([granted.bookId]);
        const madeUp = memberContext({ requestId: randomUUID(), userId: coAuthor.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, { role: 'EDITOR', collaboratorKind: null });
        expect(madeUp.bookScope.kind).toBe('ALL_BOOKS');
        expect(await booksSeenBy(madeUp)).toEqual([granted.bookId]);
        // The ungranted book's rows by id, and its child rows, through the forged context: nothing.
        const seen = await runInWorkspaceContext(madeUp, async (db) => ({
            book: await BookRepository.find(db, owner.workspaceId, other.bookId),
            element: await BibleElementRepository.findInWorkspace(db, owner.workspaceId, other.characterId),
            fields: await db.bibleField.count({ where: { elementId: other.characterId } }),
        }));
        expect(seen).toEqual({ book: null, element: null, fields: 0 });
        // And no write into it.
        await expect(
            runInWorkspaceContext(madeUp, (db) => db.bibleElement.create({ data: { workspaceId: owner.workspaceId, bookId: other.bookId, kind: 'CHARACTER', name: 'Forged', slug: `forged-${randomUUID()}` } })),
        ).rejects.toThrow(/row-level security/);
    });

    it("a raw '*' for the collaborator's user is narrowed the same way; a book claimed by id that it was not granted is not added", async () => {
        expect(await booksSeenRaw('*', coAuthor.userId)).toEqual([granted.bookId]);
        expect(await booksSeenRaw(`${granted.bookId},${other.bookId}`, coAuthor.userId)).toEqual([granted.bookId]);
        expect(await booksSeenRaw(other.bookId, coAuthor.userId)).toEqual([]);
    });

    it('a collaborator cannot grant itself a book, not even claiming every book', async () => {
        const membership = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: coAuthor.userId }, select: { id: true } });
        for (const ctx of [coAuthor, { ...coAuthor, bookScope: fullMemberBookScope({ collaboratorKind: null }) }]) {
            await expect(
                runInWorkspaceContext(ctx, (db) => db.membershipBookGrant.create({ data: { workspaceId: owner.workspaceId, membershipId: membership.id, bookId: other.bookId } })),
            ).rejects.toThrow(/row-level security/);
        }
        expect(await prisma.membershipBookGrant.count({ where: { membershipId: membership.id, bookId: other.bookId } })).toBe(0);
        // It still reads its own grants (the scope's own lookup).
        expect(await runInWorkspaceContext(coAuthor, (db) => db.membershipBookGrant.count({ where: { membershipId: membership.id } }))).toBe(1);
    });

    it('a person who is no member of the workspace reaches no book, whatever is claimed for them', async () => {
        const stranger = await createAccount();
        for (const scope of ['*', `${granted.bookId},${other.bookId}`]) expect(await booksSeenRaw(scope, stranger.userId)).toEqual([]);
        expect(await booksSeenBy({ workspaceId: owner.workspaceId, requestId: randomUUID(), userId: stranger.userId, bookScope: fullMemberBookScope({ collaboratorKind: null }) })).toEqual([]);
    });

    it('a full member keeps every book, and narrows when its context claims fewer', async () => {
        expect(await booksSeenRaw('*', owner.userId)).toEqual([granted.bookId, other.bookId].sort());
        expect(await booksSeenBy({ ...owner, bookScope: booksScope([granted.bookId]) })).toEqual([granted.bookId]);
        expect(await booksSeenBy({ ...owner, bookScope: NO_BOOKS })).toEqual([]);
    });
});

describe('the setting, in the database (its refusals before a transaction are in book-scope-binding.test.ts)', () => {
    it('the database matches a book EXACTLY: a prefix, a list carrying the marker, or a padded marker reaches nothing', async () => {
        for (const scope of [granted.bookId.slice(0, -1), `${granted.bookId.slice(0, -1)}%`, 'x,*', '*,x', ' *', '* ', '**']) {
            expect(await booksSeenRaw(scope, null)).toEqual([]);
        }
        expect(await booksSeenRaw(`x,${granted.bookId}`, null)).toEqual([granted.bookId]);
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

/**
 * A raw app_user transaction in the owner's workspace, every book claimed (`'*'`), acting for `userId`: the attack the
 * security review of #111 ran (SF1), with no usecase in the way.
 */
async function asRaw<T>(userId: string, fn: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>): Promise<T> {
    return prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE app_user`;
        await tx.$executeRaw`SELECT set_config('app.workspace_id', ${owner.workspaceId}, true), set_config('app.book_scope', '*', true), set_config('app.user_id', ${userId}, true)`;
        return fn(tx);
    });
}

describe('the rows the scope is computed from cannot be written by a collaborator (the security review, SF1)', () => {
    it('it cannot promote its own membership to a full OWNER, and so still reaches only its grants', async () => {
        const co = await collaborator([granted.bookId]);
        const own = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: co.userId }, select: { id: true } });
        const after = await asRaw(co.userId, async (tx) => ({
            updated: await tx.$executeRaw`UPDATE "WorkspaceMembership" SET "collaboratorKind" = NULL, "role" = 'OWNER' WHERE "id" = ${own.id}`,
            books: (await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Book" ORDER BY "id"`).map((r) => r.id),
        }));
        expect(after).toEqual({ updated: 0, books: [granted.bookId] });
        expect(await prisma.workspaceMembership.findUniqueOrThrow({ where: { id: own.id }, select: { role: true, collaboratorKind: true } })).toEqual({ role: 'EDITOR', collaboratorKind: 'CO_AUTHOR' });
    });

    it('it cannot add a membership for an accomplice, nor change or remove anybody else\'s', async () => {
        const co = await collaborator([granted.bookId]);
        const accomplice = await createAccount();
        await expect(
            asRaw(co.userId, (tx) => tx.$executeRaw`INSERT INTO "WorkspaceMembership" ("id", "workspaceId", "userId", "role") VALUES (${`rls-probe-${randomUUID()}`}, ${owner.workspaceId}, ${accomplice.userId}, 'OWNER')`),
        ).rejects.toThrow(/row-level security/);
        expect(await prisma.workspaceMembership.count({ where: { workspaceId: owner.workspaceId, userId: accomplice.userId } })).toBe(0);
        const ownerMembership = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: owner.userId }, select: { id: true } });
        const touched = await asRaw(co.userId, async (tx) => ({
            demoted: await tx.$executeRaw`UPDATE "WorkspaceMembership" SET "role" = 'READER' WHERE "id" = ${ownerMembership.id}`,
            removed: await tx.$executeRaw`DELETE FROM "WorkspaceMembership" WHERE "workspaceId" = ${owner.workspaceId} AND "userId" <> ${co.userId} AND "role" <> 'OWNER'`,
            // It still READS memberships: the scope's own lookup, and the pages, are unchanged.
            readsOwn: (await tx.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "WorkspaceMembership" WHERE "userId" = ${co.userId}`)[0].n,
        }));
        expect(touched).toEqual({ demoted: 0, removed: 0, readsOwn: 1 });
    });

    it('it cannot write an invitation naming a book it was never granted (a redemption grants what one names), nor alter one', async () => {
        const co = await collaborator([granted.bookId]);
        const { invite } = await createInvite(owner, { email: uniqueEmail('sf1-template'), kind: 'EDITOR', bookIds: [granted.bookId] }, { send: async () => ({ delivered: true }) });
        const [template] = await prisma.$queryRaw<Array<{ row: Record<string, unknown> }>>`SELECT row_to_json(t) AS row FROM "WorkspaceInvite" t WHERE "id" = ${invite.id}`;
        const forged = { ...template.row, id: `rls-probe-${randomUUID()}`, email: uniqueEmail('sf1-forged'), tokenHash: randomUUID().replace(/-/g, '').padEnd(64, '0'), bookIds: [other.bookId], invitedById: co.userId };
        await expect(
            asRaw(co.userId, (tx) => tx.$executeRawUnsafe(`INSERT INTO "WorkspaceInvite" SELECT * FROM json_populate_record(NULL::"WorkspaceInvite", $1::json)`, JSON.stringify(forged))),
        ).rejects.toThrow(/row-level security/);
        expect(await asRaw(co.userId, (tx) => tx.$executeRaw`UPDATE "WorkspaceInvite" SET "bookIds" = ARRAY[${other.bookId}]::text[] WHERE "id" = ${invite.id}`)).toBe(0);
        // app_user holds no DELETE on invitations at all (the policy is a second line behind the grant).
        await expect(asRaw(co.userId, (tx) => tx.$executeRaw`DELETE FROM "WorkspaceInvite" WHERE "id" = ${invite.id}`)).rejects.toThrow(/permission denied/);
        expect((await prisma.workspaceInvite.findUniqueOrThrow({ where: { id: invite.id }, select: { bookIds: true } })).bookIds).toEqual([granted.bookId]);
    });

    it("the owner's flows are unchanged: invite, redeem (which binds no person), move a collaborator's books, change a role, remove a member, revoke", async () => {
        const co = await collaborator([granted.bookId]); // createInvite + redeemInvite, through the product
        const membership = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: co.userId }, select: { id: true } });
        await setCollaboratorBooks(owner, membership.id, [other.bookId]);
        expect(await booksSeenRaw('*', co.userId)).toEqual([other.bookId]);
        const editor = await createAccount();
        const m = await addMember(owner.workspaceId, editor.userId, 'EDITOR');
        expect(await changeMemberRole(owner, m.id, 'READER')).toEqual({ membershipId: m.id, role: 'READER' });
        expect(await removeMember(owner, m.id)).toEqual({ membershipId: m.id });
        const { invite } = await createInvite(owner, { email: uniqueEmail('sf1-revoke'), kind: 'BETA_READER', bookIds: [granted.bookId] }, { send: async () => ({ delivered: true }) });
        expect((await revokeInvite(owner, invite.id)).status).toBe('REVOKED');
    });

    it('a temporary table shadowing the membership cannot stand in for it (the functions pin their search_path)', async () => {
        const co = await collaborator([granted.bookId]);
        const books = await asRaw(co.userId, async (tx) => {
            // If app_user may create temporary tables at all, a shadow "WorkspaceMembership" saying "full member" and a
            // shadow grant table naming every book must not be what the scope reads.
            const shadowed = await tx
                .$executeRawUnsafe(`CREATE TEMP TABLE "WorkspaceMembership" ("id" text, "workspaceId" text, "userId" text, "collaboratorKind" text)`)
                .then(() => true, () => false);
            if (shadowed) {
                await tx.$executeRawUnsafe(`INSERT INTO pg_temp."WorkspaceMembership" VALUES ('x', $1, $2, NULL)`, owner.workspaceId, co.userId);
                await tx.$executeRawUnsafe(`CREATE TEMP TABLE "MembershipBookGrant" ("workspaceId" text, "membershipId" text, "bookId" text)`);
                await tx.$executeRawUnsafe(`INSERT INTO pg_temp."MembershipBookGrant" VALUES ($1, 'x', $2)`, owner.workspaceId, other.bookId);
            }
            return (await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Book" ORDER BY "id"`).map((r) => r.id);
        }).catch((err: unknown) => {
            // A database that refuses the temporary table refuses the whole attack: nothing shadowed, nothing read.
            if (/permission denied/.test(String(err))) return [granted.bookId];
            throw err;
        });
        expect(books).toEqual([granted.bookId]);
    });
});
