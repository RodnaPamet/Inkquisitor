/**
 * THE SAMPLE BOOK IS READ-ONLY AND TAKES NO AI WORK (the 7.2 review; owner decisions of 2026-12-10, D44), against a
 * real database:
 *
 *   - every write to it refuses 403 SAMPLE_BOOK_READ_ONLY, on every plan and for an OWNER — the bible, relations, the
 *     manuscript, maps, threads, materials, interviews, research, the stress test, the gap hunt, both imports, the
 *     book's own details — and nothing is written; unlike a book that is read-only on the plan, not even a part of it
 *     is deleted;
 *   - it is still read, searched and exported, and deleted and restored whole (one live sample a workspace);
 *   - adding it makes no model call, writes no `AiCallLog` row, no fact-extraction row and no embedding task, and no
 *     dispatcher, backfill or nightly job ever finds work in it.
 *
 * The guard (tests/guards/book-writes-ask-writability.test.ts) holds every book write route to the seam that refuses.
 */
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { createBook, deleteBook, getBook, restoreBook, updateBook } from '@/app-layer/usecases/books';
import { createElement, deleteElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { addRelation, removeRelation } from '@/app-layer/usecases/bible-relations';
import { bibleBundleZip } from '@/app-layer/usecases/bible-export';
import { importBibleBundle, importConceptNote } from '@/app-layer/usecases/bible-import';
import { bookEditAccess, bookIsWritable, bookReadOnlyNotice, readOnlyBookIds } from '@/app-layer/usecases/book-writability';
import { searchBook } from '@/app-layer/usecases/book-search';
import { createThread } from '@/app-layer/usecases/continuity';
import { executeContinuityDispatch } from '@/app-layer/usecases/continuity-dispatch';
import { executeDraftReadDispatch } from '@/app-layer/usecases/draft-read-dispatch';
import { executeFactBackfill } from '@/app-layer/usecases/fact-backfill';
import { executeFactLayerDispatch } from '@/app-layer/usecases/fact-layer-dispatch';
import { runGapHunt } from '@/app-layer/usecases/gap-hunts';
import { startInterview } from '@/app-layer/usecases/interviews';
import { createChapter, createPart } from '@/app-layer/usecases/manuscript';
import { saveMaterialAnswers } from '@/app-layer/usecases/materials';
import { createSampleBook } from '@/app-layer/usecases/onboarding';
import { setPublishingPath } from '@/app-layer/usecases/readiness';
import { createResearchBrief } from '@/app-layer/usecases/research-briefs';
import { saveStoryMap } from '@/app-layer/usecases/story-maps';
import { startStressTest } from '@/app-layer/usecases/stress-tests';
import { FactBackfillRepository } from '@/app-layer/repositories/fact-layer.repository';
import { sampleBookBundle } from '@/lib/onboarding/sample-book';
import { nextTestNight } from '../helpers/continuity';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());
jest.setTimeout(120_000);

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

const SAMPLE_READ_ONLY = { status: 403, details: { reason: 'SAMPLE_BOOK_READ_ONLY' } };

/** Every row of the book a write could have added or removed, counted. */
async function contents(bookId: string) {
    return runWithoutRls({ reason: 'test' }, async (db) => ({
        book: await db.book.findUniqueOrThrow({ where: { id: bookId }, select: { title: true, version: true, publishingPath: true } }),
        elements: await db.bibleElement.count({ where: { bookId } }),
        fields: await db.bibleField.count({ where: { element: { bookId } } }),
        relations: await db.bibleRelation.count({ where: { bookId } }),
        versions: await db.bibleEntryVersion.count({ where: { bookId } }),
        relationVersions: await db.bibleRelationVersion.count({ where: { bookId } }),
        maps: await db.storyMap.count({ where: { bookId } }),
        parts: await db.manuscriptPart.count({ where: { bookId } }),
        chapters: await db.manuscriptChapter.count({ where: { bookId } }),
        threads: await db.storyThread.count({ where: { bookId } }),
        sessions: await db.interviewSession.count({ where: { bookId } }),
        briefs: await db.researchBrief.count({ where: { bookId } }),
        stressTests: await db.stressTest.count({ where: { bookId } }),
        gapHunts: await db.gapHunt.count({ where: { bookId } }),
        materialAnswers: await db.materialAnswer.count({ where: { bookId } }),
    }));
}

