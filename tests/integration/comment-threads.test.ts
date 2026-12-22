/**
 * Comment threads under load and under concurrency (Phase 7.3, D46; the whole-repository audit's A-6, A-7 and A-8),
 * against the real database:
 *
 *   - a thread shows its NEWEST `COMMENTS_PER_THREAD_MAX` comments, read PER THREAD: one long thread never takes the
 *     other threads' comments away (A-6), a reply just posted is in the answer (A-6), and a flooded thread contributes
 *     at most one more than is shown to the read, whatever it holds (A-7);
 *   - a reply and the deletion of a thread's last comment are serialised on the thread's row (A-8): a reply being
 *     written when the last comment goes keeps the thread and itself, and a reply to a thread whose last comment is
 *     being deleted is the 404 a missing thread gets, never a foreign-key 500.
 *
 * The concurrency cases hold one transaction open at a chosen point and wait, by polling `pg_stat_activity`, until the
 * other is waiting on a lock: the verdict is what was written, never a clock.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { memberContext } from '@/app-layer/member-context';
import { CommentRepository } from '@/app-layer/repositories/collaboration.repository';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { addComment, createThread, deleteComment, listThreads } from '@/app-layer/usecases/comments';
import { COMMENTS_PER_THREAD_MAX } from '@/lib/collaboration/vocabulary';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

afterAll(async () => {
    await prisma.$disconnect();
});
jest.setTimeout(120_000);

const statusOf = async (p: Promise<unknown>) => {
    try {
        await p;
        return 200;
    } catch (err) {
        return (err as { status?: number }).status ?? 500;
    }
};

async function editorOf(owner: WorkspaceRequestContext, bookId: string): Promise<WorkspaceRequestContext> {
    const email = uniqueEmail('editor');
    const account = await createAccount({ email });
    const { link } = await createInvite(owner, { email, kind: 'EDITOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
    const m = await prisma.workspaceMembership.findFirstOrThrow({
        where: { workspaceId: owner.workspaceId, userId: account.userId },
        select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
    });
    return memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
}

/** `count` comments by the owner in `threadId`, a second apart from `from` (the app's client: the bodies are sealed). */
async function seedComments(owner: WorkspaceRequestContext, bookId: string, threadId: string, count: number, from: Date): Promise<void> {
    const data = Array.from({ length: count }, (_, i) => ({
        workspaceId: owner.workspaceId,
        bookId,
        threadId,
        authorId: owner.userId,
        body: `Seeded ${i + 1}`,
        createdAt: new Date(from.getTime() + i * 1_000),
    }));
    await runInWorkspaceContext(owner, (db) => db.comment.createMany({ data }));
}

/**
 * Wait until a statement on the comment tables is waiting on a lock in this database (bounded: a case that never
 * blocks fails).
 */
