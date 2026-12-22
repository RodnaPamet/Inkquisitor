/**
 * COMMENT THREADS (Phase 7.3, decision D46): ONE generic thread model on four subjects of a book — an element, a
 * relation, a manuscript scene and an enrichment proposal (`COMMENT_SUBJECT_TYPES`). A thread belongs to its subject
 * by a same-book composite key that cascades, so it goes with its subject, its book and its workspace; a deleted
 * scene's threads are hidden with it and come back with its restore.
 *
 *   comments.view     read threads (the OWNER, EDITORs, READERs, co-authors, editors and beta readers)
 *   comments.write    start a thread, reply, and edit or delete one's OWN comment (a beta reader too:
 *                     `BETA_READER_MAY_COMMENT`, the owner's answer 1 of 2026-12-10)
 *   comments.resolve  resolve and reopen a thread (soft: `resolvedAt`; a reply reopens it) — never a beta reader
 *   comments.moderate delete ANYONE's comment: the workspace OWNER alone, never a collaborator or an EDITOR (owner
 *                     decision 2026-12-22, round 2). Audited COMMENT_DELETED with `deletedAs: 'OWNER'` and the
 *                     comment's author by id, never its words. EDITS stay the writer's alone.
 *
 * What a viewer may do to each comment is the server's answer on the comment (`canDelete`), never a role the client
 * reads; the page's `canWrite` (the book writable on the plan) stands beside it.
 *
 * A comment's body is author text: plain paragraphs (`sanitiseCommentBody`), at most `COMMENT_BODY_MAX` characters,
 * encrypted at rest, in the full export, never logged, never audited, NEVER SENT TO A MODEL (no model module reaches
 * this file, and nothing a model module reaches reads a comment: `tests/guards/comments-stay-off-the-model-path.test.ts`).
 * Notifications and @-mentions are not built (the owner's answer 8: none now).
 *
 * WRITABILITY (the 7.1 review, #97): every comment write runs through the book's writability seam, so a book
 * read-only on the plan and the read-only sample book take no comment (conservative; an owner question). Reads stay.
 *
 * Every list is bounded and says when it was cut (`truncated`): a thread shows its NEWEST comments, read per thread
 * (`CommentRepository.listComments`), so no thread's length takes another's comments away and a reply just posted is
 * always shown. A LISTING HAS ONE BUDGET (the audit's A-7): its threads share `COMMENTS_PER_LISTING_MAX` comments
 * (`commentShares`), so a page of long threads reads and decrypts no more than a page of short ones, each thread cut to
 * its newest saying so. A THREAD HOLDS AT MOST `COMMENTS_PER_THREAD_MAX`: a reply past it is refused (409 `THREAD_FULL`,
 * counted under the thread's row lock), so a new thread is shown whole on its own. A BOOK HOLDS AT MOST
 * `COMMENT_THREADS_PER_BOOK_MAX` THREADS (owner decision 2026-12-22): a new thread past it is refused (409
 * `BOOK_THREADS_FULL`), counted under the book's thread lock (`lockBookThreads`), taken right after the writability seam
 * and before any other lock. Audit rows carry ids and codes only.
 *
 * A REPLY AND A DELETION ARE SERIALISED ON THE THREAD'S ROW (the audit's A-8): `addComment` locks it before it writes
 * the reply and `deleteComment` before it deletes the comment, so the last comment's deletion never takes a reply
 * committed at the same moment with the thread, and a reply to a thread just deleted is a 404, never a 500.
 *
 * A DENIAL IS RECORDED AFTER THE TRANSACTION (A-120): the AUTHZ_DENIED row is written in a transaction of its own,
 * which would wait for a second pooled connection while the usecase's held the first. So a refusal found inside the
 * transaction is thrown out of it (`NotOwnComment`) and recorded once it has rolled back, as `members.ts` does.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission, denyPermission } from '@/app-layer/policies/permission.policy';
import { CommentRepository, type CommentSubjectColumn } from '@/app-layer/repositories/collaboration.repository';
import { commentBodyTooLong, sanitiseCommentBody } from '@/lib/collaboration/storage';
import { commentShares } from '@/lib/collaboration/comment-shares';
import {
    COMMENT_BODY_MAX,
    COMMENT_THREADS_PER_BOOK_MAX,
    COMMENTS_PER_LISTING_MAX,
    COMMENTS_PER_THREAD_MAX,
    THREADS_PER_BOOK_LIST_MAX,
    THREADS_PER_SUBJECT_MAX,
    type CommentDeletedAs,
    type CommentSubjectType,
} from '@/lib/collaboration/vocabulary';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { requireBook } from './bible-common';
import { requireWritableBook } from './book-writability';
import { notifyCommentInTx } from './notification-comments';
import { readBookReach } from './notifications';

const COLUMN: Readonly<Record<CommentSubjectType, CommentSubjectColumn>> = {
    ELEMENT: 'elementId',
    RELATION: 'relationId',
    SCENE: 'sceneId',
    PROPOSAL: 'proposalId',
};

export interface CommentSubject {
    type: CommentSubjectType;
    id: string;
}

export interface CommentView {
    id: string;
    body: string;
    authorName: string | null;
    mine: boolean;
    /**
     * The viewer may delete this comment (the server's answer, never a role the client reads): its writer holding
     * `comments.write`, or the workspace OWNER (`comments.moderate`). Whether the book takes writes now is the page's
     * `canWrite`, beside it.
     */
    canDelete: boolean;
    edited: boolean;
    createdAt: string;
}

