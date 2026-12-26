/**
 * "Ask me this differently" held to a round's own gates, against the real database:
 *
 *   • THE HARD REPETITION GATE (A-21): the rephrase probes the book's exact repeats with the round's probe
 *     (`sessionRepeatProbe`), so a scene's question is matched by its scene and the BETWEEN slot's beat by its anchor
 *     and session. The rival question is written while the model words the rephrase — after the rephrase read what the
 *     book had asked — so only the database gate can see it (a concurrent session, or a second rephrase of the round).
 *   • RULE 5 (A-23): a field a CONFIRMED source fact answers is answered, at the first check and again at persist, as a
 *     round's persist reads it (`stillAskable`); the rephrase is refused ANSWERED_IN_BIBLE.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { QuestionRepository } from '@/app-layer/repositories/interview.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { moveElementInOrder } from '@/app-layer/usecases/bible-order';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { startInterview } from '@/app-layer/usecases/interviews';
import type { InterviewView } from '@/app-layer/usecases/interview-state';
import { rephraseQuestion } from '@/app-layer/usecases/interview-rephrase';
import { dispatchIngestion, getSource, uploadSource } from '@/app-layer/usecases/source-library';
import { executeSourceIngest } from '@/app-layer/usecases/source-ingest';
import { decideFact, listBookFacts } from '@/app-layer/usecases/source-facts';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import { stubMessagesFetch } from '@/lib/ai/model-stub';
import { AppError } from '@/lib/errors/types';
import { dedupeTokens } from '@/lib/interview/dedupe';
import type { GenerationRequest, QuestionGenerator } from '@/lib/interview/generator';
import { PENDING_SUBJECT_ID, sceneSubjectId } from '@/lib/interview/subjects';
import { defaultFactExtractor } from '@/lib/sources/model-seam';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { FRONTIER_ONLY, stubQuestionEmbedder } from '../helpers/interview';
import { makeDocx } from '../helpers/source-files';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

let undoKey: () => void;
beforeAll(() => {
    undoKey = setFakeApiKey();
});
afterAll(() => undoKey());

async function reasonOf(p: Promise<unknown>): Promise<unknown> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return (err.details as { reason?: unknown } | undefined)?.reason;
        throw err;
    }
    return 'NOT_REFUSED';
}

const isRephraseCall = (request: GenerationRequest) => request.data.some((b) => b.label === 'previous-wording');

/** Words every rephrase `text`; before its call returns, `meanwhile` runs (a write the rephrase's first read cannot see). */
function rephrasingTo(text: string, meanwhile: () => Promise<void> = async () => undefined): QuestionGenerator & { calls: GenerationRequest[] } {
    const base = fakeGenerator({ mutate: (q, request) => (isRephraseCall(request) ? { ...q, text } : q) });
    return {
        ...base,
        calls: base.calls,
        async generateCandidates(request, signal) {
            if (isRephraseCall(request)) await meanwhile();
            return base.generateCandidates(request, signal);
        },
    };
}

/** A question the book now holds in exactly `text`, about the same subject as `like`, in `roundId` of `sessionId`. */
async function rival(ctx: WorkspaceRequestContext, like: { bookId: string; elementId: string; sceneId?: string | null; aboutPending?: boolean; targetsFieldKeys: string[] }, at: { sessionId: string; roundId: string }, text: string, tokens: string[]) {
    await runInWorkspaceContext(ctx, (db) =>
        QuestionRepository.create(db, ctx.workspaceId, {
            bookId: like.bookId,
            sessionId: at.sessionId,
            roundId: at.roundId,
            position: 90,
            elementId: like.elementId,
            relationId: null,
            aboutPending: like.aboutPending ?? false,
            sceneId: like.sceneId ?? null,
            targetsFieldKeys: like.targetsFieldKeys,
            mode: 'FRONTIER',
            origin: 'MODEL',
            personaKey: null,
            kind: 'OPEN',
            text,
            options: null,
            scaleLabels: null,
            recommendedAnswer: null,
            recommendationBasis: Prisma.DbNull,
            rationale: null,
            challengeQuote: null,
            dependsOnQuestionIds: [],
            dedupeTokens: tokens,
            generator: 'FRONTIER',
        }),
    );
}

