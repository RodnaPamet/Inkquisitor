/**
 * IN-APP NOTIFICATIONS (issue #110; owner decisions 2026-12-18), against the real database:
 *
 *   - a new comment tells the thread's earlier writers and the workspace's OWNERs, never its own writer, and only people
 *     who still reach the book; a reply to a thread tells the writers before it
 *   - an answer to an editor question tells its asker, once (a revision adds nothing)
 *   - an accepted invitation tells the OWNERs, opening the collaborators page
 *   - a person who turns a kind off gets none of it; every kind is on until they do
 *   - a person reads and marks only their own; a collaborator whose grant is taken away no longer sees that book's
 *   - a deleted book's notification opens nothing; a deleted comment takes its notification with it
 *   - the daily retention job deletes a notification 90 days after it was made, and not a moment before
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { memberContext } from '@/app-layer/member-context';
import { createBook, deleteBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createInvite, listCollaborators, redeemInvite, setCollaboratorBooks } from '@/app-layer/usecases/invites';
import { addComment, createThread, deleteComment } from '@/app-layer/usecases/comments';
import { queueEditorQuestion } from '@/app-layer/usecases/editor-questions';
import { closeRound, getInterview, nextRound, startInterview } from '@/app-layer/usecases/interviews';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import {
    getNotificationPreferences,
    listNotifications,
    markNotificationsRead,
    notifyBackgroundRefused,
    setNotificationPreference,
    unreadNotificationCount,
} from '@/app-layer/usecases/notifications';
import { runDataRetention } from '@/app-layer/usecases/data-retention';
import { NOTIFICATION_RETENTION_DAYS } from '@/lib/data-retention';
import type { CollaboratorKind } from '@/lib/collaboration/vocabulary';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { addMember, createAccount, createBareUser, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());
jest.setTimeout(120_000);

async function contextOf(owner: WorkspaceRequestContext, userId: string): Promise<WorkspaceRequestContext> {
    const m = await prisma.workspaceMembership.findFirstOrThrow({
        where: { workspaceId: owner.workspaceId, userId },
        select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
    });
    return memberContext({ requestId: randomUUID(), userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
}

async function inviteAndAccept(owner: WorkspaceRequestContext, kind: CollaboratorKind, bookIds: string[]): Promise<WorkspaceRequestContext> {
    const email = uniqueEmail(kind.toLowerCase());
    const account = await createAccount({ email, name: `${kind} person` });
    const { link } = await createInvite(owner, { email, kind, bookIds }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
    return contextOf(owner, account.userId);
}

const kindsOf = async (ctx: WorkspaceRequestContext) => (await listNotifications(ctx)).notifications.map((n) => n.kind);

describe('who is told', () => {
    let owner: WorkspaceRequestContext;
    let bookId: string;
    let elementId: string;
    let editor: WorkspaceRequestContext;
    let beta: WorkspaceRequestContext;

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookId = (await createBook(owner, { title: 'The Bell' })).id;
        elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        beta = await inviteAndAccept(owner, 'BETA_READER', [bookId]);
    });

    it('an accepted invitation tells the OWNER, opening the collaborators page', async () => {
        const accepted = (await listNotifications(owner)).notifications.filter((n) => n.kind === 'INVITE_ACCEPTED');
        expect(accepted).toHaveLength(2);
        expect(accepted.every((n) => n.href === `/w/${owner.workspaceSlug}/settings/collaborators` && n.bookTitle === null && !n.read)).toBe(true);
        expect(accepted.map((n) => n.actorName).sort()).toEqual(['BETA_READER person', 'EDITOR person']);
        // A collaborator is told of nobody's acceptance.
        expect(await kindsOf(editor)).toEqual([]);
    });

    it('a new thread tells the OWNER, not its writer; a reply tells the writers before it, not the one replying', async () => {
        await markNotificationsRead(owner, { all: true });
        const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Is she older?' });
        const [toOwner] = (await listNotifications(owner)).notifications;
        expect(toOwner).toMatchObject({ kind: 'COMMENT', actorName: 'EDITOR person', bookTitle: 'The Bell', read: false, href: `/w/${owner.workspaceSlug}/books/${bookId}/comments` });
        expect(await kindsOf(editor)).toEqual([]);
        expect(await kindsOf(beta)).toEqual([]);

        await addComment(owner, bookId, thread.id, 'Two years older.');
        expect(await kindsOf(editor)).toEqual(['COMMENT']);
        expect((await unreadNotificationCount(owner)).unread).toBe(1);

        await addComment(beta, bookId, thread.id, 'I wondered too.');
        expect(await kindsOf(editor)).toEqual(['COMMENT', 'COMMENT']);
        expect((await unreadNotificationCount(owner)).unread).toBe(2);
        expect(await kindsOf(beta)).toEqual([]);
    });

    it('a person who turned comments off is not told; every kind is on until they do', async () => {
        expect((await getNotificationPreferences(owner)).preferences).toEqual([
            { kind: 'COMMENT', enabled: true },
            { kind: 'EDITOR_QUESTION_ANSWERED', enabled: true },
            { kind: 'INVITE_ACCEPTED', enabled: true },
            { kind: 'BACKGROUND_REFUSED', enabled: true },
        ]);
        await setNotificationPreference(owner, { kind: 'COMMENT', enabled: false });
        const before = (await unreadNotificationCount(owner)).unread;
        await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Another thought.' });
        expect((await unreadNotificationCount(owner)).unread).toBe(before);
        await setNotificationPreference(owner, { kind: 'COMMENT', enabled: true });
        await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'And another.' });
        expect((await unreadNotificationCount(owner)).unread).toBe(before + 1);
    });

    it('a person marks only their own read', async () => {
        const ownersIds = (await listNotifications(owner)).notifications.map((n) => n.id);
        expect((await markNotificationsRead(editor, { ids: ownersIds })).marked).toBe(0);
        expect((await unreadNotificationCount(owner)).unread).toBeGreaterThan(0);
        expect((await markNotificationsRead(owner, { ids: [ownersIds[0]] })).marked).toBe(1);
        expect((await listNotifications(owner)).notifications.find((n) => n.id === ownersIds[0])!.read).toBe(true);
        await markNotificationsRead(owner, { all: true });
        expect(await unreadNotificationCount(owner)).toEqual({ unread: 0, capped: false });
    });
});

describe('book scope and what goes', () => {
    it('a collaborator whose grant is taken away is told nothing more of that book and no longer sees what it was told', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Granted' })).id;
        const other = (await createBook(owner, { title: 'Other' })).id;
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        let editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'First.' });
        await addComment(owner, bookId, thread.id, 'Reply.');
        expect(await kindsOf(editor)).toEqual(['COMMENT']);

        const membership = (await listCollaborators(owner)).find((c) => c.userId === editor.userId)!;
        await setCollaboratorBooks(owner, membership.membershipId, [other]);
        editor = await contextOf(owner, editor.userId);
        expect(await kindsOf(editor)).toEqual([]);
        await addComment(owner, bookId, thread.id, 'Another reply.');
        const rows = await prisma.notification.count({ where: { workspaceId: owner.workspaceId, userId: editor.userId } });
        expect(rows).toBe(1);
    });

    it('a deleted comment takes its notification; a deleted book’s notification opens nothing', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Doomed' })).id;
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        const editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Keep.' });
        const second = await addComment(editor, bookId, thread.id, 'Delete me.');
        expect((await kindsOf(owner)).filter((k) => k === 'COMMENT')).toHaveLength(2);
        const doomedComment = second.comments[second.comments.length - 1].id;
        await deleteComment(editor, bookId, doomedComment);
        expect((await kindsOf(owner)).filter((k) => k === 'COMMENT')).toHaveLength(1);

        await deleteBook(owner, bookId);
        const comment = (await listNotifications(owner)).notifications.find((n) => n.kind === 'COMMENT')!;
        expect(comment).toMatchObject({ bookTitle: null, href: null });
    });

    it('the database refuses a notification of a person’s own act', async () => {
        const owner = workspaceCtx(await createAccount());
        await expect(
            prisma.notification.create({
                data: { workspaceId: owner.workspaceId, userId: owner.userId, actorId: owner.userId, kind: 'INVITE_ACCEPTED', membershipId: (await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId } })).id },
            }),
        ).rejects.toThrow();
    });
});

describe('a background pass skipped what the model declined (#122)', () => {
    it('tells the OWNERs only, once a book and day with the counts summed, opening the Continuity page; never a collaborator', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'The Weir' })).id;
        const coAuthor = await inviteAndAccept(owner, 'CO_AUTHOR', [bookId]);
        const at = new Date('2026-12-18T02:30:00Z');
        // A pass that runs as a collaborator still finds the OWNERs (read outside row-level security).
        expect(await notifyBackgroundRefused(coAuthor, { bookId, count: 2, at })).toBe(1);
        expect(await notifyBackgroundRefused(owner, { bookId, count: 3, at: new Date('2026-12-18T03:10:00Z') })).toBe(1);
        const seen = (await listNotifications(owner)).notifications.filter((n) => n.kind === 'BACKGROUND_REFUSED');
        expect(seen).toEqual([expect.objectContaining({ count: 5, bookTitle: 'The Weir', actorName: null, read: false, href: `/w/${owner.workspaceSlug}/books/${bookId}/continuity` })]);
        expect(await kindsOf(coAuthor)).not.toContain('BACKGROUND_REFUSED');
        // Another day is another notice.
        await notifyBackgroundRefused(owner, { bookId, count: 1, at: new Date('2026-12-19T02:30:00Z') });
        expect((await listNotifications(owner)).notifications.filter((n) => n.kind === 'BACKGROUND_REFUSED')).toHaveLength(2);
        // Nothing skipped is nothing told.
        expect(await notifyBackgroundRefused(owner, { bookId, count: 0, at })).toBe(0);
    });

    it('a later pass the same day raises the notice again: unread, dated by its latest raise and listed above what came since', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Raised' })).id;
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Oda' })).id;
        const editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        const at = new Date();
        expect(await notifyBackgroundRefused(owner, { bookId, count: 1, at })).toBe(1);
        // The first pass was hours ago; a comment arrived after it (both dated by the owning role, as a clock would).
        await prisma.notification.updateMany({ where: { workspaceId: owner.workspaceId, userId: owner.userId, kind: 'BACKGROUND_REFUSED' }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } });
        await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Since then.' });
        await prisma.notification.updateMany({ where: { workspaceId: owner.workspaceId, userId: owner.userId, kind: 'COMMENT' }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
        await markNotificationsRead(owner, { all: true });

        expect(await notifyBackgroundRefused(owner, { bookId, count: 2, at })).toBe(1);
        const listed = (await listNotifications(owner)).notifications.filter((n) => n.kind !== 'INVITE_ACCEPTED');
        expect(listed.map((n) => n.kind)).toEqual(['BACKGROUND_REFUSED', 'COMMENT']);
        expect(listed[0]).toMatchObject({ count: 3, read: false });
        expect(Date.parse(listed[0].createdAt)).toBeGreaterThan(Date.parse(listed[1].createdAt));
        expect(Math.abs(Date.parse(listed[0].createdAt) - Date.now())).toBeLessThan(60_000);
    });

    it('only a background notice raised again moves its time, and then to the database’s clock', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Clock' })).id;
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Oda' })).id;
        const editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'A note.' });
        await notifyBackgroundRefused(owner, { bookId, count: 1, at: new Date() });
        const [comment, notice] = await Promise.all(
            (['COMMENT', 'BACKGROUND_REFUSED'] as const).map((kind) => prisma.notification.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: owner.userId, kind }, select: { id: true } })),
        );
        const past = new Date('2020-01-01T00:00:00Z');
        await expect(runInWorkspaceContext(owner, (db) => db.notification.update({ where: { id: comment.id }, data: { createdAt: past } }))).rejects.toThrow(/NOTIFICATION_CREATED_AT_FIXED/);
        await runInWorkspaceContext(owner, (db) => db.notification.update({ where: { id: notice.id }, data: { createdAt: past } }));
        const moved = await prisma.notification.findUniqueOrThrow({ where: { id: notice.id }, select: { createdAt: true } });
        expect(Math.abs(moved.createdAt.getTime() - Date.now())).toBeLessThan(60_000);
    });

    it('an OWNER who turned the kind off is not told, and a deleted book’s notice opens nothing', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Quiet' })).id;
        await setNotificationPreference(owner, { kind: 'BACKGROUND_REFUSED', enabled: false });
        expect(await notifyBackgroundRefused(owner, { bookId, count: 1, at: new Date() })).toBe(0);
        await setNotificationPreference(owner, { kind: 'BACKGROUND_REFUSED', enabled: true });
        expect(await notifyBackgroundRefused(owner, { bookId, count: 1, at: new Date() })).toBe(1);
        await deleteBook(owner, bookId);
        const [n] = (await listNotifications(owner)).notifications.filter((x) => x.kind === 'BACKGROUND_REFUSED');
        expect(n).toMatchObject({ href: null, bookTitle: null, count: 1 });
    });

    it('the database holds the shape: a day and a count only on this kind, and never an actor', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Shape' })).id;
        const base = { workspaceId: owner.workspaceId, userId: owner.userId, bookId };
        await expect(prisma.notification.create({ data: { ...base, kind: 'BACKGROUND_REFUSED', period: '2026-12-18', refusedCount: 0 } })).rejects.toThrow();
        await expect(prisma.notification.create({ data: { ...base, kind: 'BACKGROUND_REFUSED', period: '18 Dec', refusedCount: 1 } })).rejects.toThrow();
        await expect(prisma.notification.create({ data: { ...base, kind: 'BACKGROUND_REFUSED', period: '2026-12-18', refusedCount: 1, actorId: (await createBareUser()).id } })).rejects.toThrow();
        const thread = await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Oda' })).id }, body: 'A note.' });
        const commentId = (await prisma.comment.findFirstOrThrow({ where: { threadId: thread.id }, select: { id: true } })).id;
        await expect(prisma.notification.create({ data: { ...base, kind: 'COMMENT', threadId: thread.id, commentId, period: '2026-12-18' } })).rejects.toThrow();
    });
});

describe('editor questions', () => {
    it('the asker is told when the author answers, once', async () => {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Questions' })).id;
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        const editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const started = await startInterview(owner, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, deps);
        const sessionId = started.session.id;
        await queueEditorQuestion(editor, bookId, sessionId, { elementId, fieldKey: 'wound', text: 'What does Ilse refuse to forgive?' });
        let view = await getInterview(owner, bookId, sessionId);
        await closeRound(owner, bookId, sessionId, String(view.round!.number), { skipUnanswered: true });
        view = await nextRound(owner, bookId, sessionId, deps);
        const [asked] = view.round!.questions;
        expect(asked.editorAsked).toBe(true);
        expect(await kindsOf(editor)).toEqual([]);

        await answerQuestion(owner, bookId, sessionId, asked.id, { text: 'Her brother sold the farm.' });
        const [told] = (await listNotifications(editor)).notifications;
        expect(told).toMatchObject({ kind: 'EDITOR_QUESTION_ANSWERED', bookTitle: 'Questions', href: `/w/${owner.workspaceSlug}/books/${bookId}/interviews/${sessionId}` });
        await answerQuestion(owner, bookId, sessionId, asked.id, { text: 'Her brother sold the farm and the horse.' });
        expect(await kindsOf(editor)).toEqual(['EDITOR_QUESTION_ANSWERED']);
    });
});

describe('retention', () => {
    it('deletes a notification 90 days after it was made, and not before', async () => {
        const owner = workspaceCtx(await createAccount());
        const other = await createAccount();
        // One notification a membership (a unique key), so each row names a member of its own.
        const memberships = [await addMember(owner.workspaceId, (await createBareUser()).id, 'READER'), await addMember(owner.workspaceId, (await createBareUser()).id, 'READER')];
        const at = async (minutesAgo: number) => {
            const [{ at: when }] = await prisma.$queryRaw<Array<{ at: Date }>>`SELECT ((now() AT TIME ZONE 'UTC') - make_interval(mins => ${minutesAgo}::int)) AS "at"`;
            return when;
        };
        const window = NOTIFICATION_RETENTION_DAYS * 24 * 60;
        const make = async (minutesAgo: number, membershipId: string) =>
            (
                await prisma.notification.create({
                    data: { workspaceId: owner.workspaceId, userId: owner.userId, actorId: other.userId, kind: 'INVITE_ACCEPTED', membershipId, createdAt: await at(minutesAgo) },
                })
            ).id;
        const outside = await make(window + 60, memberships[0].id);
        const inside = await make(window - 60, memberships[1].id);
        await runDataRetention();
        expect(await prisma.notification.findUnique({ where: { id: outside } })).toBeNull();
        expect(await prisma.notification.findUnique({ where: { id: inside } })).not.toBeNull();
    });
});
