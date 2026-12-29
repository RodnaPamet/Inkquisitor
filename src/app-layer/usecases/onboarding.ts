/**
 * ONBOARDING (Phase 7.2, decision D44): from a concept in one box to a first answered question.
 *
 * NOTHING HERE IS A SECOND ENGINE.
 *   - `startOnboarding` makes a book through the book repository under the plan's book lock and limit (7.1), and the
 *     concept becomes the SUMMARY of the book's PREMISE entry through the bible's own versioned create
 *     (`createElementInTx`: sanitised, encrypted, one version of source MANUAL). The premise session is then an
 *     ordinary ELEMENT interview the page starts through the ordinary setup query (`premiseSessionQuery`): the
 *     question engine shows the model an element's summary as a fenced, guard-scanned data block, so the concept
 *     reaches the model as data and nowhere else (rule 4). What the session's answers become is the enrichment
 *     review's (rule 1): nothing here writes a field.
 *   - `createSampleBook` makes a book row labelled `sample` and fills it with the bundle import's own writes, in one
 *     transaction; the sample is read-only from then on.
 *
 * WHY THE PREMISE'S SUMMARY and not a RESEARCH concept note: the engine reads the element it asks about; a note on
 * another element would never be shown to the model that words the premise questions (rule 5 would then ask what
 * the author just typed).
 *
 * Audit rows carry ids and codes only; the concept is in no log line, job payload or audit detail.
 */
import { z } from 'zod';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BibleElementRepository, BibleFieldRepository } from '@/app-layer/repositories/bible.repository';
import { BookRepository, type BookWrite } from '@/app-layer/repositories/book.repository';
import { InterviewSessionRepository } from '@/app-layer/repositories/interview.repository';
import { OnboardingRepository } from '@/app-layer/repositories/onboarding.repository';
import { BOOK_TITLE_MAX } from '@/app-layer/schemas/bible';
import { mediumOf } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { plainBlock } from '@/lib/bible/text';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, ValidationError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { nextTopic } from '@/lib/onboarding/next-topic';
import { SAMPLE_BOOK_TITLE, sampleBookBundle } from '@/lib/onboarding/sample-book';
import {
    AUDIENCE_CHOICE_KEYS,
    GENRE_CHOICE_KEYS,
    ONBOARDING_CONCEPT_MAX,
    ONBOARDING_DEFAULT_TITLE,
    PREMISE_ELEMENT_NAME,
    TOUR_STEPS,
    audienceValue,
    genreValue,
    type TourStep,
} from '@/lib/onboarding/vocabulary';
import { createElementInTx } from './bible-elements';
import { bibleBundleZip } from './bible-export';
import { BUNDLE_IMPORT_TX_TIMEOUT_MS, parseBuiltInBundle } from './bible-import';
import { bookWrite } from './books';
import { assertWithinLimit } from './entitlements';

/** Raw input is bounded before it is sanitised (at most four times the stored bound). */
const RAW_FACTOR = 4;

export const OnboardingStartInput = z
    .object({
        concept: z.string().max(ONBOARDING_CONCEPT_MAX * RAW_FACTOR),
        title: z.string().max(BOOK_TITLE_MAX * RAW_FACTOR).optional(),
        genre: z.enum(GENRE_CHOICE_KEYS),
        audience: z.enum(AUDIENCE_CHOICE_KEYS),
    })
    .strict();

export const TourInput = z.union([z.object({ seen: z.enum(TOUR_STEPS) }).strict(), z.object({ dismiss: z.literal(true) }).strict()]);

export interface OnboardingTourView {
    seen: TourStep[];
    dismissed: boolean;
}

export interface OnboardingView {
    /** The book the welcome page made, while it is still live; null before, and after its deletion. */
    bookId: string | null;
    premiseElementId: string | null;
    /**
     * The first premise session this member started (audit A-83): "Go to my first session" reopens it, with its
     * answers and pending proposals, rather than starting another (another model call and question reservation). Null
     * until one exists.
     */
    premiseSessionId: string | null;
    skipped: boolean;
    /** Live books in the workspace, the sample book included. */
    bookCount: number;
    /** The workspace's live sample book, if any. */
    sampleBookId: string | null;
    tour: OnboardingTourView;
}

