/**
 * #43 item 1 (owner decision 2026-12-18): a question's dedupe key is keyed per workspace, and the
 * `question-dedupe-rekey` job keys every row written under another key again. Against a real PostgreSQL.
 *
 *   - a round stores the key the rekey would compute for the same row (the job rebuilds the tokens the round hashed);
 *   - the same question in two workspaces stores two different keys;
 *   - rows under the deployment-wide key of before (`dedupeKeyId` NULL) are re-keyed back to exactly the round's key,
 *     a second tick writes nothing, and a tick's bound leaves the rest for the next;
 *   - every subject is re-keyed by the name its round drops: an element, a relation, a scene (titled and untitled), a
 *     BETWEEN slot's beat not yet created and a pair, each with words of that name in its text;
 *   - after the rekey the book's repetition gate finds a row the rekey restored, through the index alone (the editor
 *     round has no other check);
 *   - a queued editor question is re-keyed too, QUEUED ones first, and a tick's bound holds across both tables;
 *   - BEFORE the rekey reaches a row (`dedupeKeyId` NULL, the `/1` key), every probe still finds it: the index, the
 *     editor round, the queue's duplicate check, a generator round's own index read, the round's hard gate at persist
 *     and the rephrase gate; and one editor round never asks the same words twice;
 *   - a workspace that fails part-way through a tick still spends the tick's room on the books it re-keyed first.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { addRelation } from '@/app-layer/usecases/bible-relations';
import { moveElementInOrder } from '@/app-layer/usecases/bible-order';
import { closeRound, getInterview, nextRound, startInterview, stopInterview } from '@/app-layer/usecases/interviews';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { listEditorQuestions, queueEditorQuestion } from '@/app-layer/usecases/editor-questions';
import { rephraseQuestion } from '@/app-layer/usecases/interview-rephrase';
import { executeQuestionDedupeRekey, rekeyTokens } from '@/app-layer/usecases/question-dedupe-rekey';
import { EditorQuestionRepository } from '@/app-layer/repositories/collaboration.repository';
import { QuestionRepository } from '@/app-layer/repositories/interview.repository';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { questionDedupeKey, questionDedupeKeyId, questionProbeKeys } from '@/lib/interview/dedupe-key';
import { deriveSubkey } from '@/lib/security/encryption';
import type { GeneratedQuestion } from '@/lib/interview/candidates';
import type { QuestionGenerator } from '@/lib/interview/generator';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { FRONTIER_ONLY, stubQuestionEmbedder } from '../helpers/interview';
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
}, 60_000);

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
}, 60_000);

/** A stale key id: a 16-hex id no workspace's current key has (the rows after a master-key change). */
const STALE_KEY_ID = 'feedfacefeedface';

/**
 * The structural generator, each question naming its subject as the round names it (the `element.N` block's name),
 * so the stored key drops words the text holds: a rekey that names the subject otherwise writes another key.
 */
function namingGenerator() {
    return fakeGenerator({
        mutate: (q, request) => {
            const block = request.data.find((b) => b.label.startsWith('element.') && (JSON.parse(b.text) as { elementId: string }).elementId === q.elementId);
            const name = block ? (JSON.parse(block.text) as { name: string }).name : '';
            return { ...q, text: `${q.text.replace(/\?$/, '')}, for ${name}?` };
        },
    });
}

/** Every question of the book under a stale key: an id the workspace's key is not, and a key no probe computes. */
async function makeEveryRowStale(bookId: string) {
    await prisma.question.updateMany({ where: { bookId }, data: { dedupeKeyId: STALE_KEY_ID, dedupeKey: '0'.repeat(64) } });
}

async function rekeyUntilDone(workspaceId: string) {
    const cursorName = `question-dedupe-rekey:test-${randomUUID().slice(0, 8)}`;
    for (let tick = 0; tick < 5; tick++) {
        const r = await executeQuestionDedupeRekey({ workspaceIds: [workspaceId], cursorName });
        if (r.rekeyedRows === 0 && r.rekeyedEditorRows === 0) return;
    }
    throw new Error('the rekey did not finish');
}

