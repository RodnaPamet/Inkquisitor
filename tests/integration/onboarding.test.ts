/**
 * Onboarding and the first session (Phase 7.2, D44), against a real PostgreSQL.
 *
 *   the welcome page's action makes a book and its PREMISE entry through the bible's own versioned create; the concept
 *   is the entry's summary (encrypted at rest), and the audit trail carries ids and codes only
 *   the premise session is an ordinary interview: at most five questions, the concept reaching the model only inside
 *   a fenced data block, never in the system prompt
 *   the plan's book limit binds the welcome action and the sample book alike
 *   the sample book enters through the bundle import, labelled, once a workspace; a failed fill leaves no live book
 *   the tour's steps and "skip" are the member's own row
 */
import { prisma } from '@/lib/db';
import { createBook, deleteBook, listBooks, restoreBook } from '@/app-layer/usecases/books';
import { setWritableBooks } from '@/app-layer/usecases/billing';
import { bookIsWritable, bookWritability } from '@/app-layer/usecases/book-writability';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { callStructured } from '@/app-layer/usecases/model-calls';
import { startInterview } from '@/app-layer/usecases/interviews';
import { embedderFrom } from '@/app-layer/usecases/question-embeddings';
import { createSampleBook, getBookTour, getOnboarding, markTour, shouldWelcome, skipOnboarding, startOnboarding } from '@/app-layer/usecases/onboarding';
import { getElement } from '@/app-layer/usecases/bible-elements';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import { questionGeneratorOver } from '@/lib/interview/model-seam';
import { setupFromQuery, startRequestBody } from '@/lib/interview/setup';
import { sampleBookBundle } from '@/lib/onboarding/sample-book';
import { ONBOARDING_CONCEPT_MAX, PREMISE_SESSION_QUESTIONS, SAMPLE_BOOK_COUNTS_AGAINST_PLAN, premiseSessionQuery } from '@/lib/onboarding/vocabulary';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { ZodError } from 'zod';
import { TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { fakeAnthropic, setFakeApiKey, type FakeAnthropic } from '../helpers/fake-anthropic';
import { fencedBlocks, questionModel, systemOf } from '../helpers/fake-question-model';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const embedder = embedderFrom(new StubEmbeddingProvider());
const CONCEPT = 'A lighthouse keeper named Quillon Varkesh trades her memories to the tide for safe passage. <b>Each ship</b> costs her a year.';
const MARKER = 'Quillon Varkesh';

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        if (err instanceof ZodError) return { status: 400, details: {} };
        throw err;
    }
    throw new Error('expected a refusal');
}

const SAAS_KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;
/** Plans bind only in SaaS mode; self-hosted (the suite's default) has no limits. */
function saasMode(): void {
    for (const k of SAAS_KEYS) process.env[k] = TEST_BILLING_ENV[k];
}
afterEach(() => {
    for (const k of SAAS_KEYS) delete process.env[k];
});

async function fresh() {
    const owner = await createAccount();
    return { owner, ctx: workspaceCtx(owner) };
}

async function setPlan(workspaceId: string, plan: 'FREE' | 'AUTHOR' | 'PRO'): Promise<void> {
    await runWithoutRls({ reason: 'test' }, (db) =>
        db.billingAccount.upsert({ where: { workspaceId }, create: { workspaceId, plan, status: plan === 'FREE' ? 'NONE' : 'ACTIVE' }, update: { plan } }),
    );
}

function wired(ctx: WorkspaceRequestContext, api: FakeAnthropic) {
    return questionGeneratorOver((input) => callStructured(ctx, input, { fetch: api.fetch }));
}

