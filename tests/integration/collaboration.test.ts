/**
 * Collaboration and sharing (Phase 7.3, D46), against the real database:
 *
 *   - an invitation is single-use, expiring and hashed at rest, and is accepted only by a provider-vouched account of
 *     the invited address (a leaked token is useless to anybody else, and a mismatch burns nothing);
 *   - a collaborator reaches its granted books and nothing else — not another book, the series library, the author
 *     bio, the members, the workspace's defaults or the workspace export;
 *   - comments: one generic thread model, own comments only, resolve by the right kind, gone with their subject;
 *   - editor questions: asked first and verbatim in the author's next round, counted against the meter, never twice;
 *   - share links: read one book, no row ids, no research or style entries; relation notes and sticky notes only on a
 *     link made with them (D46 answer 3); each open counted (answer 13); refuse revoked, expired, deleted and sample;
 *   - presence: ids only, members who may read the subject only.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { memberContext } from '@/app-layer/member-context';
import { createBook, deleteBook, getBook, listBooks } from '@/app-layer/usecases/books';
import { createElement, getElement, deleteElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { addRelation } from '@/app-layer/usecases/bible-relations';
import { getPlanAccess, getUsageMeter } from '@/app-layer/usecases/billing';
import { getWorkspaceInterviewDefaults } from '@/app-layer/usecases/interview-defaults';
import { searchBook } from '@/app-layer/usecases/book-search';
import { createInvite, listCollaborators, redeemInvite, revokeInvite, setCollaboratorBooks } from '@/app-layer/usecases/invites';
import { addComment, createThread, deleteComment, editComment, listThreads, setThreadResolved } from '@/app-layer/usecases/comments';
import { listEditorQuestions, queueEditorQuestion, withdrawEditorQuestion } from '@/app-layer/usecases/editor-questions';
import { exportBibleBundle, exportBiblePdf } from '@/app-layer/usecases/bible-export';
import { BUNDLE_ZIP_LIMITS } from '@/app-layer/schemas/bible-transfer';
import { readZip } from '@/lib/archive/zip';
import { materialPath } from '@/lib/bible/bundle-format';
import { seedMaterials } from '../helpers/materials';
import { createShareLink, listShareLinks, openShareLink, revokeShareLink, shareTokenHash } from '@/app-layer/usecases/share-links';
import { recordPresence } from '@/app-layer/usecases/presence';
import { listMembers } from '@/app-layer/usecases/members';
import { dispatchIngestion, listBookSources, listSeriesSources, removeSource, setSeriesOptIn, uploadSource } from '@/app-layer/usecases/source-library';
import { bulkConfirmFacts, decideFact, listBookFacts, listSeriesFacts } from '@/app-layer/usecases/source-facts';
import { signViewToken } from '@/lib/sources/view-token';
import { answerQuestion, decideLater, recordAnswer, skipQuestion } from '@/app-layer/usecases/interview-answers';
import { SOURCE_NO, SOURCE_YES } from '@/lib/interview/generators/wording';
import { getSource } from '@/app-layer/usecases/source-library';
import { CLEAN_SCAN, ingestText } from '../helpers/sources';
import { startWorkspaceExport } from '@/app-layer/usecases/workspace-export';
import { getAuthorBio, getMaterialsPage } from '@/app-layer/usecases/materials';
import { closeRound, getInterview, nextRound, startInterview, stopInterview } from '@/app-layer/usecases/interviews';
import { getContinuityPage } from '@/app-layer/usecases/continuity';
import { createSampleBook } from '@/app-layer/usecases/onboarding';
import { saveStoryMap } from '@/app-layer/usecases/story-maps';
import { COLLABORATOR_ROLE, type CollaboratorKind } from '@/lib/collaboration/vocabulary';
import { closePresenceStore } from '@/lib/collaboration/presence-store';
import { getStressTest, getStressTestPage } from '@/app-layer/usecases/stress-tests';
import { CITES_PER_WEAK_POINT_MAX } from '@/lib/stress-test/vocabulary';
import { runStressTest, scriptedTester } from '../helpers/interrogation';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { createAccount, createBareUser, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

afterAll(async () => {
    await closePresenceStore();
    await prisma.$disconnect();
});

const reasonOf = async (p: Promise<unknown>) => {
    try {
        await p;
        return 'RESOLVED';
    } catch (err) {
        const e = err as { details?: { reason?: string }; status?: number; name?: string };
        return e.details?.reason ?? e.name ?? 'ERROR';
    }
};

const statusOf = async (p: Promise<unknown>) => {
    try {
        await p;
        return 200;
    } catch (err) {
        return (err as { status?: number }).status ?? 500;
    }
};

const tokenOf = (link: string) => link.split('#t=')[1];

/** A collaborator of `kind` on `bookIds`, made through the product's own invitation and redemption. */
async function inviteAndAccept(owner: WorkspaceRequestContext, kind: CollaboratorKind, bookIds: string[]): Promise<WorkspaceRequestContext> {
    const email = uniqueEmail(kind.toLowerCase());
    const account = await createAccount({ email });
    const { link } = await createInvite(owner, { email, kind, bookIds }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, tokenOf(link));
    return contextOf(owner, account.userId);
}