export interface ThreadView {
    id: string;
    subject: CommentSubject;
    resolved: boolean;
    createdAt: string;
    lastActivityAt: string;
    commentCount: number;
    comments: CommentView[];
    /** The thread holds more comments than are shown; its oldest are left out. */
    truncated: boolean;
}

type ThreadRow = Awaited<ReturnType<typeof CommentRepository.listForBook>>[number];
type CommentRow = Awaited<ReturnType<typeof CommentRepository.listComments>>[number];

function subjectOf(t: ThreadRow): CommentSubject {
    if (t.elementId) return { type: 'ELEMENT', id: t.elementId };
    if (t.relationId) return { type: 'RELATION', id: t.relationId };
    if (t.sceneId) return { type: 'SCENE', id: t.sceneId };
    return { type: 'PROPOSAL', id: t.proposalId ?? '' };
}

/** Whether the viewer may delete a comment written by `authorId`: as its writer, or as the workspace OWNER. */
function deletionRightOf(ctx: WorkspaceRequestContext, authorId: string | null): CommentDeletedAs | null {
    if (authorId === ctx.userId && ctx.permissions.comments.write) return 'WRITER';
    if (ctx.permissions.comments.moderate) return 'OWNER';
    return null;
}

function commentView(ctx: WorkspaceRequestContext, c: CommentRow): CommentView {
    return {
        id: c.id,
        body: c.body,
        authorName: c.author?.name ?? null,
        mine: c.authorId === ctx.userId,
        canDelete: deletionRightOf(ctx, c.authorId) !== null,
        edited: c.editedAt !== null,
        createdAt: c.createdAt.toISOString(),
    };
}

async function threadViews(db: PrismaTx, ctx: WorkspaceRequestContext, threads: readonly ThreadRow[]): Promise<ThreadView[]> {
    // The listing's ONE budget shared over its threads by what each holds (A-7), then each thread's newest share + 1,
    // read per thread, oldest first: one more than is shown says the thread was cut, and those left out are its oldest
    // ("Only the newest are shown"). The counts only divide the budget; whether a thread was cut is what was read.
    const shares = commentShares(
        threads.map((t) => t._count.comments),
        COMMENTS_PER_THREAD_MAX,
        COMMENTS_PER_LISTING_MAX,
    );
    const comments = await CommentRepository.listComments(
        db,
        ctx.workspaceId,
        threads.map((t, i) => ({ threadId: t.id, take: shares[i] + 1 })),
    );
    const byThread = new Map<string, CommentRow[]>();
    for (const c of comments) {
        const list = byThread.get(c.threadId);
        if (list) list.push(c);
        else byThread.set(c.threadId, [c]);
    }
    return threads.map((t, i) => {
        const read = byThread.get(t.id) ?? [];
        const share = shares[i];
        const cut = read.length > share;
        return {
            id: t.id,
            subject: subjectOf(t),
            resolved: t.resolvedAt !== null,
            createdAt: t.createdAt.toISOString(),
            lastActivityAt: t.lastActivityAt.toISOString(),
            commentCount: t._count.comments,
            comments: (cut ? read.slice(read.length - share) : read).map((c) => commentView(ctx, c)),
            truncated: cut,
        };
    });
}