export interface OnboardingStarted {
    bookId: string;
    premiseElementId: string;
}

function tourOf(row: { tourSeen: string[]; tourDismissedAt: Date | null } | null): OnboardingTourView {
    const seen = TOUR_STEPS.filter((s) => row?.tourSeen.includes(s));
    return { seen, dismissed: Boolean(row?.tourDismissedAt) };
}

/** The member's first premise session about `premiseElementId` in `bookId`, or null. */
async function premiseSessionIdIn(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, premiseElementId: string): Promise<string | null> {
    return (await InterviewSessionRepository.firstElementSessionBy(db, ctx.workspaceId, bookId, premiseElementId, ctx.userId))?.id ?? null;
}

async function viewIn(db: PrismaTx, ctx: WorkspaceRequestContext): Promise<OnboardingView> {
    const row = await OnboardingRepository.find(db, ctx.workspaceId, ctx.userId);
    const bookCount = await BookRepository.countLiveWithSample(db, ctx.workspaceId);
    const book = row?.bookId ? await BookRepository.find(db, ctx.workspaceId, row.bookId) : null;
    const sample = await BookRepository.findLiveSample(db, ctx.workspaceId);
    const premiseElementId = book ? (row?.premiseElementId ?? null) : null;
    return {
        bookId: book?.id ?? null,
        premiseElementId,
        premiseSessionId: book && premiseElementId ? await premiseSessionIdIn(db, ctx, book.id, premiseElementId) : null,
        skipped: Boolean(row?.skippedAt),
        bookCount,
        sampleBookId: sample?.id ?? null,
        tour: tourOf(row),
    };
}

/** The member's onboarding as it stands (`bible.view`). A read: it writes nothing. */
export async function getOnboarding(ctx: WorkspaceRequestContext): Promise<OnboardingView> {
    await assertPermission(ctx, 'workspace.shared');
    return runInWorkspaceContext(ctx, (db) => viewIn(db, ctx));
}

/**
 * Whether the workspace's root opens the welcome page: for someone who may write, in a workspace with no live book,
 * who has not skipped it. A read; never a refusal (a reader simply gets the books list).
 */
export async function shouldWelcome(ctx: WorkspaceRequestContext): Promise<boolean> {
    if (!ctx.permissions.books.create) return false;
    return runInWorkspaceContext(ctx, async (db) => {
        if ((await BookRepository.countLiveWithSample(db, ctx.workspaceId)) > 0) return false;
        const row = await OnboardingRepository.find(db, ctx.workspaceId, ctx.userId);
        return !row?.skippedAt;
    });
}

/**
 * The welcome page's one action (`bible.edit`): a book with the chosen genre and audience, and its PREMISE entry
 * whose summary is the concept. Answers the ids the page starts the premise session from. A second call while that
 * book is live is 409 ALREADY_STARTED with the same ids, and the member's first premise session's id when one exists
 * (`premiseSessionId`, A-83), writing nothing.
 */
