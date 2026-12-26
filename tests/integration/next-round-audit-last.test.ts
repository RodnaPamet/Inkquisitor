/**
 * AUDIT LAST in `nextRound` (A-20): the author's "go on" (`goOn: true`) is recorded only AFTER the editor round has
 * taken the book's question lock (and the month's usage row). The audit lock is held to commit, and every round,
 * rephrase and editor-round persist takes the book's question lock and the usage row BEFORE appending its own audit row;
 * written first, the "go on" row held the audit lock while it waited on the question lock, and a concurrent persist
 * holding that lock and waiting on the audit lock deadlocked with it (40P01).
 *
 * The test holds the book's question lock in a transaction of its own, lets `nextRound` run until it waits on that lock,
 * and then asks — without waiting — whether the workspace's audit lock is free. It is, because nothing has been audited
 * yet. Counted, never timed: the wait is for a lock to be requested, and the verdict is the lock's state.
 */
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { EditorQuestionRepository } from '@/app-layer/repositories/collaboration.repository';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { closeRound, getInterview, nextRound, startInterview } from '@/app-layer/usecases/interviews';
import { plainLine } from '@/lib/bible/text';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

/** Wait until some transaction of this database waits on an advisory lock (bounded: a lock that is never asked for fails). */
async function untilAnAdvisoryLockIsAwaited(): Promise<void> {
    for (let i = 0; i < 2_000; i++) {
        const [row] = await prisma.$queryRaw<Array<{ n: number }>>`
            SELECT count(*)::int AS n FROM pg_locks l JOIN pg_database d ON d.oid = l.database
             WHERE l.locktype = 'advisory' AND NOT l.granted AND d.datname = current_database()`;
        if (row.n > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('nextRound never waited on the book’s question lock');
}

describe('nextRound with goOn (A-20)', () => {
    it('holds no audit lock while the editor round waits on the book’s question lock, and records the "go on" once it has its locks', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Audit last' })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const started = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, deps);
        const sessionId = started.session.id;
        // An editor's question waits in the queue (so the close does not end the session, and the next round is the
        // editor round: no model call).
        await runInWorkspaceContext(ctx, (db) =>
            EditorQuestionRepository.create(db, {
                workspaceId: ctx.workspaceId,
                bookId,
                sessionId,
                elementId,
                fieldKey: 'wound',
                text: plainLine('What does Ilse refuse to forgive?'),
                dedupeTokens: ['audit', 'last'],
                askedById: ctx.userId,
            }),
        );
        const open = await getInterview(ctx, bookId, sessionId);
        await closeRound(ctx, bookId, sessionId, String(open.round!.number), { skipUnanswered: true });

        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        let acquired!: () => void;
        const held = new Promise<void>((resolve) => (acquired = resolve));
        let auditLockFree: boolean | null = null;
        // A concurrent persist of the same book: it holds the book's question lock and then appends to the audit chain.
        const persist = prisma.$transaction(
            async (tx) => {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'interview-book-questions:' + bookId}))`;
                acquired();
                await released;
                const [row] = await tx.$queryRaw<Array<{ free: boolean }>>`SELECT pg_try_advisory_xact_lock(hashtext(${'audit:' + ctx.workspaceId})) AS free`;
                auditLockFree = row.free;
            },
            { timeout: 60_000, maxWait: 60_000 },
        );
        await held;
        const next = nextRound(ctx, bookId, sessionId, deps, { goOn: true });
        await untilAnAdvisoryLockIsAwaited();
        release();
        await persist;
        const view = await next;

        expect(auditLockFree).toBe(true);
        // The round went ahead, and the author's choice is on the session and in the trail.
        expect(view.round!.questions).toEqual([expect.objectContaining({ editorAsked: true })]);
        const session = await prisma.interviewSession.findUniqueOrThrow({ where: { id: sessionId }, select: { minorAccepted: true } });
        expect(session.minorAccepted).toBe(true);
        expect(await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId, action: 'INTERVIEW_MINOR_ACCEPTED', entityId: sessionId } })).toBe(1);
    });
});