function storedBody(raw: string): string {
    const body = sanitiseCommentBody(typeof raw === 'string' ? raw : '');
    if (body === '') throw new ValidationError('Write a comment.', { reason: 'COMMENT_EMPTY' });
    if (commentBodyTooLong(body)) throw new ValidationError('That comment is too long.', { reason: 'COMMENT_TOO_LONG', max: COMMENT_BODY_MAX });
    return body;
}

async function requireSubject(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, subject: CommentSubject): Promise<CommentSubjectColumn> {
    const column = COLUMN[subject.type];
    if (!column) throw new ValidationError('Unknown subject.', { reason: 'SUBJECT_UNKNOWN' });
    if (!(await CommentRepository.subjectInBook(db, ctx.workspaceId, bookId, column, subject.id))) throw new NotFoundError('Not found.');
    return column;
}

/** A subject's threads (its panel), or the book's when no subject is named (the book's comments page). */
export async function listThreads(ctx: WorkspaceRequestContext, bookId: string, subject: CommentSubject | null): Promise<{ threads: ThreadView[]; truncated: boolean }> {
    await assertPermission(ctx, 'comments.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        const max = subject ? THREADS_PER_SUBJECT_MAX : THREADS_PER_BOOK_LIST_MAX;
        const rows = subject
            ? await CommentRepository.listForSubject(db, ctx.workspaceId, bookId, await requireSubject(db, ctx, bookId, subject), subject.id, max + 1)
            : await CommentRepository.listForBook(db, ctx.workspaceId, bookId, max + 1);
        return { threads: await threadViews(db, ctx, rows.slice(0, max)), truncated: rows.length > max };
    });
}

export async function createThread(ctx: WorkspaceRequestContext, bookId: string, input: { subject: CommentSubject; body: string }): Promise<ThreadView> {
    await assertPermission(ctx, 'comments.write');
    const body = storedBody(input.body);
    // Who reaches the book is read before the transaction opens: never a second connection while it holds one.
    const reach = await readBookReach(ctx.workspaceId, bookId);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        // The book's thread lock, right after the seam and before any other lock (a thread's insert takes its subject's
        // and the book's rows KEY SHARE): the count runs after every thread being started on the book has committed.
        await CommentRepository.lockBookThreads(db, bookId);
        if ((await CommentRepository.countBookThreads(db, ctx.workspaceId, bookId)) >= COMMENT_THREADS_PER_BOOK_MAX) {
            throw new ConflictError('This book holds as many comment threads as it can.', { reason: 'BOOK_THREADS_FULL', max: COMMENT_THREADS_PER_BOOK_MAX });
        }
        const column = await requireSubject(db, ctx, bookId, input.subject);
        const thread = await CommentRepository.createThread(db, { workspaceId: ctx.workspaceId, bookId, subjectType: input.subject.type, column, subjectId: input.subject.id, createdById: ctx.userId });
        const comment = await CommentRepository.createComment(db, { workspaceId: ctx.workspaceId, bookId, threadId: thread.id, authorId: ctx.userId, body });
        await notifyCommentInTx(db, ctx, reach, { threadId: thread.id, commentId: comment.id });
        await logEvent(ctx, { action: 'COMMENT_THREAD_CREATED', entityType: 'CommentThread', entityId: thread.id, details: { bookId, subjectType: input.subject.type, subjectId: input.subject.id, commentId: comment.id } }, { db });
        const row = await CommentRepository.findThread(db, ctx.workspaceId, bookId, thread.id);
        return (await threadViews(db, ctx, row ? [row] : []))[0];
    });
}