describe('the welcome page’s action', () => {
    it('makes a book with the chosen genre and audience and a PREMISE entry whose summary is the sanitised concept', async () => {
        const { owner, ctx } = await fresh();
        expect(await shouldWelcome(ctx)).toBe(true);
        const started = await startOnboarding(ctx, { concept: CONCEPT, genre: 'fantasy', audience: 'adult' });

        const { books } = await listBooks(ctx);
        expect(books).toHaveLength(1);
        expect(books[0]).toMatchObject({ id: started.bookId, title: 'Untitled book', genre: 'Fantasy', audience: 'Adult', sample: false });

        const premise = await getElement(ctx, started.bookId, started.premiseElementId);
        expect(premise).toMatchObject({ kind: 'PREMISE', name: 'Premise' });
        // Markup is stripped by the bible's own sanitiser; the words stay.
        expect(premise.summary).toContain(MARKER);
        expect(premise.summary).not.toContain('<b>');

        // One version, the author's own (MANUAL): the concept is theirs, not a model's.
        const versions = await prisma.bibleEntryVersion.findMany({ where: { elementId: started.premiseElementId } });
        expect(versions).toHaveLength(1);
        expect(versions[0].source).toBe('MANUAL');

        // Encrypted at rest: the stored summary is an envelope, not the words.
        const raw = await prisma.$queryRaw<Array<{ summary: string }>>`SELECT "summary" FROM "BibleElement" WHERE "id" = ${started.premiseElementId}`;
        expect(raw[0].summary.startsWith('v2:')).toBe(true);
        expect(raw[0].summary).not.toContain(MARKER);

        // The audit trail says what happened in ids, codes and a length.
        const audit = await prisma.auditLog.findMany({ where: { workspaceId: owner.workspaceId, action: { in: ['ONBOARDING_STARTED', 'BOOK_CREATED', 'BIBLE_ELEMENT_CREATED'] } } });
        expect(audit.map((a) => a.action).sort()).toEqual(['BIBLE_ELEMENT_CREATED', 'BOOK_CREATED', 'ONBOARDING_STARTED']);
        expect(JSON.stringify(audit)).not.toContain(MARKER);
        const startedRow = audit.find((a) => a.action === 'ONBOARDING_STARTED');
        expect(startedRow?.detailsJson).toMatchObject({ premiseElementId: started.premiseElementId, genre: 'fantasy', audience: 'adult' });

        expect(await shouldWelcome(ctx)).toBe(false);
        expect(await getOnboarding(ctx)).toMatchObject({ bookId: started.bookId, premiseElementId: started.premiseElementId, skipped: false, bookCount: 1 });
    });

    it('takes a working title, and leaves genre and audience empty for "not sure"', async () => {
        const { ctx } = await fresh();
        const started = await startOnboarding(ctx, { concept: 'A quiet story.', title: '  The Tide Ledger ', genre: 'other', audience: 'unsure' });
        const { books } = await listBooks(ctx);
        expect(books[0]).toMatchObject({ id: started.bookId, title: 'The Tide Ledger', genre: null, audience: null });
    });

    it('answers a second call 409 ALREADY_STARTED with the same ids and writes nothing', async () => {
        const { ctx } = await fresh();
        const started = await startOnboarding(ctx, { concept: CONCEPT, genre: 'crime', audience: 'adult' });
        const again = await refusal(startOnboarding(ctx, { concept: 'Another idea.', genre: 'horror', audience: 'adult' }));
        expect(again).toMatchObject({ status: 409, details: { reason: 'ALREADY_STARTED', bookId: started.bookId, premiseElementId: started.premiseElementId } });
        expect((await listBooks(ctx)).books).toHaveLength(1);
    });

    it('starts again once that book is deleted', async () => {
        const { ctx } = await fresh();
        const first = await startOnboarding(ctx, { concept: CONCEPT, genre: 'crime', audience: 'adult' });
        await deleteBook(ctx, first.bookId);
        expect(await getOnboarding(ctx)).toMatchObject({ bookId: null, premiseElementId: null, bookCount: 0 });
        const second = await startOnboarding(ctx, { concept: 'A second idea.', genre: 'crime', audience: 'adult' });
        expect(second.bookId).not.toBe(first.bookId);
        expect(await getOnboarding(ctx)).toMatchObject({ bookId: second.bookId, premiseElementId: second.premiseElementId });
    });

    it('refuses an empty concept, one that is only markup, one too long, and an unknown member', async () => {
        const { ctx } = await fresh();
        expect(await refusal(startOnboarding(ctx, { concept: '   ', genre: 'other', audience: 'unsure' }))).toMatchObject({ status: 400, details: { reason: 'CONCEPT_EMPTY' } });
        expect(await refusal(startOnboarding(ctx, { concept: '<p></p>', genre: 'other', audience: 'unsure' }))).toMatchObject({ status: 400, details: { reason: 'CONCEPT_EMPTY' } });
        expect(await refusal(startOnboarding(ctx, { concept: 'x'.repeat(ONBOARDING_CONCEPT_MAX + 1), genre: 'other', audience: 'unsure' }))).toMatchObject({
            status: 400,
            details: { reason: 'CONCEPT_TOO_LONG' },
        });
        expect((await refusal(startOnboarding(ctx, { concept: 'ok', genre: 'poetry', audience: 'adult' }))).status).toBe(400);
        expect((await refusal(startOnboarding(ctx, { concept: 'ok', genre: 'other', audience: 'unsure', extra: 1 }))).status).toBe(400);
        expect((await listBooks(ctx)).books).toHaveLength(0);
    });

    it('is a writer’s: a READER is refused 403 and is never sent to the welcome page', async () => {
        const { owner } = await fresh();
        const reader = await createBareUser();
        await addMember(owner.workspaceId, reader.id, 'READER');
        const readerCtx = workspaceCtx({ userId: reader.id, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, 'READER');
        expect(await shouldWelcome(readerCtx)).toBe(false);
        expect((await refusal(startOnboarding(readerCtx, { concept: 'ok', genre: 'other', audience: 'unsure' }))).status).toBe(403);
        expect((await refusal(createSampleBook(readerCtx))).status).toBe(403);
    });

    it('is held to the plan’s book limit', async () => {
        saasMode();
        const { ctx } = await fresh();
        await setPlan(ctx.workspaceId, 'FREE');
        await createBook(ctx, { title: 'Already here' });
        expect(await getOnboarding(ctx)).toMatchObject({ bookCount: 1 });
        expect(await refusal(startOnboarding(ctx, { concept: CONCEPT, genre: 'other', audience: 'unsure' }))).toMatchObject({
            status: 403,
            details: { reason: 'PLAN_LIMIT_EXCEEDED', limit: 'BOOKS', plan: 'FREE' },
        });
        expect((await listBooks(ctx)).books).toHaveLength(1);
    });
});

describe('the premise session', () => {
    let restoreKey: () => void;
    beforeEach(() => {
        restoreKey = setFakeApiKey();
    });
    afterEach(() => restoreKey());

    it('asks at most five questions about the premise, the concept reaching the model only as fenced data', async () => {
        const { ctx } = await fresh();
        const started = await startOnboarding(ctx, { concept: CONCEPT, genre: 'fantasy', audience: 'adult' });
        const parsed = setupFromQuery(Object.fromEntries(new URLSearchParams(premiseSessionQuery(started.premiseElementId))), 'BOOK');
        expect(parsed).not.toBeNull();
        const { target, setup } = parsed!;

        const api = fakeAnthropic([questionModel()]);
        // The very body the session page sends for this query.
        const view = await startInterview(ctx, started.bookId, startRequestBody(target, setup), { generator: wired(ctx, api), embedder });

        expect(view.session.status).toBe('ACTIVE');
        const questions = view.round!.questions;
        expect(questions.length).toBeGreaterThan(0);
        expect(questions.length).toBeLessThanOrEqual(PREMISE_SESSION_QUESTIONS);
        expect(questions.every((q) => q.elementId === started.premiseElementId)).toBe(true);

        // Rule 4: the concept is data. It is inside a fence, and nowhere in the instructions.
        expect(api.requests).toHaveLength(1);
        const body = api.requests[0];
        expect(systemOf(body)).not.toContain(MARKER);
        const blocks = fencedBlocks(body);
        expect([...blocks.values()].some((text) => text.includes(MARKER))).toBe(true);
        expect([...blocks.entries()].filter(([, text]) => text.includes(MARKER)).every(([label]) => label.startsWith('element.'))).toBe(true);

        // Nothing is written to the bible by asking: the premise entry still has its one version.
        expect(await prisma.bibleEntryVersion.count({ where: { elementId: started.premiseElementId } })).toBe(1);
    });

    it('is reopened, not started again: the welcome page and ALREADY_STARTED name the member\'s first premise session (A-83)', async () => {
        const { owner, ctx } = await fresh();
        const started = await startOnboarding(ctx, { concept: CONCEPT, genre: 'fantasy', audience: 'adult' });
        // Before any session, there is none to reopen.
        expect(await getOnboarding(ctx)).toMatchObject({ premiseSessionId: null });
        expect(await refusal(startOnboarding(ctx, { concept: 'Again.', genre: 'fantasy', audience: 'adult' }))).toMatchObject({ details: { reason: 'ALREADY_STARTED', premiseSessionId: null } });

        const { target, setup } = setupFromQuery(Object.fromEntries(new URLSearchParams(premiseSessionQuery(started.premiseElementId))), 'BOOK')!;
        const first = await startInterview(ctx, started.bookId, startRequestBody(target, setup), { generator: wired(ctx, fakeAnthropic([questionModel()])), embedder });
        const later = await startInterview(ctx, started.bookId, startRequestBody(target, setup), { generator: wired(ctx, fakeAnthropic([questionModel()])), embedder });
        expect(later.session.id).not.toBe(first.session.id);
        // Another member's session about the premise is not this member's first.
        const editor = await createBareUser();
        await addMember(owner.workspaceId, editor.id, 'EDITOR');
        const editorCtx = workspaceCtx({ ...owner, userId: editor.id }, 'EDITOR');
        await startInterview(editorCtx, started.bookId, startRequestBody(target, setup), { generator: wired(editorCtx, fakeAnthropic([questionModel()])), embedder });

        expect(await getOnboarding(ctx)).toMatchObject({ premiseSessionId: first.session.id });
        expect(await refusal(startOnboarding(ctx, { concept: 'Again.', genre: 'fantasy', audience: 'adult' }))).toMatchObject({
            status: 409,
            details: { reason: 'ALREADY_STARTED', bookId: started.bookId, premiseElementId: started.premiseElementId, premiseSessionId: first.session.id },
        });
    });
});

describe('skip and the tour', () => {
    it('skipping stops the welcome redirect and is recorded once', async () => {
        const { owner, ctx } = await fresh();
        await skipOnboarding(ctx);
        await skipOnboarding(ctx);
        expect(await shouldWelcome(ctx)).toBe(false);
        expect((await getOnboarding(ctx)).skipped).toBe(true);
        expect(await prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'ONBOARDING_SKIPPED' } })).toBe(1);
    });

    it('a start and a skip at the same moment both land (the row is taken before any audit row, in both)', async () => {
        for (let i = 0; i < 6; i++) {
            const { ctx } = await fresh();
            // The member's row exists already, so neither waits on the other's insert.
            await markTour(ctx, { seen: 'BIBLE' });
            const [started] = await Promise.all([startOnboarding(ctx, { concept: CONCEPT, genre: 'fantasy', audience: 'adult' }), skipOnboarding(ctx)]);
            const view = await getOnboarding(ctx);
            expect(view).toMatchObject({ bookId: started.bookId, premiseElementId: started.premiseElementId, skipped: true });
        }
    });

    it('shows the tour to a member who onboarded, names the widest gap by the bible’s own labels, and goes away when seen or hidden', async () => {
        const { ctx } = await fresh();
        const book = await createBook(ctx, { title: 'No tour here' });
        // Never onboarded here: no tour.
        expect(await getBookTour(ctx, book.id)).toBeNull();

        const { ctx: ctx2 } = await fresh();
        const started = await startOnboarding(ctx2, { concept: CONCEPT, genre: 'fantasy', audience: 'adult' });
        const tour = await getBookTour(ctx2, started.bookId);
        expect(tour?.tour).toEqual({ seen: [], dismissed: false });
        expect(tour?.topic?.kindLabel).toBe('Premise');
        expect(typeof tour?.topic?.fieldLabel).toBe('string');
        expect(JSON.stringify(tour)).not.toContain(MARKER);

        expect(await markTour(ctx2, { seen: 'CANVAS' })).toEqual({ seen: ['CANVAS'], dismissed: false });
        expect(await markTour(ctx2, { seen: 'CANVAS' })).toEqual({ seen: ['CANVAS'], dismissed: false });
        expect(await markTour(ctx2, { seen: 'BIBLE' })).toEqual({ seen: ['BIBLE', 'CANVAS'], dismissed: false });
        expect((await refusal(markTour(ctx2, { seen: 'EVERYTHING' }))).status).toBe(400);
        await markTour(ctx2, { seen: 'GRILL_NEXT' });
        expect(await getBookTour(ctx2, started.bookId)).toBeNull();

        const { ctx: ctx3 } = await fresh();
        const third = await startOnboarding(ctx3, { concept: CONCEPT, genre: 'fantasy', audience: 'adult' });
        expect((await markTour(ctx3, { dismiss: true })).dismissed).toBe(true);
        expect(await getBookTour(ctx3, third.bookId)).toBeNull();
    });

    it('two tour steps marked at once both land, and a member’s first two requests at once both succeed', async () => {
        for (let round = 0; round < 6; round++) {
            // No row yet: both requests make it (an upsert raised P2002 for the loser, aborting its transaction).
            const { ctx } = await fresh();
            const results = await Promise.all([markTour(ctx, { seen: 'BIBLE' }), markTour(ctx, { seen: 'CANVAS' }), skipOnboarding(ctx)]);
            expect(results).toHaveLength(3);
            // Neither step wrote over the other (each read the row before the other's write).
            const row = await prisma.onboardingState.findUniqueOrThrow({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: ctx.userId } } });
            expect([...row.tourSeen].sort()).toEqual(['BIBLE', 'CANVAS']);
            expect(row.skippedAt).not.toBeNull();
            // And with the row there: the third step and the dismissal at once.
            await Promise.all([markTour(ctx, { seen: 'GRILL_NEXT' }), markTour(ctx, { dismiss: true })]);
            const after = await prisma.onboardingState.findUniqueOrThrow({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: ctx.userId } } });
            expect([...after.tourSeen].sort()).toEqual(['BIBLE', 'CANVAS', 'GRILL_NEXT']);
            expect(after.tourDismissedAt).not.toBeNull();
        }
    });

    it('keeps one member’s tour and skip apart from another’s', async () => {
        const { owner, ctx } = await fresh();
        const editor = await createBareUser();
        await addMember(owner.workspaceId, editor.id, 'EDITOR');
        const editorCtx = workspaceCtx({ userId: editor.id, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, 'EDITOR');
        await skipOnboarding(ctx);
        await markTour(ctx, { dismiss: true });
        expect((await getOnboarding(editorCtx)).skipped).toBe(false);
        expect((await getOnboarding(editorCtx)).tour).toEqual({ seen: [], dismissed: false });
        expect(await shouldWelcome(editorCtx)).toBe(true);
    });
});

