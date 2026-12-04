/**
 * The Readiness page under load (Phase 6.1, D38): a large book — the bible load test's elements and a long manuscript
 * whose every scene carries a prose check (half of them saved since, so their text is read and compared by its keyed
 * hash), notes on each, and many promises — and the page's read (`getBookReadiness`) held to 300 ms at p95, the bound
 * the bible and Continuity pages are held to (`measure`, the same helper).
 *
 * Bounded, and COUNTED: every statement the read sends (transaction control included) is counted for a small book and
 * for the load book, and must be the same number — no read grows with the book. Author text is decrypted only for
 * the titles a list shows and for the scene texts a check must be compared against.
 *
 * Size: CI runs a smaller book (`BIBLE_LOAD_ELEMENTS` 400, `BIBLE_LOAD_MANUSCRIPT_WORDS` 30,000);
 * `npm run test:load` runs the roadmap's 2,000 elements and a 150,000-word manuscript. The p95 bound is the same at
 * every size. The numbers are printed (stderr) and recorded in docs/implementation-notes/2026-12-04-6.1-readiness.md.
 */
import pg from 'pg';
import { prisma } from '@/lib/db';
import { getBookReadiness } from '@/app-layer/usecases/readiness';
import { readBookCheckSetup } from '@/app-layer/usecases/prose-check-setup';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { proseConfigKey, proseSentenceKey, proseTextKey } from '@/lib/prose-checks/keys';
import { PROSE_RULES_VERSION } from '@/lib/prose-checks/vocabulary';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { measure, seedLoadBook, seedLoadManuscript } from '../helpers/bible-load';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const ELEMENTS = Number(process.env.BIBLE_LOAD_ELEMENTS ?? 400);
const WORDS = Number(process.env.BIBLE_LOAD_MANUSCRIPT_WORDS ?? 30_000);
const RUNS = Number(process.env.BIBLE_LOAD_RUNS ?? 30);
const P95_BOUND_MS = 300;
const THREADS = 300;

let ctx: WorkspaceRequestContext;
let big: { bookId: string; scenes: number };
let small: { bookId: string; scenes: number };
const results: Record<string, { p50: number; p95: number; max: number }> = {};

jest.setTimeout(30 * 60 * 1000);

/** Every scene a prose check at its text (odd scenes saved since, by revision: their text is compared), two notes each, and promises. */
async function seedReadinessRows(bookId: string): Promise<void> {
    await runInWorkspaceContext(
        ctx,
        async (db) => {
            const setup = await readBookCheckSetup(db, ctx.workspaceId, bookId);
            const configKey = proseConfigKey(ctx.workspaceId, setup.sheetFor(null), setup.alexEnabled);
            const scenes = await db.manuscriptScene.findMany({ where: { workspaceId: ctx.workspaceId, bookId }, select: { id: true, text: true }, take: 10_000 });
            for (let i = 0; i < scenes.length; i += 1) {
                const s = scenes[i];
                if (i % 2 === 1) await db.manuscriptScene.update({ where: { id: s.id }, data: { revision: 2 } });
                const check = await db.sceneProseCheck.create({
                    data: { workspaceId: ctx.workspaceId, bookId, sceneId: s.id, revision: i % 2 === 1 ? 1 : 0, textKey: proseTextKey(ctx.workspaceId, s.text), rulesVersion: PROSE_RULES_VERSION, configKey, charsChecked: s.text.length, wordsChecked: 2_500, sentences: 100 },
                    select: { id: true },
                });
                await db.proseFinding.createMany({
                    data: [0, 1].map((n) => ({ workspaceId: ctx.workspaceId, checkId: check.id, ruleId: 'repeated-words', severity: 'NOTE', start: n * 10, end: n * 10 + 3, sentenceKey: proseSentenceKey(ctx.workspaceId, 'repeated-words', `${s.id}:${n}`), detail: '{}' })),
                });
            }
            await db.storyThread.createMany({ data: Array.from({ length: THREADS }, (_, i) => ({ workspaceId: ctx.workspaceId, bookId, kind: i % 2 === 0 ? 'PROMISE' : 'CLUE', title: `Thread ${i}`, state: i % 3 === 0 ? (i % 2 === 0 ? 'PAID_OFF' : 'REVEALED') : 'OPEN' })) });
        },
        { timeout: 600_000 },
    );
}