async function contextOf(owner: WorkspaceRequestContext, userId: string): Promise<WorkspaceRequestContext> {
    const m = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId }, select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } } });
    return memberContext({ requestId: randomUUID(), userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
}

describe('invitations', () => {
    let owner: WorkspaceRequestContext;
    let bookId: string;

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookId = (await createBook(owner, { title: 'The Lamp' })).id;
    });

    it('stores only a hash of the token, and the link carries it in the fragment', async () => {
        const email = uniqueEmail('hash');
        const { link, invite } = await createInvite(owner, { email, kind: 'EDITOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        expect(link).toMatch(/\/invite#t=[A-Za-z0-9_-]{43}$/);
        const row = await prisma.workspaceInvite.findUniqueOrThrow({ where: { id: invite.id } });
        expect(row.tokenHash).toBe(shareTokenHash(tokenOf(link)));
        expect(JSON.stringify(row)).not.toContain(tokenOf(link));
    });

    it('the email names its inviter and no book or workspace, and carries the link (D46 answer 6)', async () => {
        const sent: Array<{ subject: string; text: string }> = [];
        const email = uniqueEmail('mail');
        const book = await createBook(owner, { title: 'Secret Title Qwfp' });
        await prisma.user.update({ where: { id: owner.userId }, data: { name: 'Ada\u202E Lovelace\n' } });
        const { link } = await createInvite(owner, { email, kind: 'EDITOR', bookIds: [book.id] }, { send: async (m) => (sent.push(m), { delivered: true }) });
        expect(sent).toHaveLength(1);
        expect(sent[0].subject).toBe('Ada Lovelace invited you to collaborate on Inkquisitor');
        expect(sent[0].text).toContain(link);
        const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: owner.workspaceId }, select: { name: true } });
        expect(JSON.stringify(sent)).not.toContain('Qwfp');
        expect(JSON.stringify(sent)).not.toContain(ws.name);
        // A name that reads as a link is left out whole.
        await prisma.user.update({ where: { id: owner.userId }, data: { name: 'evil.example' } });
        await createInvite(owner, { email: uniqueEmail('mail2'), kind: 'EDITOR', bookIds: [book.id] }, { send: async (m) => (sent.push(m), { delivered: true }) });
        expect(sent[1].subject).toBe('You have been invited to collaborate on Inkquisitor');
        await prisma.user.update({ where: { id: owner.userId }, data: { name: null } });
    });

    it('a second invitation to an address replaces the open one; a member is found by exact address', async () => {
        const email = uniqueEmail('twice');
        const first = await createInvite(owner, { email, kind: 'EDITOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        const second = await createInvite(owner, { email, kind: 'BETA_READER', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        expect((await prisma.workspaceInvite.findUniqueOrThrow({ where: { id: first.invite.id }, select: { revokedAt: true } })).revokedAt).not.toBeNull();
        const audit = await prisma.auditLog.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, entityId: first.invite.id, action: 'INVITE_REVOKED' }, select: { detailsJson: true } });
        expect(audit.detailsJson).toMatchObject({ reason: 'REPLACED', by: second.invite.id });
        const account = await createAccount({ email });
        expect(await reasonOf(redeemInvite({ requestId: 'r', userId: account.userId }, tokenOf(first.link)))).toBe('INVITE_REVOKED');
        await redeemInvite({ requestId: 'r', userId: account.userId }, tokenOf(second.link));
        expect(await reasonOf(createInvite(owner, { email, kind: 'EDITOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) }))).toBe('ALREADY_MEMBER');
        // The database holds one open invitation an address whoever writes.
        const other = uniqueEmail('raw');
        await createInvite(owner, { email: other, kind: 'EDITOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        await expect(
            prisma.workspaceInvite.create({ data: { workspaceId: owner.workspaceId, email: other, tokenHash: shareTokenHash(randomUUID()), collaboratorKind: 'EDITOR', bookIds: [bookId], invitedById: owner.userId, expiresAt: new Date(Date.now() + 86_400_000) } }),
        ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('two redemptions of one invitation at once: one membership, the other a 409 (never a 500)', async () => {
        const email = uniqueEmail('race');
        const account = await createAccount({ email });
        const { link } = await createInvite(owner, { email, kind: 'EDITOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        const results = await Promise.all([0, 1, 2].map(() => statusOf(redeemInvite({ requestId: randomUUID(), userId: account.userId }, tokenOf(link)))));
        expect(results.sort()).toEqual([200, 409, 409]);
        expect(await prisma.workspaceMembership.count({ where: { workspaceId: owner.workspaceId, userId: account.userId } })).toBe(1);
    });

    it('a leaked token is useless to another account and burns nothing; the invited, vouched account accepts it once', async () => {
        const email = uniqueEmail('invitee');
        const invitee = await createAccount({ email });
        const thief = await createAccount();
        const { link } = await createInvite(owner, { email, kind: 'BETA_READER', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        expect(await reasonOf(redeemInvite({ requestId: 'r', userId: thief.userId }, tokenOf(link)))).toBe('INVITE_EMAIL_MISMATCH');
        const accepted = await redeemInvite({ requestId: 'r', userId: invitee.userId }, tokenOf(link));
        expect(accepted).toEqual({ workspaceSlug: owner.workspaceSlug, bookIds: [bookId] });
        expect(await reasonOf(redeemInvite({ requestId: 'r', userId: invitee.userId }, tokenOf(link)))).toBe('INVITE_USED');
        const membership = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: invitee.userId }, select: { role: true, collaboratorKind: true } });
        expect(membership).toEqual({ role: 'READER', collaboratorKind: 'BETA_READER' });
    });

    it('an account whose address no provider vouched for cannot accept', async () => {
        const email = uniqueEmail('unvouched');
        const user = await createBareUser(email);
        const { link } = await createInvite(owner, { email, kind: 'EDITOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        expect(await reasonOf(redeemInvite({ requestId: 'r', userId: user.id }, tokenOf(link)))).toBe('INVITE_EMAIL_MISMATCH');
    });

    it('a revoked, an expired and an unknown invitation are refused by name', async () => {
        const email = uniqueEmail('late');
        const late = await createAccount({ email });
        const revoked = await createInvite(owner, { email, kind: 'EDITOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        await revokeInvite(owner, revoked.invite.id);
        expect(await reasonOf(redeemInvite({ requestId: 'r', userId: late.userId }, tokenOf(revoked.link)))).toBe('INVITE_REVOKED');
        const expired = await createInvite(owner, { email, kind: 'EDITOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        // Backdated as the superuser: the CHECK keeps expiry after creation.
        await prisma.$executeRaw`UPDATE "WorkspaceInvite" SET "createdAt" = (now() AT TIME ZONE 'UTC') - interval '2 days', "expiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 second' WHERE id = ${expired.invite.id}`;
        expect(await reasonOf(redeemInvite({ requestId: 'r', userId: late.userId }, tokenOf(expired.link)))).toBe('INVITE_EXPIRED');
        expect(await reasonOf(redeemInvite({ requestId: 'r', userId: late.userId }, 'A'.repeat(43)))).toBe('INVITE_NOT_FOUND');
    });

    it('the sample book is never offered to a collaborator', async () => {
        const sample = await createSampleBook(owner);
        expect(await statusOf(createInvite(owner, { email: uniqueEmail('s'), kind: 'EDITOR', bookIds: [sample.bookId] }, { send: async () => ({ delivered: true }) }))).toBe(404);
    });

    it('an EDITOR member cannot invite (members.manage is the OWNER\'s)', async () => {
        const editor = await createBareUser();
        await prisma.workspaceMembership.create({ data: { workspaceId: owner.workspaceId, userId: editor.id, role: 'EDITOR' } });
        const ctx = await contextOf(owner, editor.id);
        expect(await statusOf(createInvite(ctx, { email: uniqueEmail('x'), kind: 'EDITOR', bookIds: [bookId] }))).toBe(403);
    });
});

describe('a collaborator reaches its books and nothing else', () => {
    let owner: WorkspaceRequestContext;
    let bookA: string;
    let bookB: string;
    let elementB: string;
    const reach = new Map<CollaboratorKind, WorkspaceRequestContext>();

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookA = (await createBook(owner, { title: 'Book A' })).id;
        bookB = (await createBook(owner, { title: 'Book B Zqvx' })).id;
        await createElement(owner, bookA, { kind: 'CHARACTER', name: 'Ada', summary: 'In book A' });
        elementB = (await createElement(owner, bookB, { kind: 'CHARACTER', name: 'Bram Zqvx', summary: 'In book B Zqvx' })).id;
        for (const kind of ['CO_AUTHOR', 'EDITOR', 'BETA_READER'] as const) reach.set(kind, await inviteAndAccept(owner, kind, [bookA]));
    });

    it('a member sees the workspace bio on the Materials page (A-76)', async () => {
        expect((await getMaterialsPage(owner, bookA)).bio).toMatchObject({ shared: true });
    });

    it.each(['CO_AUTHOR', 'EDITOR', 'BETA_READER'] as const)('%s: lists, reads and searches book A only', async (kind) => {
        const ctx = reach.get(kind)!;
        expect((await listBooks(ctx)).books.map((b) => b.id)).toEqual([bookA]);
        expect((await getBook(ctx, bookA)).id).toBe(bookA);
        expect(await statusOf(getBook(ctx, bookB))).toBe(404);
        expect(await statusOf(getElement(ctx, bookB, elementB))).toBe(404);
        expect(await statusOf(searchBook(ctx, bookB, { q: 'Zqvx' }))).toBe(404);
        expect(await statusOf(listThreads(ctx, bookB, null))).toBe(404);
        expect(await statusOf(createShareLink(ctx, bookA, { subject: 'BIBLE' }))).toBe(403);
    });

    it.each(['CO_AUTHOR', 'EDITOR', 'BETA_READER'] as const)('%s: no members, author bio or workspace export; the series library a co-author\'s to read only', async (kind) => {
        const ctx = reach.get(kind)!;
        expect(await statusOf(listMembers(ctx))).toBe(403);
        expect(await statusOf(listSeriesSources(ctx))).toBe(kind === 'CO_AUTHOR' ? 200 : 403);
        expect(await statusOf(getAuthorBio(ctx))).toBe(403);
        // A-76: the book's Materials page shows no bio, and says it is not theirs, not that there is none.
        expect((await getMaterialsPage(ctx, bookA)).bio).toMatchObject({ latest: null, shared: false });
        expect(await statusOf(startWorkspaceExport(ctx, { passphrase: 'a long enough passphrase' }))).toBe(403);
        expect(await statusOf(createBook(ctx, { title: 'Mine' }))).toBe(403);
        // The workspace's usage, plan and interview defaults are its members' (the 7.3 review).
        expect(await statusOf(getUsageMeter(ctx))).toBe(403);
        expect(await getPlanAccess(ctx)).toBeNull();
        expect(await statusOf(getWorkspaceInterviewDefaults(ctx))).toBe(403);
    });

    it('only a co-author edits, and only its own books', async () => {
        const co = reach.get('CO_AUTHOR')!;
        expect((await createElement(co, bookA, { kind: 'SETTING', name: 'The Quay' })).name).toBe('The Quay');
        expect(await statusOf(createElement(co, bookB, { kind: 'SETTING', name: 'Nope' }))).toBe(404);
        expect(await statusOf(createElement(reach.get('EDITOR')!, bookA, { kind: 'SETTING', name: 'Nope' }))).toBe(403);
        expect(await statusOf(createElement(reach.get('BETA_READER')!, bookA, { kind: 'SETTING', name: 'Nope' }))).toBe(403);
    });

    it('a relation to an element of a book not granted is refused as one to an element that does not exist (the 7.3 review)', async () => {
        const co = reach.get('CO_AUTHOR')!;
        const ada = (await createElement(co, bookA, { kind: 'CHARACTER', name: 'Ada Relates' })).id;
        const refusal = async (p: Promise<unknown>) => {
            try {
                await p;
                return null;
            } catch (err) {
                const e = err as { status?: number; details?: { reason?: unknown } };
                return { status: e.status, reason: e.details?.reason ?? null };
            }
        };
        const toOther = await refusal(addRelation(co, bookA, { fromElementId: ada, toElementId: elementB, type: 'related_to' }));
        const toNothing = await refusal(addRelation(co, bookA, { fromElementId: ada, toElementId: `cl${'0'.repeat(23)}`, type: 'related_to' }));
        expect(toOther).toEqual({ status: 404, reason: null });
        expect(toOther).toEqual(toNothing);
        // A full member still hears CROSS_BOOK: the book is one it reaches.
        expect(await reasonOf(addRelation(owner, bookA, { fromElementId: ada, toElementId: elementB, type: 'related_to' }))).toBe('CROSS_BOOK');
    });

    it('a change to a collaborator\'s books is the next request\'s scope; removing a book from the grant closes it', async () => {
        const editor = reach.get('EDITOR')!;
        const membership = (await listCollaborators(owner)).find((c) => c.userId === editor.userId)!;
        await setCollaboratorBooks(owner, membership.membershipId, [bookB]);
        const next = await contextOf(owner, editor.userId);
        expect((await listBooks(next)).books.map((b) => b.id)).toEqual([bookB]);
        expect(await statusOf(getBook(next, bookA))).toBe(404);
        await setCollaboratorBooks(owner, membership.membershipId, [bookA]);
    });

    it('a deleted book leaves the grant with nothing to read', async () => {
        const doomed = (await createBook(owner, { title: 'Doomed' })).id;
        const ctx = await inviteAndAccept(owner, 'BETA_READER', [doomed]);
        await deleteBook(owner, doomed);
        expect((await listBooks(ctx)).books).toEqual([]);
        expect(await statusOf(getBook(ctx, doomed))).toBe(404);
    });
});

describe('the series library (D46 answer 12)', () => {
    it('a co-author reads its sources and facts and changes nothing; an editor collaborator and a beta reader reach none of it', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Series book' })).id;
        const seriesSourceId = await ingestText(owner, { kind: 'series' }, 'Book one. Mara Seriesq wants to leave the guild for good.', 'book-one.txt');
        const fact = (await listSeriesFacts(owner)).facts[0];
        expect(fact).toBeDefined();
        const co = await inviteAndAccept(owner, 'CO_AUTHOR', [bookId]);
        expect((await listSeriesSources(co)).sources.map((x) => x.id)).toEqual([seriesSourceId]);
        expect((await listSeriesFacts(co)).facts.map((f) => f.id)).toContain(fact.id);
        expect((await getSource(co, seriesSourceId)).id).toBe(seriesSourceId);
        expect((await listBookSources(co, bookId)).series?.map((x) => x.id)).toEqual([seriesSourceId]);
        // Reading is all: no upload, removal, ingestion or decision in the series library.
        expect(await statusOf(uploadSource(co, { kind: 'series' }, { bytes: new TextEncoder().encode('More.'), filename: 'more.txt' }, { scan: CLEAN_SCAN }))).toBe(403);
        expect(await statusOf(removeSource(co, seriesSourceId))).toBe(403);
        expect(await statusOf(dispatchIngestion(co, seriesSourceId, { confirmWorstCaseMicroUsd: 1 }))).toBe(403);
        expect(await statusOf(decideFact(co, fact.id, 'CONFIRM'))).toBe(403);
        for (const kind of ['EDITOR', 'BETA_READER'] as const) {
            const ctx = await inviteAndAccept(owner, kind, [bookId]);
            expect(await statusOf(listSeriesSources(ctx))).toBe(403);
            expect(await statusOf(listSeriesFacts(ctx))).toBe(403);
            expect(await statusOf(getSource(ctx, seriesSourceId))).toBe(404);
            expect((await listBookSources(ctx, bookId)).series).toEqual([]);
        }
    });

    it('a co-author never decides a series fact its book draws on: not in bulk, not from an interview it starts, answers or closes', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Series decisions' })).id;
        const mara = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Mara' })).id;
        const seriesSourceId = await ingestText(owner, { kind: 'series' }, 'Book one. Mara wants to leave the guild for good.', 'book-one.txt');
        await setSeriesOptIn(owner, bookId, seriesSourceId, true);
        const co = await inviteAndAccept(owner, 'CO_AUTHOR', [bookId]);
        const statusOfFact = (id: string) => prisma.storyFact.findUniqueOrThrow({ where: { id }, select: { status: true, decidedById: true, decidedByAnswerId: true } });

        // The co-author's view of the book reads the series fact, and neither offers it nor gives it the decision.
        const page = await listBookFacts(co, bookId);
        const fact = page.facts.find((f) => f.provenance.scope === 'SERIES' && f.predicate === 'WANT')!;
        expect(fact).toMatchObject({ status: 'PENDING', decidable: false });
        expect(page.offered.ids).not.toContain(fact.id);
        expect((await listBookFacts(owner, bookId)).facts.find((f) => f.id === fact.id)).toMatchObject({ decidable: true });
        // A bulk confirm naming it under a token that did offer it (issued before the view stopped offering it) confirms nothing.
        const view = { kind: 'book' as const, bookId };
        const issuedAt = Date.now();
        const token = signViewToken({ workspaceId: co.workspaceId, userId: co.userId, view, offeredIds: [fact.id], issuedAt });
        expect(await bulkConfirmFacts(co, { view, offeredIds: [fact.id], issuedAt, token, factIds: [fact.id] })).toEqual({ confirmed: 0, skipped: 1 });
        expect(await statusOfFact(fact.id)).toEqual({ status: 'PENDING', decidedById: null, decidedByAnswerId: null });

        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        // An interview the co-author starts asks it nothing about the series fact: its answer could decide nothing.
        const coView = await startInterview(co, bookId, { scope: 'ELEMENT', elementId: mara, depth: 2, detail: 3 }, deps);
        expect(coView.round!.questions.filter((q) => q.storyFactId === fact.id)).toEqual([]);
        await stopInterview(co, bookId, coView.session.id);

        // The owner's interview asks it. The co-author reads it, read-only, and may not answer, skip or set it aside:
        // each is the audited 403 the Facts page gives, and writes no answer.
        const ownerView = await startInterview(owner, bookId, { scope: 'ELEMENT', elementId: mara, depth: 2, detail: 3 }, deps);
        const sessionId = ownerView.session.id;
        const q = ownerView.round!.questions.find((x) => x.storyFactId === fact.id)!;
        expect(q).toMatchObject({ generator: 'SOURCES', angle: 'SERIES' });
        expect(q.seriesFactReserved).toBeUndefined();
        expect((await getInterview(co, bookId, sessionId)).round!.questions.find((x) => x.id === q.id)).toMatchObject({ text: q.text, seriesFactReserved: true });
        await answerQuestion(owner, bookId, sessionId, q.id, { choice: SOURCE_NO });
        const denials = () => prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, actorUserId: co.userId, action: 'AUTHZ_DENIED' } });
        const deniedBefore = await denials();
        expect(await statusOf(answerQuestion(co, bookId, sessionId, q.id, { choice: SOURCE_YES }))).toBe(403);
        expect(await statusOf(skipQuestion(co, bookId, sessionId, q.id))).toBe(403);
        expect(await statusOf(decideLater(co, bookId, sessionId, q.id))).toBe(403);
        expect(await denials()).toBe(deniedBefore + 3);
        const answers = await prisma.answer.findMany({ where: { questionId: q.id }, select: { id: true, answeredById: true, revision: true }, take: 5 });
        expect(answers).toEqual([{ id: expect.any(String), answeredById: owner.userId, revision: 1 }]);

        // The co-author closes the round: the owner's answer decides the fact, recorded as the owner's decision. A
        // full member's answer is not lost because a co-author closed the round.
        await closeRound(co, bookId, sessionId, String(ownerView.round!.number), { skipUnanswered: true });
        expect(await statusOfFact(fact.id)).toEqual({ status: 'REJECTED', decidedById: owner.userId, decidedByAnswerId: answers[0].id });
        const decided = await prisma.auditLog.findFirstOrThrow({ where: { action: 'STORY_FACT_DECIDED', entityId: fact.id }, select: { actorUserId: true, detailsJson: true } });
        expect(decided).toMatchObject({ actorUserId: co.userId, detailsJson: { status: 'REJECTED', fromAnswerId: answers[0].id, decidedById: owner.userId } });
    }, 60_000);

    describe('a series fact is decided only from a full member\'s answer, read as their membership stands at the close', () => {
        async function seriesInterview(title: string) {
            const owner = workspaceCtx(await createAccount());
            const bookId = (await createBook(owner, { title })).id;
            const mara = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Mara' })).id;
            const seriesSourceId = await ingestText(owner, { kind: 'series' }, 'Book one. Mara wants to leave the guild for good.', 'book-one.txt');
            await setSeriesOptIn(owner, bookId, seriesSourceId, true);
            const view = await startInterview(owner, bookId, { scope: 'ELEMENT', elementId: mara, depth: 2, detail: 3 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
            const q = view.round!.questions.find((x) => x.generator === 'SOURCES' && x.angle === 'SERIES')!;
            const fact = () => prisma.storyFact.findUniqueOrThrow({ where: { id: q.storyFactId! }, select: { status: true, decidedById: true, decidedByAnswerId: true } });
            return { owner, bookId, sessionId: view.session.id, roundNumber: String(view.round!.number), q, fact };
        }

        it('a co-author\'s answer over the owner\'s (recorded before the answer-time refusal) decides nothing when the owner stops', async () => {
            const { owner, bookId, sessionId, q, fact } = await seriesInterview('Series answers');
            const co = await inviteAndAccept(owner, 'CO_AUTHOR', [bookId]);
            await answerQuestion(owner, bookId, sessionId, q.id, { choice: SOURCE_NO });
            await runInWorkspaceContext(co, (db) => recordAnswer(db, co, sessionId, q.id, { status: 'ANSWERED', text: null, choice: SOURCE_YES, scale: null, acceptedRecommendation: false }));
            await stopInterview(owner, bookId, sessionId);
            expect(await fact()).toEqual({ status: 'PENDING', decidedById: null, decidedByAnswerId: null });
            expect(await prisma.auditLog.count({ where: { action: 'STORY_FACT_DECIDED', entityId: q.storyFactId! } })).toBe(0);
        }, 60_000);

        it('a co-author who finishes the round leaves it unanswered, never skipped in their name, for a full member to decide', async () => {
            const { owner, bookId, sessionId, roundNumber, q, fact } = await seriesInterview('Series close');
            const co = await inviteAndAccept(owner, 'CO_AUTHOR', [bookId]);
            const questions = await prisma.question.findMany({ where: { sessionId, supersededAt: null }, select: { id: true }, take: 50 });
            expect(questions.length).toBeGreaterThan(1);
            // The co-author's Finish round sends "skip the rest" (the reserved card reads open on their screen).
            await closeRound(co, bookId, sessionId, roundNumber, { skipUnanswered: true });
            expect(await prisma.answer.count({ where: { questionId: q.id } })).toBe(0);
            // Every other unanswered question is skipped, as ever, in the co-author's name.
            const others = questions.filter((x) => x.id !== q.id).map((x) => x.id);
            const skipped = await prisma.answer.findMany({ where: { questionId: { in: others } }, select: { status: true, answeredById: true }, take: 50 });
            expect(skipped).toHaveLength(others.length);
            expect(skipped.every((a) => a.status === 'SKIPPED' && a.answeredById === co.userId)).toBe(true);
            expect(await fact()).toEqual({ status: 'PENDING', decidedById: null, decidedByAnswerId: null });
            const closed = await prisma.auditLog.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, action: 'INTERVIEW_ROUND_CLOSED' }, select: { detailsJson: true } });
            expect(closed.detailsJson).toMatchObject({ skippedAtClose: others.length, seriesLeftUnanswered: 1 });
            // The fact waits for a full member, who decides it on the Facts page.
            await decideFact(owner, q.storyFactId!, 'CONFIRM');
            expect(await fact()).toMatchObject({ status: 'CONFIRMED', decidedById: owner.userId });
        }, 60_000);

        it('an editor\'s answer decides it while they are a full member, and nothing once they have become a collaborator', async () => {
            const { owner, bookId, sessionId, roundNumber, q, fact } = await seriesInterview('Series editor');
            const editor = await createBareUser();
            await prisma.workspaceMembership.create({ data: { workspaceId: owner.workspaceId, userId: editor.id, role: 'EDITOR' } });
            await answerQuestion(await contextOf(owner, editor.id), bookId, sessionId, q.id, { choice: SOURCE_YES });
            await prisma.workspaceMembership.update({ where: { workspaceId_userId: { workspaceId: owner.workspaceId, userId: editor.id } }, data: { collaboratorKind: 'CO_AUTHOR' } });
            await closeRound(owner, bookId, sessionId, roundNumber, { skipUnanswered: true });
            expect(await fact()).toEqual({ status: 'PENDING', decidedById: null, decidedByAnswerId: null });
        }, 60_000);

        it('an editor who is still a full member decides it, recorded as theirs, whoever closes', async () => {
            const { owner, bookId, sessionId, roundNumber, q, fact } = await seriesInterview('Series editor stays');
            const editor = await createBareUser();
            await prisma.workspaceMembership.create({ data: { workspaceId: owner.workspaceId, userId: editor.id, role: 'EDITOR' } });
            const answered = await answerQuestion(await contextOf(owner, editor.id), bookId, sessionId, q.id, { choice: SOURCE_YES });
            expect(answered.answer).toMatchObject({ status: 'ANSWERED', choice: SOURCE_YES });
            await closeRound(owner, bookId, sessionId, roundNumber, { skipUnanswered: true });
            const answer = await prisma.answer.findFirstOrThrow({ where: { questionId: q.id }, select: { id: true } });
            expect(await fact()).toEqual({ status: 'CONFIRMED', decidedById: editor.id, decidedByAnswerId: answer.id });
        }, 60_000);
    });

    it('an interview\'s series source question keeps the source\'s words from an editor collaborator and a beta reader', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Series transcript' })).id;
        const mara = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Mara' })).id;
        await ingestText(owner, { kind: 'book', bookId }, 'Mara never learned to swim in the bay.', 'draft-wqxz.txt');
        const seriesSourceId = await ingestText(owner, { kind: 'series' }, 'Book one. Mara wants to leave the guild for good.', 'series-qvzk.txt');
        await setSeriesOptIn(owner, bookId, seriesSourceId, true);
        const started = await startInterview(owner, bookId, { scope: 'ELEMENT', elementId: mara, depth: 2, detail: 3 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        const series = started.round!.questions.find((q) => q.generator === 'SOURCES' && q.angle === 'SERIES')!;
        const own = started.round!.questions.find((q) => q.generator === 'SOURCES' && q.angle !== 'SERIES')!;
        expect(series.text).toContain('series-qvzk.txt');
        expect(own.text).toContain('draft-wqxz.txt');
        await answerQuestion(owner, bookId, started.session.id, series.id, { choice: SOURCE_YES });

        const readers = new Map<string, WorkspaceRequestContext>();
        for (const kind of ['EDITOR', 'BETA_READER'] as const) {
            const ctx = await inviteAndAccept(owner, kind, [bookId]);
            readers.set(kind, ctx);
            const view = await getInterview(ctx, bookId, started.session.id);
            const shown = view.round!.questions.find((q) => q.id === series.id)!;
            expect(shown).toMatchObject({ text: '', storyFactId: null, seriesSourceWithheld: true, generator: 'SOURCES', angle: 'SERIES', options: series.options });
            expect(shown.answer).toMatchObject({ status: 'ANSWERED', choice: SOURCE_YES });
            // The book's own source is the book's, and reads as it is.
            expect(view.round!.questions.find((q) => q.id === own.id)).toMatchObject({ text: own.text });
            const wire = JSON.stringify(view);
            expect(wire).not.toContain('series-qvzk');
            expect(wire).not.toContain('leave the guild');
        }
        // A co-author reads the series library, and the question as asked.
        const co = await inviteAndAccept(owner, 'CO_AUTHOR', [bookId]);
        expect((await getInterview(co, bookId, started.session.id)).round!.questions.find((q) => q.id === series.id)).toMatchObject({ text: series.text, storyFactId: series.storyFactId });
        expect((await getInterview(owner, bookId, started.session.id)).round!.questions.find((q) => q.id === series.id)!.seriesSourceWithheld).toBeUndefined();

        // Set aside to decide later, it is an open question on the Continuity page: worded for a reader who reaches the
        // series library, withheld from one who does not.
        await decideLater(owner, bookId, started.session.id, series.id);
        const laterOf = async (ctx: WorkspaceRequestContext) => (await getContinuityPage(ctx, bookId)).decideLater.items.find((d) => d.sessionId === started.session.id && d.fieldKeys.length > 0 && (d.question === series.text || d.seriesSourceWithheld));
        for (const ctx of [owner, co]) expect(await laterOf(ctx)).toMatchObject({ question: series.text });
        expect((await laterOf(owner))!.seriesSourceWithheld).toBeUndefined();
        for (const [kind, ctx] of readers) {
            const page = await getContinuityPage(ctx, bookId);
            expect({ kind, later: await laterOf(ctx) }).toMatchObject({ kind, later: { question: '', seriesSourceWithheld: true } });
            const wire = JSON.stringify(page);
            expect(wire).not.toContain('series-qvzk');
            expect(wire).not.toContain('leave the guild');
        }
    }, 60_000);

    /**
     * A book drawing on its own source and a series source, both facts confirmed, and one stress test the OWNER ran: a
     * weak point whose label and question restate the series fact and cite it and the series passage, and one citing
     * the book's own fact and passage.
     */
    async function seriesStressTest(title: string) {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title })).id;
        await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Mara', summary: 'A guild clerk.' });
        const ownSourceId = await ingestText(owner, { kind: 'book', bookId }, '# Chapter Ownedq\n\nMara wants the salt road reopened before winter.', 'draft-wqxz.md');
        const seriesSourceId = await ingestText(owner, { kind: 'series' }, '# Chapter Zqxv\n\nMara wants to leave the guild for good.', 'series-qvzk.md');
        await setSeriesOptIn(owner, bookId, seriesSourceId, true);
        // The retriever shows the canon's CONFIRMED facts: the owner confirms both, the series one too (a member may).
        for (const f of (await listBookFacts(owner, bookId)).facts) await decideFact(owner, f.id, 'CONFIRM');

        const tags: Record<string, string | undefined> = {};
        const tester = scriptedTester((blocks: ReadonlyArray<{ label: string; text: string }>) => {
            const factTag = (marker: string) => /^(F\d+)\./.exec(blocks.find((b) => b.label === 'facts')?.text.split('\n').find((l) => l.includes(marker)) ?? '')?.[1];
            const passageTag = (marker: string) => /^(P\d+)\./.exec(blocks.find((b) => b.label.startsWith('passages.') && b.text.includes(marker))?.text ?? '')?.[1];
            tags.seriesFact = factTag('leave the guild');
            tags.ownFact = factTag('salt road');
            tags.seriesPassage = passageTag('Zqxv');
            tags.ownPassage = passageTag('Ownedq');
            const maraTag = /^(E\d+)\./m.exec(blocks.find((b) => b.label === 'elements')!.text)![1];
            return {
                weakPoints: [
                    // The model's label and question restate the series fact: the validator holds them to the canon, which holds it.
                    { kind: 'OTHER', title: 'Mara would leave the guild for good', questions: ['Why does Mara want to leave the guild for good?'], cites: [tags.seriesFact, tags.seriesPassage, maraTag].filter(Boolean) },
                    { kind: 'OTHER', title: 'The road', questions: ['Why must the road open before winter?'], cites: [tags.ownFact, tags.ownPassage].filter(Boolean) },
                ],
            };
        });
        expect((await runStressTest(owner, bookId, { tester })).outcome).toBe('OK');
        expect(tags).toEqual({ seriesFact: expect.stringMatching(/^F\d+$/), ownFact: expect.stringMatching(/^F\d+$/), seriesPassage: expect.stringMatching(/^P\d+$/), ownPassage: expect.stringMatching(/^P\d+$/) });

        const citationsOf = async (ctx: WorkspaceRequestContext) => {
            const page = await getStressTestPage(ctx, bookId, { gate: () => ({ mounted: true as const, recordKind: 'structural' as const }) });
            const test = page.tests[0];
            expect(await getStressTest(ctx, bookId, test.id)).toEqual(test);
            return {
                testId: test.id,
                wire: JSON.stringify(page),
                cites: test.weakPoints.map((w) => w.citations.map((c) => [c.type, c.label, c.seriesSourceWithheld])),
                points: test.weakPoints.map((w) => ({ kind: w.kind, title: w.title, questions: w.questions, seriesSourceWithheld: w.seriesSourceWithheld, seriesSourceUnrecorded: w.seriesSourceUnrecorded })),
            };
        };
        return { owner, bookId, ownSourceId, seriesSourceId, citationsOf };
    }

    const SERIES_POINT = { kind: 'OTHER', title: 'Mara would leave the guild for good', questions: ['Why does Mara want to leave the guild for good?'], seriesSourceWithheld: undefined, seriesSourceUnrecorded: undefined };
    const ROAD_POINT = { kind: 'OTHER', title: 'The road', questions: ['Why must the road open before winter?'], seriesSourceWithheld: undefined, seriesSourceUnrecorded: undefined };
    const WITHHELD_POINT = { kind: 'OTHER', title: '', questions: [], seriesSourceWithheld: true, seriesSourceUnrecorded: undefined };
    const expectNoSeriesWords = (wire: string) => {
        expect(wire).not.toContain('leave the guild');
        expect(wire).not.toContain('for good');
        expect(wire).not.toContain('Zqxv');
    };

    it('a stress test\'s weak point resting on a series fact or passage keeps its words, and theirs, from an editor collaborator and a beta reader, also once the series source is removed', async () => {
        const { owner, bookId, ownSourceId, seriesSourceId, citationsOf } = await seriesStressTest('Series stress');
        // A member, and a co-author (who reads the series library), read every citation as it is.
        const coAuthor = await inviteAndAccept(owner, 'CO_AUTHOR', [bookId]);
        for (const ctx of [owner, coAuthor]) {
            const { cites, points } = await citationsOf(ctx);
            expect(points).toEqual([SERIES_POINT, ROAD_POINT]);
            expect(cites).toEqual([
                [['FACT', 'Mara: Mara wants to leave the guild for good.', undefined], ['PASSAGE', 'Chapter Zqxv', undefined], ['ELEMENT', 'Mara', undefined]],
                [['FACT', expect.stringContaining('salt road'), undefined], ['PASSAGE', 'Chapter Ownedq', undefined]],
            ]);
        }
        // An editor collaborator and a beta reader see that a series fact and passage are cited, never their words, nor
        // the label and questions of the weak point resting on them; the book's own source reads as it is.
        const readers = new Map<string, WorkspaceRequestContext>();
        for (const kind of ['EDITOR', 'BETA_READER'] as const) readers.set(kind, await inviteAndAccept(owner, kind, [bookId]));
        for (const [kind, ctx] of readers) {
            const { wire, cites, points } = await citationsOf(ctx);
            expect({ kind, points }).toEqual({ kind, points: [WITHHELD_POINT, ROAD_POINT] });
            expect({ kind, cites }).toEqual({
                kind,
                cites: [
                    [['FACT', null, true], ['PASSAGE', null, true], ['ELEMENT', 'Mara', undefined]],
                    [['FACT', expect.stringContaining('salt road'), undefined], ['PASSAGE', 'Chapter Ownedq', undefined]],
                ],
            });
            expectNoSeriesWords(wire);
        }

        // The series source is removed: its fact and chunk go with it. The weak point recorded where its citations came
        // from, so it stays withheld from both, as resting on the series library; a member reads the citations as gone.
        await removeSource(owner, seriesSourceId);
        for (const [kind, ctx] of readers) {
            const { wire, cites, points } = await citationsOf(ctx);
            expect({ kind, points }).toEqual({ kind, points: [WITHHELD_POINT, ROAD_POINT] });
            expect({ kind, cites: cites[0] }).toEqual({ kind, cites: [['FACT', null, true], ['PASSAGE', null, true], ['ELEMENT', 'Mara', undefined]] });
            expectNoSeriesWords(wire);
        }
        for (const ctx of [owner, coAuthor]) {
            const { cites, points } = await citationsOf(ctx);
            expect(points).toEqual([SERIES_POINT, ROAD_POINT]);
            expect(cites[0]).toEqual([['FACT', null, undefined], ['PASSAGE', null, undefined], ['ELEMENT', 'Mara', undefined]]);
        }

        // The book's own source is removed too: its weak point recorded that it rested on the book's own library, so
        // it still reads in full to both, its citations as gone.
        await removeSource(owner, ownSourceId);
        for (const [kind, ctx] of readers) {
            const { cites, points } = await citationsOf(ctx);
            expect({ kind, points }).toEqual({ kind, points: [WITHHELD_POINT, ROAD_POINT] });
            expect({ kind, cites: cites[1] }).toEqual({ kind, cites: [['FACT', null, undefined], ['PASSAGE', null, undefined]] });
        }
    }, 90_000);

    it('a weak point written before its citations recorded their library is read from its cited rows while they stand, and withheld once one is gone', async () => {
        const { owner, bookId, ownSourceId, seriesSourceId, citationsOf } = await seriesStressTest('Series stress before');
        const { testId } = await citationsOf(owner);
        // As every weak point written before the marker: its citations carry type and id alone (the owning role may
        // rewrite a row app_user cannot).
        const stripped = await prisma.$executeRawUnsafe(
            `UPDATE "StressWeakPoint" SET "citations" = (SELECT jsonb_agg(c - 'series' ORDER BY n) FROM jsonb_array_elements("citations") WITH ORDINALITY AS a(c, n)) WHERE "stressTestId" = $1`,
            testId,
        );
        expect(stripped).toBe(2);
        const rows = await prisma.stressWeakPoint.findMany({ where: { stressTestId: testId }, select: { citations: true } });
        expect(JSON.stringify(rows)).not.toContain('series');
        const readers = new Map<string, WorkspaceRequestContext>();
        for (const kind of ['EDITOR', 'BETA_READER'] as const) readers.set(kind, await inviteAndAccept(owner, kind, [bookId]));

        // While the cited rows stand, they say which came from the series library.
        for (const [kind, ctx] of readers) {
            const { wire, cites, points } = await citationsOf(ctx);
            expect({ kind, points }).toEqual({ kind, points: [WITHHELD_POINT, ROAD_POINT] });
            expect({ kind, cites: cites[0] }).toEqual({ kind, cites: [['FACT', null, true], ['PASSAGE', null, true], ['ELEMENT', 'Mara', undefined]] });
            expectNoSeriesWords(wire);
        }
        // Once the series source is gone, nothing says where its fact and passage came from: the weak point is withheld
        // as possibly resting on the series library, its gone citations read as gone.
        await removeSource(owner, seriesSourceId);
        const UNRECORDED_POINT = { ...WITHHELD_POINT, seriesSourceUnrecorded: true };
        for (const [kind, ctx] of readers) {
            const { wire, cites, points } = await citationsOf(ctx);
            expect({ kind, points }).toEqual({ kind, points: [UNRECORDED_POINT, ROAD_POINT] });
            expect({ kind, cites: cites[0] }).toEqual({ kind, cites: [['FACT', null, undefined], ['PASSAGE', null, undefined], ['ELEMENT', 'Mara', undefined]] });
            expectNoSeriesWords(wire);
        }
        // So is one resting on the book's own source once that is gone: it cannot be told apart.
        await removeSource(owner, ownSourceId);
        for (const [kind, ctx] of readers) expect({ kind, points: (await citationsOf(ctx)).points }).toEqual({ kind, points: [UNRECORDED_POINT, UNRECORDED_POINT] });
        // A member reads both in full.
        expect((await citationsOf(owner)).points).toEqual([SERIES_POINT, ROAD_POINT]);
    }, 90_000);

    /**
     * A stress test whose tester does `during` INSIDE the call, after the canon was read and before it answers (the
     * window in which a member may remove a series source or reject a series fact), then answers three weak points: one
     * whose words restate the series fact and that cites it and Mara; one in words of its own ("next step") that cites
     * the series fact and Mara; and one citing the book's own fact.
     */
    async function stressTestDuring(title: string, during: (ids: { owner: WorkspaceRequestContext; seriesSourceId: string; seriesFactId: string }) => Promise<unknown>) {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title })).id;
        await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Mara', summary: 'A guild clerk.' });
        await ingestText(owner, { kind: 'book', bookId }, '# Chapter Ownedq\n\nMara wants the salt road reopened before winter.', 'draft-wqxz.md');
        const seriesSourceId = await ingestText(owner, { kind: 'series' }, '# Chapter Zqxv\n\nMara wants to leave the guild for good.', 'series-qvzk.md');
        await setSeriesOptIn(owner, bookId, seriesSourceId, true);
        const facts = (await listBookFacts(owner, bookId)).facts;
        for (const f of facts) await decideFact(owner, f.id, 'CONFIRM');
        const seriesFactId = facts.find((f) => f.statement.includes('leave the guild'))!.id;
        const tags: Record<string, string | undefined> = {};
        const tester = () => ({
            async extract(request: { data: ReadonlyArray<{ label: string; text: string }> }) {
                const blocks = request.data;
                const factTag = (marker: string) => /^(F\d+)\./.exec(blocks.find((b) => b.label === 'facts')?.text.split('\n').find((l) => l.includes(marker)) ?? '')?.[1];
                tags.seriesFact = factTag('leave the guild');
                tags.ownFact = factTag('salt road');
                const maraTag = /^(E\d+)\./m.exec(blocks.find((b) => b.label === 'elements')!.text)![1];
                await during({ owner, seriesSourceId, seriesFactId });
                const output = {
                    weakPoints: [
                        { kind: 'OTHER', title: 'Mara would leave the guild for good', questions: ['Why does Mara want to leave the guild for good?'], cites: [tags.seriesFact, maraTag] },
                        { kind: 'OTHER', title: 'Mara\'s next step', questions: ['What is the next step for Mara?'], cites: [tags.seriesFact, maraTag] },
                        { kind: 'OTHER', title: 'The road', questions: ['Why must the road open before winter?'], cites: [tags.ownFact] },
                    ],
                };
                return { ok: true as const, output, tokensUsed: 10, costMicroUsd: 1_000, callIds: [] };
            },
        });
        expect((await runStressTest(owner, bookId, { tester })).outcome).toBe('OK');
        expect(tags).toEqual({ seriesFact: expect.stringMatching(/^F\d+$/), ownFact: expect.stringMatching(/^F\d+$/) });
        const view = async (ctx: WorkspaceRequestContext) => {
            const page = await getStressTestPage(ctx, bookId, { gate: () => ({ mounted: true as const, recordKind: 'structural' as const }) });
            const test = page.tests[0];
            return {
                testId: test.id,
                wire: JSON.stringify(page),
                cites: test.weakPoints.map((w) => w.citations.map((c) => [c.type, c.label, c.seriesSourceWithheld])),
                points: test.weakPoints.map((w) => ({ title: w.title, questions: w.questions, seriesSourceWithheld: w.seriesSourceWithheld })),
            };
        };
        const readers = new Map<string, WorkspaceRequestContext>();
        for (const kind of ['EDITOR', 'BETA_READER'] as const) readers.set(kind, await inviteAndAccept(owner, kind, [bookId]));
        return { owner, bookId, seriesFactId, readers, view };
    }

    const LEAVE = { title: 'Mara would leave the guild for good', questions: ['Why does Mara want to leave the guild for good?'], seriesSourceWithheld: undefined };
    const NEXT = { title: 'Mara\'s next step', questions: ['What is the next step for Mara?'], seriesSourceWithheld: undefined };
    const ROAD = { title: 'The road', questions: ['Why must the road open before winter?'], seriesSourceWithheld: undefined };
    const HIDDEN = { title: '', questions: [], seriesSourceWithheld: true };
    const expectNothingOfTheSeries = (wire: string) => {
        expectNoSeriesWords(wire);
        expect(wire).not.toContain('next step');
    };

    it('a series source removed while the stress test runs still keeps the weak points resting on it from an editor collaborator and a beta reader', async () => {
        const { owner, readers, view } = await stressTestDuring('Removed mid-run', ({ owner: o, seriesSourceId }) => removeSource(o, seriesSourceId));
        const { testId } = await view(owner);
        // The series fact was gone when the weak points were written; its citation is KEPT, marked series, from the canon
        // the model was shown (it reads as gone), never dropped so that the weak point reads as citing only Mara.
        const stored = await prisma.stressWeakPoint.findMany({ where: { stressTestId: testId }, orderBy: { position: 'asc' }, select: { citations: true } });
        expect(stored.map((r) => (r.citations as Array<{ type: string; series?: boolean }>).map((c) => [c.type, c.series]))).toEqual([
            [['FACT', true], ['ELEMENT', undefined]],
            [['FACT', true], ['ELEMENT', undefined]],
            [['FACT', false]],
        ]);
        for (const [kind, ctx] of readers) {
            const { wire, cites, points } = await view(ctx);
            expect({ kind, points }).toEqual({ kind, points: [HIDDEN, HIDDEN, ROAD] });
            expect({ kind, cites: cites.slice(0, 2) }).toEqual({ kind, cites: [[['FACT', null, true], ['ELEMENT', 'Mara', undefined]], [['FACT', null, true], ['ELEMENT', 'Mara', undefined]]] });
            expectNothingOfTheSeries(wire);
        }
        // A member reads them in full, the series fact as gone.
        const mine = await view(owner);
        expect(mine.points).toEqual([LEAVE, NEXT, ROAD]);
        expect(mine.cites[1]).toEqual([['FACT', null, undefined], ['ELEMENT', 'Mara', undefined]]);
    }, 90_000);

    it('a series fact rejected while the stress test runs still keeps the weak points resting on it from an editor collaborator and a beta reader', async () => {
        const r = await stressTestDuring('Rejected mid-run', ({ owner: o, seriesFactId }) => decideFact(o, seriesFactId, 'REJECT'));
        expect((await prisma.storyFact.findUniqueOrThrow({ where: { id: r.seriesFactId }, select: { status: true } })).status).toBe('REJECTED');
        for (const [kind, ctx] of r.readers) {
            const { wire, cites, points } = await r.view(ctx);
            expect({ kind, points }).toEqual({ kind, points: [HIDDEN, HIDDEN, ROAD] });
            expect({ kind, cites: cites[1] }).toEqual({ kind, cites: [['FACT', null, true], ['ELEMENT', 'Mara', undefined]] });
            expectNothingOfTheSeries(wire);
        }
        expect((await r.view(r.owner)).points).toEqual([LEAVE, NEXT, ROAD]);
    }, 90_000);

    it('a weak point citing a series fact past the citations it keeps is still kept from an editor collaborator and a beta reader', async () => {
        // Owner decision 13: a weak point is withheld by what it CITES. One citing eight of the book's own elements and
        // then the series fact keeps the series fact when its citations are cut to CITES_PER_WEAK_POINT_MAX (series rows
        // first), so its words never reach a reader kept from the series library.
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Series fact cited ninth' })).id;
        await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Mara', summary: 'A clerk.' });
        for (let i = 2; i <= CITES_PER_WEAK_POINT_MAX + 1; i++) await createElement(owner, bookId, { kind: 'CHARACTER', name: `Porter ${i}`, summary: 'A porter.' });
        const seriesSourceId = await ingestText(owner, { kind: 'series' }, 'Book one. Mara wants to leave the guild for good.', 'series-qvzk.txt');
        await setSeriesOptIn(owner, bookId, seriesSourceId, true);
        for (const f of (await listBookFacts(owner, bookId)).facts) await decideFact(owner, f.id, 'CONFIRM');
        const shownTags: { elements: string[]; seriesFact?: string } = { elements: [] };
        const tester = scriptedTester((blocks: ReadonlyArray<{ label: string; text: string }>) => {
            shownTags.elements = [...blocks.find((b) => b.label === 'elements')!.text.matchAll(/^(E\d+)\./gm)].map((m) => m[1]);
            shownTags.seriesFact = /^(F\d+)\./.exec(blocks.find((b) => b.label === 'facts')?.text.split('\n').find((l) => l.includes('leave the guild')) ?? '')?.[1];
            const cites = [...shownTags.elements.slice(0, CITES_PER_WEAK_POINT_MAX), shownTags.seriesFact];
            return { weakPoints: [{ kind: 'OTHER', title: 'Is Mara leaving the guild', questions: ['Why is Mara leaving the guild?'], cites }] };
        });
        expect((await runStressTest(owner, bookId, { tester })).outcome).toBe('OK');
        expect(shownTags.elements).toHaveLength(CITES_PER_WEAK_POINT_MAX + 1);
        expect(shownTags.seriesFact).toMatch(/^F\d+$/);

        const page = async (ctx: WorkspaceRequestContext) => {
            const p = await getStressTestPage(ctx, bookId, { gate: () => ({ mounted: true as const, recordKind: 'structural' as const }) });
            const w = p.tests[0].weakPoints[0];
            return { testId: p.tests[0].id, wire: JSON.stringify(p), point: { title: w.title, questions: w.questions, seriesSourceWithheld: w.seriesSourceWithheld }, cites: w.citations.map((c) => [c.type, c.seriesSourceWithheld]) };
        };
        // Stored: the series fact, marked series, and the first seven elements, in the model's order (the eighth went).
        const { testId } = await page(owner);
        const stored = await prisma.stressWeakPoint.findMany({ where: { stressTestId: testId }, select: { citations: true } });
        expect(stored).toHaveLength(1);
        const citations = stored[0].citations as Array<{ type: string; series?: boolean }>;
        expect(citations).toHaveLength(CITES_PER_WEAK_POINT_MAX);
        expect(citations.map((c) => [c.type, c.series])).toEqual([...Array.from({ length: CITES_PER_WEAK_POINT_MAX - 1 }, () => ['ELEMENT', undefined]), ['FACT', true]]);

        const expectedCites = [...Array.from({ length: CITES_PER_WEAK_POINT_MAX - 1 }, () => ['ELEMENT', undefined]), ['FACT', true]];
        for (const kind of ['EDITOR', 'BETA_READER'] as const) {
            const ctx = await inviteAndAccept(owner, kind, [bookId]);
            const { wire, point, cites } = await page(ctx);
            expect({ kind, point }).toEqual({ kind, point: { title: '', questions: [], seriesSourceWithheld: true } });
            expect({ kind, cites }).toEqual({ kind, cites: expectedCites });
            expect(wire).not.toContain('leaving the guild');
            expect(wire).not.toContain('leave the guild');
        }
        // A member, and a co-author, read it in full.
        for (const ctx of [owner, await inviteAndAccept(owner, 'CO_AUTHOR', [bookId])]) {
            expect((await page(ctx)).point).toEqual({ title: 'Is Mara leaving the guild', questions: ['Why is Mara leaving the guild?'], seriesSourceWithheld: undefined });
        }
    }, 90_000);
});

