/**
 * IN-APP NOTIFICATIONS (issue #110; owner decisions 2026-12-18).
 *
 * WRITTEN in the transaction of the act that causes them, under that act's own context, never by a job:
 *   notifyCommentInTx                  (`notification-comments.ts`, imported by the comments usecase alone, so no
 *                                      module a model call reaches reads a comment) a new thread or a reply: the thread's earlier writers and the workspace's full
 *                                      OWNERs, each only if they still reach the book and may read comments there.
 *   notifyEditorQuestionAnsweredInTx   an ANSWERED answer to a question asked from an editor question: its asker, if
 *                                      they still reach the book. One a question (an answer's revisions add nothing).
 *   notifyInviteAcceptedInTx           a redeemed invitation: the workspace's full OWNERs.
 *   notifyBackgroundRefused            (#122) a background pass on a book (bible fact extraction, the nightly
 *                                      continuity check, the nightly draft reading) skipped entries the model declined:
 *                                      the workspace's full OWNERs, one notice a book and UTC day, its count summed. A
 *                                      pass is no person's act, so this writes after the pass settles, in a transaction
 *                                      of its own, and never fails the pass.
 * The first two take the book's `BookReach`, which the act reads BEFORE its transaction opens (`readBookReach`): the one
 * fact the act's own transaction cannot see, read on a connection given back before the act takes its own, so an act
 * never needs two pooled connections at once (the review's notifications/U-1).
 * Never the actor (and a CHECK refuses it), never a person who turned the kind off here (`NotificationPreference`;
 * every kind is on until they do), at most `NOTIFICATION_RECIPIENTS_MAX` people an act. A row is IDS AND CODES ONLY.
 *
 * READ by the person it is for, and nobody else (`workspace.view`, every member and collaborator): the list, the
 * unread count, marking read, and their preferences. What a notification SHOWS — the actor's name, the book's title,
 * where it opens — is read live through the reader's own context, so a collaborator never sees a book outside its
 * grants (the book scope hides the row) and a deleted book opens nothing.
 *
 * Deleted 90 days after it was made by the daily `data-retention` job (`NOTIFICATION_RETENTION_DAYS`); a background
 * notice raised again the same day is dated, listed and kept from that raise.
 */
import { z } from 'zod';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { NotificationRepository, type NotificationWrite } from '@/app-layer/repositories/notification.repository';
import { APP_ROUTES } from '@/lib/app-routes';
import { logger } from '@/lib/observability/logger';
import { runInWorkspaceContext, runWithoutRls, type PrismaTx } from '@/lib/db/rls-middleware';
import { COLLABORATORS_MAX } from '@/lib/collaboration/vocabulary';
import {
    backgroundNoticePeriod,
    MARK_READ_IDS_MAX,
    NOTIFICATION_KINDS,
    NOTIFICATION_RECIPIENTS_MAX,
    NOTIFICATIONS_LIST_MAX,
    UNREAD_COUNT_CAP,
    type NotificationKind,
    type NotificationPreferenceView,
    type NotificationView,
} from '@/lib/notifications/vocabulary';

export type { NotificationPreferenceView, NotificationView };

export const unique = (ids: readonly (string | null | undefined)[], except: string | null | undefined): string[] =>
    [...new Set(ids.filter((id): id is string => typeof id === 'string' && id !== except))].slice(0, NOTIFICATION_RECIPIENTS_MAX);

/**
 * Who reaches one book, as far as an act's notification needs to know it: the COLLABORATORS granted the book. A full
 * member reaches every book, and every member's row is visible to the act's own transaction; a collaborator's grants
 * are not (a collaborator's own transaction sees only its own: the book scope's policy on `MembershipBookGrant`), so a
 * comment one collaborator writes could not otherwise tell that another on the thread was granted the book.
 */
export interface BookReach {
    readonly workspaceId: string;
    readonly bookId: string;
    readonly grantedCollaborators: ReadonlySet<string>;
}

/**
 * Read OUTSIDE row-level security under the closed reason `notification-recipients`, and BEFORE the act's transaction
 * opens. From inside it, this bypass waited for a second pooled connection while the transaction held the first, so a
 * pool that many acts had filled at once waited until every one of them timed out (`src/lib/db.ts`). One book's
 * grants, user ids only. A workspace holds at most `COLLABORATORS_MAX` collaborators (`invites.ts`), so this reads them
 * all; a grant past the bound would only leave its holder untold, never tell anybody wrongly.
 */
export async function readBookReach(workspaceId: string, bookId: string): Promise<BookReach> {
    const rows = await runWithoutRls({ reason: 'notification-recipients' }, (db) => NotificationRepository.collaboratorsGrantedBook(db, workspaceId, bookId, COLLABORATORS_MAX));
    return { workspaceId, bookId, grantedCollaborators: new Set(rows.map((r) => r.userId)) };
}