export async function startOnboarding(ctx: WorkspaceRequestContext, input: unknown): Promise<OnboardingStarted> {
    await assertPermission(ctx, 'books.create');
    const parsed = OnboardingStartInput.parse(input);
    const concept = plainBlock(parsed.concept);
    if (concept.length === 0) throw new ValidationError('Tell us about your book first.', { reason: 'CONCEPT_EMPTY' });
    if (concept.length > ONBOARDING_CONCEPT_MAX) {
        throw new ValidationError('That concept is too long for this box.', { reason: 'CONCEPT_TOO_LONG', max: ONBOARDING_CONCEPT_MAX });
    }
    const title = parsed.title?.trim() ? parsed.title : ONBOARDING_DEFAULT_TITLE;
    const data = bookWrite({ title, genre: genreValue(parsed.genre), audience: audienceValue(parsed.audience) }) as BookWrite & { title: string };

    return runInWorkspaceContext(ctx, async (db) => {
        await BookRepository.lockBookCount(db, ctx.workspaceId);
        const state = await OnboardingRepository.ensure(db, ctx.workspaceId, ctx.userId);
        // The row before any audit row (the bible's create below appends one): the order "skip for now" takes them in.
        await OnboardingRepository.lock(db, ctx.workspaceId, ctx.userId);
        if (state.bookId && state.premiseElementId && (await BookRepository.find(db, ctx.workspaceId, state.bookId))) {
            const premiseSessionId = await premiseSessionIdIn(db, ctx, state.bookId, state.premiseElementId);
            throw new ConflictError('You have already started a book here.', { reason: 'ALREADY_STARTED', bookId: state.bookId, premiseElementId: state.premiseElementId, premiseSessionId });
        }
        await assertWithinLimit(db, ctx, 'BOOKS', await BookRepository.countLive(db, ctx.workspaceId));
        const book = await BookRepository.create(db, ctx.workspaceId, data);
        const { element } = await createElementInTx(
            db,
            ctx,
            book.id,
            { kind: 'PREMISE', name: PREMISE_ELEMENT_NAME, summary: concept, customLabel: null, fields: [] },
            { source: 'MANUAL' },
        );
        // A row that names a deleted book is taken over: its book id is cleared first.
        if (state.bookId) await OnboardingRepository.clearBook(db, ctx.workspaceId, ctx.userId);
        await OnboardingRepository.setBook(db, ctx.workspaceId, ctx.userId, book.id, element.id);
        await logEvent(ctx, { action: 'BOOK_CREATED', entityType: 'Book', entityId: book.id, details: { stage: book.stage } }, { db });
        await logEvent(
            ctx,
            { action: 'ONBOARDING_STARTED', entityType: 'Book', entityId: book.id, details: { premiseElementId: element.id, genre: parsed.genre, audience: parsed.audience, conceptLength: concept.length } },
            { db },
        );
        return { bookId: book.id, premiseElementId: element.id };
    });
}

/** "Skip for now" (`bible.view`: it changes only the member's own row). The workspace's root then opens Books. */
export async function skipOnboarding(ctx: WorkspaceRequestContext): Promise<void> {
    await assertPermission(ctx, 'bible.view');
    await runInWorkspaceContext(ctx, async (db) => {
        await OnboardingRepository.ensure(db, ctx.workspaceId, ctx.userId);
        if ((await OnboardingRepository.setSkipped(db, ctx.workspaceId, ctx.userId, new Date())) === 1) {
            await logEvent(ctx, { action: 'ONBOARDING_SKIPPED', entityType: 'Workspace', entityId: ctx.workspaceId, details: {} }, { db });
        }
    });
}

/** A tour step seen, or the tour dismissed (`bible.view`: the member's own row). */
export async function markTour(ctx: WorkspaceRequestContext, input: unknown): Promise<OnboardingTourView> {
    await assertPermission(ctx, 'bible.view');
    const parsed = TourInput.parse(input);
    return runInWorkspaceContext(ctx, async (db) => {
        await OnboardingRepository.ensure(db, ctx.workspaceId, ctx.userId);
        // The row FOR UPDATE, then read: two steps marked at once (two tabs, a link's click beside a button's) each
        // add theirs to what the other wrote, never over it.
        await OnboardingRepository.lock(db, ctx.workspaceId, ctx.userId);
        const row = (await OnboardingRepository.find(db, ctx.workspaceId, ctx.userId))!;
        if ('dismiss' in parsed) {
            if (!row.tourDismissedAt) await OnboardingRepository.setTour(db, ctx.workspaceId, ctx.userId, { tourDismissedAt: new Date() });
            return { ...tourOf(row), dismissed: true };
        }
        if (row.tourSeen.includes(parsed.seen)) return tourOf(row);
        const tourSeen = TOUR_STEPS.filter((s) => s === parsed.seen || row.tourSeen.includes(s));
        await OnboardingRepository.setTour(db, ctx.workspaceId, ctx.userId, { tourSeen });
        return tourOf({ tourSeen, tourDismissedAt: row.tourDismissedAt });
    });
}