describe('the bible\'s bundle and PDF (D46 answer 11; review HIGH 1)', () => {
    it('a co-author and every member export it; an editor collaborator and a beta reader do not; the author bio goes only to a member', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Exported' })).id;
        await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Wren' });
        await seedMaterials(owner, bookId, 'Bioq');
        const reader = await createBareUser();
        await prisma.workspaceMembership.create({ data: { workspaceId: owner.workspaceId, userId: reader.id, role: 'READER' } });
        const readerCtx = await contextOf(owner, reader.id);
        const kinds = {
            OWNER: owner,
            READER: readerCtx,
            CO_AUTHOR: await inviteAndAccept(owner, 'CO_AUTHOR', [bookId]),
            EDITOR: await inviteAndAccept(owner, 'EDITOR', [bookId]),
            BETA_READER: await inviteAndAccept(owner, 'BETA_READER', [bookId]),
        };
        const bioPath = materialPath('AUTHOR_BIO');
        const letterPath = materialPath('QUERY_LETTER');
        for (const [kind, ctx] of Object.entries(kinds)) {
            if (kind === 'EDITOR' || kind === 'BETA_READER') {
                expect(await statusOf(exportBibleBundle(ctx, bookId))).toBe(403);
                expect(await statusOf(exportBiblePdf(ctx, bookId))).toBe(403);
                continue;
            }
            const files = readZip((await exportBibleBundle(ctx, bookId)).bytes, BUNDLE_ZIP_LIMITS);
            const paths = [...files.keys()];
            const bio = paths.find((p) => p.endsWith(bioPath));
            const letter = paths.find((p) => p.endsWith(letterPath));
            // Every reader of the book's materials gets the drafts; only a full member gets the workspace's bio.
            expect(letter).toBeDefined();
            if (kind === 'CO_AUTHOR') {
                expect(bio).toBeUndefined();
                const all = [...files.values()].map((b) => Buffer.from(b).toString('utf8')).join('\n');
                expect(all).not.toContain('river engineer');
            } else {
                expect(bio).toBeDefined();
            }
            expect((await exportBiblePdf(ctx, bookId)).bytes.byteLength).toBeGreaterThan(0);
        }
    });
});