/**
 * The members, among `userIds`, who reach `reach.bookId`: a full member, or a collaborator `reach` found granted the
 * book. Their memberships are read in the act's own transaction, on its own connection (so a person no longer a member
 * is never told, and their role and kind are the ones the act sees); only the grants come from `reach`.
 */
export async function membersReachingBook(db: PrismaTx, ctx: WorkspaceRequestContext, reach: BookReach, userIds: readonly string[]) {
    if (reach.workspaceId !== ctx.workspaceId) throw new Error('A book reach read for another workspace.');
    if (userIds.length === 0) return [];
    const members = await NotificationRepository.memberships(db, ctx.workspaceId, userIds);
    return members.filter((m) => m.collaboratorKind === null || reach.grantedCollaborators.has(m.userId));
}

/** Drop the people who turned `kind` off here. */
export async function wanting(db: PrismaTx, workspaceId: string, kind: NotificationKind, userIds: readonly string[]): Promise<string[]> {
    const off = await NotificationRepository.turnedOff(db, workspaceId, kind, userIds);
    return userIds.filter((id) => !off.has(id));
}

/** An ANSWERED answer to `questionId` in a session of `reach.bookId`: its editor question's asker is told, once. */
export async function notifyEditorQuestionAnsweredInTx(db: PrismaTx, ctx: WorkspaceRequestContext, reach: BookReach, input: { sessionId: string; questionId: string }): Promise<number> {
    const asked = await NotificationRepository.editorQuestionFor(db, ctx.workspaceId, input.sessionId, input.questionId);
    if (!asked?.askedById || asked.askedById === ctx.userId) return 0;
    const reaching = await membersReachingBook(db, ctx, reach, [asked.askedById]);
    const to = await wanting(db, ctx.workspaceId, 'EDITOR_QUESTION_ANSWERED', reaching.map((m) => m.userId));
    return NotificationRepository.createMany(
        db,
        to.map((userId): NotificationWrite => ({ workspaceId: ctx.workspaceId, userId, kind: 'EDITOR_QUESTION_ANSWERED', actorId: ctx.userId, bookId: reach.bookId, editorQuestionId: asked.id })),
    );
}

/** A redeemed invitation: the workspace's full OWNERs are told who joined (by membership id). */
export async function notifyInviteAcceptedInTx(db: PrismaTx, input: { workspaceId: string; membershipId: string; actorId: string }): Promise<number> {
    const owners = unique((await NotificationRepository.ownerUserIds(db, input.workspaceId, NOTIFICATION_RECIPIENTS_MAX)).map((r) => r.userId), input.actorId);
    const to = await wanting(db, input.workspaceId, 'INVITE_ACCEPTED', owners);
    return NotificationRepository.createMany(
        db,
        to.map((userId): NotificationWrite => ({ workspaceId: input.workspaceId, userId, kind: 'INVITE_ACCEPTED', actorId: input.actorId, membershipId: input.membershipId })),
    );
}

/**
 * A background pass skipped `count` entries of `bookId` because the model declined them (#122): the workspace's full
 * OWNERs who still want the kind are told, one notice a book and UTC day (`backgroundNoticePeriod(at)`). The OWNERs
 * are read outside row-level security under `notification-recipients` (the pass may run as a collaborator, whose own
 * transaction reads its own standing only); the notice is written in the pass's own workspace context. Best effort:
 * a failure is logged as a code and the pass is unaffected. Returns the notices written or added to.
 */
export async function notifyBackgroundRefused(ctx: WorkspaceRequestContext, input: { bookId: string; count: number; at: Date }): Promise<number> {
    if (!(input.count >= 1)) return 0;
    try {
        const owners = await runWithoutRls({ reason: 'notification-recipients' }, (db) => NotificationRepository.ownerUserIds(db, ctx.workspaceId, NOTIFICATION_RECIPIENTS_MAX));
        const ownerIds = unique(owners.map((r) => r.userId), null);
        if (ownerIds.length === 0) return 0;
        return await runInWorkspaceContext(ctx, async (db) => {
            const to = await wanting(db, ctx.workspaceId, 'BACKGROUND_REFUSED', ownerIds);
            return NotificationRepository.addBackgroundRefusals(db, { workspaceId: ctx.workspaceId, bookId: input.bookId, period: backgroundNoticePeriod(input.at), count: input.count, userIds: to });
        });
    } catch (err) {
        logger.warn('notifications.background_refused_not_written', { component: 'notifications', workspaceId: ctx.workspaceId, bookId: input.bookId, error: err instanceof Error ? err.name : 'unknown' });
        return 0;
    }
}

type Row = Awaited<ReturnType<typeof NotificationRepository.listForUser>>[number];

