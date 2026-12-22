/**
 * The COMMENT notification (issue #110): a new thread's first comment, or a reply, tells the thread's earlier writers
 * and the workspace's full OWNERs. A module of its own, imported by the comments usecase alone: it reads a thread's
 * writers, and no module a model call reaches may read a comment (`tests/guards/comments-stay-off-the-model-path.test.ts`).
 */
import type { WorkspaceRequestContext, WorkspaceRole } from '@/app-layer/types';
import { CommentRepository } from '@/app-layer/repositories/collaboration.repository';
import { NotificationRepository, type NotificationWrite } from '@/app-layer/repositories/notification.repository';
import type { CollaboratorKind } from '@/lib/collaboration/vocabulary';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { NOTIFICATION_RECIPIENTS_MAX } from '@/lib/notifications/vocabulary';
import { permissionsFor } from '@/lib/permissions';
import { membersReachingBook, unique, wanting, type BookReach } from './notifications';

/**
 * A new comment (a new thread's first, or a reply) in `threadId` of `reach.bookId`, written by `ctx.userId`. `reach` is
 * the book's, read before the act's transaction opened (`readBookReach`).
 */
export async function notifyCommentInTx(db: PrismaTx, ctx: WorkspaceRequestContext, reach: BookReach, input: { threadId: string; commentId: string }): Promise<number> {
    const writers = (await CommentRepository.threadWriters(db, ctx.workspaceId, input.threadId, NOTIFICATION_RECIPIENTS_MAX + 1)).map((r) => r.authorId);
    const owners = (await NotificationRepository.ownerUserIds(db, ctx.workspaceId, NOTIFICATION_RECIPIENTS_MAX)).map((r) => r.userId);
    const candidates = unique([...owners, ...writers], ctx.userId);
    if (candidates.length === 0) return 0;
    const reaching = await membersReachingBook(db, ctx, reach, candidates);
    // Only a person who may read the comment is told of it (a beta reader may, BETA_READER_MAY_COMMENT).
    const readers = reaching.filter((m) => permissionsFor(m.role as WorkspaceRole, m.collaboratorKind as CollaboratorKind | null).comments.view).map((m) => m.userId);
    const to = await wanting(db, ctx.workspaceId, 'COMMENT', readers);
    return NotificationRepository.createMany(
        db,
        to.map((userId): NotificationWrite => ({ workspaceId: ctx.workspaceId, userId, kind: 'COMMENT', actorId: ctx.userId, bookId: reach.bookId, threadId: input.threadId, commentId: input.commentId })),
    );
}