it('re-keys every subject by the name its round drops: element, relation, scene, the slot’s beat, pair', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const bookId = (await createBook(ctx, { title: 'Names' })).id;
    const odile = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: NAME })).id;
    const wren = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren Ashdown' })).id;
    const relation = await addRelation(ctx, bookId, { fromElementId: odile, toElementId: wren, type: 'related_to' });
    // Related to nobody: the KIND session asks pair questions about it.
    await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Harbourmaster Quill' });
    const first = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The ferry sinks', fields: [{ key: 'act', value: 'opening' }] });
    const second = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The trial at Saltmere', fields: [{ key: 'act', value: 'opening' }] });
    await moveElementInOrder(ctx, bookId, first.id, { baseVersion: 1, after: null, before: null });
    await moveElementInOrder(ctx, bookId, second.id, { baseVersion: 1, after: first.id, before: null });
    const chapterId = (await createChapter(ctx, bookId, { title: 'One' })).id;
    const titled = (await createScene(ctx, bookId, { chapterId, title: 'Lamp room vigil' })).id;
    const untitled = (await createScene(ctx, bookId, { chapterId })).id;
    await runWithoutRls({ reason: 'test' }, (db) => db.manuscriptScene.updateMany({ where: { id: { in: [titled, untitled] } }, data: { povElementId: odile } }));

    const deps = { generator: namingGenerator(), embedder: stubQuestionEmbedder };
    const scopes = [
        { scope: 'ELEMENT', elementId: odile, generatorsOff: [...FRONTIER_ONLY] },
        { scope: 'SELECTION', elementIds: [], relationIds: [relation.id], generatorsOff: [...FRONTIER_ONLY] },
        { scope: 'SCENE', sceneId: titled, generatorsOff: [...FRONTIER_ONLY] },
        { scope: 'SCENE', sceneId: untitled, generatorsOff: [...FRONTIER_ONLY] },
        { scope: 'BETWEEN', afterElementId: first.id, beforeElementId: second.id, generatorsOff: [...FRONTIER_ONLY] },
        // A pair's questions are worded by code (the relations generator), and name both of its elements.
        { scope: 'KIND', kind: 'CHARACTER' },
    ];
    for (const s of scopes) {
        const view = await startInterview(ctx, bookId, { ...s, depth: 2, detail: 3 }, deps);
        if (view.session.status === 'ACTIVE') await stopInterview(ctx, bookId, view.session.id);
    }
    const asked = await runInWorkspaceContext(ctx, (db) =>
        db.question.findMany({
            where: { workspaceId: ctx.workspaceId, bookId },
            select: { id: true, text: true, dedupeKey: true, relationId: true, sceneId: true, aboutPending: true, pairElementId: true },
            orderBy: { id: 'asc' },
            take: 500,
        }),
    );
    // Each subject asked, its text holding a word of its name (a pair's both names).
    const some = (pick: (r: (typeof asked)[number]) => boolean, word: string) => expect(asked.some((r) => pick(r) && r.text.includes(word))).toBe(true);
    some((r) => !r.relationId && !r.sceneId && !r.aboutPending && !r.pairElementId, 'Varga');
    some((r) => r.relationId === relation.id, 'Wren');
    some((r) => r.sceneId === titled, 'vigil');
    some((r) => r.sceneId === untitled, 'Untitled');
    some((r) => r.aboutPending, 'Saltmere');
    some((r) => r.pairElementId !== null, 'Quill');

    await makeEveryRowStale(bookId);
    await rekeyUntilDone(ctx.workspaceId);
    const after = await prisma.question.findMany({ where: { bookId }, select: { id: true, dedupeKey: true, dedupeKeyId: true }, orderBy: { id: 'asc' } });
    // Exactly the key each round stored.
    expect(after).toEqual(asked.map((r) => ({ id: r.id, dedupeKey: r.dedupeKey, dedupeKeyId: questionDedupeKeyId(ctx.workspaceId) })));
}, 120_000);

