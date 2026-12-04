/**
 * TYPING NEVER WAITS ON ANALYSIS, counted (Phase 5.H-b, roadmap 5.H item 2): an autosave of a 20,000-word scene sends
 * exactly as many statements to PostgreSQL as an autosave of a ten-word one — the save writes the text and its links
 * and nothing per word — and its only background work is ONE queue entry, ids only, a few seconds out, deduplicated
 * on the scene (`reschedule` + `keepLastIfActive`: a burst of saves is one check). Work counted, never timed.
 * The import-graph half (no analysis code reachable from a save route) is `tests/guards/typing-never-waits-on-analysis.test.ts`.
 */
import { Client } from 'pg';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { proseCheckDedupId, type EnqueueProseCheck } from '@/app-layer/usecases/prose-check-schedule';
import { PROSE_CHECK_DEBOUNCE_MS } from '@/lib/prose-checks/vocabulary';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

async function statements<T>(fn: () => Promise<T>): Promise<{ result: T; count: number }> {
    const spy = jest.spyOn(Client.prototype, 'query');
    try {
        return { result: await fn(), count: spy.mock.calls.length };
    } finally {
        spy.mockRestore();
    }
}

const words = (n: number) => Array.from({ length: n }, (_, i) => (i % 12 === 11 ? 'harbour.' : 'tide')).join(' ');
const html = (n: number) => Array.from({ length: Math.max(1, Math.ceil(n / 400)) }, () => `<p>${words(Math.min(400, n))}</p>`).join('');

it('a save costs the same statements whatever the scene’s length, and queues one deduplicated check, ids only', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'Long' })).id;
    const chapterId = (await createChapter(ctx, bookId, { title: 'One' })).id;
    const small = (await createScene(ctx, bookId, { chapterId, title: 'Small' })).id;
    const large = (await createScene(ctx, bookId, { chapterId, title: 'Large' })).id;
    const queued: Array<{ payload: unknown; opts: unknown }> = [];
    const enqueueProseCheck: EnqueueProseCheck = async (payload, opts) => void queued.push({ payload, opts });
    // A first save of each (a first version is written), then the save measured (no version: no checkpoint, recent).
    let rs = (await saveSceneText(ctx, bookId, small, { html: html(10), baseRevision: 0 }, { enqueueProseCheck })).revision;
    let rl = (await saveSceneText(ctx, bookId, large, { html: html(20_000), baseRevision: 0 }, { enqueueProseCheck })).revision;
    const a = await statements(() => saveSceneText(ctx, bookId, small, { html: html(10).replace('tide', 'tides'), baseRevision: rs }, { enqueueProseCheck }));
    const b = await statements(() => saveSceneText(ctx, bookId, large, { html: html(20_000).replace('tide', 'tides'), baseRevision: rl }, { enqueueProseCheck }));
    rs = a.result.revision;
    rl = b.result.revision;
    expect(b.result.wordCount).toBeGreaterThanOrEqual(20_000);
    // Counted, so a count of nothing (a spy that saw no statement) proves nothing.
    expect(a.count).toBeGreaterThan(0);
    expect(b.count).toBe(a.count);
    // Each save that changed the text queued exactly one check: ids only, after the debounce, deduplicated on the scene.
    expect(queued).toHaveLength(4);
    for (const q of queued.slice(2)) {
        expect(Object.keys(q.payload as object).sort()).toEqual(['sceneId', 'workspaceId']);
        expect(q.opts).toMatchObject({ delay: PROSE_CHECK_DEBOUNCE_MS, deduplication: { reschedule: true, keepLastIfActive: true } });
    }
    expect((queued[3].opts as { deduplication: { id: string } }).deduplication.id).toBe(proseCheckDedupId(large));
});
