/**
 * The typed selector in shadow (reasoning roadmap I3): with the switch on, the nightly check records how a selector
 * plan would differ — in counts, in the run's metrics — and changes NOTHING it sends: two identical books, one night
 * each, one with the shadow on and one off, give the checker byte-identical inputs and end the same way.
 */
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import type { ContinuityChecker } from '@/lib/continuity/model-seam';
import { runNight } from '../helpers/continuity';
import { ageExtractor, cloneFact, extractPending } from '../helpers/facts';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

type Ctx = ReturnType<typeof workspaceCtx>;

/** A book whose one subject holds more facts than the test's call carries. */
async function oversizedBook(ctx: Ctx, title: string): Promise<string> {
    const bookId = (await createBook(ctx, { title })).id;
    await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada', summary: 'Ada is 30 years old.' });
    await extractPending(ctx, bookId, ageExtractor('Ada'));
    const factId = await runWithoutRls({ reason: 'test' }, async (db) => (await db.storyFact.findFirstOrThrow({ where: { bookId }, select: { id: true } })).id);
    await cloneFact(factId, 9);
    return bookId;
}

function recordingChecker(seen: string[]): () => ContinuityChecker {
    return () => ({
        extract: async (input) => {
            seen.push(JSON.stringify(input.data));
            return { ok: true, output: { contradictions: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
        },
    });
}

async function lastMetrics(bookId: string): Promise<Record<string, unknown>> {
    const run = await runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.findFirstOrThrow({ where: { bookId }, orderBy: { createdAt: 'desc' }, select: { metrics: true } }));
    return run.metrics as Record<string, unknown>;
}

it('records the shadow comparison only when on, and sends exactly the same calls either way', async () => {
    const on = workspaceCtx(await createAccount());
    const off = workspaceCtx(await createAccount());
    const onBook = await oversizedBook(on, 'Twin');
    const offBook = await oversizedBook(off, 'Twin');
    const page = { callsPerNight: 2, factsPerCall: 4 };

    const seenOn: string[] = [];
    const seenOff: string[] = [];
    const outcomeOn = await runNight(on, { checker: recordingChecker(seenOn), selectorShadow: true, ...page });
    const outcomeOff = await runNight(off, { checker: recordingChecker(seenOff), selectorShadow: false, ...page });

    expect(outcomeOn).toEqual(outcomeOff);
    expect(seenOn.length).toBeGreaterThan(0);
    expect(seenOn).toEqual(seenOff);

    const shadow = (await lastMetrics(onBook)).shadow as Record<string, number> | undefined;
    expect(shadow).toEqual({ subjectsAffected: expect.any(Number), witnessPairsShown: expect.any(Number), factsDisplaced: expect.any(Number) });
    expect((await lastMetrics(offBook)).shadow).toBeUndefined();
});
