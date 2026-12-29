/**
 * Collaboration (Phase 7.3, decision D46): invitations and a collaborator's book grants. Workspace-scoped (row-level
 * security), every query also filtered by `workspaceId`. The one read outside a workspace context is
 * `InviteRepository.findByTokenHash`, which the redemption takes from `runWithoutRls({ reason: 'invite-redemption' })`
 * before it knows the workspace: by a token's SHA-256, ids and codes only.
 */
import { staleWhere } from './question-rekey.repository';
import { questionDedupeKey, questionDedupeKeyId, type QuestionProbeKeys } from '@/lib/interview/dedupe-key';
import type { Prisma } from '@prisma/client';
import { UNKNOWN_KINDS } from '@/lib/bible/kinds';
import { INVITES_LIST_MAX } from '@/lib/collaboration/vocabulary';
import { MEMBERSHIP_GRANTS_READ_MAX } from './membership.repository';

type Db = Prisma.TransactionClient;

const INVITE_VIEW = {
    id: true,
    email: true,
    collaboratorKind: true,
    bookIds: true,
    expiresAt: true,
    acceptedAt: true,
    revokedAt: true,
    createdAt: true,
} as const;

export const InviteRepository = {
    /** The database's clock: an invitation's expiry is judged by it, never an app server's. */
    async dbNow(db: Db): Promise<Date> {
        const [{ now }] = await db.$queryRaw<Array<{ now: Date }>>`SELECT now() AS "now"`;
        return now;
    },

    /**
     * THE workspace's collaborator lock: invitation creation and redemption both take it FIRST in their transaction, so
     * the collaborators and open invitations they count cannot move under them (two redemptions, or a creation and a
     * redemption, are serialised per workspace).
     */
    async lockCollaborators(db: Db, workspaceId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('workspace-collaborators:' || ${workspaceId}))`;
    },

    /** The open invitations to one address (not accepted, not revoked; expired or not): the one a new invitation replaces. */
    listOpenForEmail(db: Db, workspaceId: string, email: string) {
        return db.workspaceInvite.findMany({ where: { workspaceId, email, acceptedAt: null, revokedAt: null }, select: { id: true, collaboratorKind: true }, take: 10 });
    },

    create(db: Db, data: { workspaceId: string; email: string; tokenHash: string; collaboratorKind: string; bookIds: string[]; invitedById: string; expiresAt: Date }) {
        return db.workspaceInvite.create({ data, select: INVITE_VIEW });
    },

    /** The workspace's invitations, newest first (one more than shown, to say it was cut). */
    list(db: Db, workspaceId: string, take = INVITES_LIST_MAX + 1) {
        return db.workspaceInvite.findMany({ where: { workspaceId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: INVITE_VIEW });
    },

    /** Invitations still open (not accepted, revoked or expired, by the database's clock). */
    countPending(db: Db, workspaceId: string, now: Date) {
        return db.workspaceInvite.count({ where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } } });
    },

    find(db: Db, workspaceId: string, id: string) {
        return db.workspaceInvite.findFirst({ where: { id, workspaceId }, select: INVITE_VIEW });
    },

    /** Revoke an open invitation; answers how many rows changed (0: already accepted or revoked). */
    async revoke(db: Db, workspaceId: string, id: string, at: Date) {
        const r = await db.workspaceInvite.updateMany({ where: { id, workspaceId, acceptedAt: null, revokedAt: null }, data: { revokedAt: at } });
        return r.count;
    },

    /** OUTSIDE a workspace context (the redemption's first read): the invitation a token's hash names. */
    findByTokenHash(db: Db, tokenHash: string) {
        return db.workspaceInvite.findUnique({
            where: { tokenHash },
            select: { id: true, workspaceId: true, email: true, collaboratorKind: true, bookIds: true, expiresAt: true, acceptedAt: true, revokedAt: true },
        });
    },

    /**
     * THE CLAIM: single use, by a conditional update — only an invitation still open (not accepted, not revoked, not
     * expired by the database's clock) is marked accepted. Answers 1 when this call took it, 0 when another did.
     */
    async claim(db: Db, workspaceId: string, id: string, userId: string, now: Date) {
        const r = await db.workspaceInvite.updateMany({
            where: { id, workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
            data: { acceptedAt: now, acceptedById: userId },
        });
        return r.count;
    },
};

export const BookGrantRepository = {
    listForMembership(db: Db, workspaceId: string, membershipId: string) {
        return db.membershipBookGrant.findMany({ where: { workspaceId, membershipId }, select: { bookId: true }, take: MEMBERSHIP_GRANTS_READ_MAX });
    },

    async replace(db: Db, workspaceId: string, membershipId: string, bookIds: readonly string[]) {
        await db.membershipBookGrant.deleteMany({ where: { workspaceId, membershipId } });
        if (bookIds.length > 0) await db.membershipBookGrant.createMany({ data: bookIds.map((bookId) => ({ workspaceId, membershipId, bookId })) });
    },
};

const EDITOR_QUESTION_VIEW = {
    id: true,
    sessionId: true,
    elementId: true,
    fieldKey: true,
    text: true,
    status: true,
    askedById: true,
    questionId: true,
    createdAt: true,
    askedBy: { select: { name: true } },
} as const;

export const EditorQuestionRepository = {
    /** The repository keys `dedupeTokens` under the workspace's key and stamps that key's id (#43 item 1). */
    create(db: Db, data: { workspaceId: string; bookId: string; sessionId: string; elementId: string; fieldKey: string; text: string; dedupeTokens: readonly string[]; askedById: string }) {
        const { dedupeTokens, ...rest } = data;
        return db.editorQuestion.create({
            data: { ...rest, dedupeKey: questionDedupeKey(data.workspaceId, dedupeTokens), dedupeKeyId: questionDedupeKeyId(data.workspaceId) },
            select: EDITOR_QUESTION_VIEW,
        });
    },

    /** Re-key one editor question (#43 item 1: the `question-dedupe-rekey` job), only while it is still stale. */
    async rekey(db: Db, workspaceId: string, id: string, keyId: string, dedupeKey: string): Promise<number> {
        return (await db.editorQuestion.updateMany({ where: { id, ...staleWhere(workspaceId, keyId) }, data: { dedupeKey, dedupeKeyId: keyId } })).count;
    },

    /** A session's editor questions, oldest first (`take`, one more than shown to say it was cut); `askedById` narrows to one writer's. */
    listForSession(db: Db, workspaceId: string, sessionId: string, take: number, askedById: string | null = null) {
        return db.editorQuestion.findMany({ where: { workspaceId, sessionId, ...(askedById ? { askedById } : {}) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: EDITOR_QUESTION_VIEW });
    },

    /** The session's QUEUED questions, oldest first, with what the round needs to ask them. */
    listQueued(db: Db, workspaceId: string, sessionId: string, take: number) {
        return db.editorQuestion.findMany({
            where: { workspaceId, sessionId, status: 'QUEUED' },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, elementId: true, fieldKey: true, text: true, dedupeKey: true },
        });
    },

    countQueued(db: Db, workspaceId: string, sessionId: string) {
        return db.editorQuestion.count({ where: { workspaceId, sessionId, status: 'QUEUED' } });
    },

    /**
     * A queued question already holding this key (the queue holds one of each): the workspace's key, or the `/1` key
     * an entry the rekey has not reached yet still holds (`dedupeKeyId` NULL; `questionProbeKeys`, #43 item 1).
     */
    findQueuedByKey(db: Db, workspaceId: string, sessionId: string, elementId: string, keys: QuestionProbeKeys) {
        return db.editorQuestion.findFirst({
            where: { workspaceId, sessionId, elementId, status: 'QUEUED', OR: [{ dedupeKey: keys.dedupeKey }, { dedupeKeyId: null, dedupeKey: keys.legacyDedupeKey }] },
            select: { id: true },
        });
    },

    find(db: Db, workspaceId: string, sessionId: string, id: string) {
        return db.editorQuestion.findFirst({ where: { id, workspaceId, sessionId }, select: { id: true, status: true, askedById: true } });
    },

    /** Settle one QUEUED question (WITHDRAWN or REPEAT); answers how many rows changed. */
    async settle(db: Db, workspaceId: string, id: string, status: 'WITHDRAWN' | 'REPEAT', at: Date) {
        const r = await db.editorQuestion.updateMany({ where: { id, workspaceId, status: 'QUEUED' }, data: { status, settledAt: at } });
        return r.count;
    },

    async markAsked(db: Db, workspaceId: string, id: string, questionId: string, at: Date) {
        const r = await db.editorQuestion.updateMany({ where: { id, workspaceId, status: 'QUEUED' }, data: { status: 'ASKED', questionId, settledAt: at } });
        return r.count;
    },
};

const COMMENT_VIEW = { id: true, threadId: true, authorId: true, body: true, editedAt: true, createdAt: true, author: { select: { name: true } } } as const;
const THREAD_VIEW = {
    id: true,
    subjectType: true,
    elementId: true,
    relationId: true,
    sceneId: true,
    proposalId: true,
    createdById: true,
    resolvedAt: true,
    resolvedById: true,
    createdAt: true,
    lastActivityAt: true,
    _count: { select: { comments: true } },
} as const satisfies Prisma.CommentThreadSelect;

export type CommentSubjectColumn = 'elementId' | 'relationId' | 'sceneId' | 'proposalId';

/** A live scene's thread only (a deleted scene keeps its threads for its restore, hidden like the scene). */
const LIVE_SUBJECT: Prisma.CommentThreadWhereInput = { OR: [{ sceneId: null }, { scene: { deletedAt: null } }] };

export const CommentRepository = {
    /** The people who have written in a thread, each once (in-app notifications, issue #110). */
    threadWriters(db: Db, workspaceId: string, threadId: string, take: number) {
        return db.comment.findMany({ where: { workspaceId, threadId, authorId: { not: null } }, distinct: ['authorId'], select: { authorId: true }, take });
    },

    /** Whether the subject is one of the book's (a scene: a live one). */
    async subjectInBook(db: Db, workspaceId: string, bookId: string, column: CommentSubjectColumn, id: string): Promise<boolean> {
        switch (column) {
            case 'elementId':
                // 12.2: an entry of a kind this version does not know has no page here, so nothing new is written on it.
                return (await db.bibleElement.count({ where: { id, bookId, workspaceId, kind: { notIn: [...UNKNOWN_KINDS] } } })) > 0;
            case 'relationId':
                return (await db.bibleRelation.count({ where: { id, bookId, workspaceId, from: { kind: { notIn: [...UNKNOWN_KINDS] } }, to: { kind: { notIn: [...UNKNOWN_KINDS] } } } })) > 0;
            case 'sceneId':
                return (await db.manuscriptScene.count({ where: { id, bookId, workspaceId, deletedAt: null } })) > 0;
            case 'proposalId':
                return (await db.enrichmentProposal.count({ where: { id, bookId, workspaceId } })) > 0;
        }
    },

    /**
     * The book's thread lock (owner decision 2026-12-22, round 2): taken by every new thread right after the book's
     * writability seam and before any other lock, so the count below runs after every thread being started on the book
     * has committed and sees it — two threads racing for a book's last place give one. Only a new thread takes it.
     */
    async lockBookThreads(db: Db, bookId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'comment-threads:' + bookId}))`;
    },

    /** Every thread the book holds, a recently deleted scene's included (they come back with its restore). */
    countBookThreads(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.commentThread.count({ where: { workspaceId, bookId } });
    },

    createThread(db: Db, data: { workspaceId: string; bookId: string; subjectType: string; column: CommentSubjectColumn; subjectId: string; createdById: string }) {
        return db.commentThread.create({
            data: { workspaceId: data.workspaceId, bookId: data.bookId, subjectType: data.subjectType, [data.column]: data.subjectId, createdById: data.createdById },
            select: { id: true },
        });
    },

    /** A subject's threads, newest activity first (`take`, one more than shown to say it was cut). */
    listForSubject(db: Db, workspaceId: string, bookId: string, column: CommentSubjectColumn, subjectId: string, take: number) {
        return db.commentThread.findMany({
            where: { workspaceId, bookId, [column]: subjectId, ...LIVE_SUBJECT },
            orderBy: [{ lastActivityAt: 'desc' }, { id: 'desc' }],
            take,
            select: THREAD_VIEW,
        });
    },

    /** A book's threads, open first then newest activity (`take`). */
    listForBook(db: Db, workspaceId: string, bookId: string, take: number) {
        return db.commentThread.findMany({
            where: { workspaceId, bookId, ...LIVE_SUBJECT },
            orderBy: [{ lastActivityAt: 'desc' }, { id: 'desc' }],
            take,
            select: THREAD_VIEW,
        });
    },

    findThread(db: Db, workspaceId: string, bookId: string, threadId: string) {
        return db.commentThread.findFirst({ where: { id: threadId, workspaceId, bookId, ...LIVE_SUBJECT }, select: THREAD_VIEW });
    },

    /**
     * Each named thread's NEWEST `take` comments, returned oldest first (the caller asks one more than it shows, to say a
     * thread was cut, and chooses each `take` from the listing's budget: `commentShares`). Read PER THREAD — one probe of
     * the (workspaceId, threadId, createdAt) index each, through `LATERAL`, each with its own limit — so a long thread can
     * never use up the other threads' share of one shared take (the audit's A-6), and no thread is read past what the
     * listing gives it, whatever it holds (A-7). The ids are picked first (no encrypted column), then those rows are read
     * for the encryption extension to decrypt.
     */
    async listComments(db: Db, workspaceId: string, reads: ReadonlyArray<{ threadId: string; take: number }>) {
        const wanted = reads.filter((r) => r.take > 0);
        if (wanted.length === 0) return [];
        const picked = await db.$queryRaw<Array<{ id: string }>>`
            SELECT c."id" AS "id"
            FROM unnest(${wanted.map((r) => r.threadId)}::text[], ${wanted.map((r) => Math.floor(r.take))}::int[]) AS t("id", "take")
            CROSS JOIN LATERAL (
                SELECT x."id" FROM "Comment" x
                WHERE x."workspaceId" = ${workspaceId} AND x."threadId" = t."id"
                ORDER BY x."createdAt" DESC, x."id" DESC
                LIMIT t."take"
            ) c`;
        if (picked.length === 0) return [];
        return db.comment.findMany({
            where: { workspaceId, id: { in: picked.map((p) => p.id) } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: picked.length,
            select: COMMENT_VIEW,
        });
    },

    /**
     * Lock a thread's row before a reply is written to it (`FOR NO KEY UPDATE`; the audit's A-8). The deletion of a
     * thread's last comment locks the same row (`lockThreadForDelete`) before it counts, so the two are serialised on
     * the thread: a reply that commits first is seen by the count and keeps the thread, and a reply that waits for a
     * deletion finds no row here — the 404 a missing thread gets, never a foreign-key failure. True when the row is
     * there. Taken first on the thread, before any comment row (the order a subject's cascade takes them too).
     */
    async lockThreadForReply(db: Db, workspaceId: string, bookId: string, threadId: string): Promise<boolean> {
        const rows = await db.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "CommentThread" WHERE "id" = ${threadId} AND "workspaceId" = ${workspaceId} AND "bookId" = ${bookId} FOR NO KEY UPDATE`;
        return rows.length > 0;
    },

    /** Lock a thread's row before one of its comments is deleted (`FOR UPDATE`: the thread may go with it; A-8). */
    async lockThreadForDelete(db: Db, workspaceId: string, threadId: string): Promise<boolean> {
        const rows = await db.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "CommentThread" WHERE "id" = ${threadId} AND "workspaceId" = ${workspaceId} FOR UPDATE`;
        return rows.length > 0;
    },

    createComment(db: Db, data: { workspaceId: string; bookId: string; threadId: string; authorId: string; body: string }) {
        return db.comment.create({ data, select: COMMENT_VIEW });
    },

    findComment(db: Db, workspaceId: string, bookId: string, commentId: string) {
        return db.comment.findFirst({ where: { id: commentId, workspaceId, bookId }, select: { id: true, threadId: true, authorId: true } });
    },

    async updateComment(db: Db, workspaceId: string, commentId: string, body: string, at: Date) {
        const r = await db.comment.updateMany({ where: { id: commentId, workspaceId }, data: { body, editedAt: at } });
        return r.count;
    },

    async deleteComment(db: Db, workspaceId: string, commentId: string) {
        const r = await db.comment.deleteMany({ where: { id: commentId, workspaceId } });
        return r.count;
    },

    async touchThread(db: Db, workspaceId: string, threadId: string, at: Date, reopen: boolean) {
        await db.commentThread.updateMany({ where: { id: threadId, workspaceId }, data: { lastActivityAt: at, ...(reopen ? { resolvedAt: null, resolvedById: null } : {}) } });
    },

    async setResolved(db: Db, workspaceId: string, threadId: string, by: string | null, at: Date | null) {
        const r = await db.commentThread.updateMany({ where: { id: threadId, workspaceId }, data: { resolvedAt: at, resolvedById: by } });
        return r.count;
    },

    /**
     * Delete the thread when it holds no comment. Under the thread's row lock (A-8), taken here if the caller has not:
     * the count then runs after any reply being written has committed, and sees it, so a reply is never deleted with a
     * thread that looked empty.
     */
    async deleteThreadIfEmpty(db: Db, workspaceId: string, threadId: string) {
        if (!(await CommentRepository.lockThreadForDelete(db, workspaceId, threadId))) return false;
        const left = await db.comment.count({ where: { workspaceId, threadId } });
        if (left === 0) await db.commentThread.deleteMany({ where: { id: threadId, workspaceId } });
        return left === 0;
    },
};

