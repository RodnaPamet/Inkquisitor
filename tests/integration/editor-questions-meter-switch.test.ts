/**
 * The owner's switch for editor questions and the plan's meter (D46 answer 9, `EDITOR_QUESTIONS_COUNT_AGAINST_PLAN`;
 * A-24): the constant is READ by the editor round, so changing it there is the whole change. With it set to false (as
 * this file mocks it), the editor round asks its queue and reserves nothing of the month; with it true (its value, held
 * in `tests/unit/collaboration/collaboration-core.test.ts` and exercised by `collaboration.test.ts`), each question
 * asked counts one.
 */
jest.mock('@/lib/collaboration/vocabulary', () => ({
    ...jest.requireActual('@/lib/collaboration/vocabulary'),
    EDITOR_QUESTIONS_COUNT_AGAINST_PLAN: false,
}));

import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { EditorQuestionRepository } from '@/app-layer/repositories/collaboration.repository';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { closeRound, getInterview, nextRound, startInterview } from '@/app-layer/usecases/interviews';
import { plainLine } from '@/lib/bible/text';
import { EDITOR_QUESTIONS_COUNT_AGAINST_PLAN } from '@/lib/collaboration/vocabulary';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

describe('EDITOR_QUESTIONS_COUNT_AGAINST_PLAN = false', () => {
    it('asks the queued editor question and counts nothing against the month', async () => {
        expect(EDITOR_QUESTIONS_COUNT_AGAINST_PLAN).toBe(false);
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Uncounted' })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const started = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3 }, deps);
        const sessionId = started.session.id;
        const text = 'What does Ilse refuse to forgive?';
        await runInWorkspaceContext(ctx, (db) =>
            EditorQuestionRepository.create(db, { workspaceId: ctx.workspaceId, bookId, sessionId, elementId, fieldKey: 'wound', text: plainLine(text), dedupeTokens: ['meter', 'switch'], askedById: ctx.userId }),
        );
        const open = await getInterview(ctx, bookId, sessionId);
        await closeRound(ctx, bookId, sessionId, String(open.round!.number), { skipUnanswered: true });

        const usedBefore = (await prisma.usageMonth.findFirst({ where: { workspaceId: ctx.workspaceId }, select: { questionsGenerated: true } }))?.questionsGenerated ?? 0;
        const view = await nextRound(ctx, bookId, sessionId, deps);
        expect(view.round!.questions).toEqual([expect.objectContaining({ text, editorAsked: true })]);
        const usedAfter = (await prisma.usageMonth.findFirst({ where: { workspaceId: ctx.workspaceId }, select: { questionsGenerated: true } }))?.questionsGenerated ?? 0;
        expect(usedAfter).toBe(usedBefore);
    });
});
