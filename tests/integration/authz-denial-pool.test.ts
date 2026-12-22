/**
 * An authorization denial found inside a usecase's transaction needs no second pooled connection (the whole-repository
 * audit's A-120).
 *
 * A denial's AUTHZ_DENIED row is written in a transaction of its own (`denyPermission` → `logEvent` without `{ db }`),
 * so it survives the refusal's rollback. Awaited from INSIDE the usecase's transaction, that write waited for a second
 * connection while the transaction held the first: on a pool the refusals had filled (ten requests against somebody
 * else's comment) every request in the process waited, and each refusal ended a 500 with no row. So the refusal is
 * thrown out of the transaction and recorded once it has rolled back. This runs every such refusal — editing and
 * deleting somebody else's comment, withdrawing somebody else's editor question — on the application's own client
 * narrowed to ONE connection, all at once: each must be the audited 403, and change nothing.
 */
import { randomUUID } from 'node:crypto';

jest.mock('@/lib/db', () => {
    const actual = jest.requireActual('@/lib/db');
    const database = actual.createDatabase(process.env.DATABASE_URL, { poolMax: 1 });
    let on = false;
    // Accessors defined on the module object itself: an object literal's getters would be read once, as values, by
    // the spread's down-levelled `Object.assign`.
    return Object.defineProperties(
        { ...actual, oneConnectionDatabase: { database, use: (next: boolean) => (on = next) } },
        {
            __esModule: { value: true },
            prisma: { enumerable: true, get: () => (on ? database.client : actual.prisma) },
            workspaceKeys: { enumerable: true, get: () => (on ? database.keys : actual.workspaceKeys) },
        },
    );
});

import * as dbModule from '@/lib/db';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { memberContext } from '@/app-layer/member-context';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { createThread, deleteComment, editComment, listThreads } from '@/app-layer/usecases/comments';
import { listEditorQuestions, queueEditorQuestion, withdrawEditorQuestion } from '@/app-layer/usecases/editor-questions';
import { startInterview } from '@/app-layer/usecases/interviews';
import type { CollaboratorKind } from '@/lib/collaboration/vocabulary';
import type { Database } from '@/lib/db';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

const oneConnection = (dbModule as unknown as { oneConnectionDatabase: { database: Database; use(on: boolean): void } }).oneConnectionDatabase;
const narrow = oneConnection.database;
const prisma = () => dbModule.prisma;

afterAll(async () => {
    oneConnection.use(false);
    await Promise.all([narrow.client.$disconnect(), dbModule.prisma.$disconnect()]);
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

async function inviteAndAccept(owner: WorkspaceRequestContext, kind: CollaboratorKind, bookIds: string[]): Promise<WorkspaceRequestContext> {
    const email = uniqueEmail(kind.toLowerCase());
    const account = await createAccount({ email, name: `${kind} person` });
    const { link } = await createInvite(owner, { email, kind, bookIds }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
    const m = await prisma().workspaceMembership.findFirstOrThrow({
        where: { workspaceId: owner.workspaceId, userId: account.userId },
        select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
    });
    return memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
}

const deniedRows = (ctx: WorkspaceRequestContext) => prisma().auditLog.count({ where: { workspaceId: ctx.workspaceId, action: 'AUTHZ_DENIED', actorUserId: ctx.userId } });

it('refusing somebody else’s comment edit, comment deletion and editor-question withdrawal, all at once on a one-connection pool, is each the audited 403', async () => {
    const owner = workspaceCtx(await createAccount());
    const bookId = (await createBook(owner, { title: 'One Line' })).id;
    const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
    const editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
    const otherEditor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
    const thread = await createThread(owner, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Is she older?' });
    const ownersComment = thread.comments[0].id;
    const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
    const sessionId = (await startInterview(owner, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, deps)).session.id;
    const question = await queueEditorQuestion(editor, bookId, sessionId, { elementId, fieldKey: 'wound', text: 'What does Ilse refuse to forgive?' });
    const before = { editor: await deniedRows(editor), otherEditor: await deniedRows(otherEditor) };

    // Every key resolved again on the narrow client, inside the run: the usecases' own connection is the only one.
    narrow.keys.clear();
    oneConnection.use(true);
    let statuses: number[];
    try {
        statuses = await Promise.all([
            statusOf(editComment(editor, bookId, ownersComment, 'Mine now')),
            statusOf(deleteComment(editor, bookId, ownersComment)),
            statusOf(withdrawEditorQuestion(otherEditor, bookId, sessionId, question.id)),
        ]);
    } finally {
        oneConnection.use(false);
    }

    expect(statuses).toEqual([403, 403, 403]);
    // Each refusal recorded, and nothing changed.
    expect((await deniedRows(editor)) - before.editor).toBe(2);
    expect((await deniedRows(otherEditor)) - before.otherEditor).toBe(1);
    const [stillThere] = (await listThreads(owner, bookId, { type: 'ELEMENT', id: elementId })).threads;
    expect(stillThere.comments.map((c) => ({ id: c.id, body: c.body, edited: c.edited }))).toEqual([{ id: ownersComment, body: 'Is she older?', edited: false }]);
    expect((await listEditorQuestions(owner, bookId, sessionId)).questions.map((q) => q.status)).toEqual(['QUEUED']);
});
