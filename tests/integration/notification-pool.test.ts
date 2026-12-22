/**
 * A notification is written in its act's transaction WITHOUT a second pooled connection (issue #110, the review's
 * notifications/U-1).
 *
 * Who still reaches a book is read outside row-level security (a collaborator's own transaction sees only its own book
 * grants). Read from INSIDE the act's transaction, that bypass waited for a second connection while the transaction
 * held the first: a pool the acts had filled waited until every transaction timed out. So it is read before the
 * transaction opens. This runs the three acts that tell somebody, on the application's own client narrowed to ONE
 * connection, all at once: a comment's new thread, a collaborator's reply to another collaborator's thread (the case
 * that needs the read), and an answer to an editor question. Every one must finish, and tell whom it should.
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
import { addComment, createThread } from '@/app-layer/usecases/comments';
import { queueEditorQuestion } from '@/app-layer/usecases/editor-questions';
import { closeRound, getInterview, nextRound, startInterview } from '@/app-layer/usecases/interviews';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { listNotifications } from '@/app-layer/usecases/notifications';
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

async function contextOf(owner: WorkspaceRequestContext, userId: string): Promise<WorkspaceRequestContext> {
    const m = await prisma().workspaceMembership.findFirstOrThrow({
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

it('a comment, a collaborator’s reply and an editor question’s answer each tell their people on a one-connection pool, all at once', async () => {
    const owner = workspaceCtx(await createAccount());
    const bookId = (await createBook(owner, { title: 'One Line' })).id;
    const elementId = (await createElement(owner, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
    const editor = await inviteAndAccept(owner, 'EDITOR', [bookId]);
    const beta = await inviteAndAccept(owner, 'BETA_READER', [bookId]);
    // The editor's thread, so the beta reader's reply must find that the editor (another collaborator) reaches the book.
    const thread = await createThread(editor, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'Is she older?' });

    // An editor question asked in a round of the owner's interview.
    const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
    const sessionId = (await startInterview(owner, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, deps)).session.id;
    await queueEditorQuestion(editor, bookId, sessionId, { elementId, fieldKey: 'wound', text: 'What does Ilse refuse to forgive?' });
    let view = await getInterview(owner, bookId, sessionId);
    await closeRound(owner, bookId, sessionId, String(view.round!.number), { skipUnanswered: true });
    view = await nextRound(owner, bookId, sessionId, deps);
    const [asked] = view.round!.questions;
    expect(asked.editorAsked).toBe(true);

    const before = { owner: (await kindsOf(owner)).length, editor: (await kindsOf(editor)).length };

    // Every key resolved again on the narrow client, inside the run: the acts' own connection is the only one.
    narrow.keys.clear();
    oneConnection.use(true);
    try {
        await Promise.all([
            createThread(beta, bookId, { subject: { type: 'ELEMENT', id: elementId }, body: 'A thought.' }),
            addComment(beta, bookId, thread.id, 'I wondered too.'),
            answerQuestion(owner, bookId, sessionId, asked.id, { text: 'Her brother sold the farm.' }),
        ]);
    } finally {
        oneConnection.use(false);
    }

    // The owner: the new thread and the reply. The editor: the reply on its thread and its question answered.
    expect((await kindsOf(owner)).length - before.owner).toBe(2);
    const editorKinds = await kindsOf(editor);
    expect(editorKinds.length - before.editor).toBe(2);
    expect(editorKinds).toEqual(expect.arrayContaining(['COMMENT', 'EDITOR_QUESTION_ANSWERED']));
    // The beta reader wrote both; nobody is told of their own act.
    expect(await kindsOf(beta)).toEqual([]);
});