const SHARE_VIEW = { id: true, subject: true, mapKind: true, expiresAt: true, revokedAt: true, includeRelationNotes: true, includeStickyNotes: true, viewCount: true, createdAt: true } as const;

export const ShareLinkRepository = {
    /** The database's clock: a link's expiry is judged by it, one clock for every app server (as the invitations'). */
    async dbNow(db: Db): Promise<Date> {
        const [{ now }] = await db.$queryRaw<Array<{ now: Date }>>`SELECT now() AS "now"`;
        return now;
    },

    create(
        db: Db,
        data: { workspaceId: string; bookId: string; subject: string; mapKind: string | null; tokenHash: string; expiresAt: Date; createdById: string; includeRelationNotes: boolean; includeStickyNotes: boolean },
    ) {
        return db.shareLink.create({ data, select: SHARE_VIEW });
    },

    /**
     * Answer 13: one open of a link, counted by ONE atomic increment of its row (no read-then-write), and only while the
     * link still opens (not revoked, not expired by the database's clock). Nothing about the viewer is written.
     */
    async countView(db: Db, workspaceId: string, id: string) {
        return db.$executeRaw`UPDATE "ShareLink" SET "viewCount" = "viewCount" + 1
                               WHERE "id" = ${id} AND "workspaceId" = ${workspaceId} AND "revokedAt" IS NULL
                                 AND "expiresAt" > (now() AT TIME ZONE 'UTC')`;
    },

    list(db: Db, workspaceId: string, bookId: string, take: number) {
        return db.shareLink.findMany({ where: { workspaceId, bookId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: SHARE_VIEW });
    },

    countLive(db: Db, workspaceId: string, bookId: string, now: Date) {
        return db.shareLink.count({ where: { workspaceId, bookId, revokedAt: null, expiresAt: { gt: now } } });
    },

    async revoke(db: Db, workspaceId: string, bookId: string, id: string, at: Date) {
        const r = await db.shareLink.updateMany({ where: { id, workspaceId, bookId, revokedAt: null }, data: { revokedAt: at } });
        return r.count;
    },

    find(db: Db, workspaceId: string, bookId: string, id: string) {
        return db.shareLink.findFirst({ where: { id, workspaceId, bookId }, select: SHARE_VIEW });
    },

    /** OUTSIDE a workspace context (`share-link-resolution`): what a token's hash names, and whether its book and workspace stand. */
    findByTokenHash(db: Db, tokenHash: string) {
        return db.shareLink.findUnique({
            where: { tokenHash },
            select: {
                id: true,
                workspaceId: true,
                bookId: true,
                subject: true,
                mapKind: true,
                expiresAt: true,
                revokedAt: true,
                includeRelationNotes: true,
                includeStickyNotes: true,
                book: { select: { deletedAt: true, sample: true } },
                workspace: { select: { deletedAt: true } },
            },
        });
    },
};