it('after the rekey the book’s index alone finds a question it restored: the editor round settles the same words REPEAT', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'Index alone' })).id;
    const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: NAME })).id;
    const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
    const text = 'What does Odile Varga fear in the dark?';
    const started = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, deps);
    const sessionId = started.session.id;
    await queueEditorQuestion(ctx, bookId, sessionId, { elementId, fieldKey: 'wound', text });
    await closeRound(ctx, bookId, sessionId, String(started.round!.number), { skipUnanswered: true });
    const editorRound = await nextRound(ctx, bookId, sessionId, deps);
    expect(editorRound.round!.questions.map((q) => q.text)).toEqual([text]);

    // Its key is then one no probe computes (a key a master-key change replaced), until the rekey keys it again.
    await makeEveryRowStale(bookId);
    await rekeyUntilDone(ctx.workspaceId);

    // The same words queued again: the editor round has no in-memory check, so only the index can find the question.
    await queueEditorQuestion(ctx, bookId, sessionId, { elementId, fieldKey: 'wound', text });
    await closeRound(ctx, bookId, sessionId, String(editorRound.round!.number), { skipUnanswered: true });
    await nextRound(ctx, bookId, sessionId, deps);
    expect((await listEditorQuestions(ctx, bookId, sessionId)).questions.map((q) => q.status)).toEqual(['ASKED', 'REPEAT']);
    expect(await prisma.question.count({ where: { sessionId, editorAsked: true } })).toBe(1);
}, 120_000);

it('a tick re-keys at most its bound across both tables, a workspace’s QUEUED editor questions first', async () => {
    const { ctx, bookId, elementId, sessionId } = await bookWithQuestions();
    const editor = (words: string) =>
        runInWorkspaceContext(ctx, (db) =>
            EditorQuestionRepository.create(db, { workspaceId: ctx.workspaceId, bookId, sessionId, elementId, fieldKey: 'wound', text: words, dedupeTokens: rekeyTokens(words, NAME), askedById: ctx.userId }),
        );
    // A settled entry first (the lowest id), then two queued ones.
    const settled = await editor('Who taught Odile Varga to lie?');
    await runInWorkspaceContext(ctx, (db) => EditorQuestionRepository.settle(db, ctx.workspaceId, settled.id, 'WITHDRAWN', new Date()));
    const queuedA = await editor('Who taught Odile Varga to forgive?');
    const queuedB = await editor('Who taught Odile Varga to wait?');
    await prisma.question.updateMany({ where: { bookId }, data: { dedupeKeyId: STALE_KEY_ID } });
    await prisma.editorQuestion.updateMany({ where: { bookId }, data: { dedupeKeyId: STALE_KEY_ID } });
    expect(await prisma.question.count({ where: { bookId } })).toBeGreaterThan(1);

    const cursorName = `question-dedupe-rekey:test-${randomUUID().slice(0, 8)}`;
    const r = await executeQuestionDedupeRekey({ workspaceIds: [ctx.workspaceId], cursorName, rowsPerTick: 3 });
    expect(r).toMatchObject({ rekeyedEditorRows: 2, rekeyedRows: 1, workspacesWithMore: 1 });
    const current = questionDedupeKeyId(ctx.workspaceId);
    const editorIds = await prisma.editorQuestion.findMany({ where: { bookId }, select: { id: true, dedupeKeyId: true } });
    expect(new Map(editorIds.map((e) => [e.id, e.dedupeKeyId]))).toEqual(new Map([[settled.id, STALE_KEY_ID], [queuedA.id, current], [queuedB.id, current]]));
}, 60_000);

