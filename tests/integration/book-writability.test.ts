/**
 * Books past a plan's book limit are READ-ONLY, never deleted (the 7.1 review, issue #97; owner decision 2026-12-05),
 * against a real database:
 *
 *   - a workspace that downgrades with more books than its plan allows keeps every book; until the OWNER chooses, the
 *     books most recently worked on (a bible save counts, not only a rename) up to the limit stay writable;
 *   - a write to a read-only book is 403 BOOK_READ_ONLY_ON_PLAN (the bible, relations, the manuscript, threads,
 *     materials, interviews, the book's details), and nothing is written; reads, search, exports and the book's own
 *     deletion stay allowed;
 *   - the OWNER chooses which stay writable (`setWritableBooks`, audited), at any time; more than the limit, none, or
 *     a choice within the plan are refused; a READER cannot choose; an upgrade makes every book writable at once;
 *   - deleting one part of a read-only book (an element, a relation, a scene, a chapter, a part) is allowed, to make
 *     room (owner decision 2026-12-05); restoring one into it, and "check now", stay refused;
 *   - a swap waits for a write already in flight (the seam's shared lock) and a write that starts after it sees it;
 *   - the nightly jobs skip a read-only book with the recorded reason BOOK_READ_ONLY and fail nothing.
 *
 * The guard (tests/guards/book-writes-ask-writability.test.ts) holds every write route to the seam.
 */
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { createBook, deleteBook, getBook, updateBook } from '@/app-layer/usecases/books';
import { createElement, deleteElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { addRelation, removeRelation } from '@/app-layer/usecases/bible-relations';
import { createChapter, createPart, createScene, deleteChapter, deletePart, deleteScene, restoreChapter, restorePart, restoreScene } from '@/app-layer/usecases/manuscript';
import { requestSceneProseCheck } from '@/app-layer/usecases/prose-checks';
import { createThread } from '@/app-layer/usecases/continuity';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { saveMaterialAnswers } from '@/app-layer/usecases/materials';
import { startInterview } from '@/app-layer/usecases/interviews';
import { searchBook } from '@/app-layer/usecases/book-search';
import { requestExport } from '@/app-layer/usecases/exports';
import { getBillingPage, setWritableBooks } from '@/app-layer/usecases/billing';
import { assertBookWritable, bookEditAccess } from '@/app-layer/usecases/book-writability';
import { executeDraftRead } from '@/app-layer/usecases/draft-read';
import { executeDraftReadDispatch } from '@/app-layer/usecases/draft-read-dispatch';
import { ageExtractor, extractPending } from '../helpers/facts';
import { runNight, nextTestNight } from '../helpers/continuity';
import { seedManuscript } from '../helpers/manuscript';
import { deleteGameMilestone, listGameMilestones, markGameMilestone } from '@/app-layer/usecases/game-milestones';
import { seedGame } from '../helpers/game-bible';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { FakeStripe, TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { addMember, createAccount, createBareUser, uniqueEmail, workspaceCtx } from '../helpers/workspaces';
import { randomUUID } from 'node:crypto';
import { memberContext } from '@/app-layer/member-context';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { dispatchIngestion, uploadSource } from '@/app-layer/usecases/source-library';
import { executeSourceIngest } from '@/app-layer/usecases/source-ingest';
import { CLEAN_SCAN } from '../helpers/sources';

afterAll(() => prisma.$disconnect());
jest.setTimeout(120_000);

const SAAS_KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;
beforeAll(() => {
    for (const k of SAAS_KEYS) process.env[k] = TEST_BILLING_ENV[k];
});
afterAll(() => {
    for (const k of SAAS_KEYS) delete process.env[k];
});

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

async function setPlan(workspaceId: string, plan: 'FREE' | 'AUTHOR' | 'PRO'): Promise<void> {
    await runWithoutRls({ reason: 'test' }, (db) =>
        db.billingAccount.upsert({ where: { workspaceId }, create: { workspaceId, plan, status: plan === 'FREE' ? 'NONE' : 'ACTIVE' }, update: { plan } }),
    );
}

const READ_ONLY = { status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN', plan: 'FREE', allows: 1, current: 2, unlockedBy: 'AUTHOR' } };

/** A Pro workspace with two books, `older` worked on first and `newer` last (by a bible save, never by a rename). */
async function twoBooksThenFree() {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    await setPlan(ctx.workspaceId, 'PRO');
    const newer = await createBook(ctx, { title: 'Newer by its bible' });
    const older = await createBook(ctx, { title: 'Older' });
    // `older` is the more recently CREATED (and so updated) book row; `newer` is the one worked on last.
    const el = await createElement(ctx, older.id, { kind: 'CHARACTER', name: 'Ada Vell' });
    await createElement(ctx, older.id, { kind: 'CHARACTER', name: 'Bram Vell' });
    await createElement(ctx, newer.id, { kind: 'CHARACTER', name: 'Wren Holt' });
    await setPlan(ctx.workspaceId, 'FREE');
    return { owner, ctx, older, newer, olderElementId: el.id };
}

describe('a downgrade past the book limit', () => {
    it('keeps every book; the most recently worked on stays writable; the rest refuse every write, by name, and nothing is written', async () => {
        const { ctx, older, newer, olderElementId } = await twoBooksThenFree();
        expect(await prisma.book.count({ where: { workspaceId: ctx.workspaceId, deletedAt: null } })).toBe(2);

        // The writable one takes writes.
        await createElement(ctx, newer.id, { kind: 'SETTING', name: 'The quay' });

        const versionsBefore = await prisma.bibleEntryVersion.count({ where: { bookId: older.id } });
        expect(await refusal(createElement(ctx, older.id, { kind: 'SETTING', name: 'The weir' }))).toMatchObject(READ_ONLY);
        expect(await refusal(updateElementFields(ctx, older.id, olderElementId, { baseVersion: 1, fields: [{ key: 'role', value: 'A keeper' }] }))).toMatchObject(READ_ONLY);
        expect(await refusal(updateBook(ctx, older.id, { title: 'Renamed', baseVersion: 1 }))).toMatchObject(READ_ONLY);
        expect(await refusal(createThread(ctx, older.id, { kind: 'PROMISE', title: 'Who rang the bell' }))).toMatchObject(READ_ONLY);
        expect(await refusal(saveMaterialAnswers(ctx, older.id, 'LOGLINE', { answers: [{ key: 'stakes', text: 'The village goes under.' }] }))).toMatchObject(READ_ONLY);
        expect(await refusal(startInterview(ctx, older.id, { scope: 'BOOK' }))).toMatchObject(READ_ONLY);
        const second = await runWithoutRls({ reason: 'test' }, (db) => db.bibleElement.findFirstOrThrow({ where: { bookId: older.id, id: { not: olderElementId } }, select: { id: true } }));
        expect(await refusal(addRelation(ctx, older.id, { fromElementId: second.id, toElementId: olderElementId, type: 'related_to' }))).toMatchObject(READ_ONLY);
        expect(await prisma.bibleEntryVersion.count({ where: { bookId: older.id } })).toBe(versionsBefore);
        expect((await prisma.book.findUniqueOrThrow({ where: { id: older.id } })).title).toBe('Older');

        // Reads, search and exports stay allowed (the Markdown export of an empty manuscript is refused for that, past the seam).
        expect((await getBook(ctx, older.id)).title).toBe('Older');
        expect((await searchBook(ctx, older.id, { q: 'Ada' })).hits.length).toBeGreaterThan(0);
        expect(await refusal(requestExport(ctx, older.id, { kind: 'MANUSCRIPT_MARKDOWN' }, { enqueue: async () => undefined }))).toMatchObject({ status: 409, details: { reason: 'EMPTY_MANUSCRIPT' } });

        // The Plan and billing page lists both, and says which is writable and that nobody chose.
        const page = await getBillingPage(ctx, { gateway: () => new FakeStripe().gateway() });
        expect(page.writableBooks).toMatchObject({ allows: 1, current: 2, chosen: false });
        expect(page.writableBooks!.books.find((b) => b.id === newer.id)!.writable).toBe(true);
        expect(page.writableBooks!.books.find((b) => b.id === older.id)!.writable).toBe(false);

        // Deleting the read-only book stays allowed; the workspace is then within its plan and every book is writable.
        await deleteBook(ctx, older.id);
        await createElement(ctx, newer.id, { kind: 'SETTING', name: 'The lock' });
        expect((await getBillingPage(ctx, { gateway: () => new FakeStripe().gateway() })).writableBooks).toBeNull();
    });

    it('the OWNER chooses which stay writable, at any time; the choice is bounded and audited; an upgrade makes every book writable', async () => {
        const { ctx, older, newer, olderElementId } = await twoBooksThenFree();
        const chosen = await setWritableBooks(ctx, { bookIds: [older.id] });
        expect(chosen).toMatchObject({ chosen: true, allows: 1, current: 2 });
        expect(chosen!.books.find((b) => b.id === older.id)!.writable).toBe(true);
        await updateElementFields(ctx, older.id, olderElementId, { baseVersion: 1, fields: [{ key: 'role', value: 'A keeper' }] });
        expect(await refusal(createElement(ctx, newer.id, { kind: 'SETTING', name: 'The quay' }))).toMatchObject(READ_ONLY);
        const audit = await prisma.auditLog.findFirst({ where: { workspaceId: ctx.workspaceId, action: 'BOOK_WRITABLE_CHOSEN' } });
        expect(audit?.detailsJson).toMatchObject({ bookIds: [older.id], count: 1, allows: 1 });

        // Changed back at any time.
        await setWritableBooks(ctx, { bookIds: [newer.id] });
        await createElement(ctx, newer.id, { kind: 'SETTING', name: 'The quay' });
        expect(await refusal(updateElementFields(ctx, older.id, olderElementId, { baseVersion: 2, fields: [{ key: 'role', value: 'A boatman' }] }))).toMatchObject(READ_ONLY);

        expect(await refusal(setWritableBooks(ctx, { bookIds: [older.id, newer.id] }))).toMatchObject({ status: 400, details: { reason: 'TOO_MANY_BOOKS', allows: 1 } });
        expect(await refusal(setWritableBooks(ctx, { bookIds: [] }))).toMatchObject({ status: 400, details: { reason: 'NO_BOOKS_NAMED' } });
        expect((await refusal(setWritableBooks(ctx, { bookIds: ['no-such-book'] }))).status).toBe(404);
        const reader = await createBareUser();
        await addMember(ctx.workspaceId, reader.id, 'READER');
        expect((await refusal(setWritableBooks(workspaceCtx({ userId: reader.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'READER'), { bookIds: [older.id] }))).status).toBe(403);

        // An upgrade: every book writable at once, and nothing to choose.
        await setPlan(ctx.workspaceId, 'AUTHOR');
        await updateElementFields(ctx, older.id, olderElementId, { baseVersion: 2, fields: [{ key: 'role', value: 'A boatman' }] });
        await createElement(ctx, newer.id, { kind: 'SETTING', name: 'The weir' });
        expect(await refusal(setWritableBooks(ctx, { bookIds: [older.id] }))).toMatchObject({ status: 409, details: { reason: 'WITHIN_PLAN' } });
    });

    it('a swap waits for a write already in flight, and a write that starts after it sees the new choice', async () => {
        const { ctx, older, newer } = await twoBooksThenFree();
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        let entered!: () => void;
        const inside = new Promise<void>((r) => (entered = r));
        // A write to `newer` (writable) that has passed the seam and is still running.
        const inFlight = runInWorkspaceContext(ctx, async (db) => {
            await assertBookWritable(db, ctx, newer.id);
            entered();
            await gate;
        });
        await inside;
        let swapped = false;
        const swap = setWritableBooks(ctx, { bookIds: [older.id] }).then((v) => {
            swapped = true;
            return v;
        });
        // The swap waits on the write's shared lock (seen in pg_locks), never passes it.
        let waiting = false;
        for (let i = 0; i < 2000 && !waiting; i++) {
            const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND mode = 'ExclusiveLock' AND NOT granted`;
            waiting = n > 0;
        }
        expect(waiting).toBe(true);
        expect(swapped).toBe(false);
        release();
        await inFlight;
        await swap;
        expect(swapped).toBe(true);
        expect(await refusal(createElement(ctx, newer.id, { kind: 'SETTING', name: 'The quay' }))).toMatchObject(READ_ONLY);
    });
});

describe('the nightly jobs skip a read-only book with the reason, and fail nothing', () => {
    it('fact extraction stops BOOK_READ_ONLY (resumable, no attempt counted); the continuity check and the draft reading skip it', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        await setPlan(ctx.workspaceId, 'PRO');
        const kept = await createBook(ctx, { title: 'Kept' });
        const book = await createBook(ctx, { title: 'Read-only' });
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Wren', summary: 'Wren is 12 years old.' });
        await extractPending(ctx, book.id, ageExtractor('Wren'));
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Ada', summary: 'Ada is 40 years old.' });
        await seedManuscript(ctx, book.id, 'ro');
        await setPlan(ctx.workspaceId, 'FREE');
        await setWritableBooks(ctx, { bookIds: [kept.id] });

        const outcomes = await extractPending(ctx, book.id, ageExtractor('Ada'));
        expect(outcomes.length).toBeGreaterThan(0);
        expect(new Set(outcomes)).toEqual(new Set(['BOOK_READ_ONLY']));
        const rows = await prisma.bibleFactExtraction.findMany({ where: { bookId: book.id, outcome: 'BOOK_READ_ONLY' } });
        expect(rows.every((r) => r.status === 'STOPPED' && r.attempts === 0)).toBe(true);

        expect(await runNight(ctx)).toEqual(['BOOK_READ_ONLY']);
        const run = await prisma.continuityRun.findFirstOrThrow({ where: { bookId: book.id }, orderBy: { createdAt: 'desc' } });
        expect(run).toMatchObject({ status: 'SKIPPED', outcome: 'BOOK_READ_ONLY' });

        const queued: string[] = [];
        await executeDraftReadDispatch({ enqueue: async (_n, payload) => void queued.push((payload as { runId: string }).runId), workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
        expect(queued.length).toBe(1);
        const undo = setFakeApiKey();
        try {
            expect((await executeDraftRead({ workspaceId: ctx.workspaceId, runId: queued[0] }, { charge: () => undefined, gate: () => ({ mounted: true, recordKind: 'structural' }) })).outcome).toBe('BOOK_READ_ONLY');
        } finally {
            undo();
        }
        expect(await prisma.draftReadRun.findUniqueOrThrow({ where: { id: queued[0] } })).toMatchObject({ status: 'SKIPPED', outcome: 'BOOK_READ_ONLY' });

        // Writable again (the OWNER's choice): the extraction runs.
        await setWritableBooks(ctx, { bookIds: [book.id] });
        await runWithoutRls({ reason: 'test' }, (db) => db.bibleFactExtraction.updateMany({ where: { bookId: book.id, outcome: 'BOOK_READ_ONLY' }, data: { status: 'PENDING', nextAttemptAt: null } }));
        expect(await extractPending(ctx, book.id, ageExtractor('Ada'))).not.toContain('BOOK_READ_ONLY');
    });
});

describe('the manuscript is held too', () => {
    it('a scene of a read-only book takes no text', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        await setPlan(ctx.workspaceId, 'PRO');
        const book = await createBook(ctx, { title: 'Manuscript' });
        const m = await seedManuscript(ctx, book.id, 'ms');
        const other = await createBook(ctx, { title: 'Other' });
        await setPlan(ctx.workspaceId, 'FREE');
        await setWritableBooks(ctx, { bookIds: [other.id] });
        const scene = await prisma.manuscriptScene.findUniqueOrThrow({ where: { id: m.sceneId } });
        expect(await refusal(saveSceneText(ctx, book.id, m.sceneId, { html: '<p>Changed.</p>', baseRevision: scene.revision }))).toMatchObject({ status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN' } });
        expect((await prisma.manuscriptScene.findUniqueOrThrow({ where: { id: m.sceneId } })).revision).toBe(scene.revision);
    });
});

describe('a read-only book may lose parts to make room (owner decision 2026-12-05)', () => {
    it('deletes an element, a relation, a scene, a chapter and a part; restoring any of them, and "check now", stay refused', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        await setPlan(ctx.workspaceId, 'PRO');
        const book = await createBook(ctx, { title: 'Too many' });
        const m = await seedManuscript(ctx, book.id, 'rm');
        const relation = await addRelation(ctx, book.id, { fromElementId: m.characterId, toElementId: m.settingId, type: 'related_to' });
        const spare = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Spare Hand' });
        const chapter2 = await createChapter(ctx, book.id, { title: 'Second chapter' });
        await createScene(ctx, book.id, { chapterId: chapter2.id, title: 'In the second chapter' });
        const part2 = await createPart(ctx, book.id, { title: 'Second part' });
        const other = await createBook(ctx, { title: 'Kept writable' });
        await setPlan(ctx.workspaceId, 'FREE');
        await setWritableBooks(ctx, { bookIds: [other.id] });
        expect(await refusal(createElement(ctx, book.id, { kind: 'SETTING', name: 'The weir' }))).toMatchObject({ status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN' } });

        // "Check now" is a write the owner chose NOT to allow in a read-only book.
        const enqueued: string[] = [];
        expect(await refusal(requestSceneProseCheck(ctx, book.id, m.sceneId, { enqueue: async (p) => void enqueued.push(p.sceneId) }))).toMatchObject({ status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN' } });
        expect(enqueued).toEqual([]);

        // Each delete is the existing one: the element and the relation go; the manuscript's parts are soft-deleted.
        await removeRelation(ctx, book.id, relation.id);
        expect(await prisma.bibleRelation.count({ where: { id: relation.id } })).toBe(0);
        await deleteElement(ctx, book.id, spare.id);
        expect(await prisma.bibleElement.count({ where: { id: spare.id } })).toBe(0);
        await deleteScene(ctx, book.id, m.sceneId);
        expect((await prisma.manuscriptScene.findUniqueOrThrow({ where: { id: m.sceneId } })).deletedAt).not.toBeNull();
        await deleteChapter(ctx, book.id, chapter2.id);
        expect((await prisma.manuscriptChapter.findUniqueOrThrow({ where: { id: chapter2.id } })).deletedAt).not.toBeNull();
        await deletePart(ctx, book.id, part2.id);
        expect((await prisma.manuscriptPart.findUniqueOrThrow({ where: { id: part2.id } })).deletedAt).not.toBeNull();

        // Restoring a deleted part INTO the read-only book stays refused, and nothing comes back.
        const RO = { status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN' } };
        expect(await refusal(restoreScene(ctx, book.id, m.sceneId))).toMatchObject(RO);
        expect(await refusal(restoreChapter(ctx, book.id, chapter2.id))).toMatchObject(RO);
        expect(await refusal(restorePart(ctx, book.id, part2.id))).toMatchObject(RO);
        expect((await prisma.manuscriptScene.findUniqueOrThrow({ where: { id: m.sceneId } })).deletedAt).not.toBeNull();
        expect((await prisma.manuscriptChapter.findUniqueOrThrow({ where: { id: chapter2.id } })).deletedAt).not.toBeNull();
        expect((await prisma.manuscriptPart.findUniqueOrThrow({ where: { id: part2.id } })).deletedAt).not.toBeNull();

        // Once the book is writable again, its 30-day restore works as ever.
        await setWritableBooks(ctx, { bookIds: [book.id] });
        await restoreScene(ctx, book.id, m.sceneId);
        expect((await prisma.manuscriptScene.findUniqueOrThrow({ where: { id: m.sceneId } })).deletedAt).toBeNull();
    });
});

describe('a read-only game may lose a milestone to make room (owner, 2026-12-30)', () => {
    it('the OWNER deletes one; marking one stays refused; an EDITOR still may not delete', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        await setPlan(ctx.workspaceId, 'PRO');
        const game = await seedGame(ctx);
        const first = await markGameMilestone(ctx, game.gameId, { stage: 'CONCEPT', title: 'First' });
        const second = await markGameMilestone(ctx, game.gameId, { stage: 'SYSTEMS', title: 'Second' });
        const editorUser = await createBareUser(uniqueEmail('milestone-editor'));
        await addMember(ctx.workspaceId, editorUser.id, 'EDITOR');
        const editor = workspaceCtx({ userId: editorUser.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'EDITOR');
        const other = await createBook(ctx, { title: 'Kept writable' });
        await setPlan(ctx.workspaceId, 'FREE');
        await setWritableBooks(ctx, { bookIds: [other.id] });

        // Marking writes to the game: refused by name, nothing written.
        expect(await refusal(markGameMilestone(ctx, game.gameId, { stage: 'CONTENT', title: 'Third' }))).toMatchObject({ status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN' } });
        // Deleting one makes room, as deleting a part of a read-only book does; still the OWNER's alone.
        expect((await refusal(deleteGameMilestone(editor, game.gameId, first.id))).status).toBe(403);
        await deleteGameMilestone(ctx, game.gameId, first.id);
        expect((await listGameMilestones(ctx, game.gameId)).milestones.map((m) => m.id)).toEqual([second.id]);
        // The page keeps the delete control for the OWNER while marking is gone.
        expect(await bookEditAccess(ctx, game.gameId)).toMatchObject({ canEdit: false, canDeleteParts: true });
    });
});

describe('A-10: with no OWNER choice, deleting part of a book moves no book in the "most recently worked on" order', () => {
    /** The writable books as Plan and billing lists them (a read: it adds no work to any book). */
    async function writableNow(ctx: ReturnType<typeof workspaceCtx>): Promise<string[]> {
        const page = await getBillingPage(ctx, { gateway: () => new FakeStripe().gateway() });
        expect(page.writableBooks!.chosen).toBe(false);
        return page.writableBooks!.books.filter((b) => b.writable).map((b) => b.id);
    }

    it('deleting a scene, a chapter or a part of the read-only book leaves it read-only and the book being written in writable', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        await setPlan(ctx.workspaceId, 'PRO');
        const setAside = await createBook(ctx, { title: 'Set aside' });
        const old = await seedManuscript(ctx, setAside.id, 'a10o');
        const chapter2 = await createChapter(ctx, setAside.id, { title: 'Second chapter' });
        await createScene(ctx, setAside.id, { chapterId: chapter2.id, title: 'In the second chapter' });
        const part2 = await createPart(ctx, setAside.id, { title: 'Second part' });
        const chapter3 = await createChapter(ctx, setAside.id, { partId: part2.id, title: 'Third chapter' });
        await createScene(ctx, setAside.id, { chapterId: chapter3.id, title: 'In the second part' });
        // The book being written in: worked on last.
        const writing = await createBook(ctx, { title: 'Being written' });
        await seedManuscript(ctx, writing.id, 'a10w');
        await setPlan(ctx.workspaceId, 'FREE');
        expect(await writableNow(ctx)).toEqual([writing.id]);

        // Each deletion is allowed in the read-only book, and none of them makes it the one most recently worked on.
        await deleteScene(ctx, setAside.id, old.sceneId);
        expect(await writableNow(ctx)).toEqual([writing.id]);
        await deleteChapter(ctx, setAside.id, chapter2.id);
        expect(await writableNow(ctx)).toEqual([writing.id]);
        await deletePart(ctx, setAside.id, part2.id, 1);
        expect(await writableNow(ctx)).toEqual([writing.id]);

        // So the restore stays refused, and the book being written in still takes its writes.
        const RO = { status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN' } };
        expect(await refusal(restoreScene(ctx, setAside.id, old.sceneId))).toMatchObject(RO);
        expect(await refusal(restoreChapter(ctx, setAside.id, chapter2.id))).toMatchObject(RO);
        expect(await refusal(restorePart(ctx, setAside.id, part2.id))).toMatchObject(RO);
        await createElement(ctx, writing.id, { kind: 'SETTING', name: 'Still the writable one' });
    });

    it('deleting the scene the writable book was last worked on in does not hand its place to the read-only book', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        await setPlan(ctx.workspaceId, 'PRO');
        const writing = await createBook(ctx, { title: 'Being written' });
        const w = await seedManuscript(ctx, writing.id, 'a10x');
        const setAside = await createBook(ctx, { title: 'Set aside' });
        await createElement(ctx, setAside.id, { kind: 'CHARACTER', name: 'Saved after the other book' });
        // The writable book's last work is one scene, saved after everything in the other book.
        const last = await createScene(ctx, writing.id, { chapterId: w.chapterId, title: 'The newest scene' });
        await setPlan(ctx.workspaceId, 'FREE');
        expect(await writableNow(ctx)).toEqual([writing.id]);

        // Deleting it is a write to the writable book, not a removal of the work it was: the order stands.
        await deleteScene(ctx, writing.id, last.id);
        expect(await writableNow(ctx)).toEqual([writing.id]);
        expect(await refusal(createElement(ctx, setAside.id, { kind: 'SETTING', name: 'Still read-only' }))).toMatchObject({ status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN' } });
    });
});

describe('a job a collaborator queued before a downgrade (D46, the 7.3 review)', () => {
    it('acts no more once the plan no longer includes collaborators: the ingestion stops REQUESTER_NOT_PERMITTED, nothing read', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        await setPlan(ctx.workspaceId, 'PRO');
        const book = await createBook(ctx, { title: 'Shared' });
        const email = uniqueEmail('downgraded-co-author');
        const account = await createAccount({ email });
        const { link } = await createInvite(ctx, { email, kind: 'CO_AUTHOR', bookIds: [book.id] }, { send: async () => ({ delivered: true }) });
        await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
        const m = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: ctx.workspaceId, userId: account.userId }, select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } } });
        const co = memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, m);
        const undo = setFakeApiKey();
        try {
            const source = await uploadSource(co, { kind: 'book', bookId: book.id }, { bytes: new TextEncoder().encode('Mara wants the salt road reopened.'), filename: 'notes.txt' }, { scan: CLEAN_SCAN });
            await dispatchIngestion(co, source.id, { confirmWorstCaseMicroUsd: source.worstCaseMicroUsd }, { enqueue: async () => undefined });
            await setPlan(ctx.workspaceId, 'AUTHOR');
            const extractor = jest.fn();
            const r = await executeSourceIngest({ workspaceId: ctx.workspaceId, sourceId: source.id }, { extractor: extractor as never });
            expect(r.outcome).toBe('REQUESTER_NOT_PERMITTED');
            expect(extractor).not.toHaveBeenCalled();
            expect(await prisma.sourceChunk.count({ where: { sourceId: source.id, extractedAt: { not: null } } })).toBe(0);
        } finally {
            undo();
        }
    });
});
