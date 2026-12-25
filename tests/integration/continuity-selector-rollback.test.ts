/**
 * THE SELECTOR IS ROLLED BACK (OR FORWARD) IN THE MIDDLE OF A PASS (reasoning roadmap, I1's exit test), against a real
 * PostgreSQL. A rollback deploys a release whose `planNight` is given no `selectOversized`; that release is stood in
 * for here by the real `planNight` with the selector taken away, so everything else — the claim, the cursor, the call,
 * the settlement — is the product's. What must hold is about what the night STORED: the next night resumes from the
 * cursor, whichever release wrote it, checks every remaining entry, and pays for none twice.
 */
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createBook } from '@/app-layer/usecases/books';
import { getContinuityPage } from '@/app-layer/usecases/continuity';
import type { ContinuityCheckDeps } from '@/app-layer/usecases/continuity-check';
import { runNight, selectionExtractor, selectionSentences } from '../helpers/continuity';
import { cloneFact, extractPending } from '../helpers/facts';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

let withSelector = true;
let selections = 0;
jest.mock('@/lib/continuity/night-plan', () => {
    const actual = jest.requireActual('@/lib/continuity/night-plan');
    return {
        ...actual,
        planNight: (input: { selectOversized?: (...args: unknown[]) => unknown }) =>
            actual.planNight({ ...input, selectOversized: withSelector ? (...args: unknown[]) => (selections++, input.selectOversized!(...args)) : undefined }),
    };
});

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
    const deps: ContinuityCheckDeps = {
        callsPerNight: 1,
        factsPerCall: 4,
        nightlyCapMicroUsd: 1_000_000_000,
        checker: () => ({
            extract: async (r) => {
                const text = r.data.find((b) => b.label === 'facts')!.text;
                paid.push(...NAMES.filter((n) => text.includes(selectionSentences(n).age)));
                return { ok: true, output: { contradictions: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
            },
        }),
    };
    const cursors: Array<string | null> = [];
    selections = 0;
    for (const [i, on] of nights.entries()) {
        withSelector = on;
        const before = selections;
        expect(await runNight(ctx, deps)).toEqual([i === 2 ? 'OK' : 'PAGED']);
        expect(selections > before).toBe(on);
        cursors.push((await state(bookId)).passCursor);
    }
    expect(paid).toEqual(order);
    expect(cursors).toEqual([keys[0], keys[1], null]);
    expect((await state(bookId)).passTarget).toBeNull();
    // Nothing is due again, and the page opens over rows either release wrote.
    withSelector = true;
    expect(await runNight(ctx, deps)).toEqual([]);
    expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'OK', passUnderWay: false });
});