describe('before the rekey reaches a row (the `/1` key, no key id)', () => {
    async function asOfBefore(where: { questionId?: string; editorQuestionId?: string }, tokens: readonly string[]) {
        if (where.questionId) await prisma.question.update({ where: { id: where.questionId }, data: { dedupeKey: legacyKey(tokens), dedupeKeyId: null } });
        if (where.editorQuestionId) await prisma.editorQuestion.update({ where: { id: where.editorQuestionId }, data: { dedupeKey: legacyKey(tokens), dedupeKeyId: null } });
    }

    it('the index finds it by its `/1` key, answered as the workspace’s key; a row with a key id is not read by its `/1` key', async () => {
        const { ctx, bookId, elementId } = await bookWithQuestions();
        const [one, two] = await readQuestions(ctx, bookId);
        const tokensOne = rekeyTokens(one.text, NAME);
        const tokensTwo = rekeyTokens(two.text, NAME);
        await asOfBefore({ questionId: one.id }, tokensOne);
        // `two` holds the `/1` key of its words under a key id: only a row with none was written under `/1`.
        await prisma.question.update({ where: { id: two.id }, data: { dedupeKey: legacyKey(tokensTwo), dedupeKeyId: STALE_KEY_ID } });
        const found = await runInWorkspaceContext(ctx, (db) =>
            QuestionRepository.findExactRepeats(db, ctx.workspaceId, bookId, [
                { elementId, ...questionProbeKeys(ctx.workspaceId, tokensOne) },
                { elementId, ...questionProbeKeys(ctx.workspaceId, tokensTwo) },
            ]),
        );
        expect(found).toEqual([{ elementId, dedupeKey: questionDedupeKey(ctx.workspaceId, tokensOne) }]);
    }, 60_000);

    it('the editor round settles REPEAT the words of a question the book holds under the `/1` key', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const bookId = (await createBook(ctx, { title: 'Before' })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: NAME })).id;
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const text = 'What does Odile Varga hide from her sister?';
        const started = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, deps);
        const sessionId = started.session.id;
        await queueEditorQuestion(ctx, bookId, sessionId, { elementId, fieldKey: 'wound', text });
        await closeRound(ctx, bookId, sessionId, String(started.round!.number), { skipUnanswered: true });
        const editorRound = await nextRound(ctx, bookId, sessionId, deps);
        const asked = editorRound.round!.questions[0];
        expect(asked.text).toBe(text);
        await asOfBefore({ questionId: asked.id }, rekeyTokens(text, NAME));

        await queueEditorQuestion(ctx, bookId, sessionId, { elementId, fieldKey: 'wound', text });
        await closeRound(ctx, bookId, sessionId, String(editorRound.round!.number), { skipUnanswered: true });
        await nextRound(ctx, bookId, sessionId, deps);
        expect((await listEditorQuestions(ctx, bookId, sessionId)).questions.map((q) => q.status)).toEqual(['ASKED', 'REPEAT']);
        expect(await prisma.question.count({ where: { sessionId, editorAsked: true } })).toBe(1);
    }, 60_000);

    it('the queue refuses the words of an entry it holds under the `/1` key', async () => {
        const { ctx, bookId, elementId } = await bookWithQuestions();
        const started = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        const text = 'What does Odile Varga owe the ferryman?';
        const queued = await queueEditorQuestion(ctx, bookId, started.session.id, { elementId, fieldKey: 'wound', text });
        await asOfBefore({ editorQuestionId: queued.id }, rekeyTokens(text, NAME));
        await expect(queueEditorQuestion(ctx, bookId, started.session.id, { elementId, fieldKey: 'wound', text })).rejects.toMatchObject({ details: { reason: 'EDITOR_QUESTION_DUPLICATE' } });
        expect((await listEditorQuestions(ctx, bookId, started.session.id)).questions.map((q) => q.status)).toEqual(['QUEUED']);
    }, 60_000);

    it('one editor round never asks two queued entries in the same words: it asks the first and settles the other REPEAT', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const bookId = (await createBook(ctx, { title: 'Twice' })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: NAME })).id;
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const started = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, deps);
        const sessionId = started.session.id;
        const text = 'What does Odile Varga keep under the floorboards?';
        // Two entries in the same words NOW (one queued under an older key, or before a rename): the queue holds both.
        const ids: string[] = [];
        for (let i = 0; i < 2; i++) {
            const row = await runInWorkspaceContext(ctx, (db) =>
                EditorQuestionRepository.create(db, { workspaceId: ctx.workspaceId, bookId, sessionId, elementId, fieldKey: 'wound', text, dedupeTokens: [`entry-${i}`], askedById: ctx.userId }),
            );
            ids.push(row.id);
        }
        await closeRound(ctx, bookId, sessionId, String(started.round!.number), { skipUnanswered: true });
        const view = await nextRound(ctx, bookId, sessionId, deps);
        expect(view.round!.questions.map((q) => q.text)).toEqual([text]);
        const statuses = await prisma.editorQuestion.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
        expect(new Map(statuses.map((s) => [s.id, s.status]))).toEqual(new Map([[ids[0], 'ASKED'], [ids[1], 'REPEAT']]));
        expect((await getInterview(ctx, bookId, sessionId)).round!.questions).toHaveLength(1);
    }, 60_000);
});