describe('the sample book', () => {
    it('is a labelled book filled through the bundle import, once a workspace', async () => {
        const { owner, ctx } = await fresh();
        const { bookId } = await createSampleBook(ctx);
        const bundle = sampleBookBundle();

        const { books } = await listBooks(ctx);
        expect(books).toHaveLength(1);
        expect(books[0]).toMatchObject({ id: bookId, sample: true, title: bundle.book.title, genre: 'Fantasy' });

        const elements = await runInWorkspaceContext(ctx, (db) => db.bibleElement.findMany({ where: { bookId }, select: { slug: true, kind: true }, take: 100 }));
        expect(elements.map((e) => e.slug).sort()).toEqual(bundle.elements.map((e) => e.slug).sort());
        expect(await prisma.bibleRelation.count({ where: { bookId } })).toBe(bundle.elements.reduce((n, e) => n + e.relations.length, 0));
        // Every entry's first version is the import's.
        const sources = await prisma.bibleEntryVersion.groupBy({ by: ['source'], where: { bookId }, _count: { _all: true } });
        expect(sources).toEqual([{ source: 'IMPORT', _count: { _all: bundle.elements.length } }]);
        expect(await prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'SAMPLE_BOOK_CREATED' } })).toBe(1);

        expect(await getOnboarding(ctx)).toMatchObject({ sampleBookId: bookId, bookCount: 1 });
        expect(await shouldWelcome(ctx)).toBe(false);
        expect(await refusal(createSampleBook(ctx))).toMatchObject({ status: 409, details: { reason: 'SAMPLE_BOOK_EXISTS', bookId } });
        // The tour is offered on it too.
        expect((await getBookTour(ctx, bookId))?.topic).not.toBeNull();

        // Deleted, it can be added again.
        await deleteBook(ctx, bookId);
        const again = await createSampleBook(ctx);
        expect(again.bookId).not.toBe(bookId);
    });

    it('is exempt from the plan’s book limit: on Free the sample book sits beside one own book, which is writable (D44)', async () => {
        saasMode();
        expect(SAMPLE_BOOK_COUNTS_AGAINST_PLAN).toBe(false);
        // The sample first, then the author's own book: the one Free place is still free.
        const { ctx } = await fresh();
        await setPlan(ctx.workspaceId, 'FREE');
        const sample = await createSampleBook(ctx);
        const started = await startOnboarding(ctx, { concept: CONCEPT, genre: 'other', audience: 'unsure' });
        expect((await listBooks(ctx)).books).toHaveLength(2);
        expect(await runInWorkspaceContext(ctx, (db) => bookWritability(db, ctx.workspaceId))).toMatchObject({ withinPlan: true });
        expect(await runInWorkspaceContext(ctx, (db) => bookIsWritable(db, ctx.workspaceId, started.bookId))).toBe(true);
        // The sample is read-only on every plan (owner decision 2026-12-10); the author's own book takes a write.
        expect(await runInWorkspaceContext(ctx, (db) => bookIsWritable(db, ctx.workspaceId, sample.bookId))).toBe(false);
        expect(await refusal(createElement(ctx, sample.bookId, { kind: 'CHARACTER', name: 'A visitor' }))).toMatchObject({ status: 403, details: { reason: 'SAMPLE_BOOK_READ_ONLY' } });
        await createElement(ctx, started.bookId, { kind: 'CHARACTER', name: 'A keeper' });
        // The limit still binds the author's own books.
        expect(await refusal(createBook(ctx, { title: 'A second' }))).toMatchObject({ status: 403, details: { reason: 'PLAN_LIMIT_EXCEEDED', limit: 'BOOKS' } });

        // The own book first, then the sample: allowed too.
        const { ctx: full } = await fresh();
        await setPlan(full.workspaceId, 'FREE');
        await createBook(full, { title: 'Mine' });
        await createSampleBook(full);
        expect((await listBooks(full)).books).toHaveLength(2);
    });

    it('past the limit after a downgrade, the sample book takes no writable place and is read-only for its own reason', async () => {
        saasMode();
        const { ctx } = await fresh();
        await setPlan(ctx.workspaceId, 'AUTHOR');
        const older = await createBook(ctx, { title: 'Older' });
        const newer = await createBook(ctx, { title: 'Newer' });
        const sample = await createSampleBook(ctx);
        await setPlan(ctx.workspaceId, 'FREE');

        const w = await runInWorkspaceContext(ctx, (db) => bookWritability(db, ctx.workspaceId));
        // Two own books against a limit of one: the sample is not counted, and takes no writable place.
        expect(w).toMatchObject({ withinPlan: false, allows: 1, current: 2 });
        if (w.withinPlan) throw new Error('expected past the plan');
        expect(w.writable.has(sample.bookId)).toBe(false);
        expect([...w.writable]).toHaveLength(1);
        // Its refusal is its own, never the plan's (no plan makes it writable).
        expect(await refusal(createElement(ctx, sample.bookId, { kind: 'CHARACTER', name: 'Refused' }))).toMatchObject({ status: 403, details: { reason: 'SAMPLE_BOOK_READ_ONLY' } });

        // The OWNER's choice is among their own books: the sample cannot be named, and is not listed.
        expect(await refusal(setWritableBooks(ctx, { bookIds: [sample.bookId] }))).toMatchObject({ status: 400, details: { reason: 'SAMPLE_BOOK_NOT_CHOSEN' } });
        const view = await setWritableBooks(ctx, { bookIds: [older.id] });
        expect(view?.books.map((b) => b.id).sort()).toEqual([older.id, newer.id].sort());
        const after = await runInWorkspaceContext(ctx, (db) => bookWritability(db, ctx.workspaceId));
        if (after.withinPlan) throw new Error('expected past the plan');
        expect([...after.writable]).toEqual([older.id]);
        expect(await refusal(createElement(ctx, newer.id, { kind: 'CHARACTER', name: 'Refused' }))).toMatchObject({ status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN' } });
    });

    it('a deleted sample book restores past the plan’s limit, but never beside another live one', async () => {
        saasMode();
        const { ctx } = await fresh();
        await setPlan(ctx.workspaceId, 'FREE');
        await createBook(ctx, { title: 'Mine' });
        const first = await createSampleBook(ctx);
        await deleteBook(ctx, first.bookId);
        expect((await restoreBook(ctx, first.bookId)).sample).toBe(true);
        await deleteBook(ctx, first.bookId);
        const second = await createSampleBook(ctx);
        expect(await refusal(restoreBook(ctx, first.bookId))).toMatchObject({ status: 409, details: { reason: 'SAMPLE_BOOK_EXISTS', bookId: second.bookId } });
        // The database holds it too, whoever writes.
        await expect(runWithoutRls({ reason: 'test' }, (db) => db.book.update({ where: { id: first.bookId }, data: { deletedAt: null } }))).rejects.toThrow();
    });

    it('leaves no book at all behind when it cannot be filled: one transaction, so a failure half-way writes nothing', async () => {
        const { owner, ctx } = await fresh();
        // The filling fails AFTER it has written an entry: the book row and that entry both roll back.
        const failing = async (db: Parameters<Parameters<typeof runInWorkspaceContext>[1]>[0], _c: unknown, bookId: string) => {
            await db.bibleElement.create({ data: { workspaceId: owner.workspaceId, bookId, kind: 'CHARACTER', name: 'Half', slug: 'half' } });
            throw new Error('import failed');
        };
        expect(await refusal(createSampleBook(ctx, { fill: failing }))).toMatchObject({ status: 409, details: { reason: 'SAMPLE_BOOK_FAILED' } });
        expect((await listBooks(ctx)).books).toHaveLength(0);
        // Not a deleted book either, and no entry and no audit row of a book that never was.
        expect(await prisma.book.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
        expect(await prisma.bibleElement.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
        expect(await prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'SAMPLE_BOOK_CREATED' } })).toBe(0);
        expect((await getOnboarding(ctx)).sampleBookId).toBeNull();
        // And the next attempt works.
        const { bookId } = await createSampleBook(ctx);
        expect((await listBooks(ctx)).books.map((b) => b.id)).toEqual([bookId]);
    });
});
