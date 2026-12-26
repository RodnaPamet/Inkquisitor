/**
 * Comment threads under load and under concurrency (Phase 7.3, D46; the whole-repository audit's A-6, A-7 and A-8),
 * against the real database:
 *
 *   - a thread shows its NEWEST comments, read PER THREAD: one long thread never takes the other threads' comments
 *     away (A-6), a reply just posted is in the answer (A-6), and a flooded thread contributes at most one more than is
 *     shown to the read, whatever it holds (A-7);
 *   - a listing reads ONE budget across all its threads (A-7): a book of a hundred full threads reads and decrypts at
 *     most `COMMENTS_PER_LISTING_MAX` + one a thread, counted, and a short thread among them is still shown whole;
 *   - a thread holds at most `COMMENTS_PER_THREAD_MAX`: a reply to a full thread is refused 409 THREAD_FULL and writes
 *     nothing, counted under the thread's row lock, so two replies racing for the last place give one comment (A-7);
 *   - a reply and the deletion of a thread's last comment are serialised on the thread's row (A-8): a reply being
 *     written when the last comment goes keeps the thread and itself, and a reply to a thread whose last comment is
 *     being deleted is the 404 a missing thread gets, never a foreign-key 500;
 *   - the workspace OWNER deletes anyone's comment, audited as the OWNER's act with no word of it, and edits only its
 *     own; nobody else — a full EDITOR, a co-author, an editor — deletes somebody else's, and another workspace's
 *     OWNER reaches nothing; each comment says whether the viewer may delete it; and the writer's edit waiting on a
 *     comment the OWNER is deleting is a 404 once the deletion commits, with no COMMENT_EDITED row (owner decision
 *     2026-12-22);
 *   - a book holds at most `COMMENT_THREADS_PER_BOOK_MAX` threads: a new one past it is refused 409 BOOK_THREADS_FULL
 *     and writes nothing, counted under the book's thread lock, so two threads racing for the last place give one
 *     (owner decision 2026-12-22).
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
import { addComment, createThread, deleteComment, editComment, listThreads } from '@/app-layer/usecases/comments';
import {
    COMMENT_THREADS_PER_BOOK_MAX,
    COMMENTS_PER_LISTING_MAX,
    COMMENTS_PER_THREAD_MAX,
    THREADS_PER_BOOK_LIST_MAX,
    THREADS_PER_SUBJECT_MAX,
    type CollaboratorKind,
} from '@/lib/collaboration/vocabulary';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { addMember, createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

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

async function editorOf(owner: WorkspaceRequestContext, bookId: string, kind: CollaboratorKind = 'EDITOR'): Promise<WorkspaceRequestContext> {
    const email = uniqueEmail(kind.toLowerCase());
    const account = await createAccount({ email });
    const { link } = await createInvite(owner, { email, kind, bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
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

        // The long thread (written past the cap before it existed) is full: a reply is refused and writes nothing.
        expect(await statusOf(addComment(owner, bookId, flooded.id, 'One more.'))).toBe(409);
        expect(await prisma.comment.count({ where: { threadId: flooded.id } })).toBe(seeded + 1);

        // The book's comments page reads them the same way.
        const onBook = (await listThreads(owner, bookId, null)).threads;
        expect(onBook.find((t) => t.id === quiet.id)!.comments).toHaveLength(3);
        expect(onBook.find((t) => t.id === flooded.id)!.comments.at(-1)!.body).toBe(`Seeded ${seeded}`);
    });

    it('the reply that fills a thread is in its answer, and the next is refused THREAD_FULL with nothing written', async () => {
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Oskar' })).id;
        const thread = await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Who is he?' });
        await seedComments(owner, bookId, thread.id, COMMENTS_PER_THREAD_MAX - 2, new Date('2026-02-01T00:00:00Z'));

        const filled = await addComment(owner, bookId, thread.id, 'The last place.');
        expect(filled.commentCount).toBe(COMMENTS_PER_THREAD_MAX);
        expect(filled.comments).toHaveLength(COMMENTS_PER_THREAD_MAX);
        expect(filled.comments.at(-1)!.body).toBe('The last place.');
        expect(filled.truncated).toBe(false);

        const audited = () => prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'COMMENT_ADDED', entityType: 'Comment' } });
        const before = await audited();
        const refusal = await addComment(owner, bookId, thread.id, 'No room.').catch((err: unknown) => err as { status?: number; details?: { reason?: string } });
        expect(refusal).toMatchObject({ status: 409, details: { reason: 'THREAD_FULL', max: COMMENTS_PER_THREAD_MAX } });
        expect(await prisma.comment.count({ where: { threadId: thread.id } })).toBe(COMMENTS_PER_THREAD_MAX);
        expect(await audited()).toBe(before);
    });

    it('two replies racing for a thread’s last place give one comment: the count is made under the thread’s lock', async () => {
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Nell' })).id;
        const thread = await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Where now?' });
        await seedComments(owner, bookId, thread.id, COMMENTS_PER_THREAD_MAX - 2, new Date('2026-03-01T00:00:00Z'));
        const written = latch();
        const gate = latch();
        // The first reply in flight: the thread locked as a reply locks it, the last place taken, not yet committed.
        const first = runInWorkspaceContext(owner, async (db) => {
            expect(await CommentRepository.lockThreadForReply(db, owner.workspaceId, bookId, thread.id)).toBe(true);
            await CommentRepository.createComment(db, { workspaceId: owner.workspaceId, bookId, threadId: thread.id, authorId: owner.userId, body: 'First in.' });
            written.open();
            await gate.promise;
        });
        await written.promise;
        const second = statusOf(addComment(owner, bookId, thread.id, 'Second in.'));
        await untilSomebodyWaitsOnALock();
        gate.open();
        await first;

        expect(await second).toBe(409);
        expect(await prisma.comment.count({ where: { threadId: thread.id } })).toBe(COMMENTS_PER_THREAD_MAX);
    });
});

describe('a listing reads one budget across its threads (A-7)', () => {
    let owner: WorkspaceRequestContext;
    let bookId: string;
    let elementId: string;
    let quietId: string;
    let fullIds: string[];

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookId = (await createBook(owner, { title: 'Crowded' })).id;
        elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Mara' })).id;
        // A book's page of threads, every one full but one, all on one subject: twenty thousand comments.
        fullIds = [];
        for (let i = 0; i < THREADS_PER_BOOK_LIST_MAX - 1; i++) {
            const thread = await runInWorkspaceContext(owner, (db) =>
                CommentRepository.createThread(db, { workspaceId: owner.workspaceId, bookId, subjectType: 'ELEMENT', column: 'elementId', subjectId: elementId, createdById: owner.userId }),
            );
            await seedComments(owner, bookId, thread.id, COMMENTS_PER_THREAD_MAX, new Date(Date.UTC(2026, 0, 1) + i * 86_400_000));
            fullIds.push(thread.id);
        }
        // The quiet thread is the newest activity, so it leads both listings.
        quietId = (await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Is she real?' })).id;
        await addComment(owner, bookId, quietId, 'In a way.');
        await addComment(owner, bookId, quietId, 'Ask the river.');
    });

    async function readCounted(subject: { type: 'ELEMENT'; id: string } | null) {
        const listing = jest.spyOn(CommentRepository, 'listComments');
        try {
            const result = await listThreads(owner, bookId, subject);
            const reads = await Promise.all(listing.mock.results.map((r) => r.value as Promise<Array<{ threadId: string }>>));
            return { result, rows: reads.flat() };
        } finally {
            listing.mockRestore();
        }
    }

    it('the book’s page reads at most the budget and one a thread, shows every thread, and the quiet one whole', async () => {
        const { result, rows } = await readCounted(null);
        expect(result.threads).toHaveLength(THREADS_PER_BOOK_LIST_MAX);
        expect(result.truncated).toBe(false);
        // The work, counted: twenty thousand comments are held; the page decrypts at most the budget and one a thread.
        expect(rows.length).toBeLessThanOrEqual(COMMENTS_PER_LISTING_MAX + THREADS_PER_BOOK_LIST_MAX);
        const shown = result.threads.reduce((n, t) => n + t.comments.length, 0);
        expect(shown).toBeLessThanOrEqual(COMMENTS_PER_LISTING_MAX);

        const quiet = result.threads.find((t) => t.id === quietId)!;
        expect(quiet.comments.map((c) => c.body)).toEqual(['Is she real?', 'In a way.', 'Ask the river.']);
        expect(quiet.truncated).toBe(false);
        const floor = Math.floor(COMMENTS_PER_LISTING_MAX / THREADS_PER_BOOK_LIST_MAX);
        for (const id of fullIds) {
            const t = result.threads.find((x) => x.id === id)!;
            expect(t.commentCount).toBe(COMMENTS_PER_THREAD_MAX);
            expect(t.truncated).toBe(true);
            expect(t.comments.length).toBeGreaterThanOrEqual(floor);
            // Its newest are the ones shown.
            expect(t.comments.at(-1)!.body).toBe(`Seeded ${COMMENTS_PER_THREAD_MAX}`);
        }
    });

    it('the subject’s panel reads at most the budget and one a thread too', async () => {
        const { result, rows } = await readCounted({ type: 'ELEMENT', id: elementId });
        expect(result.threads).toHaveLength(THREADS_PER_SUBJECT_MAX);
        expect(result.truncated).toBe(true);
        expect(rows.length).toBeLessThanOrEqual(COMMENTS_PER_LISTING_MAX + THREADS_PER_SUBJECT_MAX);
        expect(result.threads.find((t) => t.id === quietId)!.comments).toHaveLength(3);
        for (const t of result.threads.filter((x) => x.id !== quietId)) {
            expect(t.truncated).toBe(true);
            expect(t.comments.length).toBeGreaterThanOrEqual(Math.floor(COMMENTS_PER_LISTING_MAX / THREADS_PER_SUBJECT_MAX));
        }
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

const statusAndReason = async (p: Promise<unknown>) => {
    try {
        await p;
        return { status: 200, reason: null };
    } catch (err) {
        const e = err as { status?: number; details?: { reason?: string } };
        return { status: e.status ?? 500, reason: e.details?.reason ?? null };
    }
};

describe('the workspace OWNER deletes any comment; edits stay the writer’s (owner decision 2026-12-22)', () => {
    let owner: WorkspaceRequestContext;
    let bookId: string;
    let elementId: string;
    let editor: WorkspaceRequestContext;
    let coAuthor: WorkspaceRequestContext;
    let fullEditor: WorkspaceRequestContext;

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        bookId = (await createBook(owner, { title: 'Moderated' })).id;
        elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Wren' })).id;
        editor = await editorOf(owner, bookId, 'EDITOR');
        coAuthor = await editorOf(owner, bookId, 'CO_AUTHOR');
        // A full member on the EDITOR role (no collaborator kind): it edits the book, and still deletes only its own.
        const member = await createAccount();
        await addMember(owner.workspaceId, member.userId, 'EDITOR');
        fullEditor = memberContext({ requestId: randomUUID(), userId: member.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, { role: 'EDITOR', collaboratorKind: null });
    });

    const denials = (ctx: WorkspaceRequestContext) =>
        prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'AUTHZ_DENIED', actorUserId: ctx.userId }, select: { id: true, detailsJson: true } });

    it('each comment says whether its viewer may delete it: the writer its own, the OWNER every one, nobody else another’s', async () => {
        const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Is she the eldest?' });
        await addComment(coAuthor, bookId, thread.id, 'The second.');
        const read = async (ctx: WorkspaceRequestContext) => {
            const [view] = (await listThreads(ctx, bookId, { type: 'ELEMENT', id: elementId })).threads.filter((t) => t.id === thread.id);
            return view.comments.map((c) => ({ mine: c.mine, canDelete: c.canDelete }));
        };
        expect(await read(owner)).toEqual([
            { mine: false, canDelete: true },
            { mine: false, canDelete: true },
        ]);
        expect(await read(editor)).toEqual([
            { mine: true, canDelete: true },
            { mine: false, canDelete: false },
        ]);
        expect(await read(coAuthor)).toEqual([
            { mine: false, canDelete: false },
            { mine: true, canDelete: true },
        ]);
        expect(await read(fullEditor)).toEqual([
            { mine: false, canDelete: false },
            { mine: false, canDelete: false },
        ]);
    });

    it('a co-author, an editor and a full EDITOR are refused somebody else’s comment, audited, and nothing goes', async () => {
        const thread = await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Does she swim?' });
        const editorsReply = (await addComment(editor, bookId, thread.id, 'Badly.')).comments.at(-1)!.id;
        const ownersComment = thread.comments[0].id;
        for (const [ctx, commentId] of [
            [coAuthor, ownersComment],
            [coAuthor, editorsReply],
            [fullEditor, ownersComment],
            [editor, ownersComment],
        ] as const) {
            const before = new Set((await denials(ctx)).map((d) => d.id));
            expect(await statusOf(deleteComment(ctx, bookId, commentId))).toBe(403);
            const added = (await denials(ctx)).filter((d) => !before.has(d.id));
            // The one refusal, recorded as the key it lacked: deleting somebody else's comment is the OWNER's.
            expect(added.map((d) => d.detailsJson)).toEqual([expect.objectContaining({ permission: 'comments.moderate' })]);
        }
        expect(await prisma.comment.count({ where: { threadId: thread.id } })).toBe(2);
    });

    it('the OWNER deletes an editor’s comment: audited as the OWNER’s act, naming the writer by id, without its words', async () => {
        const words = `A remark worth taking back ${randomUUID()}`;
        const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: words });
        const commentId = thread.comments[0].id;
        // Edits stay the writer's alone, the OWNER's included.
        expect(await statusOf(editComment(owner, bookId, commentId, 'Rewritten by the owner.'))).toBe(403);

        expect(await deleteComment(owner, bookId, commentId)).toEqual({ id: commentId, threadDeleted: true });
        expect(await prisma.comment.count({ where: { id: commentId } })).toBe(0);
        expect(await prisma.commentThread.count({ where: { id: thread.id } })).toBe(0);
        const row = await prisma.auditLog.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, action: 'COMMENT_DELETED', entityId: commentId }, select: { actorUserId: true, detailsJson: true } });
        expect(row.actorUserId).toBe(owner.userId);
        expect(row.detailsJson).toEqual({ bookId, threadId: thread.id, threadDeleted: true, deletedAs: 'OWNER', authorId: editor.userId });
        expect(JSON.stringify(row)).not.toContain('worth taking back');
    });

    it('a writer’s own deletion is audited as the writer’s, the OWNER deleting its own comment included', async () => {
        for (const ctx of [editor, owner]) {
            const thread = await createThread(ctx, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Never mind.' });
            const commentId = thread.comments[0].id;
            await deleteComment(ctx, bookId, commentId);
            const row = await prisma.auditLog.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, action: 'COMMENT_DELETED', entityId: commentId }, select: { detailsJson: true } });
            expect(row.detailsJson).toEqual({ bookId, threadId: thread.id, threadDeleted: true, deletedAs: 'WRITER' });
        }
    });

    it('an edit waiting on a comment the OWNER is deleting is a 404 once the deletion commits, and records nothing', async () => {
        // Both shapes: the comment goes alone (another stays in its thread), and the comment goes with its thread.
        for (const threadGoesToo of [false, true]) {
            const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'A remark to reword.' });
            const commentId = thread.comments[0].id;
            if (!threadGoesToo) await addComment(owner, bookId, thread.id, 'An answer that stays.');
            const deleted = latch();
            const gate = latch();
            // The OWNER's deletion in flight, as deleteComment makes it: the thread's row, the comment, an emptied
            // thread; not yet committed.
            const deletion = runInWorkspaceContext(owner, async (db) => {
                await CommentRepository.lockThreadForDelete(db, owner.workspaceId, thread.id);
                await CommentRepository.deleteComment(db, owner.workspaceId, commentId);
                await CommentRepository.deleteThreadIfEmpty(db, owner.workspaceId, thread.id);
                deleted.open();
                await gate.promise;
            });
            await deleted.promise;
            // The writer's edit reads the comment (still committed) and waits on its row for the deletion.
            const editing = statusOf(editComment(editor, bookId, commentId, 'Reworded, too late.'));
            await untilSomebodyWaitsOnALock();
            gate.open();
            await deletion;

            expect(await editing).toBe(404);
            expect(await prisma.comment.count({ where: { id: commentId } })).toBe(0);
            expect(await prisma.commentThread.count({ where: { id: thread.id } })).toBe(threadGoesToo ? 0 : 1);
            expect(await prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'COMMENT_EDITED', entityId: commentId } })).toBe(0);
        }
    });

    it('a deletion waiting on a comment another is deleting is a 404 once that commits, records nothing, and keeps the thread', async () => {
        // Both ways round: the OWNER's deletion in flight with the writer's waiting, and the writer's with the OWNER's
        // (whose row would have named the writer). The thread keeps another comment, so the waiter finds its thread and
        // not its comment.
        for (const [first, waiter] of [
            [owner, editor],
            [editor, owner],
        ] as const) {
            const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'A remark both want gone.' });
            const commentId = thread.comments[0].id;
            await addComment(owner, bookId, thread.id, 'An answer that stays.');
            const deleted = latch();
            const gate = latch();
            // The first deletion in flight, as deleteComment makes it: the thread's row, the comment, the emptiness
            // check (the thread stays); not yet committed.
            const deletion = runInWorkspaceContext(first, async (db) => {
                await CommentRepository.lockThreadForDelete(db, first.workspaceId, thread.id);
                await CommentRepository.deleteComment(db, first.workspaceId, commentId);
                await CommentRepository.deleteThreadIfEmpty(db, first.workspaceId, thread.id);
                deleted.open();
                await gate.promise;
            });
            await deleted.promise;
            // The waiter reads the comment (still committed) and waits on the thread's row for the first deletion.
            const deleting = statusOf(deleteComment(waiter, bookId, commentId));
            await untilSomebodyWaitsOnALock();
            gate.open();
            await deletion;

            expect(await deleting).toBe(404);
            expect(await prisma.comment.count({ where: { id: commentId } })).toBe(0);
            expect(await prisma.commentThread.count({ where: { id: thread.id } })).toBe(1);
            expect(await prisma.comment.count({ where: { threadId: thread.id } })).toBe(1);
            expect(await prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'COMMENT_DELETED', entityId: commentId, actorUserId: waiter.userId } })).toBe(0);
        }
    });

    it('another workspace’s OWNER reaches no comment of this one', async () => {
        const stranger = workspaceCtx(await createAccount());
        const theirBook = (await createBook(stranger, { title: 'Elsewhere' })).id;
        const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Ours.' });
        const commentId = thread.comments[0].id;
        // This book through their workspace, and the comment through their own book: both the 404 of a missing one.
        expect(await statusOf(deleteComment(stranger, bookId, commentId))).toBe(404);
        expect(await statusOf(deleteComment(stranger, theirBook, commentId))).toBe(404);
        expect(await prisma.comment.count({ where: { id: commentId } })).toBe(1);
        expect(await prisma.auditLog.count({ where: { workspaceId: stranger.workspaceId, action: 'COMMENT_DELETED' } })).toBe(0);
    });
});

describe('a book holds at most COMMENT_THREADS_PER_BOOK_MAX threads (owner decision 2026-12-22)', () => {
    /** A book holding `count` threads (no comments: the count is the cap's), all on one element. */
    async function bookWithThreads(count: number) {
        const owner = workspaceCtx(await createAccount());
        const bookId = (await createBook(owner, { title: 'Busy Margins' })).id;
        const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Tam' })).id;
        await runInWorkspaceContext(owner, (db) =>
            db.commentThread.createMany({ data: Array.from({ length: count }, () => ({ workspaceId: owner.workspaceId, bookId, subjectType: 'ELEMENT', elementId, createdById: owner.userId })) }),
        );
        return { owner, bookId, elementId, subject: { type: 'ELEMENT' as const, id: elementId } };
    }

    it('the thread that fills the book is written; the next is refused BOOK_THREADS_FULL with nothing written; a thread deleted makes room', async () => {
        const { owner, bookId, subject } = await bookWithThreads(COMMENT_THREADS_PER_BOOK_MAX - 1);
        const last = await createThread(owner, bookId, { subject, body: 'The last place.' });
        expect(await prisma.commentThread.count({ where: { bookId } })).toBe(COMMENT_THREADS_PER_BOOK_MAX);

        const audited = () => prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'COMMENT_THREAD_CREATED' } });
        const before = await audited();
        const refusal = await createThread(owner, bookId, { subject, body: 'No room.' }).catch((err: unknown) => err as { status?: number; details?: { reason?: string; max?: number } });
        expect(refusal).toMatchObject({ status: 409, details: { reason: 'BOOK_THREADS_FULL', max: COMMENT_THREADS_PER_BOOK_MAX } });
        expect(await prisma.commentThread.count({ where: { bookId } })).toBe(COMMENT_THREADS_PER_BOOK_MAX);
        expect(await prisma.comment.count({ where: { bookId } })).toBe(1);
        expect(await audited()).toBe(before);

        // A reply to a thread of the full book is still taken: the book's cap is on new threads.
        expect((await addComment(owner, bookId, last.id, 'Still talking.')).commentCount).toBe(2);
        // The last comment of a thread deleted takes the thread with it, which makes room for a new one.
        for (const c of (await listThreads(owner, bookId, subject)).threads.find((t) => t.id === last.id)!.comments) await deleteComment(owner, bookId, c.id);
        expect((await createThread(owner, bookId, { subject, body: 'Room again.' })).comments).toHaveLength(1);
        expect(await prisma.commentThread.count({ where: { bookId } })).toBe(COMMENT_THREADS_PER_BOOK_MAX);
    });

    it('two threads racing for the book’s last place give one: the count is made under the book’s thread lock', async () => {
        const { owner, bookId, elementId, subject } = await bookWithThreads(COMMENT_THREADS_PER_BOOK_MAX - 1);
        const written = latch();
        const gate = latch();
        // The first thread in flight: the book's thread lock taken as a new thread takes it, the last place written, not
        // yet committed.
        const first = runInWorkspaceContext(owner, async (db) => {
            await CommentRepository.lockBookThreads(db, bookId);
            await CommentRepository.createThread(db, { workspaceId: owner.workspaceId, bookId, subjectType: 'ELEMENT', column: 'elementId', subjectId: elementId, createdById: owner.userId });
            written.open();
            await gate.promise;
        });
        await written.promise;
        const second = statusAndReason(createThread(owner, bookId, { subject, body: 'Second in.' }));
        await untilSomebodyWaitsOnAnAdvisoryLock();
        gate.open();
        await first;

        expect(await second).toEqual({ status: 409, reason: 'BOOK_THREADS_FULL' });
        expect(await prisma.commentThread.count({ where: { bookId } })).toBe(COMMENT_THREADS_PER_BOOK_MAX);
        expect(await prisma.comment.count({ where: { bookId } })).toBe(0);
    });
});

/** Wait until a statement in this database waits on an advisory lock (bounded: a case that never blocks fails). */
async function untilSomebodyWaitsOnAnAdvisoryLock(): Promise<void> {
    for (let i = 0; i < 400; i++) {
        const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>`
            SELECT count(*)::int AS "n" FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock' AND wait_event = 'advisory'`;
        if (n > 0) return;
        await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('No transaction waited on an advisory lock.');
}
