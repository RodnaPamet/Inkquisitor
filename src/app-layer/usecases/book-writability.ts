/**
 * WHICH BOOKS ARE WRITABLE ON THE PLAN (the 7.1 review, issue #97; owner decision 2026-12-05, recorded in D43).
 *
 * A workspace holding more live books than its plan allows (a downgrade, or a cancelled subscription back to FREE)
 * loses no book: the books past the limit become READ-ONLY. Which stay writable is the OWNER's choice
 * (`setWritableBooks`, the Plan and billing page, `BookWritableChoice`); until one is made, the books most recently
 * worked on (`BookRepository.mostRecentlyWorkedIds`) up to the limit stay writable. A choice of fewer books than the
 * limit is filled the same way. A plan change clears the choice (the webhook), so an upgrade makes every book writable
 * at once and a later downgrade starts from the most recently worked on again.
 *
 *   bookWritability      the workspace's answer: within the plan (every book writable), or the writable set
 *   assertBookWritable   THE SEAM: every write to a book's content passes it, FIRST in its transaction — it takes
 *                        the workspace's book lock SHARED (`lockBookCountShared`), so a create, a restore, a swap and
 *                        a plan change (each EXCLUSIVE) wait for the writes in flight and are waited on by the next:
 *                        a book a swap or a downgrade makes read-only takes no write that started after it — then
 *                        refuses 403 BOOK_READ_ONLY_ON_PLAN for a book outside the writable set
 *   requireWritableBook  the seam and `requireBook` in one: the shared lock, the book (404), then the check
 *   requireWritableNovel the same for what a game does not have (12.1): a game is the 404 a missing book gets
 *   requireWritableGame  and for what only a game has (13.2, the engine work): a novel is that 404
 *   runInWritableBook    `runInWorkspaceContext` whose transaction starts with the seam
 *
 * Reads, exports, search and the book's own deletion stay allowed; so does the deletion of the workspace. Everything
 * else that writes a book's content — its bible, relations, story order, maps, interviews and their answers, accepted
 * proposals, research, sources, manuscript text, notes and cards, threads, continuity decisions, materials, imports —
 * asks it (`tests/guards/book-writes-ask-writability.test.ts` walks every book write route). A nightly job that would
 * write a read-only book skips it with the recorded reason BOOK_READ_ONLY and fails nothing (`bookIsWritable`).
 *
 * Self-hosted mode resolves every workspace to the top plan (no book limit), so nothing is ever read-only there.
 * This module imports nothing of the model layer (the manuscript writer asks it; D3's guard).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertBookInScope } from '@/app-layer/policies/book-scope.policy';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { BookWritableChoiceRepository } from '@/app-layer/repositories/billing.repository';
import { env } from '@/env';
import { mediumOf } from '@/lib/bible/kinds';
import type { BillingEnvRecord } from '@/lib/billing/billing-config';
import { bookReadOnlyDetails } from '@/lib/billing/plan-refusal';
import { planAllowing, planLimit, type Plan } from '@/lib/billing/plans';
import { runInWorkspaceContext, type BookScope, type PrismaTx } from '@/lib/db/rls-middleware';
import { ForbiddenError, NotFoundError } from '@/lib/errors/types';
import { effectivePlanIn } from './entitlements';

export type BookWritability =
    | { readonly withinPlan: true; readonly plan: Plan }
    | {
          readonly withinPlan: false;
          readonly plan: Plan;
          /** The plan's book limit. */
          readonly allows: number;
          /** The workspace's live books. */
          readonly current: number;
          /** The books that stay writable: the OWNER's choice, filled with the most recently worked on. */
          readonly writable: ReadonlySet<string>;
          /** Whether any of them is the OWNER's choice (none: every one is the most recently worked on). */
          readonly chosen: boolean;
      };

/** The workspace's writable books as they stand (read in the caller's transaction). */
export async function bookWritability(db: PrismaTx, workspaceId: string, e: BillingEnvRecord = env): Promise<BookWritability> {
    const plan = await effectivePlanIn(db, workspaceId, e);
    const allows = planLimit(plan, 'BOOKS');
    if (allows === null) return { withinPlan: true, plan };
    // The counts below are the WORKSPACE's, read in the caller's transaction, and a collaborator's transaction sees only
    // its granted books (issue #111). They are never made for one: a collaborator acts only on a plan that includes
    // COLLABORATORS, and every such plan has no book limit, so the line above returned (held by
    // tests/unit/billing/plans.test.ts). A plan that ever gives collaborators a book limit must read these outside the
    // book scope.
    const current = await BookRepository.countLive(db, workspaceId);
    if (current <= allows) return { withinPlan: true, plan };
    const chosen = await BookWritableChoiceRepository.chosenLive(db, workspaceId, allows);
    const filled = await BookRepository.mostRecentlyWorkedIds(db, workspaceId, chosen, allows - chosen.length);
    // The sample book is exempt from the plan's book limit (owner decision 2026-12-10, D44): never counted in
    // `current`, never chosen or filled. It is never writable either, on any plan: `refuseSample` below.
    return { withinPlan: false, plan, allows, current, writable: new Set([...chosen, ...filled]), chosen: chosen.length > 0 };
}