describe('before the rekey reaches a row: the round’s and the rephrase’s own gates', () => {
    type Ctx = ReturnType<typeof workspaceCtx>;
    interface Holder {
        ctx: Ctx;
        bookId: string;
        elementId: string;
        /** A stopped session about another element: the round the older release's row is filed in. */
        holder: { sessionId: string; roundId: string };
    }

    /** A book with NAME's element and a stopped session about another element (no question about NAME yet). */
    async function bookWithHolder(title: string): Promise<Holder> {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: NAME })).id;
        const other = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren Ashdown' })).id;
        const held = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId: other, depth: 2, detail: 3, generatorsOff: [...FRONTIER_ONLY] }, { generator: fakeGenerator(), embedder: null });
        if (held.session.status === 'ACTIVE') await stopInterview(ctx, bookId, held.session.id);
        const round = await prisma.question.findFirstOrThrow({ where: { sessionId: held.session.id }, select: { roundId: true } });
        return { ctx, bookId, elementId, holder: { sessionId: held.session.id, roundId: round.roundId } };
    }

    /** A question about NAME in these words, as a release from before #43 writes it: the `/1` key, no key id. */
    async function writeAsBefore43(at: Holder, q: Pick<GeneratedQuestion, 'text' | 'targetsFieldKeys'>) {
        const tokens = rekeyTokens(q.text, NAME);
        const row = await runInWorkspaceContext(at.ctx, async (db) =>
            QuestionRepository.create(db, at.ctx.workspaceId, {
                bookId: at.bookId,
                sessionId: at.holder.sessionId,
                roundId: at.holder.roundId,
                position: (await QuestionRepository.maxPosition(db, at.ctx.workspaceId, at.holder.sessionId, at.holder.roundId)) + 1,
                elementId: at.elementId,
                targetsFieldKeys: q.targetsFieldKeys,
                mode: 'FRONTIER',
                origin: 'MODEL',
                personaKey: null,
                kind: 'OPEN',
                text: q.text,
                options: null,
                scaleLabels: null,
                recommendedAnswer: null,
                recommendationBasis: Prisma.DbNull,
                rationale: null,
                challengeQuote: null,
                dependsOnQuestionIds: [],
                dedupeTokens: tokens,
            }),
        );
        await prisma.question.update({ where: { id: row.id }, data: { dedupeKey: legacyKey(tokens), dedupeKeyId: null } });
    }

    /**
     * While the call words its questions (no transaction is open), an older release writes a question in the words of
     * the first one. It lands after every bounded read of earlier questions the round or the rephrase made, so only the
     * book's index can find it, and only by its `/1` key.
     */
    function racedByAnOlderRelease(at: Holder, inner: QuestionGenerator): QuestionGenerator & { seeded: string[] } {
        const seeded: string[] = [];
        return {
            unavailableReason: () => null,
            seeded,
            async generateCandidates(request, signal) {
                const result = await inner.generateCandidates(request, signal);
                const first = (result.output as { questions?: GeneratedQuestion[] } | null)?.questions?.[0];
                if (first && seeded.length === 0) {
                    await writeAsBefore43(at, first);
                    seeded.push(first.text);
                }
                return result;
            },
        };
    }

    async function textsOf(at: Holder, sessionId: string) {
        const rows = await runInWorkspaceContext(at.ctx, (db) => db.question.findMany({ where: { workspaceId: at.ctx.workspaceId, sessionId }, select: { text: true }, take: 100 }));
        return rows.map((r) => r.text);
    }

    async function roundMetrics(sessionId: string) {
        const round = await prisma.interviewRound.findFirstOrThrow({ where: { sessionId, number: 1 }, select: { metrics: true } });
        return round.metrics as { duplicates?: Record<string, number>; repeatsBlocked?: number };
    }

    const start = (at: Holder, generator: QuestionGenerator) =>
        startInterview(at.ctx, at.bookId, { scope: 'ELEMENT', elementId: at.elementId, depth: 2, detail: 3, generatorsOff: [...FRONTIER_ONLY] }, { generator, embedder: null });

    it('a generator round’s own index read drops it as an exact repeat, before the persist', async () => {
        const at = await bookWithHolder('Raced read');
        const generator = racedByAnOlderRelease(at, fakeGenerator());
        const view = await start(at, generator);
        expect(generator.seeded).toHaveLength(1);
        const asked = await textsOf(at, view.session.id);
        expect(asked.length).toBeGreaterThan(0);
        expect(asked).not.toContain(generator.seeded[0]);
        // The round's read of the index dropped it; nothing reached the hard gate.
        const metrics = await roundMetrics(view.session.id);
        expect(metrics.duplicates?.EXACT).toBe(1);
        expect(metrics.repeatsBlocked).toBe(0);
    }, 60_000);

    it('with that read down, the round’s hard gate drops it at the persist', async () => {
        const at = await bookWithHolder('Raced gate');
        const generator = racedByAnOlderRelease(at, fakeGenerator());
        // The round's read of the index fails (it fails open); the gate's read, under the book's lock, does not.
        const spy = jest.spyOn(QuestionRepository, 'findExactRepeats').mockRejectedValueOnce(new Error('index unavailable'));
        try {
            const view = await start(at, generator);
            expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
            expect(generator.seeded).toHaveLength(1);
            const asked = await textsOf(at, view.session.id);
            expect(asked.length).toBeGreaterThan(0);
            expect(asked).not.toContain(generator.seeded[0]);
            const metrics = await roundMetrics(view.session.id);
            expect(metrics.duplicates?.EXACT ?? 0).toBe(0);
            expect(metrics.repeatsBlocked).toBe(1);
        } finally {
            spy.mockRestore();
        }
    }, 60_000);

    it('the rephrase gate refuses a rephrase in words the book holds under the `/1` key; the original stands', async () => {
        const at = await bookWithHolder('Raced rephrase');
        const view = await start(at, fakeGenerator());
        const [first, second] = view.round!.questions.filter((q) => q.origin === 'MODEL');
        expect(second).toBeDefined();
        // The rephrase call words each question by its field (another field, other words).
        const rephrasing = () =>
            fakeGenerator({
                mutate: (q, request) =>
                    request.data.some((b) => b.label === 'previous-wording') ? { ...q, text: `Picture a reader meeting the ${q.targetsFieldKeys[0].split('_').join(' ')}: what do they notice first?` } : q,
            });
        // Unraced, the call's rephrase is asked: the path works.
        const control = await rephraseQuestion(at.ctx, at.bookId, view.session.id, second.id, { generator: rephrasing(), embedder: null });
        expect(control.replacesQuestionId).toBe(second.id);

        const raced = racedByAnOlderRelease(at, rephrasing());
        await expect(rephraseQuestion(at.ctx, at.bookId, view.session.id, first.id, { generator: raced, embedder: null })).rejects.toMatchObject({ details: { reason: 'NO_REPHRASE' } });
        expect(raced.seeded).toHaveLength(1);
        expect(await textsOf(at, view.session.id)).not.toContain(raced.seeded[0]);
        const original = await prisma.question.findUniqueOrThrow({ where: { id: first.id }, select: { supersededAt: true } });
        expect(original.supersededAt).toBeNull();
    }, 60_000);
});