export interface BookTourView {
    tour: OnboardingTourView;
    /** "What to grill next": the bible's own kind and field labels, or null when nothing is open. */
    topic: { kindLabel: string; fieldLabel: string } | null;
}

/**
 * The guided tour for a book's board (`bible.view`), or null when the member has none to see: never onboarded here,
 * dismissed it, or seen every step. Reads aggregates only for the topic; decrypts nothing.
 */
export async function getBookTour(ctx: WorkspaceRequestContext, bookId: string): Promise<BookTourView | null> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        const row = await OnboardingRepository.find(db, ctx.workspaceId, ctx.userId);
        if (!row) return null;
        const tour = tourOf(row);
        if (tour.dismissed || tour.seen.length === TOUR_STEPS.length) return null;
        const book = await BookRepository.find(db, ctx.workspaceId, bookId);
        if (!book) return null;
        const topic = nextTopic({
            medium: mediumOf(book.medium),
            counts: await BibleElementRepository.countByKind(db, ctx.workspaceId, bookId),
            filled: await BibleFieldRepository.filledKeysByKind(db, ctx.workspaceId, bookId),
            template: getTemplate,
        });
        return { tour, topic: topic ? { kindLabel: topic.kindLabel, fieldLabel: topic.fieldLabel } : null };
    });
}

export interface SampleBookDeps {
    /** Tests replace the filling step to prove the failure path. */
    fill?: (db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string) => Promise<unknown>;
}

/**
 * The sample book (`bible.edit`): a book row labelled `sample`, filled from the product's own bundle by the bundle
 * import's own writes (`parseBuiltInBundle`), in ONE transaction — a crash or a failure leaves no book at all, never an
 * empty one. It is EXEMPT from the plan's book limit (owner decision 2026-12-10, D44) and READ-ONLY from the moment it
 * exists (`book-writability.ts`: this transaction is the only write it ever takes, besides its own deletion and
 * restore); one live sample a workspace (409 SAMPLE_BOOK_EXISTS naming it; the partial unique index
 * `Book_one_live_sample` is the guarantee). The bytes are the product's own, built in this process: nothing a person
 * uploaded is read, so no scan is asked. No model reads it: the fact outbox and the embedding queue skip a sample
 * book (the triggers), and every nightly job leaves it out.
 */
export async function createSampleBook(ctx: WorkspaceRequestContext, deps: SampleBookDeps = {}): Promise<{ bookId: string }> {
    await assertPermission(ctx, 'books.create');
    const bundle = sampleBookBundle();
    const data = bookWrite({ title: SAMPLE_BOOK_TITLE, logline: bundle.book.logline, genre: bundle.book.genre, audience: bundle.book.audience, targetLength: bundle.book.targetLength }) as BookWrite & {
        title: string;
    };
    const parsed = await parseBuiltInBundle(bibleBundleZip(bundle));
    try {
        return await runInWorkspaceContext(
            ctx,
            async (db) => {
                await BookRepository.lockBookCount(db, ctx.workspaceId);
                const existing = await BookRepository.findLiveSample(db, ctx.workspaceId);
                if (existing) throw new ConflictError('This workspace already has the sample book.', { reason: 'SAMPLE_BOOK_EXISTS', bookId: existing.id });
                const book = await BookRepository.create(db, ctx.workspaceId, data, { sample: true });
                await OnboardingRepository.ensure(db, ctx.workspaceId, ctx.userId);
                await (deps.fill ?? parsed.apply)(db, ctx, book.id);
                await logEvent(ctx, { action: 'SAMPLE_BOOK_CREATED', entityType: 'Book', entityId: book.id, details: { elements: bundle.elements.length } }, { db });
                return { bookId: book.id };
            },
            { timeout: BUNDLE_IMPORT_TX_TIMEOUT_MS },
        );
    } catch (err) {
        if (err instanceof ConflictError) throw err;
        // The transaction rolled back: no book, no entry, no audit row is left behind.
        logger.error('onboarding.sample_book_failed', { ...safeErrorMeta(err), workspaceId: ctx.workspaceId });
        throw new ConflictError('The sample book could not be made.', { reason: 'SAMPLE_BOOK_FAILED' });
    }
}