/** Whether `bookId` is writable under `w` (the plan's answer alone; the sample book is asked apart). */
export function isWritableUnder(w: BookWritability, bookId: string): boolean {
    return w.withinPlan || w.writable.has(bookId);
}

/**
 * THE SAMPLE BOOK IS READ-ONLY (owner decision 2026-12-10, D44, the 7.2 review): it is read, searched and exported,
 * and never written — on any plan, by anyone. Every seam below refuses it 403 SAMPLE_BOOK_READ_ONLY. The only writes
 * are the book's own deletion and restore (`books.ts`, which do not ask the seam) and the one transaction that makes
 * it (`createSampleBook`, which fills it through the import's inner step, not through the seam). Unlike a book that
 * is read-only on the plan, single parts of it are NOT deletable (`assertNotSampleBook`).
 */
export const SAMPLE_BOOK_READ_ONLY = 'SAMPLE_BOOK_READ_ONLY';

function sampleRefusal(): ForbiddenError {
    return new ForbiddenError('The sample book is read-only.', { reason: SAMPLE_BOOK_READ_ONLY });
}

/**
 * For the writes a plan-read-only book still takes (deleting an element, a relation, a scene, a chapter, a part, a
 * game's milestone): the sample book takes none of them. Reads the book row whatever its state, so a deleted sample refuses too.
 */
export async function assertNotSampleBook(db: PrismaTx, ctx: { workspaceId: string }, bookId: string): Promise<void> {
    if (await BookRepository.isSample(db, ctx.workspaceId, bookId)) throw sampleRefusal();
}

/**
 * THE SEAM: take the workspace's book lock SHARED (first in the transaction: every lock a write takes after it — the
 * bundle import's, a map's, the names', the order's, an element's, the audit trail's — comes later, and the exclusive
 * holders take none of them before theirs), then refuse 403 BOOK_READ_ONLY_ON_PLAN when the book is past the plan's
 * limit and not among the writable ones.
 */
export async function assertBookWritable(db: PrismaTx, ctx: { workspaceId: string; bookScope: BookScope }, bookId: string, e: BillingEnvRecord = env): Promise<void> {
    await BookRepository.lockBookCountShared(db, ctx.workspaceId);
    // Phase 7.3 (D46): a collaborator writes only its granted books (after the lock: the lock stays the first statement).
    assertBookInScope(ctx, bookId);
    await assertNotSampleBook(db, ctx, bookId);
    await refuseReadOnly(db, ctx.workspaceId, bookId, e);
}

async function refuseReadOnly(db: PrismaTx, workspaceId: string, bookId: string, e: BillingEnvRecord): Promise<void> {
    const w = await bookWritability(db, workspaceId, e);
    if (w.withinPlan || w.writable.has(bookId)) return;
    throw new ForbiddenError(
        'This book is read-only on your plan.',
        bookReadOnlyDetails({ plan: w.plan, allows: w.allows, current: w.current, unlockedBy: planAllowing('BOOKS', w.current) }),
    );
}

/** `assertBookWritable` with the book read between the lock and the check: a missing or deleted book is a 404. */
export async function requireWritableBook(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, e: BillingEnvRecord = env) {
    await BookRepository.lockBookCountShared(db, ctx.workspaceId);
    assertBookInScope(ctx, bookId);
    const book = await BookRepository.find(db, ctx.workspaceId, bookId);
    if (!book) throw new NotFoundError('Book not found.');
    if (book.sample) throw sampleRefusal();
    await refuseReadOnly(db, ctx.workspaceId, bookId, e);
    return book;
}

/**
 * `requireWritableBook` for a write only a BOOK takes (12.1, D74: the publishing path, the materials, the manuscript
 * import, the prose checks). A game is the 404 a missing book gets, before anything is said of the plan.
 */
export async function requireWritableNovel(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, e: BillingEnvRecord = env) {
    await BookRepository.lockBookCountShared(db, ctx.workspaceId);
    assertBookInScope(ctx, bookId);
    const book = await BookRepository.find(db, ctx.workspaceId, bookId);
    if (!book || mediumOf(book.medium) !== 'BOOK') throw new NotFoundError('Book not found.');
    if (book.sample) throw sampleRefusal();
    await refuseReadOnly(db, ctx.workspaceId, bookId, e);
    return book;
}

/** `requireWritableBook` for a write only a GAME takes (13.2, D77: the engine folders and the runs on them). A novel is the 404 a missing book gets. */
export async function requireWritableGame(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, e: BillingEnvRecord = env) {
    await BookRepository.lockBookCountShared(db, ctx.workspaceId);
    assertBookInScope(ctx, bookId);
    const book = await BookRepository.find(db, ctx.workspaceId, bookId);
    if (!book || mediumOf(book.medium) !== 'GAME') throw new NotFoundError('Book not found.');
    if (book.sample) throw sampleRefusal();
    await refuseReadOnly(db, ctx.workspaceId, bookId, e);
    return book;
}

