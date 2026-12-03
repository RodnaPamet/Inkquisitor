/**
 * A 150,000-WORD MANUSCRIPT (Phase 5.H-b, roadmap 5.H item 1): it imports in under two minutes, and the editor's
 * reads do not grow with it — the outline (every part, chapter and scene, no text) and one open scene (its text only;
 * its neighbours are ids) are held to the bible pages' 300 ms at p95, in a number of statements that is the same for
 * a small manuscript and for this one.
 *
 * The import is measured as the author meets it: the preview (the file read and split) and the confirm (the one
 * transaction), each time into a book of its own, at most `IMPORT_P95_BOUND_MS` at p95 (`bible-load.test.ts`'s
 * `measure`, a few runs: each is a whole import). The reads are measured as the pages make them (`manuscript-pages.ts`).
 *
 * Size: CI imports 30,000 words so the Test job keeps its time budget (`MANUSCRIPT_LOAD_WORDS`); `npm run test:load`
 * imports the roadmap's 150,000. The bounds are the same at every size. The numbers are printed (stderr) and
 * recorded in docs/implementation-notes/2026-12-03-5.H-b-speed-and-quality.md.
 */
import { Client } from 'pg';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { confirmManuscriptImport, previewManuscriptImport, type ManuscriptImportDeps } from '@/app-layer/usecases/manuscript-import';
import { loadManuscriptPage, loadScenePage } from '@/app-layer/usecases/manuscript-pages';
import { measure } from '../helpers/bible-load';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());
jest.setTimeout(30 * 60 * 1000);

const WORDS = Number(process.env.MANUSCRIPT_LOAD_WORDS ?? 30_000);
const IMPORT_RUNS = Number(process.env.MANUSCRIPT_IMPORT_RUNS ?? 3);
const RUNS = Number(process.env.BIBLE_LOAD_RUNS ?? 30);
/** Roadmap 5.H item 1: a 150,000-word manuscript imports in under two minutes. */
const IMPORT_P95_BOUND_MS = 120_000;
/** The bible pages' bound (Phase 1.H). */
const READ_P95_BOUND_MS = 300;

const CLEAN: ManuscriptImportDeps = { scan: async () => ({ status: 'CLEAN' as const, engine: 'test', durationMs: 1 }) };
const enc = (s: string) => new TextEncoder().encode(s);
const header = (plan: object, token: string, issuedAt: number) => Buffer.from(JSON.stringify({ token, issuedAt, ...plan }), 'utf8').toString('base64url');

/** A manuscript of about `words` words: chapters of five scenes, scenes of 32 paragraphs of 32 words. */
function manuscript(words: number): string {
    const sentence = 'The tide came in over the stones and the gulls rose crying into the wind again.';
    const perScene = 32 * 32;
    const scenes = Math.max(5, Math.ceil(words / perScene));
    const out: string[] = [];
    for (let s = 0; s < scenes; s++) {
        if (s % 5 === 0) out.push(`# Chapter ${s / 5 + 1}`, '');
        out.push(`## Scene ${s + 1}`, '');
        for (let k = 0; k < 32; k++) out.push(`${sentence} ${sentence}`, '');
    }
    return out.join('\n');
}

async function importInto(ctx: ReturnType<typeof workspaceCtx>, bytes: Uint8Array) {
    const bookId = (await createBook(ctx, { title: 'Loaded' })).id;
    const preview = await previewManuscriptImport(ctx, bookId, { bytes, filename: 'novel.md' }, CLEAN);
    const result = await confirmManuscriptImport(ctx, bookId, { bytes, filename: 'novel.md' }, header(preview.plan, preview.token, preview.issuedAt), CLEAN);
    return { bookId, preview, result };
}

async function statements<T>(fn: () => Promise<T>): Promise<number> {
    const spy = jest.spyOn(Client.prototype, 'query');
    try {
        await fn();
        return spy.mock.calls.length;
    } finally {
        spy.mockRestore();
    }
}

let ctx: ReturnType<typeof workspaceCtx>;
let big: Awaited<ReturnType<typeof importInto>>;
let small: Awaited<ReturnType<typeof importInto>>;
const results: Record<string, { p50: number; p95: number; max: number }> = {};

beforeAll(async () => {
    ctx = workspaceCtx(await createAccount());
    small = await importInto(ctx, enc(manuscript(5_000)));
});

afterAll(() => {
    const lines = Object.entries(results).map(([what, r]) => `  ${what.padEnd(16)} p50 ${r.p50.toFixed(1)} ms   p95 ${r.p95.toFixed(1)} ms   max ${r.max.toFixed(1)} ms`);
    process.stderr.write(`manuscript load (${WORDS} words):\n${lines.join('\n')}\n`);
});

it(`imports a ${WORDS}-word manuscript, preview and confirm, in under two minutes at p95`, async () => {
    const bytes = enc(manuscript(WORDS));
    const last: Array<Awaited<ReturnType<typeof importInto>>> = [];
    const r = await measure(async () => void last.push(await importInto(ctx, bytes)), IMPORT_RUNS, 0);
    results.import = r;
    big = last[last.length - 1];
    // A load test over an empty import proves nothing.
    expect(big.preview.outline.words).toBeGreaterThanOrEqual(WORDS * 0.95);
    expect(big.result.words).toBeGreaterThanOrEqual(WORDS * 0.95);
    expect(r.p95).toBeLessThan(IMPORT_P95_BOUND_MS);
});

it('opens the outline and a scene in the same statements for a small manuscript as for this one', async () => {
    const firstOf = async (bookId: string) => (await loadManuscriptPage(ctx, bookId)).outline.parts[0].chapters[0].scenes[0].id;
    const smallScene = await firstOf(small.bookId);
    const bigScene = await firstOf(big.bookId);
    const outline = { big: await statements(() => loadManuscriptPage(ctx, big.bookId)), small: await statements(() => loadManuscriptPage(ctx, small.bookId)) };
    const open = { big: await statements(() => loadScenePage(ctx, big.bookId, bigScene)), small: await statements(() => loadScenePage(ctx, small.bookId, smallScene)) };
    // Counted, so a count of nothing (a spy that saw no statement) proves nothing.
    expect(outline.small).toBeGreaterThan(0);
    expect(open.small).toBeGreaterThan(0);
    expect(outline.big).toBe(outline.small);
    expect(open.big).toBe(open.small);
    // One scene's text, never another's: the neighbours are ids.
    const scene = (await loadScenePage(ctx, big.bookId, bigScene)).scene;
    expect(scene.nextSceneId).not.toBeNull();
    expect(scene.text.length).toBeLessThan(20_000);
});

it(`the outline and an open scene: p95 under ${READ_P95_BOUND_MS} ms`, async () => {
    const last = (await loadManuscriptPage(ctx, big.bookId)).outline.parts[0].chapters.at(-1)!.scenes.at(-1)!.id;
    results.outline = await measure(() => loadManuscriptPage(ctx, big.bookId), RUNS);
    results['open a scene'] = await measure(() => loadScenePage(ctx, big.bookId, last), RUNS);
    expect(results.outline.p95).toBeLessThan(READ_P95_BOUND_MS);
    expect(results['open a scene'].p95).toBeLessThan(READ_P95_BOUND_MS);
});