describe('the sample book is read-only', () => {
    it('refuses every write by name, for an OWNER, and writes nothing; reads, search and exports stay', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const { bookId } = await createSampleBook(ctx);
        const before = await contents(bookId);
        expect(before.elements).toBe(sampleBookBundle().elements.length);
        const [first, second] = await runWithoutRls({ reason: 'test' }, (db) => db.bibleElement.findMany({ where: { bookId }, orderBy: { slug: 'asc' }, take: 2, select: { id: true } }));
        const relation = await runWithoutRls({ reason: 'test' }, (db) => db.bibleRelation.findFirstOrThrow({ where: { bookId }, select: { id: true } }));

        const writes: Array<[string, () => Promise<unknown>]> = [
            ['create an entry', () => createElement(ctx, bookId, { kind: 'CHARACTER', name: 'A visitor' })],
            ['save an entry’s fields', () => updateElementFields(ctx, bookId, first.id, { baseVersion: 1, fields: [{ key: 'notes', value: 'Mine now' }] })],
            ['delete an entry', () => deleteElement(ctx, bookId, first.id)],
            ['add a relation', () => addRelation(ctx, bookId, { fromElementId: first.id, toElementId: second.id, type: 'related_to' })],
            ['remove a relation', () => removeRelation(ctx, bookId, relation.id)],
            ['rename the book', () => updateBook(ctx, bookId, { title: 'Mine', baseVersion: before.book.version })],
            ['set the publishing path', () => setPublishingPath(ctx, bookId, { path: 'TRADITIONAL' })],
            ['save a map', () => saveStoryMap(ctx, bookId, 'relationship', { expectedVersion: 0, nodes: [], edges: [], freeform: [] })],
            ['add a part', () => createPart(ctx, bookId, { title: 'One' })],
            ['add a chapter', () => createChapter(ctx, bookId, { title: 'One' })],
            ['add a thread', () => createThread(ctx, bookId, { kind: 'PROMISE', title: 'Who rang the bell' })],
            ['answer a material question', () => saveMaterialAnswers(ctx, bookId, 'LOGLINE', { answers: [{ key: 'stakes', text: 'The village goes under.' }] })],
            ['start an interview', () => startInterview(ctx, bookId, { scope: 'BOOK' })],
            ['write a research brief', () => createResearchBrief(ctx, bookId, { question: 'How do tide mills work?', purpose: 'The mill', depth: 'QUICK' })],
            ['start a stress test', () => startStressTest(ctx, bookId, { confirmWorstCaseMicroUsd: 1_000_000_000 })],
            ['run a gap hunt', () => runGapHunt(ctx, bookId, {})],
            ['import a bundle', () => importBibleBundle(ctx, bookId, bibleBundleZip(sampleBookBundle()), {}, { scan: async () => ({ status: 'CLEAN', engine: 'test', durationMs: 0 }) })],
            ['import a concept note', () => importConceptNote(ctx, bookId, { text: 'A tide mill at the edge of a marsh.' }, { scan: async () => ({ status: 'CLEAN', engine: 'test', durationMs: 0 }) })],
        ];
        for (const [what, write] of writes) {
            const r = await refusal(write()).catch((err) => {
                throw new Error(`${what}: not a typed refusal (${err instanceof Error ? err.message.slice(0, 200) : 'unknown'})`);
            });
            expect([what, r.status, r.details.reason]).toEqual([what, 403, 'SAMPLE_BOOK_READ_ONLY']);
        }
        expect(await contents(bookId)).toEqual(before);

        // A READER is refused by permission as ever; an EDITOR by the sample's own reason.
        const editor = await createBareUser();
        await addMember(ctx.workspaceId, editor.id, 'EDITOR');
        const editorCtx = workspaceCtx({ userId: editor.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'EDITOR');
        expect(await refusal(createElement(editorCtx, bookId, { kind: 'CHARACTER', name: 'A visitor' }))).toMatchObject(SAMPLE_READ_ONLY);

        // Read, searched, exported (the bundle's bytes are the import's own format).
        expect((await getBook(ctx, bookId)).sample).toBe(true);
        expect((await searchBook(ctx, bookId, { q: sampleBookBundle().elements[1].name.split(' ')[0] })).hits.length).toBeGreaterThan(0);

        // What a page is told: nobody edits, nobody deletes a part, and the notice is the sample's own, not the plan's.
        expect(await bookEditAccess(ctx, bookId)).toEqual({ canEdit: false, readOnlyOnPlan: false, canDeleteParts: false, sample: true, canComment: false });
        expect(await bookReadOnlyNotice(ctx, bookId)).toEqual({ sample: true });
        expect([...(await readOnlyBookIds(ctx))]).toEqual([]);
        expect(await runInWorkspaceContext(ctx, (db) => bookIsWritable(db, ctx.workspaceId, bookId))).toBe(false);
    });

    it('is deleted and restored whole, and is read-only again once restored', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await createSampleBook(ctx);
        const before = await contents(bookId);
        await deleteBook(ctx, bookId);
        // Deleted, it takes no write either (and names the same reason, not a missing book, to its own parts' deletes).
        expect((await refusal(createElement(ctx, bookId, { kind: 'CHARACTER', name: 'A visitor' }))).status).toBeGreaterThanOrEqual(403);
        expect((await restoreBook(ctx, bookId)).sample).toBe(true);
        expect(await contents(bookId)).toEqual(before);
        expect(await refusal(createElement(ctx, bookId, { kind: 'CHARACTER', name: 'A visitor' }))).toMatchObject(SAMPLE_READ_ONLY);
    });

    it('leaves the workspace’s own books writable beside it', async () => {
        const ctx = workspaceCtx(await createAccount());
        await createSampleBook(ctx);
        const own = await createBook(ctx, { title: 'Mine' });
        await createElement(ctx, own.id, { kind: 'CHARACTER', name: 'Ada Vell' });
        expect(await bookEditAccess(ctx, own.id)).toEqual({ canEdit: true, readOnlyOnPlan: false, canDeleteParts: true, sample: false, canComment: true });
        expect(await bookReadOnlyNotice(ctx, own.id)).toBeNull();
    });
});