async function requireThread(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, threadId: string): Promise<ThreadRow> {
    const thread = await CommentRepository.findThread(db, ctx.workspaceId, bookId, threadId);
    if (!thread) throw new NotFoundError('Thread not found.');
    return thread;
}

/** Reply to a thread; a reply to a resolved thread reopens it, and a thread that is full refuses one (409 `THREAD_FULL`). */
export async function addComment(ctx: WorkspaceRequestContext, bookId: string, threadId: string, rawBody: string): Promise<ThreadView> {
    await assertPermission(ctx, 'comments.write');
    const body = storedBody(rawBody);
    const reach = await readBookReach(ctx.workspaceId, bookId);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        // A-8: the thread's row first, so a concurrent deletion of its last comment either sees this reply or has already
        // taken the thread (then this is the 404 below, never a foreign-key failure).
        if (!(await CommentRepository.lockThreadForReply(db, ctx.workspaceId, bookId, threadId))) throw new NotFoundError('Thread not found.');
        const thread = await requireThread(db, ctx, bookId, threadId);
        // Counted after the lock, so every reply that held it before is in the count (A-7): a thread never passes its cap.
        if (thread._count.comments >= COMMENTS_PER_THREAD_MAX) {
            throw new ConflictError('This thread is full. Start a new thread to go on.', { reason: 'THREAD_FULL', max: COMMENTS_PER_THREAD_MAX });
        }
        const comment = await CommentRepository.createComment(db, { workspaceId: ctx.workspaceId, bookId, threadId, authorId: ctx.userId, body });
        await CommentRepository.touchThread(db, ctx.workspaceId, threadId, new Date(), thread.resolvedAt !== null);
        await notifyCommentInTx(db, ctx, reach, { threadId, commentId: comment.id });
        await logEvent(ctx, { action: 'COMMENT_ADDED', entityType: 'Comment', entityId: comment.id, details: { bookId, threadId, reopened: thread.resolvedAt !== null } }, { db });
        return (await threadViews(db, ctx, [await requireThread(db, ctx, bookId, threadId)]))[0];
    });
}

/**
 * Someone else's comment, found inside the transaction: thrown out of it, and recorded and refused after it (A-120).
 * `key` is what the viewer lacked: an edit of another's comment is never anyone's (`comments.write` on one's own), a
 * deletion of another's is the OWNER's (`comments.moderate`).
 */
class NotOwnComment extends Error {
    constructor(readonly key: 'comments.write' | 'comments.moderate') {
        super('not own comment');
        this.name = 'NotOwnComment';
    }
}

async function requireComment(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, commentId: string) {
    const comment = await CommentRepository.findComment(db, ctx.workspaceId, bookId, commentId);
    if (!comment) throw new NotFoundError('Comment not found.');
    await requireThread(db, ctx, bookId, comment.threadId);
    return comment;
}

async function requireOwnComment(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, commentId: string) {
    const comment = await requireComment(db, ctx, bookId, commentId);
    // Only its writer edits a comment, the OWNER included (owner decision 2026-12-22): its words stay its writer's.
    if (comment.authorId !== ctx.userId) throw new NotOwnComment('comments.write');
    return comment;
}

/** A comment the viewer may delete, and as whom: its writer, or the workspace OWNER (`comments.moderate`). */
async function requireDeletableComment(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, commentId: string) {
    const comment = await requireComment(db, ctx, bookId, commentId);
    const deletedAs = deletionRightOf(ctx, comment.authorId);
    if (!deletedAs) throw new NotOwnComment('comments.moderate');
    return { ...comment, deletedAs };
}

/**
 * A write to a comment, in a workspace transaction. A comment the viewer may not touch rolls the transaction back and is
 * THEN recorded and refused (the audited 403): the AUTHZ_DENIED row's own transaction must never wait for a second
 * connection while this one holds the first (A-120).
 */