async function roundIdOf(sessionId: string): Promise<string> {
    return (await prisma.interviewRound.findFirstOrThrow({ where: { sessionId }, orderBy: { number: 'desc' }, select: { id: true } })).id;
}

const rephrasable = (view: InterviewView) => view.round!.questions.find((q) => q.origin !== 'GENERATOR' && q.mode === 'FRONTIER')!;

describe('the rephrase’s hard repetition gate (A-21)', () => {
    it('a scene’s rephrase that another session of the scene now asks in these words is not asked (NO_REPHRASE)', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Vigil' })).id;
        const mara = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara' })).id;
        const chapterId = (await createChapter(ctx, bookId, { title: 'One' })).id;
        const title = 'Lamp room vigil';
        const sceneId = (await createScene(ctx, bookId, { chapterId, title })).id;
        await runWithoutRls({ reason: 'test' }, (db) => db.manuscriptScene.update({ where: { id: sceneId }, data: { povElementId: mara } }));
        const start = (generator: QuestionGenerator) => startInterview(ctx, bookId, { scope: 'SCENE', sceneId, depth: 2, detail: 3, generatorsOff: [...FRONTIER_ONLY] }, { generator, embedder: stubQuestionEmbedder });
        const view = await start(fakeGenerator());
        const other = await start(fakeGenerator({ mutate: (q) => ({ ...q, text: `Another way in: ${q.text}` }) }));
        expect(other.round!.questions.length).toBeGreaterThan(0);
        const question = rephrasable(view);
        expect(question.subjectId).toBe(sceneSubjectId(sceneId));

        const text = 'Standing in the lamp room, what does the scene make her give up?';
        const tokens = dedupeTokens({ elementId: sceneSubjectId(sceneId), text }, { elementNames: new Map([[sceneSubjectId(sceneId), title]]) });
        const otherRound = await roundIdOf(other.session.id);
        const generator = rephrasingTo(text, () => rival(ctx, { bookId, elementId: mara, sceneId, targetsFieldKeys: question.targetsFieldKeys }, { sessionId: other.session.id, roundId: otherRound }, text, tokens));

        expect(await reasonOf(rephraseQuestion(ctx, bookId, view.session.id, question.id, { generator, embedder: null }))).toBe('NO_REPHRASE');
        // The original stands; no repeat was written.
        expect(await prisma.question.count({ where: { sessionId: view.session.id, replacesQuestionId: question.id } })).toBe(0);
    });

    it('a BETWEEN slot’s rephrase that the session now asks in these words (a second rephrase at once) is not asked', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Ferry' })).id;
        const first = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The ferry sinks', fields: [{ key: 'act', value: 'opening' }] });
        const second = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The trial at Saltmere', fields: [{ key: 'act', value: 'opening' }] });
        await moveElementInOrder(ctx, bookId, first.id, { baseVersion: 1, after: null, before: null });
        await moveElementInOrder(ctx, bookId, second.id, { baseVersion: 1, after: first.id, before: null });
        const view = await startInterview(ctx, bookId, { scope: 'BETWEEN', afterElementId: first.id, beforeElementId: second.id, depth: 2, detail: 3, generatorsOff: [...FRONTIER_ONLY] }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        const question = rephrasable(view);
        expect(question.subjectId).toBe(PENDING_SUBJECT_ID);

        const text = 'Between the sinking and the trial, who first hears that the ferry is gone?';
        const name = `${first.name} → … → ${second.name}`;
        const tokens = dedupeTokens({ elementId: PENDING_SUBJECT_ID, text }, { elementNames: new Map([[PENDING_SUBJECT_ID, name]]) });
        const round = await roundIdOf(view.session.id);
        const generator = rephrasingTo(text, () => rival(ctx, { bookId, elementId: first.id, aboutPending: true, targetsFieldKeys: question.targetsFieldKeys }, { sessionId: view.session.id, roundId: round }, text, tokens));

        expect(await reasonOf(rephraseQuestion(ctx, bookId, view.session.id, question.id, { generator, embedder: null }))).toBe('NO_REPHRASE');
        expect(await prisma.question.count({ where: { sessionId: view.session.id, replacesQuestionId: question.id } })).toBe(0);
    });
});