/**
 * The seam's lock and the book, WITHOUT the refusal: an interview's NEXT ROUND, whose read-only book PAUSES the session
 * (QUESTION_BUDGET, `stopDetail.limit` BOOK_READ_ONLY) rather than refusing the request (owner decision 2026-12-05).
 * The lock is the transaction's first statement as ever; the caller asks the writability itself under it
 * (`planHoldFor`) and writes nothing of the book's content while it is read-only — only the session's own pause.
 */
export async function requireBookUnderWritabilityLock(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string) {
    await BookRepository.lockBookCountShared(db, ctx.workspaceId);
    assertBookInScope(ctx, bookId);
    const book = await BookRepository.find(db, ctx.workspaceId, bookId);
    if (!book) throw new NotFoundError('Book not found.');
    // The sample book has no session to pause: nothing starts one in it. A round asked of it anyway is refused.
    if (book.sample) throw sampleRefusal();
    return book;
}

/** For a job: whether the book is writable now (a nightly job skips a read-only book, BOOK_READ_ONLY). The sample book never is. */
export async function bookIsWritable(db: PrismaTx, workspaceId: string, bookId: string, e: BillingEnvRecord = env): Promise<boolean> {
    if (await BookRepository.isSample(db, workspaceId, bookId)) return false;
    return isWritableUnder(await bookWritability(db, workspaceId, e), bookId);
}

/** `runInWorkspaceContext` whose transaction asks the seam first (for a write whose body is one call). */
export function runInWritableBook<T>(ctx: WorkspaceRequestContext, bookId: string, callback: (db: PrismaTx) => Promise<T>, options?: { timeout?: number }): Promise<T> {
    return runInWorkspaceContext(
        ctx,
        async (db) => {
            await assertBookWritable(db, ctx, bookId);
            return callback(db);
        },
        options,
    );
}

export interface BookEditAccess {
    /** The viewer may edit this book now: `bible.edit` and the book writable on the plan. */
    readonly canEdit: boolean;
    /** The book is read-only on the plan (past its book limit, not among the writable ones). */
    readonly readOnlyOnPlan: boolean;
    /**
     * The viewer may delete a part of this book (an element, a relation, a scene, a chapter, a part): `bible.edit`,
     * whether or not the book is writable — a read-only book may lose parts to make room (owner decision 2026-12-05).
     */
    readonly canDeleteParts: boolean;
    /** The book is the sample book: read-only for everyone, on every plan, parts included. */
    readonly sample: boolean;
    /**
     * Phase 7.3 (D46): the viewer may comment here now — `comments.write` and the book writable (a comment is a write
     * to the book, so a plan-read-only book and the sample book take none; the comments usecase asks the same seam).
     */
    readonly canComment: boolean;
}

/** What a book page offers (the server refuses whatever it shows): `bible.edit`, and the book writable on the plan. */
export async function bookEditAccess(ctx: WorkspaceRequestContext, bookId: string): Promise<BookEditAccess> {
    const { sample, writable } = await runInWorkspaceContext(ctx, async (db) => {
        const isSample = await BookRepository.isSample(db, ctx.workspaceId, bookId);
        return { sample: isSample, writable: isSample ? false : await bookIsWritable(db, ctx.workspaceId, bookId) };
    });
    return {
        canEdit: ctx.permissions.bible.edit && writable,
        readOnlyOnPlan: !sample && !writable,
        canDeleteParts: ctx.permissions.bible.edit && !sample,
        sample,
        canComment: ctx.permissions.comments.write && writable,
    };
}

/** The workspace's read-only books among `bookIds` (a list page's badges). */
export async function readOnlyBookIds(ctx: WorkspaceRequestContext): Promise<ReadonlySet<string>> {
    return runInWorkspaceContext(ctx, async (db) => {
        const w = await bookWritability(db, ctx.workspaceId);
        if (w.withinPlan) return new Set<string>();
        const live = await BookRepository.list(db, ctx.workspaceId, w.current + 1);
        // The sample book has its own badge and its own notice: it is not "read-only on your plan".
        return new Set(live.filter((b) => !b.sample && !w.writable.has(b.id)).map((b) => b.id));
    });
}

/** A book page's read-only notice: null while the book is writable; the sample book's own; else (#97) the plan's figures. */
export async function bookReadOnlyNotice(ctx: WorkspaceRequestContext, bookId: string): Promise<{ sample: true } | { sample: false; plan: Plan; allows: number; current: number; unlockedBy: Plan } | null> {
    return runInWorkspaceContext(ctx, async (db) => {
        if (await BookRepository.isSample(db, ctx.workspaceId, bookId)) return { sample: true as const };
        const w = await bookWritability(db, ctx.workspaceId);
        if (w.withinPlan || w.writable.has(bookId)) return null;
        return { sample: false as const, plan: w.plan, allows: w.allows, current: w.current, unlockedBy: planAllowing('BOOKS', w.current) };
    });
}