function hrefOf(ctx: WorkspaceRequestContext, row: Row, bookLive: boolean): string | null {
    switch (row.kind as NotificationKind) {
        case 'COMMENT':
            return bookLive && row.bookId ? APP_ROUTES.bookComments(ctx.workspaceSlug, row.bookId) : null;
        case 'EDITOR_QUESTION_ANSWERED':
            return bookLive && row.bookId && row.editorQuestion ? APP_ROUTES.interview(ctx.workspaceSlug, row.bookId, row.editorQuestion.sessionId) : null;
        case 'INVITE_ACCEPTED':
            return ctx.permissions.members.manage ? APP_ROUTES.collaborators(ctx.workspaceSlug) : null;
        case 'BACKGROUND_REFUSED':
            return bookLive && row.bookId ? APP_ROUTES.continuity(ctx.workspaceSlug, row.bookId) : null;
        default:
            return null;
    }
}

function toView(ctx: WorkspaceRequestContext, row: Row): NotificationView {
    const bookLive = row.book !== null && row.book.deletedAt === null;
    return {
        id: row.id,
        kind: row.kind as NotificationKind,
        createdAt: row.createdAt.toISOString(),
        read: row.readAt !== null,
        actorName: row.actor?.name ?? null,
        bookTitle: bookLive ? row.book!.title : null,
        href: hrefOf(ctx, row, bookLive),
        count: row.kind === 'BACKGROUND_REFUSED' ? row.refusedCount : null,
    };
}

/** The caller's notifications here, newest first. */
export async function listNotifications(ctx: WorkspaceRequestContext): Promise<{ notifications: NotificationView[]; truncated: boolean }> {
    await assertPermission(ctx, 'workspace.view');
    const rows = await runInWorkspaceContext(ctx, (db) => NotificationRepository.listForUser(db, ctx.workspaceId, ctx.userId, NOTIFICATIONS_LIST_MAX + 1));
    return { notifications: rows.slice(0, NOTIFICATIONS_LIST_MAX).map((r) => toView(ctx, r)), truncated: rows.length > NOTIFICATIONS_LIST_MAX };
}

/** The caller's unread notifications here, counted up to `UNREAD_COUNT_CAP` ("99+" past it). */
export async function unreadNotificationCount(ctx: WorkspaceRequestContext): Promise<{ unread: number; capped: boolean }> {
    await assertPermission(ctx, 'workspace.view');
    const n = await runInWorkspaceContext(ctx, (db) => NotificationRepository.countUnread(db, ctx.workspaceId, ctx.userId, UNREAD_COUNT_CAP + 1));
    return { unread: Math.min(n, UNREAD_COUNT_CAP), capped: n > UNREAD_COUNT_CAP };
}

export const MarkReadInput = z.union([
    z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(MARK_READ_IDS_MAX) }).strict(),
    z.object({ all: z.literal(true) }).strict(),
]);

/** Mark the caller's own notifications read: the ids named (anyone else's are left alone), or every unread one. */
export async function markNotificationsRead(ctx: WorkspaceRequestContext, input: unknown): Promise<{ marked: number }> {
    await assertPermission(ctx, 'workspace.view');
    const parsed = MarkReadInput.parse(input);
    const ids = 'ids' in parsed ? parsed.ids : null;
    const marked = await runInWorkspaceContext(ctx, (db) => NotificationRepository.markRead(db, ctx.workspaceId, ctx.userId, ids, new Date()));
    return { marked };
}

/** The caller's choice for every kind here: on until they turn it off. */
export async function getNotificationPreferences(ctx: WorkspaceRequestContext): Promise<{ preferences: NotificationPreferenceView[] }> {
    await assertPermission(ctx, 'workspace.view');
    const rows = await runInWorkspaceContext(ctx, (db) => NotificationRepository.listPreferences(db, ctx.workspaceId, ctx.userId, NOTIFICATION_KINDS.length));
    const off = new Set(rows.filter((r) => !r.enabled).map((r) => r.kind));
    return { preferences: NOTIFICATION_KINDS.map((kind) => ({ kind, enabled: !off.has(kind) })) };
}

export const NotificationPreferenceInput = z.object({ kind: z.enum(NOTIFICATION_KINDS), enabled: z.boolean() }).strict();

/** Turn one kind on or off for the caller here. Audited with the code and the boolean. */
export async function setNotificationPreference(ctx: WorkspaceRequestContext, input: unknown): Promise<{ preferences: NotificationPreferenceView[] }> {
    await assertPermission(ctx, 'workspace.view');
    const { kind, enabled } = NotificationPreferenceInput.parse(input);
    await runInWorkspaceContext(ctx, async (db) => {
        await NotificationRepository.setPreference(db, ctx.workspaceId, ctx.userId, kind, enabled);
        await logEvent(ctx, { action: 'NOTIFICATION_PREFERENCE_SET', entityType: 'NotificationPreference', entityId: `${ctx.userId}:${kind}`, details: { kind, enabled } }, { db });
    });
    return getNotificationPreferences(ctx);
}