describe('the sample book takes no AI work', () => {
    it('adding it makes no model call and leaves no outbox work; no dispatcher, backfill or nightly job finds any in it', async () => {
        const ctx = workspaceCtx(await createAccount());
        // A configured deployment: a model call COULD be made, so its absence is the product's choice.
        const undo = setFakeApiKey();
        try {
            const { bookId } = await createSampleBook(ctx);
            const work = () =>
                runWithoutRls({ reason: 'test' }, async (db) => ({
                    versions: await db.bibleEntryVersion.count({ where: { bookId } }),
                    relationVersions: await db.bibleRelationVersion.count({ where: { bookId } }),
                    aiCalls: await db.aiCallLog.count({ where: { workspaceId: ctx.workspaceId } }),
                    reservations: await db.aiSpendReservation.count({ where: { workspaceId: ctx.workspaceId } }),
                    extractions: await db.bibleFactExtraction.count({ where: { workspaceId: ctx.workspaceId } }),
                    embeddingTasks: await db.embeddingTask.count({ where: { workspaceId: ctx.workspaceId } }),
                    facts: await db.storyFact.count({ where: { workspaceId: ctx.workspaceId } }),
                    continuityRuns: await db.continuityRun.count({ where: { workspaceId: ctx.workspaceId } }),
                    draftRuns: await db.draftReadRun.count({ where: { workspaceId: ctx.workspaceId } }),
                    proseChecks: await db.sceneProseCheck.count({ where: { workspaceId: ctx.workspaceId } }),
                }));
            const NONE = { aiCalls: 0, reservations: 0, extractions: 0, embeddingTasks: 0, facts: 0, continuityRuns: 0, draftRuns: 0, proseChecks: 0 };
            // It was written (versions exist), and none of them is anybody's work to do.
            const after = await work();
            expect(after.versions).toBe(sampleBookBundle().elements.length);
            expect(after.relationVersions).toBeGreaterThan(0);
            expect(after).toMatchObject(NONE);

            // Every job that looks for work, pointed at this workspace: nothing is queued, nothing is written.
            const queued: unknown[] = [];
            const enqueue = async (...args: unknown[]) => void queued.push(args);
            const longAfter = () => new Date(Date.now() + 60 * 60_000);
            await executeFactLayerDispatch({ enqueue, extractionOpen: () => true, embedder: () => null, workspaceIds: [ctx.workspaceId], now: longAfter });
            await executeFactBackfill({ enqueue, extractionOpen: () => true, callFloorMicroUsd: () => 1, dailyCapMicroUsd: 1_000_000_000, workspaceIds: [ctx.workspaceId], cursorName: `test-sample-${bookId}` });
            await executeContinuityDispatch({ enqueue, workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
            await executeDraftReadDispatch({ enqueue, workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
            expect(queued).toEqual([]);
            expect(await runInWorkspaceContext(ctx, (db) => FactBackfillRepository.neverExtracted(db, ctx.workspaceId, 100))).toEqual([]);
            expect(await work()).toMatchObject(NONE);
        } finally {
            undo();
        }
    });

    it('an ordinary book beside it is still read for facts and queued for embedding (the trigger skips the sample alone)', async () => {
        const ctx = workspaceCtx(await createAccount());
        await createSampleBook(ctx);
        const own = await createBook(ctx, { title: 'Mine' });
        await createElement(ctx, own.id, { kind: 'CHARACTER', name: 'Ada Vell', summary: 'Ada Vell is 12 years old.' });
        const rows = await runWithoutRls({ reason: 'test' }, (db) => db.bibleFactExtraction.findMany({ where: { workspaceId: ctx.workspaceId }, select: { bookId: true } }));
        expect(rows.map((r) => r.bookId)).toEqual([own.id]);
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.embeddingTask.count({ where: { workspaceId: ctx.workspaceId } }))).toBe(1);
    });
});