async function asCommentWriter<T>(ctx: WorkspaceRequestContext, fn: (db: PrismaTx) => Promise<T>): Promise<T> {
    try {
        return await runInWorkspaceContext(ctx, fn);
    } catch (err) {
        if (err instanceof NotOwnComment) return denyPermission(ctx, err.key, {}, { site: 'own-comment' });
        throw err;
    }
}

export async function editComment(ctx: WorkspaceRequestContext, bookId: string, commentId: string, rawBody: string): Promise<{ id: string }> {
    await assertPermission(ctx, 'comments.write');
    const body = storedBody(rawBody);
    return asCommentWriter(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        const comment = await requireOwnComment(db, ctx, bookId, commentId);
        // The comment was read before its row was locked: the OWNER's deletion committing while this update waited for
        // that lock leaves nothing to change, and the edit is the 404 of a missing comment, rolled back before any audit
        // row (an edit never records itself on a comment that is gone).
        if ((await CommentRepository.updateComment(db, ctx.workspaceId, commentId, body, new Date())) === 0) throw new NotFoundError('Comment not found.');
        await logEvent(ctx, { action: 'COMMENT_EDITED', entityType: 'Comment', entityId: commentId, details: { bookId, threadId: comment.threadId } }, { db });
        return { id: commentId };
    });
}

/**
 * Delete one's own comment, or — the workspace OWNER — anyone's (owner decision 2026-12-22, round 2); a thread left with
 * none goes with it. The audit row says which (`deletedAs`), and names the comment's author by id when it was not the
 * actor; never its words.
 */
export async function deleteComment(ctx: WorkspaceRequestContext, bookId: string, commentId: string): Promise<{ id: string; threadDeleted: boolean }> {
    await assertPermission(ctx, 'comments.write');
    return asCommentWriter(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        const comment = await requireDeletableComment(db, ctx, bookId, commentId);
        // A-8: the thread's row before the comment's (a reply locks it first too, and a subject's cascade takes the
        // thread before its comments), so a reply being written commits before the emptiness count below, which sees it.
        if (!(await CommentRepository.lockThreadForDelete(db, ctx.workspaceId, comment.threadId))) throw new NotFoundError('Comment not found.');
        // The comment was read before the thread's row was locked: two deletions of one comment (its writer's and the
        // OWNER's) can both pass that read, and the one that waited for the lock finds the comment already gone in a
        // thread that keeps others. That deletion is the 404 of a missing comment, rolled back before any audit row, so
        // the hash-chained trail never records a deletion nobody made.
        if ((await CommentRepository.deleteComment(db, ctx.workspaceId, commentId)) === 0) throw new NotFoundError('Comment not found.');
        const threadDeleted = await CommentRepository.deleteThreadIfEmpty(db, ctx.workspaceId, comment.threadId);
        await logEvent(
            ctx,
            {
                action: 'COMMENT_DELETED',
                entityType: 'Comment',
                entityId: commentId,
                details: { bookId, threadId: comment.threadId, threadDeleted, deletedAs: comment.deletedAs, ...(comment.deletedAs === 'OWNER' ? { authorId: comment.authorId } : {}) },
            },
            { db },
        );
        return { id: commentId, threadDeleted };
    });
}

export async function setThreadResolved(ctx: WorkspaceRequestContext, bookId: string, threadId: string, resolved: boolean): Promise<{ id: string; resolved: boolean }> {
    await assertPermission(ctx, 'comments.resolve');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        const thread = await requireThread(db, ctx, bookId, threadId);
        if ((thread.resolvedAt !== null) === resolved) return { id: threadId, resolved };
        await CommentRepository.setResolved(db, ctx.workspaceId, threadId, resolved ? ctx.userId : null, resolved ? new Date() : null);
        await logEvent(ctx, { action: resolved ? 'COMMENT_THREAD_RESOLVED' : 'COMMENT_THREAD_REOPENED', entityType: 'CommentThread', entityId: threadId, details: { bookId } }, { db });
        return { id: threadId, resolved };
    });
}
