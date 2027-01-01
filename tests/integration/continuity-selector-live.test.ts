/**
 * The typed selector is the LIVE plan of the nightly deep check (reasoning roadmap I, owner decision 2026-12-18). A
 * subject holding more facts than one call carries used to be cut newest-first, so an older fact a new one contradicts
 * was never shown beside it. Now the call holds the new fact AND the older facts it could contradict (a related
 * predicate and a shared proposition word), and the run's metrics count the witness pairs shown — a count, never an id.
 */
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { getContinuityPage } from '@/app-layer/usecases/continuity';
import type { ContinuityChecker } from '@/lib/continuity/model-seam';
import type { FactExtractor } from '@/lib/sources/extractor';
import { runNight } from '../helpers/continuity';
import { cloneFact, extractPending } from '../helpers/facts';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const AGE = 'Ada is 30 years old';
const HIDES = 'Ada hides the brass key in the well';
const THROWS = 'Ada throws the brass key into the sea';

/** A scripted extractor: one fact for each of the three sentences the entry holds. */
function sentenceExtractor(): () => FactExtractor {
    const table: Array<{ quote: string; predicate: string; object: string }> = [
        { quote: AGE, predicate: 'AGE', object: '30 years old' },
        { quote: HIDES, predicate: 'POSSESSION', object: 'the brass key' },
        { quote: THROWS, predicate: 'EVENT', object: '' },
    ];
    return () => ({
        async extract(request) {
            const text = request.data.find((b) => b.label === 'entry.text')?.text ?? '';
            const facts = table
                .filter((t) => text.includes(t.quote))
                .map((t) => ({ subject: 'Ada', predicate: t.predicate, object: t.object, statement: `${t.quote}.`, quote: t.quote, storyTimeFrom: '', storyTimeTo: '', contradicts: [] }));
            return { ok: true, output: { facts }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
        },
    });
}

function recordingChecker(seen: string[]): () => ContinuityChecker {
    return () => ({
        extract: async (input) => {
            seen.push(JSON.stringify(input.data));
            return { ok: true, output: { contradictions: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
        },
    });
}

it('shows an oversized subject\'s new fact beside the older fact it could contradict, and counts the pair', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'Selector' })).id;
    const ada = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada', summary: `${HIDES}. ${AGE}.` });
    expect(await extractPending(ctx, bookId, sentenceExtractor())).toEqual(['OK']);
    // Nine copies of the AGE fact, written after the POSSESSION fact: newest-first would show only them beside the new fact.
    const ageId = await runWithoutRls({ reason: 'test' }, async (db) => (await db.storyFact.findFirstOrThrow({ where: { bookId, predicate: 'AGE' }, select: { id: true } })).id);
    await cloneFact(ageId, 9);
    const page = { callsPerNight: 2, factsPerCall: 4 };

    // Night 1 covers the history: a first pass, all eleven facts new to it, and its one call holds four. The other seven
    // are covered with them and lead no later check, so the page never says every new fact was checked (K2).
    expect(await runNight(ctx, { checker: recordingChecker([]), ...page })).toEqual(['OK']);
    expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'OK', passUnderWay: false, newFactsUnchecked: 7, complete: false });

    // A new fact sharing "brass key" with the old POSSESSION fact (EVENT and POSSESSION are related predicates).
    await updateElement(ctx, bookId, ada.id, { summary: `${HIDES}. ${AGE}. ${THROWS}.`, baseVersion: 1 });
    expect(await extractPending(ctx, bookId, sentenceExtractor())).toEqual(['OK']);
    const live = await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.count({ where: { bookId, supersededAt: null } }));
    expect(live).toBe(12);

    const seen: string[] = [];
    expect(await runNight(ctx, { checker: recordingChecker(seen), ...page })).toEqual(['OK']);
    // One call (the subject is past one call's four facts): the new fact and its witness are in it together.
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain(THROWS);
    expect(seen[0]).toContain(HIDES);

    const run = await runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.findFirstOrThrow({ where: { bookId }, orderBy: { createdAt: 'desc' }, select: { metrics: true } }));
    const metrics = run.metrics as Record<string, unknown>;
    // The tests' stub embedder is not the one measured: the rest of the call is the newest older facts (`continuity-by-meaning.test.ts` has the other).
    expect(metrics.selection).toEqual({ witnessPairsShown: 1, fill: { OTHER_EMBEDDER: 1 } });
    expect(metrics.subjectFactsCut).toBe(8);
    expect(metrics).not.toHaveProperty('shadow');
    // Eight OLDER facts were left out, which earlier passes covered: the one new fact was checked, and that is what is said.
    expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'OK', newFactsUnchecked: 0, complete: true });
});