async function untilSomebodyWaitsOnALock(): Promise<void> {
    for (let i = 0; i < 400; i++) {
        const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>`
            SELECT count(*)::int AS "n" FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%"Comment%'`;
        if (n > 0) return;
        await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('No transaction waited on a lock.');
}

/** A promise and the function that settles it. */
function latch(): { promise: Promise<void>; open: () => void } {
    let open!: () => void;
    const promise = new Promise<void>((r) => (open = r));
    return { promise, open };
}

describe('a thread shows its newest comments, read per thread (A-6, A-7)', () => {
    let owner: WorkspaceRequestContext;
    let bookId: string;

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookId = (await createBook(owner, { title: 'Long Talk' })).id;
    });

    it('a long thread never empties another; it shows its newest, says it was cut, and a new reply is in the answer', async () => {
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        const subject = { type: 'ELEMENT' as const, id: elementId };
        const flooded = await createThread(owner, bookId, { subject, body: 'Is she older?' });
        // Twice a page's worth of older comments: under one shared take they filled the whole read.
        const seeded = 2 * (COMMENTS_PER_THREAD_MAX + 1);
        await seedComments(owner, bookId, flooded.id, seeded, new Date('2026-01-01T00:00:00Z'));
        // The thread's opening comment is its oldest.
        await runInWorkspaceContext(owner, (db) => db.comment.update({ where: { id: flooded.comments[0].id }, data: { createdAt: new Date('2025-12-31T00:00:00Z') } }));
        const quiet = await createThread(owner, bookId, { subject, body: 'Her cousin?' });
        await addComment(owner, bookId, quiet.id, 'Yes.');
        await addComment(owner, bookId, quiet.id, 'On her mother’s side.');

        const listing = jest.spyOn(CommentRepository, 'listComments');
        let threads: Awaited<ReturnType<typeof listThreads>>['threads'];
        let rows: Array<{ threadId: string }>;
        try {
            threads = (await listThreads(owner, bookId, subject)).threads;
            rows = await listing.mock.results[0].value;
        } finally {
            listing.mockRestore();
        }

        // A-6: the quiet thread keeps its comments, and is not said to be cut.
        const quietView = threads.find((t) => t.id === quiet.id)!;
        expect(quietView.comments.map((c) => c.body)).toEqual(['Her cousin?', 'Yes.', 'On her mother’s side.']);
        expect(quietView.truncated).toBe(false);
        const floodedView = threads.find((t) => t.id === flooded.id)!;
        expect(floodedView.commentCount).toBe(seeded + 1);
        expect(floodedView.truncated).toBe(true);
        expect(floodedView.comments).toHaveLength(COMMENTS_PER_THREAD_MAX);
        // The newest are shown, oldest first: the thread's opening and its oldest seeded comments are the ones cut.
        expect(floodedView.comments.at(-1)!.body).toBe(`Seeded ${seeded}`);
        expect(floodedView.comments[0].body).toBe(`Seeded ${seeded - COMMENTS_PER_THREAD_MAX + 1}`);
        // A-7: the read is bounded PER THREAD — the flooded thread gives one more than is shown, whatever it holds.
        const perThread = new Map<string, number>();
        for (const r of rows) perThread.set(r.threadId, (perThread.get(r.threadId) ?? 0) + 1);
        expect(Object.fromEntries(perThread)).toEqual({ [flooded.id]: COMMENTS_PER_THREAD_MAX + 1, [quiet.id]: 3 });

        // A reply to the long thread is in the answer that posts it (it was the 201st oldest, never shown).
        const replied = await addComment(owner, bookId, flooded.id, 'The newest reply.');
        expect(replied.comments).toHaveLength(COMMENTS_PER_THREAD_MAX);
        expect(replied.comments.at(-1)!.body).toBe('The newest reply.');
        expect(replied.truncated).toBe(true);

        // The book's comments page reads them the same way.
        const onBook = (await listThreads(owner, bookId, null)).threads;
        expect(onBook.find((t) => t.id === quiet.id)!.comments).toHaveLength(3);
        expect(onBook.find((t) => t.id === flooded.id)!.comments.at(-1)!.body).toBe('The newest reply.');
    });
});

describe('a reply and the deletion of a thread’s last comment are serialised on the thread (A-8)', () => {
    let owner: WorkspaceRequestContext;
    let editor: WorkspaceRequestContext;
    let bookId: string;
    let elementId: string;

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookId = (await createBook(owner, { title: 'Race' })).id;
        elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Bram' })).id;
        editor = await editorOf(owner, bookId);
    });

    it('a reply being written when the last comment is deleted keeps the thread and the reply', async () => {
        const thread = await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Only one.' });
        const inserted = latch();
        const gate = latch();
        // The reply in flight: written and its thread touched, not yet committed.
        const reply = runInWorkspaceContext(editor, async (db) => {
            const c = await CommentRepository.createComment(db, { workspaceId: editor.workspaceId, bookId, threadId: thread.id, authorId: editor.userId, body: 'A reply in flight.' });
            await CommentRepository.touchThread(db, editor.workspaceId, thread.id, new Date(), false);
            inserted.open();
            await gate.promise;
            return c.id;
        });
        await inserted.promise;
        const deletion = deleteComment(owner, bookId, thread.comments[0].id);
        await untilSomebodyWaitsOnALock();
        gate.open();
        const replyId = await reply;
        const outcome = await deletion;

        expect(outcome.threadDeleted).toBe(false);
        expect(await prisma.commentThread.count({ where: { id: thread.id } })).toBe(1);
        expect(await prisma.comment.findMany({ where: { threadId: thread.id }, select: { id: true } })).toEqual([{ id: replyId }]);
    });

    it('a reply to a thread whose last comment is being deleted is a 404, and writes nothing', async () => {
        const thread = await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Going.' });
        const deleted = latch();
        const gate = latch();
        // The deletion in flight: the comment and its emptied thread gone, not yet committed.
        const deletion = runInWorkspaceContext(owner, async (db) => {
            await CommentRepository.deleteComment(db, owner.workspaceId, thread.comments[0].id);
            await db.commentThread.deleteMany({ where: { id: thread.id, workspaceId: owner.workspaceId } });
            deleted.open();
            await gate.promise;
        });
        await deleted.promise;
        const replying = statusOf(addComment(editor, bookId, thread.id, 'Too late.'));
        await untilSomebodyWaitsOnALock();
        gate.open();
        await deletion;

        expect(await replying).toBe(404);
        expect(await prisma.comment.count({ where: { threadId: thread.id } })).toBe(0);
        expect(await prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'COMMENT_ADDED', actorUserId: editor.userId } })).toBe(0);
    });
});