describe('the tick’s bound when a workspace fails part-way', () => {
    async function bookIn(ctx: ReturnType<typeof workspaceCtx>, title: string) {
        const bookId = (await createBook(ctx, { title })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: NAME })).id;
        const view = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3, generatorsOff: [...FRONTIER_ONLY] }, { generator: fakeGenerator(), embedder: null });
        if (view.session.status === 'ACTIVE') await stopInterview(ctx, bookId, view.session.id);
        return bookId;
    }

    it('rows a book committed before the workspace failed are spent from the tick’s room', async () => {
        const ctxs = [workspaceCtx(await createAccount()), workspaceCtx(await createAccount())];
        // The tick serves workspaces in id order, as the database orders them: the failing one first.
        const order = await prisma.workspace.findMany({ where: { id: { in: ctxs.map((c) => c.workspaceId) } }, orderBy: { id: 'asc' }, select: { id: true } });
        const [failing, other] = order.map((o) => ctxs.find((c) => c.workspaceId === o.id)!);
        // Two books in the failing workspace, in the order the tick takes them (by id); one stale row in each.
        const [firstBook, secondBook] = [await bookIn(failing, 'First'), await bookIn(failing, 'Second')].sort();
        const staleIn = async (bookId: string) => {
            const row = await prisma.question.findFirstOrThrow({ where: { bookId }, select: { id: true }, orderBy: { id: 'asc' } });
            await prisma.question.update({ where: { id: row.id }, data: { dedupeKeyId: STALE_KEY_ID } });
            return row.id;
        };
        const committedRow = await staleIn(firstBook);
        const failingRow = await staleIn(secondBook);
        // Every row of the other workspace's book is stale.
        const otherBook = await bookIn(other, 'Other');
        await prisma.question.updateMany({ where: { bookId: otherBook }, data: { dedupeKeyId: STALE_KEY_ID } });
        expect(await prisma.question.count({ where: { bookId: otherBook } })).toBeGreaterThan(1);

        // The second book's write fails, after the first book's has committed.
        const rekey = QuestionRepository.rekey.bind(QuestionRepository);
        const spy = jest.spyOn(QuestionRepository, 'rekey').mockImplementation((db, workspaceId, id, keyId, key) => (id === failingRow ? Promise.reject(new Error('book write failed')) : rekey(db, workspaceId, id, keyId, key)));
        try {
            const cursorName = `question-dedupe-rekey:test-${randomUUID().slice(0, 8)}`;
            const r = await executeQuestionDedupeRekey({ workspaceIds: [failing.workspaceId, other.workspaceId], cursorName, rowsPerWorkspace: 2, rowsPerTick: 2 });
            expect(r).toMatchObject({ workspacesSkipped: 1, rekeyedRows: 2 });
        } finally {
            spy.mockRestore();
        }
        const keyIdOf = async (id: string) => (await prisma.question.findUniqueOrThrow({ where: { id }, select: { dedupeKeyId: true } })).dedupeKeyId;
        // The first book's row committed; the second's rolled back.
        expect(await keyIdOf(committedRow)).toBe(questionDedupeKeyId(failing.workspaceId));
        expect(await keyIdOf(failingRow)).toBe(STALE_KEY_ID);
        // The tick's room was two: the committed row took one, so the other workspace got one, never two.
        expect(await prisma.question.count({ where: { bookId: otherBook, dedupeKeyId: questionDedupeKeyId(other.workspaceId) } })).toBe(1);
    }, 120_000);
});