beforeAll(async () => {
    ctx = workspaceCtx(await createAccount());
    await prisma.$executeRawUnsafe('ANALYZE "BibleElement", "BibleField", "ManuscriptScene", "SceneProseCheck", "ProseFinding", "StoryThread", "StaleFlag", "BibleEntryVersion"');
    const started = performance.now();
    const bigBook = await seedLoadBook(ctx, { elements: ELEMENTS, versions: ELEMENTS });
    const bigScript = await seedLoadManuscript(ctx, bigBook.bookId, WORDS);
    await seedReadinessRows(bigBook.bookId);
    big = { bookId: bigBook.bookId, scenes: bigScript.scenes };
    const smallBook = await seedLoadBook(ctx, { elements: 100, versions: 100 });
    const smallScript = await seedLoadManuscript(ctx, smallBook.bookId, 10_000);
    await seedReadinessRows(smallBook.bookId);
    small = { bookId: smallBook.bookId, scenes: smallScript.scenes };
    process.stderr.write(`readiness load: seeded ${ELEMENTS} elements and a ${bigScript.words}-word manuscript (${bigScript.scenes} scenes) in ${Math.round(performance.now() - started)} ms\n`);
});

afterAll(() => {
    const lines = Object.entries(results).map(([page, r]) => `  ${page.padEnd(16)} p50 ${r.p50.toFixed(1)} ms   p95 ${r.p95.toFixed(1)} ms   max ${r.max.toFixed(1)} ms`);
    process.stderr.write(`readiness load (${ELEMENTS} elements, ${WORDS} words, ${RUNS} runs):\n${lines.join('\n')}\n`);
});

it('seeded what it says (a load test over an empty book proves nothing): every scene read, half compared by text, notes counted', async () => {
    const v = await getBookReadiness(ctx, big.bookId);
    const prose = v.stages.flatMap((s) => s.items).find((i) => i.id === 'revision.prose_checks')!;
    expect(prose).toMatchObject({ status: 'MISSING', readCut: false, measure: { kind: 'ratio', done: 0, total: big.scenes }, missing: { total: big.scenes, cut: true } });
    // Every check stood (the odd scenes only by their text's key): each listed scene has notes left, none "not checked".
    for (const e of prose.missing.entries) expect(e).toMatchObject({ kind: 'SCENE', lacks: ['NOTES'], notes: 2 });
    const threads = v.stages.flatMap((s) => s.items).find((i) => i.id === 'revision.threads')!;
    expect(threads.measure).toEqual({ kind: 'ratio', done: THREADS / 3, total: THREADS });
    const words = v.stages.flatMap((s) => s.items).find((i) => i.id === 'draft.scenes_pov_outcome')!;
    expect(words.measure).toEqual({ kind: 'ratio', done: 0, total: big.scenes });
});

it(`the page's read: p95 under ${P95_BOUND_MS} ms`, async () => {
    const r = await measure(() => getBookReadiness(ctx, big.bookId), RUNS);
    results['readiness page'] = r;
    expect(r.p95).toBeLessThan(P95_BOUND_MS);
});

it('the read’s statements do not grow with the book: the same count for a small book as for the load book', async () => {
    const count = async (bookId: string): Promise<number> => {
        await getBookReadiness(ctx, bookId);
        const spy = jest.spyOn(pg.Client.prototype, 'query');
        try {
            await getBookReadiness(ctx, bookId);
            return spy.mock.calls.length;
        } finally {
            spy.mockRestore();
        }
    };
    const few = await count(small.bookId);
    const many = await count(big.bookId);
    process.stderr.write(`readiness load: the read made ${few} statements at ${small.scenes} scenes, ${many} at ${big.scenes}\n`);
    expect(few).toBeGreaterThan(0);
    expect(many).toBe(few);
});
