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
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { BookWritableChoiceRepository } from '@/app-layer/repositories/billing.repository';
import { env } from '@/env';
import type { BillingEnvRecord } from '@/lib/billing/billing-config';
import { bookReadOnlyDetails } from '@/lib/billing/plan-refusal';
import { planAllowing, planLimit, type Plan } from '@/lib/billing/plans';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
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
    const current = await BookRepository.countLive(db, workspaceId);
    if (current <= allows) return { withinPlan: true, plan };
    const chosen = await BookWritableChoiceRepository.chosenLive(db, workspaceId, allows);
    const filled = await BookRepository.mostRecentlyWorkedIds(db, workspaceId, chosen, allows - chosen.length);
    // The sample book is exempt from the plan's book limit (owner decision 2026-12-10, D44): never counted in
    // `current`, never chosen or filled, and always writable.
    const sample = await BookRepository.findLiveSample(db, workspaceId);
    return { withinPlan: false, plan, allows, current, writable: new Set([...chosen, ...filled, ...(sample ? [sample.id] : [])]), chosen: chosen.length > 0 };
}

/** Whether `bookId` is writable under `w`. */
export function isWritableUnder(w: BookWritability, bookId: string): boolean {
    return w.withinPlan || w.writable.has(bookId);
}

/**
 * THE SEAM: take the workspace's book lock SHARED (first in the transaction: every lock a write takes after it — the
 * bundle import's, a map's, the names', the order's, an element's, the audit trail's — comes later, and the exclusive
 * holders take none of them before theirs), then refuse 403 BOOK_READ_ONLY_ON_PLAN when the book is past the plan's
 * limit and not among the writable ones.
 */
export async function assertBookWritable(db: PrismaTx, ctx: { workspaceId: string }, bookId: string, e: BillingEnvRecord = env): Promise<void> {
    await BookRepository.lockBookCountShared(db, ctx.workspaceId);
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
    const book = await BookRepository.find(db, ctx.workspaceId, bookId);
    if (!book) throw new NotFoundError('Book not found.');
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
    const book = await BookRepository.find(db, ctx.workspaceId, bookId);
    if (!book) throw new NotFoundError('Book not found.');
    return book;
}

/** For a job: whether the book is writable now (a nightly job skips a read-only book, BOOK_READ_ONLY). */
export async function bookIsWritable(db: PrismaTx, workspaceId: string, bookId: string, e: BillingEnvRecord = env): Promise<boolean> {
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
}

/** What a book page offers (the server refuses whatever it shows): `bible.edit`, and the book writable on the plan. */
export async function bookEditAccess(ctx: WorkspaceRequestContext, bookId: string): Promise<BookEditAccess> {
    const readOnlyOnPlan = !(await runInWorkspaceContext(ctx, (db) => bookIsWritable(db, ctx.workspaceId, bookId)));
    return { canEdit: ctx.permissions.bible.edit && !readOnlyOnPlan, readOnlyOnPlan, canDeleteParts: ctx.permissions.bible.edit };
}

/** The workspace's read-only books among `bookIds` (a list page's badges). */
export async function readOnlyBookIds(ctx: WorkspaceRequestContext): Promise<ReadonlySet<string>> {
    return runInWorkspaceContext(ctx, async (db) => {
        const w = await bookWritability(db, ctx.workspaceId);
        if (w.withinPlan) return new Set<string>();
        const live = await BookRepository.list(db, ctx.workspaceId, w.current + 1);
        return new Set(live.map((b) => b.id).filter((id) => !w.writable.has(id)));
    });
}

/** A book page's read-only notice (#97): null while the book is writable, else the plan's figures. */
export async function bookReadOnlyNotice(ctx: WorkspaceRequestContext, bookId: string): Promise<{ plan: Plan; allows: number; current: number; unlockedBy: Plan } | null> {
    return runInWorkspaceContext(ctx, async (db) => {
        const w = await bookWritability(db, ctx.workspaceId);
        if (w.withinPlan || w.writable.has(bookId)) return null;
        return { plan: w.plan, allows: w.allows, current: w.current, unlockedBy: planAllowing('BOOKS', w.current) };
    });
}
