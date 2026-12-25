/**
 * THE SELECTOR IS ROLLED BACK (OR FORWARD) IN THE MIDDLE OF A PASS (reasoning roadmap, I1's exit test), against a real
 * PostgreSQL. A rollback deploys a release whose `planNight` is given no `selectOversized` (one argument taken away,
 * docs/reasoning/ROADMAP.md, "Rolling the selector back"); the check's test-only `typedSelector: false` plans the night
 * exactly so, and everything else — the claim, the cursor, the call, the settlement — is the product's. What must hold:
 * the next night resumes from the cursor whichever release wrote it, checks every remaining entry, pays for none twice,
 * and keeps the proposals and the author's decisions; and a night without the selector sends the newest facts and
 * claims nothing it did not do (no explanation, and the facts it left out still counted).
 */
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { createBook } from '@/app-layer/usecases/books';
import { getContinuityPage } from '@/app-layer/usecases/continuity';
import type { ContinuityCheckDeps } from '@/app-layer/usecases/continuity-check';
import { decideFactProposal } from '@/app-layer/usecases/fact-proposals';
import { selectHistory } from '@/lib/continuity/history-select';
import { runNight, selectionExtractor, selectionSentences } from '../helpers/continuity';
import { cloneFact, extractPending } from '../helpers/facts';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(60_000);
afterAll(() => prisma.$disconnect());

const NAMES = ['Ada', 'Bo', 'Cy'];

/** Three entries of ten facts each, four a call and one call a night: a pass of three nights. */
async function threeNights(): Promise<{ ctx: WorkspaceRequestContext; bookId: string; order: string[]; keys: string[] }> {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'Rolled back' })).id;
    const made: Array<{ id: string; name: string }> = [];
    for (const name of NAMES) {
        made.push({ id: (await createElement(ctx, bookId, { kind: 'CHARACTER', name, summary: `${selectionSentences(name).age}.` })).id, name });
        expect(await extractPending(ctx, bookId, selectionExtractor(name))).toEqual(['OK']);
        const fact = await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.findFirstOrThrow({ where: { bookId, subjectElementId: made[made.length - 1].id }, select: { id: true } }));
        await cloneFact(fact.id, 9);
    }
    made.sort((a, b) => (a.id < b.id ? -1 : 1));
    return { ctx, bookId, order: made.map((m) => m.name), keys: made.map((m) => `CHARACTER:${m.id}`) };
}

const state = (bookId: string) => runWithoutRls({ reason: 'test' }, (db) => db.continuityCheck.findFirstOrThrow({ where: { bookId }, select: { passCursor: true, passTarget: true } }));

it.each([
    ['rolled back after the first night', [true, false, false]],
    ['rolled forward after the first night', [false, true, true]],
])('%s: each night resumes at the stored cursor, and every entry is checked once', async (_name, nights) => {
    const { ctx, bookId, order, keys } = await threeNights();
    const paid: string[] = [];
    let selections = 0;
    const deps: ContinuityCheckDeps = {
        callsPerNight: 1,
        factsPerCall: 4,
        nightlyCapMicroUsd: 1_000_000_000,
        select: (input) => (selections++, selectHistory(input)),
        checker: () => ({
            extract: async (r) => {
                const text = r.data.find((b) => b.label === 'facts')!.text;
                paid.push(...NAMES.filter((n) => text.includes(selectionSentences(n).age)));
                return { ok: true, output: { contradictions: [{ first: 1, second: 2, kind: 'OTHER' }] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
            },
        }),
    };
    const cursors: Array<string | null> = [];
    const proposed = () => runWithoutRls({ reason: 'test' }, (db) => db.storyFactProposal.findMany({ where: { bookId }, orderBy: { createdAt: 'asc' }, select: { id: true, status: true } }));
    for (const [i, on] of nights.entries()) {
        const before = selections;
        expect(await runNight(ctx, { ...deps, typedSelector: on })).toEqual([i === 2 ? 'OK' : 'PAGED']);
        // The author decides the first night's proposal before the next release takes over.
        if (i === 0) await decideFactProposal(ctx, bookId, (await proposed())[0].id, { decision: 'REJECT' });
        expect(selections > before).toBe(on);
        cursors.push((await state(bookId)).passCursor);
    }
    expect(paid).toEqual(order);
    expect(cursors).toEqual([keys[0], keys[1], null]);
    expect((await state(bookId)).passTarget).toBeNull();
    // Nothing is due again, and the page opens over rows either release wrote.
    expect((await proposed()).map((p) => p.status)).toEqual(['REJECTED', 'PENDING', 'PENDING']);
    expect(await runNight(ctx, deps)).toEqual([]);
    expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'OK', passUnderWay: false });
});

it('a night without the selector sends the newest facts, explains nothing, and still counts what it left out', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'Without it' })).id;
    const t = selectionSentences('Ada');
    const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada', summary: `${t.hides}. ${t.age}.` });
    expect(await extractPending(ctx, bookId, selectionExtractor('Ada'))).toEqual(['OK']);
    const age = await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.findFirstOrThrow({ where: { bookId, predicate: 'AGE' }, select: { id: true } }));
    await cloneFact(age.id, 9);
    const calls: string[] = [];
    const deps: ContinuityCheckDeps = {
        callsPerNight: 1,
        factsPerCall: 4,
        nightlyCapMicroUsd: 1_000_000_000,
        checker: () => ({
            extract: async (r) => {
                calls.push(r.data.find((b) => b.label === 'facts')!.text);
                return { ok: true, output: { contradictions: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
            },
        }),
    };
    expect(await runNight(ctx, { ...deps, typedSelector: true })).toEqual(['OK']);
    expect((await getContinuityPage(ctx, bookId)).selection.subjects).toHaveLength(1);

    await updateElement(ctx, bookId, el.id, { summary: `${t.hides}. ${t.age}. ${t.throws}.`, baseVersion: 1 });
    expect(await extractPending(ctx, bookId, selectionExtractor('Ada'))).toEqual(['OK']);
    expect(await runNight(ctx, { ...deps, typedSelector: false })).toEqual(['OK']);
    // The newest four: the new event, and three of the repeated age. The old possession it could contradict is left out,
    // which is what a rollback gives back, and the page never says otherwise.
    expect([calls[1].includes(t.throws), calls[1].includes(t.hides)]).toEqual([true, false]);
    const page = await getContinuityPage(ctx, bookId);
    expect(page.selection).toMatchObject({ subjects: [], checkedAt: null });
    expect(page.nightly).toMatchObject({ outcome: 'OK', newFactsUnchecked: 0, complete: true });

    // More new facts than the call holds, still without it: the count does not come from a selection.
    await cloneFact(age.id, 6);
    expect(await runNight(ctx, { ...deps, typedSelector: false })).toEqual(['OK']);
    expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ newFactsUnchecked: 2, complete: false });
});