describe('comments', () => {
    let owner: WorkspaceRequestContext;
    let bookId: string;
    let otherBook: string;
    let elementId: string;
    let editor: WorkspaceRequestContext;
    let beta: WorkspaceRequestContext;

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookId = (await createBook(owner, { title: 'Comments' })).id;
        otherBook = (await createBook(owner, { title: 'Other' })).id;
        elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        beta = await inviteAndAccept(owner, 'BETA_READER', [bookId]);
    });

    it('a thread on an element: started by an editor, replied to by the author, resolved by the author only', async () => {
        const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Is <b>she</b> older?' });
        expect(thread.comments).toHaveLength(1);
        expect(thread.comments[0].body).toBe('Is she older?');
        const replied = await addComment(owner, bookId, thread.id, 'She is.');
        expect(replied.comments.map((c) => c.mine)).toEqual([false, true]);
        expect(await statusOf(setThreadResolved(editor, bookId, thread.id, true))).toBe(403);
        await setThreadResolved(owner, bookId, thread.id, true);
        const [listed] = (await listThreads(editor, bookId, { type: 'ELEMENT', id: elementId })).threads;
        expect(listed.resolved).toBe(true);
        // A reply reopens it.
        expect((await addComment(editor, bookId, thread.id, 'Thanks')).resolved).toBe(false);
        // Stored encrypted: the column holds an envelope, not the words.
        const [raw] = await prisma.$queryRaw<{ body: string }[]>`SELECT body FROM "Comment" WHERE "threadId" = ${thread.id} ORDER BY "createdAt" ASC LIMIT 1`;
        expect(raw.body.startsWith('v2:')).toBe(true);
    });

    it('a comment is edited and deleted by its writer only; a thread left empty goes', async () => {
        const thread = await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Check her age.' });
        const commentId = thread.comments[0].id;
        expect(await statusOf(editComment(editor, bookId, commentId, 'Mine now'))).toBe(403);
        expect(await statusOf(deleteComment(editor, bookId, commentId))).toBe(403);
        await editComment(owner, bookId, commentId, 'Check her age again.');
        expect((await deleteComment(owner, bookId, commentId)).threadDeleted).toBe(true);
        expect(await prisma.commentThread.count({ where: { id: thread.id } })).toBe(0);
    });

    it('a beta reader reads and writes comments, and never resolves (D46 answer 1)', async () => {
        const thread = await createThread(beta, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Lost me here.' });
        expect((await listThreads(beta, bookId, { type: 'ELEMENT', id: elementId })).threads.map((t) => t.id)).toContain(thread.id);
        expect((await addComment(beta, bookId, thread.id, 'Still lost.')).comments).toHaveLength(2);
        expect(await statusOf(setThreadResolved(beta, bookId, thread.id, true))).toBe(403);
        await setThreadResolved(owner, bookId, thread.id, true);
    });

    it('a subject of another book is not found; an empty or long comment is refused by name', async () => {
        const otherElement = (await createElement(owner, otherBook, { kind: 'CHARACTER', name: 'Bram' })).id;
        expect(await statusOf(createThread(owner, bookId, { subject: { type: 'ELEMENT', id: otherElement }, body: 'Hi' }))).toBe(404);
        expect(await reasonOf(createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: '   ' }))).toBe('COMMENT_EMPTY');
        expect(await reasonOf(createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'x'.repeat(4001) }))).toBe('COMMENT_TOO_LONG');
    });

    it('threads go with their subject: an element, a relation', async () => {
        const doomed = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Doomed' })).id;
        const relation = await addRelation(owner, bookId, { fromElementId: elementId, toElementId: doomed, type: 'related_to' });
        const onElement = await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: doomed }, body: 'Cut her?' });
        const onRelation = await createThread(owner, bookId, { subject: { type: 'RELATION', id: relation.id }, body: 'Cousins?' });
        await deleteElement(owner, bookId, doomed);
        expect(await prisma.commentThread.count({ where: { id: { in: [onElement.id, onRelation.id] } } })).toBe(0);
        expect(await prisma.comment.count({ where: { threadId: { in: [onElement.id, onRelation.id] } } })).toBe(0);
    });

    it('a comment on the sample book is refused (read-only for everyone)', async () => {
        const sample = await createSampleBook(owner);
        const anElement = await prisma.bibleElement.findFirstOrThrow({ where: { bookId: sample.bookId }, select: { id: true } });
        expect(await reasonOf(createThread(owner, sample.bookId, { subject: { type: 'ELEMENT', id: anElement.id }, body: 'Hi' }))).toBe('SAMPLE_BOOK_READ_ONLY');
    });
});