describe('the rephrase’s rule 5 reads the book’s checks (A-23)', () => {
    const CLEAN_SCAN = async () => ({ status: 'CLEAN' as const, engine: 'test', durationMs: 1 });
    const sourceDeps = { scan: CLEAN_SCAN, enqueue: async () => undefined };
    const ingestDeps = { extractor: (c: Parameters<typeof defaultFactExtractor>[0]) => defaultFactExtractor(c, { fetch: stubMessagesFetch as typeof fetch }), embedder: () => new StubEmbeddingProvider() };

    /** Wren, whose `want` a pending source fact states, and a session whose open round asks it. */
    async function wrenAskedHerWant() {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The Lock Keeper' })).id;
        const wren = (
            await createElement(ctx, bookId, {
                kind: 'CHARACTER',
                name: 'Wren',
                fields: [
                    { key: 'role', value: 'The lock keeper’s daughter' },
                    { key: 'prominence', value: 'carries_book' },
                    { key: 'defining_traits', value: ['Stubborn'] },
                    { key: 'physical_presence', value: 'Tall, with river-cold hands.' },
                ],
            })
        ).id;
        const docx = makeDocx([{ heading: 'Chapter 3' }, { para: 'Wren wants to cross the river by spring. Wren never learned to swim.' }]);
        const source = await uploadSource(ctx, { kind: 'book', bookId }, { bytes: docx, filename: 'draft.docx' }, sourceDeps);
        await dispatchIngestion(ctx, source.id, { confirmWorstCaseMicroUsd: (await getSource(ctx, source.id)).worstCaseMicroUsd }, sourceDeps);
        expect((await executeSourceIngest({ workspaceId: ctx.workspaceId, sourceId: source.id }, ingestDeps)).outcome).toBe('OK');
        const want = (await listBookFacts(ctx, bookId)).facts.find((f) => f.predicate === 'WANT' && f.answers?.fieldKey === 'want')!;
        expect(want).toMatchObject({ status: 'PENDING' });
        const view = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId: wren, depth: 5, detail: 3, generatorsOff: [...FRONTIER_ONLY] }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        const question = view.round!.questions.find((q) => q.targetsFieldKeys.includes('want') && q.origin !== 'GENERATOR' && q.mode === 'FRONTIER')!;
        expect(question).toBeDefined();
        return { ctx, bookId, sessionId: view.session.id, questionId: question.id, factId: want.id };
    }

    it('refuses at the first check once a confirmed fact answers the field, and sends nothing', async () => {
        const at = await wrenAskedHerWant();
        await decideFact(at.ctx, at.factId, 'CONFIRM');
        const generator = rephrasingTo('Picture her at the river in spring: what does she want there?');
        expect(await reasonOf(rephraseQuestion(at.ctx, at.bookId, at.sessionId, at.questionId, { generator, embedder: null }))).toBe('ANSWERED_IN_BIBLE');
        expect(generator.calls).toHaveLength(0);
    });

    it('refuses at persist when the fact is confirmed while the rephrase is worded', async () => {
        const at = await wrenAskedHerWant();
        const generator = rephrasingTo('Picture her at the river in spring: what does she want there?', async () => void (await decideFact(at.ctx, at.factId, 'CONFIRM')));
        expect(await reasonOf(rephraseQuestion(at.ctx, at.bookId, at.sessionId, at.questionId, { generator, embedder: null }))).toBe('ANSWERED_IN_BIBLE');
        expect(generator.calls.length).toBeGreaterThan(0);
        expect(await prisma.question.count({ where: { sessionId: at.sessionId, replacesQuestionId: at.questionId } })).toBe(0);
    });
});
