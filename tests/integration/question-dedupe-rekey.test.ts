/**
 * #43 item 1 (owner decision 2026-12-18): a question's dedupe key is keyed per workspace, and the
 * `question-dedupe-rekey` job keys every row written under another key again. Against a real PostgreSQL.
 *
 *   - a round stores the key the rekey would compute for the same row (the job rebuilds the tokens the round hashed);
 *   - the same question in two workspaces stores two different keys;
 *   - rows under the deployment-wide key of before (`dedupeKeyId` NULL) are re-keyed back to exactly the round's key,
 *     a second tick writes nothing, and a tick's bound leaves the rest for the next;
 *   - after the rekey the book's repetition gate still finds the repeats a model offers;
 *   - a queued editor question is re-keyed too.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { startInterview, stopInterview } from '@/app-layer/usecases/interviews';
import { executeQuestionDedupeRekey, rekeyTokens } from '@/app-layer/usecases/question-dedupe-rekey';
import { EditorQuestionRepository } from '@/app-layer/repositories/collaboration.repository';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { questionDedupeKey, questionDedupeKeyId } from '@/lib/interview/dedupe-key';
import { bookRepetition } from '@/lib/interview/repetition';
import { deriveSubkey } from '@/lib/security/encryption';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const NAME = 'Odile Varga';

async function bookWithQuestions() {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const bookId = (await createBook(ctx, { title: 'The Same River' })).id;
    const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: NAME })).id;
    const generator = fakeGenerator();
    const view = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, { generator, embedder: stubQuestionEmbedder });
    if (view.session.status === 'ACTIVE') await stopInterview(ctx, bookId, view.session.id);
    return { ctx, bookId, elementId, sessionId: view.session.id, generator };
}

/** The book's questions read in the workspace's context (their text decrypted). */
function readQuestions(ctx: ReturnType<typeof workspaceCtx>, bookId: string) {
    return runInWorkspaceContext(ctx, (db) =>
        db.question.findMany({ where: { workspaceId: ctx.workspaceId, bookId }, select: { id: true, text: true, dedupeKey: true, dedupeKeyId: true }, orderBy: { id: 'asc' }, take: 500 }),
    );
}

const legacyKey = (tokens: readonly string[]) => createHmac('sha256', deriveSubkey('inkquisitor-question-dedupe-key/1')).update(tokens.join(' '), 'utf8').digest('hex');

it('a round stores its workspace’s key, which the rekey recomputes exactly; another workspace stores another key', async () => {
    const a = await bookWithQuestions();
    const b = await bookWithQuestions();
    const rowsA = await readQuestions(a.ctx, a.bookId);
    const rowsB = await readQuestions(b.ctx, b.bookId);
    expect(rowsA.length).toBeGreaterThan(0);
    for (const r of rowsA) {
        expect(r.dedupeKeyId).toBe(questionDedupeKeyId(a.ctx.workspaceId));
        expect(r.dedupeKey).toBe(questionDedupeKey(a.ctx.workspaceId, rekeyTokens(r.text, NAME)));
    }
    // The same generator words the same questions in both workspaces: equal words, different stored keys.
    const keyOfTextB = new Map(rowsB.map((r) => [r.text, r.dedupeKey]));
    const shared = rowsA.filter((r) => keyOfTextB.has(r.text));
    expect(shared.length).toBeGreaterThan(0);
    for (const r of shared) expect(keyOfTextB.get(r.text)).not.toBe(r.dedupeKey);
});

it('re-keys rows written under the deployment-wide key back to the round’s key, once, a bounded number a tick', async () => {
    const { ctx, bookId, elementId, sessionId } = await bookWithQuestions();
    const before = await readQuestions(ctx, bookId);
    expect(before.length).toBeGreaterThan(1);
    // The rows as they were before #43: the deployment-wide key, no key id.
    for (const r of before) {
        await prisma.question.update({ where: { id: r.id }, data: { dedupeKey: legacyKey(rekeyTokens(r.text, NAME)), dedupeKeyId: null } });
    }
    // A queued editor question, also under the key of before.
    const editor = await runInWorkspaceContext(ctx, (db) =>
        EditorQuestionRepository.create(db, { workspaceId: ctx.workspaceId, bookId, sessionId, elementId, fieldKey: 'wound', text: 'What does Odile Varga fear in the dark?', dedupeTokens: ['x'], askedById: ctx.userId }),
    );
    await prisma.editorQuestion.update({ where: { id: editor.id }, data: { dedupeKey: legacyKey(['x']), dedupeKeyId: null } });

    const cursorName = `question-dedupe-rekey:test-${randomUUID().slice(0, 8)}`;
    // One row a tick: the bound holds and says there is more.
    const first = await executeQuestionDedupeRekey({ workspaceIds: [ctx.workspaceId], cursorName, rowsPerWorkspace: 1 });
    expect(first).toMatchObject({ workspaces: 1, rekeyedRows: 1, rekeyedEditorRows: 1, workspacesWithMore: 1, workspacesSkipped: 0 });

    let ticks = 0;
    for (;;) {
        const r = await executeQuestionDedupeRekey({ workspaceIds: [ctx.workspaceId], cursorName });
        ticks++;
        if (r.rekeyedRows === 0 && r.rekeyedEditorRows === 0) break;
        expect(ticks).toBeLessThan(5);
    }
    const after = await readQuestions(ctx, bookId);
    expect(after.map((r) => ({ id: r.id, dedupeKey: r.dedupeKey, dedupeKeyId: r.dedupeKeyId }))).toEqual(
        before.map((r) => ({ id: r.id, dedupeKey: r.dedupeKey, dedupeKeyId: questionDedupeKeyId(ctx.workspaceId) })),
    );
    const rekeyedEditor = await prisma.editorQuestion.findUniqueOrThrow({ where: { id: editor.id }, select: { dedupeKey: true, dedupeKeyId: true } });
    expect(rekeyedEditor).toEqual({
        dedupeKey: questionDedupeKey(ctx.workspaceId, rekeyTokens('What does Odile Varga fear in the dark?', NAME)),
        dedupeKeyId: questionDedupeKeyId(ctx.workspaceId),
    });

    // Nothing stale is left: a further tick writes nothing.
    expect(await executeQuestionDedupeRekey({ workspaceIds: [ctx.workspaceId], cursorName })).toMatchObject({ rekeyedRows: 0, rekeyedEditorRows: 0, workspacesWithMore: 0 });
});

it('after the rekey the repetition gate still drops the repeats a model offers', async () => {
    const { ctx, bookId, elementId, generator } = await bookWithQuestions();
    const before = await readQuestions(ctx, bookId);
    for (const r of before) {
        await prisma.question.update({ where: { id: r.id }, data: { dedupeKey: legacyKey(rekeyTokens(r.text, NAME)), dedupeKeyId: null } });
    }
    const cursorName = `question-dedupe-rekey:test-${randomUUID().slice(0, 8)}`;
    await executeQuestionDedupeRekey({ workspaceIds: [ctx.workspaceId], cursorName });

    for (let i = 0; i < 2; i++) {
        const view = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, { generator, embedder: stubQuestionEmbedder });
        if (view.session.status === 'ACTIVE') await stopInterview(ctx, bookId, view.session.id);
    }
    const rows = await prisma.question.findMany({ where: { bookId }, select: { elementId: true, dedupeKey: true, supersededAt: true }, take: 500 });
    expect(bookRepetition(rows.map((r) => ({ elementId: r.elementId, dedupeKey: r.dedupeKey, superseded: r.supersededAt !== null })))).toMatchObject({ status: 'MEASURED', repeats: 0 });
});