describe('editor questions', () => {
    let owner: WorkspaceRequestContext;
    let bookId: string;
    let elementId: string;
    let editor: WorkspaceRequestContext;

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookId = (await createBook(owner, { title: 'Questions' })).id;
        elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
    });

    it('queued by an editor, asked first and verbatim in the author\'s next round, counted, never re-worded', async () => {
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const started = await startInterview(owner, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, deps);
        const sessionId = started.session.id;
        const text = 'What does Ilse refuse to forgive her brother for?';
        const queued = await queueEditorQuestion(editor, bookId, sessionId, { elementId, fieldKey: 'wound', text });
        expect(queued.status).toBe('QUEUED');
        expect(await reasonOf(queueEditorQuestion(editor, bookId, sessionId, { elementId, fieldKey: 'wound', text: `  ${text} ` }))).toBe('EDITOR_QUESTION_DUPLICATE');
        expect((await listEditorQuestions(owner, bookId, sessionId)).questions.map((q) => q.status)).toEqual(['QUEUED']);

        // The author answers the open round, closes it, and asks for the next: the editor's round comes first.
        let view = await getInterview(owner, bookId, sessionId);
        await closeRound(owner, bookId, sessionId, String(view.round!.number), { skipUnanswered: true });
        const usageBefore = await prisma.usageMonth.findFirst({ where: { workspaceId: owner.workspaceId }, select: { questionsGenerated: true } });
        const callsBefore = deps.generator.calls.length;
        view = await nextRound(owner, bookId, sessionId, deps);
        expect(deps.generator.calls.length).toBe(callsBefore);
        const asked = view.round!.questions;
        expect(asked).toHaveLength(1);
        expect(asked[0]).toMatchObject({ text, editorAsked: true, origin: 'GENERATOR' });
        const usageAfter = await prisma.usageMonth.findFirst({ where: { workspaceId: owner.workspaceId }, select: { questionsGenerated: true } });
        expect((usageAfter?.questionsGenerated ?? 0) - (usageBefore?.questionsGenerated ?? 0)).toBe(1);
        expect((await listEditorQuestions(editor, bookId, sessionId)).questions[0]).toMatchObject({ status: 'ASKED', questionId: asked[0].id });
    });

    it('a beta reader may not ask, and a question about another book\'s element is refused', async () => {
        const beta = await inviteAndAccept(owner, 'BETA_READER', [bookId]);
        const started = await startInterview(owner, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        expect(await statusOf(queueEditorQuestion(beta, bookId, started.session.id, { elementId, fieldKey: 'wound', text: 'Why?' }))).toBe(403);
        const other = (await createBook(owner, { title: 'Other' })).id;
        const otherElement = (await createElement(owner, other, { kind: 'CHARACTER', name: 'Bram' })).id;
        expect(await reasonOf(queueEditorQuestion(editor, bookId, started.session.id, { elementId: otherElement, fieldKey: 'wound', text: 'Why?' }))).toBe('ELEMENT_NOT_IN_SCOPE');
    });

    it('the writer or the interview\'s author withdraws a waiting question; another collaborator, even a co-author, does not', async () => {
        const started = await startInterview(owner, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        const q = await queueEditorQuestion(editor, bookId, started.session.id, { elementId, fieldKey: 'wound', text: 'Who taught her to lie?' });
        const other = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        const co = await inviteAndAccept(owner, 'CO_AUTHOR', [bookId]);
        expect(await statusOf(withdrawEditorQuestion(other, bookId, started.session.id, q.id))).toBe(403);
        expect(await statusOf(withdrawEditorQuestion(co, bookId, started.session.id, q.id))).toBe(403);
        expect((await withdrawEditorQuestion(editor, bookId, started.session.id, q.id)).status).toBe('WITHDRAWN');
        const q2 = await queueEditorQuestion(editor, bookId, started.session.id, { elementId, fieldKey: 'wound', text: 'Who taught her to forgive?' });
        expect((await withdrawEditorQuestion(owner, bookId, started.session.id, q2.id)).status).toBe('WITHDRAWN');
    });

    it('a collaborator lists its own questions; the author lists every one', async () => {
        const started = await startInterview(owner, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        const other = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        const mine = await queueEditorQuestion(editor, bookId, started.session.id, { elementId, fieldKey: 'wound', text: 'Mine: what scarred her?' });
        const theirs = await queueEditorQuestion(other, bookId, started.session.id, { elementId, fieldKey: 'wound', text: 'Theirs: who failed her?' });
        const seenByEditor = await listEditorQuestions(editor, bookId, started.session.id);
        expect(seenByEditor.scope).toBe('MINE');
        expect(seenByEditor.questions.map((q) => q.id)).toEqual([mine.id]);
        expect(JSON.stringify(seenByEditor)).not.toContain('Theirs');
        const seenByOwner = await listEditorQuestions(owner, bookId, started.session.id);
        expect(seenByOwner.scope).toBe('ALL');
        expect(seenByOwner.questions.map((q) => q.id).sort()).toEqual([mine.id, theirs.id].sort());
        expect(seenByOwner.questions.every((q) => q.canWithdraw)).toBe(true);
    });

    it('an editor round keeps to the session\'s bounds: a session that ran its rounds ends, its queue left waiting and said', async () => {
        // A fresh element: the book's earlier sessions asked about Ilse in these very words, and the hard repetition gate drops a repeat.
        const fresh = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Wenna' })).id;
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const started = await startInterview(owner, bookId, { scope: 'ELEMENT', elementId: fresh, depth: 2, detail: 3, length: { mode: 'ROUNDS', rounds: 1 } }, deps);
        const sessionId = started.session.id;
        await queueEditorQuestion(editor, bookId, sessionId, { elementId: fresh, fieldKey: 'wound', text: 'One round only: what does she fear?' });
        const view = await getInterview(owner, bookId, sessionId);
        const closed = await closeRound(owner, bookId, sessionId, String(view.round!.number), { skipUnanswered: true });
        // The one round is run: the session ends as it would, and asks no editor round past its length.
        expect(closed.session.status).not.toBe('ACTIVE');
        const session = await prisma.interviewSession.findUniqueOrThrow({ where: { id: sessionId }, select: { roundsRun: true, status: true } });
        expect(session.roundsRun).toBe(1);
        expect(await prisma.interviewRound.count({ where: { sessionId } })).toBe(1);
        const listed = await listEditorQuestions(owner, bookId, sessionId);
        expect(listed.questions.map((q) => q.status)).toEqual(['QUEUED']);
        expect(listed.waitingAfterEnd).toBe(1);
    });
});

describe('share links', () => {
    let owner: WorkspaceRequestContext;
    let bookId: string;
    let ids: string[];

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookId = (await createBook(owner, { title: 'Shared' })).id;
        const ilse = await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse', summary: 'A keeper' });
        await updateElementFields(owner, bookId, ilse.id, { baseVersion: 1, fields: [{ key: 'want', value: 'To keep the light burning.' }] });
        const bram = await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Bram' });
        const research = await createElement(owner, bookId, { kind: 'RESEARCH', name: 'Research Only Zx' });
        const style = await createElement(owner, bookId, { kind: 'STYLE', name: 'House Style Zx' });
        const relation = await addRelation(owner, bookId, { fromElementId: ilse.id, toElementId: bram.id, type: 'related_to', note: 'Secret relation note Wqpz' });
        await saveStoryMap(owner, bookId, 'relationship', {
            expectedVersion: 0,
            nodes: [
                { elementId: ilse.id, x: 0, y: 0, w: 220, h: 88, lane: null },
                { elementId: bram.id, x: 300, y: 0, w: 220, h: 88, lane: null },
            ],
            edges: [{ relationId: relation.id, sourceElementId: ilse.id, targetElementId: bram.id }],
            freeform: [{ id: 'shape:note1', typeName: 'shape', type: 'note', x: 0, y: 200, props: { text: 'Sticky note Wqpz' } }],
        });
        ids = [owner.workspaceId, bookId, ilse.id, bram.id, research.id, style.id, relation.id];
    });

    const carriesNoId = (view: unknown) => {
        const json = JSON.stringify(view);
        for (const id of ids) expect(json).not.toContain(id);
    };

    it('opens signed out to the book\'s bible only — no ids, no research or style entry, relations without their notes — and the token is stored hashed', async () => {
        const { url, link } = await createShareLink(owner, bookId, { subject: 'BIBLE' });
        expect([link.includeRelationNotes, link.includeStickyNotes]).toEqual([false, false]);
        const token = tokenOf(url);
        const row = await prisma.shareLink.findUniqueOrThrow({ where: { id: link.id } });
        expect(row.tokenHash).toBe(shareTokenHash(token));
        const view = await openShareLink('anon', token);
        if (view.subject !== 'BIBLE') throw new Error('expected the bible');
        expect(view.elements.map((e) => e.name).sort()).toEqual(['Bram', 'Ilse']);
        const ilse = view.elements.find((e) => e.name === 'Ilse')!;
        expect(ilse.fields).toEqual([expect.objectContaining({ text: 'To keep the light burning.' })]);
        expect(ilse.relations).toEqual([{ label: expect.any(String), other: 'Bram', note: null, fields: [] }]);
        expect(view.relationNotes).toBe(false);
        const json = JSON.stringify(view);
        expect(json).not.toContain('Wqpz');
        expect(json).not.toContain(' Zx');
        carriesNoId(view);
        const audits = await prisma.auditLog.findMany({ where: { workspaceId: owner.workspaceId, action: { in: ['SHARE_LINK_CREATED', 'SHARE_LINK_REVOKED'] } }, select: { action: true } });
        expect(audits.map((a) => a.action)).toContain('SHARE_LINK_CREATED');
    });

    it('a bible link made with relation notes shows them, and nothing else more (D46 answer 3)', async () => {
        const { url, link } = await createShareLink(owner, bookId, { subject: 'BIBLE', includeRelationNotes: true });
        expect(link.includeRelationNotes).toBe(true);
        const view = await openShareLink('anon', tokenOf(url));
        if (view.subject !== 'BIBLE') throw new Error('expected the bible');
        expect(view.relationNotes).toBe(true);
        const notes = view.elements.flatMap((e) => e.relations.map((r) => r.note));
        expect(notes).toEqual(['Secret relation note Wqpz', 'Secret relation note Wqpz']);
        expect(JSON.stringify(view)).not.toContain('Sticky note');
        carriesNoId(view);
    });

    it('a map link draws nodes and edges by alias, never the sticky notes or relation notes unless made with them', async () => {
        const plain = await createShareLink(owner, bookId, { subject: 'MAP', mapKind: 'RELATIONSHIP' });
        const view = await openShareLink('anon', tokenOf(plain.url));
        if (view.subject !== 'MAP') throw new Error('expected a map');
        expect(view.map.freeform).toEqual([]);
        expect(view.map.nodes.map((n) => n.elementId)).toEqual(['n1', 'n2']);
        expect(view.map.edges).toEqual([expect.objectContaining({ relationId: 'e1', sourceElementId: 'n1', targetElementId: 'n2' })]);
        expect([view.relationNotes, view.stickyNotes]).toEqual([null, null]);
        expect(JSON.stringify(view)).not.toContain('Wqpz');
        carriesNoId(view);

        const full = await createShareLink(owner, bookId, { subject: 'MAP', mapKind: 'RELATIONSHIP', includeRelationNotes: true, includeStickyNotes: true });
        const fullView = await openShareLink('anon', tokenOf(full.url));
        if (fullView.subject !== 'MAP') throw new Error('expected a map');
        expect(fullView.stickyNotes).toEqual(['Sticky note Wqpz']);
        expect(fullView.relationNotes).toEqual([{ from: 'Ilse', label: expect.any(String), to: 'Bram', note: 'Secret relation note Wqpz', fields: [] }]);
        expect(fullView.map.freeform).toEqual([]);
        carriesNoId(fullView);
    });

    it('sticky notes are a map\'s alone', async () => {
        expect(await reasonOf(createShareLink(owner, bookId, { subject: 'BIBLE', includeStickyNotes: true }))).toBe('STICKY_NOTES_NOT_A_MAP');
    });

    it('counts each open of a live link, and only of a live one (D46 answer 13)', async () => {
        const { url, link } = await createShareLink(owner, bookId, { subject: 'BIBLE' });
        const viewsOf = async () => (await listShareLinks(owner, bookId)).links.find((l) => l.id === link.id)!.viewCount;
        expect(await viewsOf()).toBe(0);
        await openShareLink('anon', tokenOf(url));
        await openShareLink('anon', tokenOf(url));
        expect(await viewsOf()).toBe(2);
        await revokeShareLink(owner, bookId, link.id);
        expect(await reasonOf(openShareLink('anon', tokenOf(url)))).toBe('SHARE_REVOKED');
        expect(await viewsOf()).toBe(2);
        // Nothing of the viewer is kept: the row holds a number, and the open wrote no audit row.
        const opened = await prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, entityId: link.id } });
        expect(opened).toBe(2);
    });

    it('revoked and expired links answer 410 by name; an unknown token 404', async () => {
        const revoked = await createShareLink(owner, bookId, { subject: 'BIBLE' });
        await revokeShareLink(owner, bookId, revoked.link.id);
        expect(await reasonOf(openShareLink('anon', tokenOf(revoked.url)))).toBe('SHARE_REVOKED');
        const expired = await createShareLink(owner, bookId, { subject: 'BIBLE', days: 1 });
        await prisma.$executeRaw`UPDATE "ShareLink" SET "createdAt" = (now() AT TIME ZONE 'UTC') - interval '2 days', "expiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 second' WHERE id = ${expired.link.id}`;
        expect(await reasonOf(openShareLink('anon', tokenOf(expired.url)))).toBe('SHARE_EXPIRED');
        expect(await reasonOf(openShareLink('anon', 'B'.repeat(43)))).toBe('SHARE_NOT_FOUND');
    });

    it('a deleted book\'s link opens nothing; the sample book cannot be shared', async () => {
        const doomed = (await createBook(owner, { title: 'Doomed' })).id;
        const { url } = await createShareLink(owner, doomed, { subject: 'BIBLE' });
        await deleteBook(owner, doomed);
        expect(await reasonOf(openShareLink('anon', tokenOf(url)))).toBe('SHARE_GONE');
        const sample = await createSampleBook(owner);
        expect(await reasonOf(createShareLink(owner, sample.bookId, { subject: 'BIBLE' }))).toBe('SAMPLE_BOOK_NOT_SHAREABLE');
    });

    it('a link of workspace A never opens a book of workspace B', async () => {
        const other = workspaceCtx(await createAccount());
        const theirs = (await createBook(other, { title: 'Theirs' })).id;
        await createElement(other, theirs, { kind: 'CHARACTER', name: 'Theirs Only' });
        const mine = await createShareLink(owner, bookId, { subject: 'BIBLE' });
        const view = await openShareLink('anon', tokenOf(mine.url));
        expect(JSON.stringify(view)).not.toContain('Theirs Only');
    });
});

describe('presence', () => {
    it('members on the same element see each other by name; a collaborator without the book records nothing', async () => {
        const owner = workspaceCtx(await createAccount({ name: 'Owner Person' }));
        const bookId = (await createBook(owner, { title: 'Here' })).id;
        const other = (await createBook(owner, { title: 'There' })).id;
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        const editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        expect((await recordPresence(owner, bookId, `element:${elementId}`)).others).toEqual([]);
        const seen = await recordPresence(editor, bookId, `element:${elementId}`);
        expect(seen.others).toEqual([{ userId: owner.userId, name: 'Owner Person' }]);
        expect(await statusOf(recordPresence(editor, other, 'map:RELATIONSHIP'))).toBe(404);
        expect(await reasonOf(recordPresence(owner, bookId, 'element:../../x'))).toBe('PRESENCE_SUBJECT_INVALID');
    });
});

it('the collaborator role table is the one the memberships carry', async () => {
    expect(COLLABORATOR_ROLE).toEqual({ CO_AUTHOR: 'EDITOR', EDITOR: 'READER', BETA_READER: 'READER' });
});
