/**
 * A session longer than the rounds window (A-22): `loadInterviewState` reads the newest `SESSION_ROUNDS_READ` rounds,
 * and two things it derives must still cover the WHOLE session —
 *
 *   • each question's round (`roundNumbers`), which compaction reads the session's answers by (`roundAnswersOf`): the
 *     earliest rounds' answers reach the summary and the state block, never dropped for being old;
 *   • the challenges planned against the per-session limit (`challengesPlanned`): an older round's challenge still
 *     counts, a FAILED round's never does.
 *
 * The long history is written directly (rounds past the first, as an UNTIL_STOPPED session reaches them); the first
 * round is a real one, asked and answered.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { closeRound, getInterview, startInterview } from '@/app-layer/usecases/interviews';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { roundAnswersOf } from '@/app-layer/usecases/interview-compaction';
import { loadInterviewState, requireSession, SESSION_ROUNDS_READ } from '@/app-layer/usecases/interview-state';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { FRONTIER_ONLY, stubQuestionEmbedder } from '../helpers/interview';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const CHALLENGE = { elementId: 'x', fieldKey: 'role', quote: 'q' };

it('answers of rounds older than the window keep their round, and every asked round’s challenge counts', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'A long one' })).id;
    const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Odile' })).id;
    const started = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 2, detail: 3, generatorsOff: [...FRONTIER_ONLY] }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
    const sessionId = started.session.id;
    const first = (await getInterview(ctx, bookId, sessionId)).round!;
    const asked = first.questions[0];
    await answerQuestion(ctx, bookId, sessionId, asked.id, { text: 'She was raised by the harbour pilots.' });
    await closeRound(ctx, bookId, sessionId, String(first.number), { skipUnanswered: true });
    const firstPlan = (await prisma.interviewRound.findFirstOrThrow({ where: { sessionId, number: 1 }, select: { plan: true } })).plan as { challenge?: unknown } | null;

    // Rounds 2..(window + 6): two challenges before the window (rounds 2 and 3), one in a FAILED round (4, not spent),
    // and one inside the window (the newest).
    const last = SESSION_ROUNDS_READ + 6;
    await prisma.interviewRound.createMany({
        data: Array.from({ length: last - 1 }, (_, i) => {
            const number = i + 2;
            const challenge = number === 2 || number === 3 || number === 4 || number === last ? CHALLENGE : null;
            return {
                workspaceId: ctx.workspaceId,
                sessionId,
                number,
                status: number === 4 ? ('FAILED' as const) : ('CLOSED' as const),
                ...(number === 4 ? {} : { openedAt: new Date(), closedAt: new Date() }),
                plan: { cap: 3, targets: [], carried: [], challenge } as Prisma.InputJsonValue,
                promptVersion: 'test',
            };
        }),
    });

    const state = await runInWorkspaceContext(ctx, async (db) => loadInterviewState(db, ctx, await requireSession(db, ctx, bookId, sessionId)));
    // The window holds only the newest rounds; round 1 is outside it.
    expect(state.rounds).toHaveLength(SESSION_ROUNDS_READ);
    expect(state.rounds.some((r) => r.number === 1)).toBe(false);

    // The first round's answer is still read, under round 1.
    expect(roundAnswersOf(state).find((a) => a.question === asked.text)).toMatchObject({ roundNumber: 1, answer: 'She was raised by the harbour pilots.' });

    // Rounds 2, 3 and the newest spent a challenge; the FAILED round 4 did not.
    expect(state.challengesPlanned).toBe((firstPlan?.challenge ? 1 : 0) + 3);
});
