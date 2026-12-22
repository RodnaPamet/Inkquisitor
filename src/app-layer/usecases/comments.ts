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
 *
 * A comment's body is author text: plain paragraphs (`sanitiseCommentBody`), at most `COMMENT_BODY_MAX` characters,
 * encrypted at rest, in the full export, never logged, never audited, NEVER SENT TO A MODEL (no model module reaches
 * this file, and nothing a model module reaches reads a comment: `tests/guards/comments-stay-off-the-model-path.test.ts`).
 * Notifications and @-mentions are not built (the owner's answer 8: none now).
 *
 * WRITABILITY (the 7.1 review, #97): every comment write runs through the book's writability seam, so a book
 * read-only on the plan and the read-only sample book take no comment (conservative; an owner question). Reads stay.
 *
 * Every list is bounded and says when it was cut (`truncated`). Audit rows carry ids and codes only.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission, denyPermission } from '@/app-layer/policies/permission.policy';
import { CommentRepository, type CommentSubjectColumn } from '@/app-layer/repositories/collaboration.repository';
import { commentBodyTooLong, sanitiseCommentBody } from '@/lib/collaboration/storage';
import { COMMENT_BODY_MAX, COMMENTS_PER_THREAD_MAX, THREADS_PER_BOOK_LIST_MAX, THREADS_PER_SUBJECT_MAX, type CommentSubjectType } from '@/lib/collaboration/vocabulary';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { NotFoundError, ValidationError } from '@/lib/errors/types';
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
    /** The thread holds more comments than were read. */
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

function commentView(ctx: WorkspaceRequestContext, c: CommentRow): CommentView {
    return { id: c.id, body: c.body, authorName: c.author?.name ?? null, mine: c.authorId === ctx.userId, edited: c.editedAt !== null, createdAt: c.createdAt.toISOString() };
}

async function threadViews(db: PrismaTx, ctx: WorkspaceRequestContext, threads: readonly ThreadRow[]): Promise<ThreadView[]> {
    const comments = await CommentRepository.listComments(
        db,
        ctx.workspaceId,
        threads.map((t) => t.id),
        threads.length * (COMMENTS_PER_THREAD_MAX + 1),
    );
    const byThread = new Map<string, CommentRow[]>();
    for (const c of comments) byThread.set(c.threadId, [...(byThread.get(c.threadId) ?? []), c]);
    return threads.map((t) => {
        const all = byThread.get(t.id) ?? [];
        return {
            id: t.id,
            subject: subjectOf(t),
            resolved: t.resolvedAt !== null,
            createdAt: t.createdAt.toISOString(),
            lastActivityAt: t.lastActivityAt.toISOString(),
            commentCount: t._count.comments,
            comments: all.slice(0, COMMENTS_PER_THREAD_MAX).map((c) => commentView(ctx, c)),
            truncated: t._count.comments > COMMENTS_PER_THREAD_MAX,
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

/** Reply to a thread; a reply to a resolved thread reopens it. */
export async function addComment(ctx: WorkspaceRequestContext, bookId: string, threadId: string, rawBody: string): Promise<ThreadView> {
    await assertPermission(ctx, 'comments.write');
    const body = storedBody(rawBody);
    const reach = await readBookReach(ctx.workspaceId, bookId);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        const thread = await requireThread(db, ctx, bookId, threadId);
        const comment = await CommentRepository.createComment(db, { workspaceId: ctx.workspaceId, bookId, threadId, authorId: ctx.userId, body });
        await CommentRepository.touchThread(db, ctx.workspaceId, threadId, new Date(), thread.resolvedAt !== null);
        await notifyCommentInTx(db, ctx, reach, { threadId, commentId: comment.id });
        await logEvent(ctx, { action: 'COMMENT_ADDED', entityType: 'Comment', entityId: comment.id, details: { bookId, threadId, reopened: thread.resolvedAt !== null } }, { db });
        return (await threadViews(db, ctx, [await requireThread(db, ctx, bookId, threadId)]))[0];
    });
}

async function requireOwnComment(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, commentId: string) {
    const comment = await CommentRepository.findComment(db, ctx.workspaceId, bookId, commentId);
    if (!comment) throw new NotFoundError('Comment not found.');
    await requireThread(db, ctx, bookId, comment.threadId);
    // Only its writer edits or deletes a comment; a resolve is how anyone else closes a thread.
    if (comment.authorId !== ctx.userId) return denyPermission(ctx, 'comments.write', {}, { site: 'own-comment' });
    return comment;
}

export async function editComment(ctx: WorkspaceRequestContext, bookId: string, commentId: string, rawBody: string): Promise<{ id: string }> {
    await assertPermission(ctx, 'comments.write');
    const body = storedBody(rawBody);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        const comment = await requireOwnComment(db, ctx, bookId, commentId);
        await CommentRepository.updateComment(db, ctx.workspaceId, commentId, body, new Date());
        await logEvent(ctx, { action: 'COMMENT_EDITED', entityType: 'Comment', entityId: commentId, details: { bookId, threadId: comment.threadId } }, { db });
        return { id: commentId };
    });
}

/** Delete one's own comment; a thread left with none goes with it. */
export async function deleteComment(ctx: WorkspaceRequestContext, bookId: string, commentId: string): Promise<{ id: string; threadDeleted: boolean }> {
    await assertPermission(ctx, 'comments.write');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        const comment = await requireOwnComment(db, ctx, bookId, commentId);
        await CommentRepository.deleteComment(db, ctx.workspaceId, commentId);
        const threadDeleted = await CommentRepository.deleteThreadIfEmpty(db, ctx.workspaceId, comment.threadId);
        await logEvent(ctx, { action: 'COMMENT_DELETED', entityType: 'Comment', entityId: commentId, details: { bookId, threadId: comment.threadId, threadDeleted } }, { db });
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
