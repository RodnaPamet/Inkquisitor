/**
 * The prose checks (Phase 5.2, D34), against a real PostgreSQL and Redis:
 *
 *   - the debounce THROUGH BullMQ: two saves while the scene's check waits are
 *     one check, and a save while it runs is kept and checked after it
 *   - end to end: a save queues the check, the real worker runs it, the margin
 *     reads it CHECKED with each note's text
 *   - a newer save supersedes a running check (no stale finding is stored)
 *   - a dismissal survives an unchanged sentence and is re-raised when it changes;
 *     a rule turned off hides its notes; the inclusive-language check, turned on,
 *     never reads speech
 *   - nothing in clear: a finding's detail and the baseline are envelopes; a
 *     dismissal is a keyed hash; another workspace reads none of it
 *   - zero is never complete: a scene never checked reads NOT_CHECKED
 */
import { Client } from 'pg';
import type { Worker } from 'bullmq';
import type Redis from 'ioredis';
import { testRedisUrl } from '../helpers/test-redis';

process.env.REDIS_URL = testRedisUrl();
const queueName = `inkquisitor-prose-test-${process.pid}-${Date.now()}`;

import { Queue, Worker as BullWorker, type ConnectionOptions } from 'bullmq';
import { prisma, workspaceKeys } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { closeQueue, enqueue, getQueue } from '@/app-layer/jobs/queue';
import { createJobWorker } from '@/app-layer/jobs/worker';
import { createProcessLogger } from '@/lib/observability/process-logger';
import { closeRedisClient, createRedisClient } from '@/lib/redis';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { createChapter, createScene, deleteScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { executeProseCheck } from '@/app-layer/usecases/prose-check-run';
import { scheduleProseCheck, type EnqueueProseCheck } from '@/app-layer/usecases/prose-check-schedule';
import { clearProseDismissals, dismissProseFinding, getProseCheckSettings, getSceneProseChecks, requestSceneProseCheck, rerunChapterProseChecks, saveProseCheckSettings } from '@/app-layer/usecases/prose-checks';
import { NotFoundError } from '@/lib/errors/types';
import { getBookReadiness } from '@/app-layer/usecases/readiness';
import { PROSE_FINDINGS_PER_RULE_MAX } from '@/lib/prose-checks/vocabulary';
import { createAccount, workspaceCtx } from '../helpers/workspaces';
import { purgeScene } from '../helpers/scene-purge';

const log = createProcessLogger('worker');
let ctx: ReturnType<typeof workspaceCtx>;
let bookId: string;
let connection: Redis;

/** Enqueue a scene's check on this suite's own queue, with the scheduler's options (and, for speed, a shorter delay). */
const toTestQueue =
    (delay?: number, name = queueName): EnqueueProseCheck =>
    (payload, opts) =>
        enqueue('prose-check', payload, { ...opts, ...(delay !== undefined ? { delay } : {}), queueName: name });

/** Wait, bounded, until `probe` answers truthy (a condition, never a clock verdict). */
async function until<T>(probe: () => Promise<T | null | undefined | false>, ms = 20_000): Promise<T> {
    const deadline = Date.now() + ms;
    for (;;) {
        const v = await probe();
        if (v) return v;
        if (Date.now() > deadline) throw new Error('condition not met in time');
        await new Promise((r) => setTimeout(r, 50));
    }
}

beforeAll(async () => {
    ctx = workspaceCtx(await createAccount());
    bookId = (await createBook(ctx, { title: 'Prose book' })).id;
    connection = createRedisClient(testRedisUrl(), 'inkquisitor-prose-test');
});

afterAll(async () => {
    await closeQueue();
    await closeRedisClient(connection);
    await prisma.$disconnect();
});

async function newScene(html: string, title = 'A scene') {
    const chapter = await createChapter(ctx, bookId, { title: `Chapter for ${title}` });
    const scene = await createScene(ctx, bookId, { chapterId: chapter.id, title });
    const saved = await saveSceneText(ctx, bookId, scene.id, { html, baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
    return { chapterId: chapter.id, sceneId: scene.id, revision: saved.revision };
}

async function styleSheet(fields: Array<{ key: string; value: unknown }>) {
    const style = await createElement(ctx, bookId, { kind: 'STYLE', name: `Sheet ${Math.random().toString(36).slice(2, 7)}`, fields: [{ key: 'style_scope', value: 'whole_book' }] });
    await updateElementFields(ctx, bookId, style.id, { fields, baseVersion: style.versionNumber });
    return style.id;
}

describe('the debounce, through BullMQ', () => {
    it('two saves while a scene’s check waits are ONE check, moved to after the newer save', async () => {
        const q = getQueue(queueName);
        // Through the scheduler itself (its deduplication options), onto this suite's queue.
        const schedule = () => scheduleProseCheck(ctx.workspaceId, 'debounce-a', { enqueue: toTestQueue(60_000) });
        expect(await schedule()).toBe('SCHEDULED');
        const first = (await q.getDelayed()).filter((j) => j.data.sceneId === 'debounce-a');
        expect(first).toHaveLength(1);
        const firstDue = Number(await connection.zscore(`bull:${queueName}:delayed`, first[0].id!));
        await new Promise((r) => setTimeout(r, 20));
        expect(await schedule()).toBe('SCHEDULED');
        const jobs = (await q.getDelayed()).filter((j) => j.data.sceneId === 'debounce-a');
        expect(jobs).toHaveLength(1);
        // Rescheduled: due later than it was (the delayed set's score holds the due time).
        expect(Number(await connection.zscore(`bull:${queueName}:delayed`, jobs[0].id!))).toBeGreaterThan(firstDue);
        await q.obliterate({ force: true });
    });

    it('a save while the check RUNS is kept, and checked once it finishes', async () => {
        const name = `${queueName}-active`;
        const runs: string[] = [];
        let release!: () => void;
        const held = new Promise<void>((r) => (release = r));
        const workerConnection = createRedisClient(testRedisUrl(), 'inkquisitor-prose-test-worker');
        const worker = new BullWorker(
            name,
            async (job) => {
                runs.push(String(job.data.sceneId));
                if (runs.length === 1) await held;
            },
            { connection: workerConnection as unknown as ConnectionOptions },
        );
        try {
            const schedule = () => scheduleProseCheck(ctx.workspaceId, 'active-a', { enqueue: toTestQueue(0, name) });
            await schedule();
            await until(async () => runs.length === 1);
            // The save lands while the first check runs: a plain job id would be ignored here.
            await schedule();
            release();
            await until(async () => runs.length === 2);
            expect(runs).toEqual(['active-a', 'active-a']);
        } finally {
            release();
            await worker.close();
            const q = new Queue(name, { connection: workerConnection as unknown as ConnectionOptions });
            await q.obliterate({ force: true });
            await q.close();
            await closeRedisClient(workerConnection);
        }
    });
});

describe('end to end: a save, the debounced job, the real worker, the margin', () => {
    let worker: Worker;
    let workerConnection: Redis;
    beforeAll(async () => {
        workerConnection = createRedisClient(testRedisUrl(), 'inkquisitor-prose-e2e-worker');
        worker = createJobWorker({ connection: workerConnection, log, queueName });
        await worker.waitUntilReady();
    });
    afterAll(async () => {
        await worker?.close();
        await closeRedisClient(workerConnection);
    });

    it('stores the check of the saved text and reads it CHECKED, each note with the text it covers', async () => {
        const { sceneId } = await newScene('<p>Placeholder.</p>', 'End to end');
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).status).toBe('NOT_CHECKED');
        const saved = await saveSceneText(ctx, bookId, sceneId, { html: '<p>He was very tired. The the door opened.</p>', baseRevision: 1 }, { enqueueProseCheck: toTestQueue(100) });
        expect(saved.proseCheck).toBe('SCHEDULED');
        const view = await until(async () => {
            const v = await getSceneProseChecks(ctx, bookId, sceneId);
            return v.status === 'CHECKED' ? v : null;
        });
        expect(view.findings.map((f) => [f.ruleId, f.matched])).toEqual([
            ['intensifiers', 'very'],
            ['repeated-words', 'the'],
        ]);
        expect(view.findings[0].suggestion).toMatchObject({ replacement: '', matched: 'very ' });
        expect(view.checkedRevision).toBe(saved.revision);
    });
});

describe('batches: a check cut at a bound goes on over the rest of the scene (6.H-a, #83)', () => {
    const LINES = PROSE_FINDINGS_PER_RULE_MAX * 2 + 10;
    const line = (i: number) => `Line ${i} came and he was very tired.`;

    it('shows one batch, re-runs it while its notes stand, shows the next once they are handled, and reaches the end', async () => {
        const own = (await createBook(ctx, { title: 'Batched book' })).id;
        const chapter = await createChapter(ctx, own, { title: 'Long chapter' });
        const scene = await createScene(ctx, own, { chapterId: chapter.id, title: 'Long scene' });
        const html = Array.from({ length: LINES }, (_, i) => `<p>${line(i)}</p>`).join('');
        const saved = await saveSceneText(ctx, own, scene.id, { html, baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        const sceneId = scene.id;
        const lineOf = (matched: { start: number }, text: string) => text.slice(0, matched.start).split('\n').length - 1;

        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const first = await getSceneProseChecks(ctx, own, sceneId);
        expect(first.status).toBe('CHECKED');
        expect(first.findingsCut).toBe(true);
        expect(first.batch).toEqual({ number: 1, more: true, handled: false });
        // The readiness item does not count the scene reviewed while more of it remains, even once its notes are handled.
        const notReviewed = async () => {
            const item = (await getBookReadiness(ctx, own)).stages.flatMap((s) => s.items).find((i) => i.id === 'revision.prose_checks')!;
            return item.missing.entries.find((e) => e.kind === 'SCENE' && e.id === sceneId);
        };
        expect(await notReviewed()).toMatchObject({ lacks: ['NOTES', 'MORE_NOTES'] });

        // A re-run with its notes standing shows the SAME batch.
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const again = await getSceneProseChecks(ctx, own, sceneId);
        expect(again.batch.number).toBe(1);
        expect(again.findings.map((f) => [f.ruleId, f.start])).toEqual(first.findings.map((f) => [f.ruleId, f.start]));

        // Handle every batch in turn: each note dismissed; only the last dismissal of a batch queues the next.
        const seenLines: number[] = [];
        let view = again;
        const text = Array.from({ length: LINES }, (_, i) => line(i)).join('\n');
        for (let batch = 1; ; batch++) {
            expect(view.batch.number).toBe(batch);
            seenLines.push(...view.findings.filter((f) => f.ruleId === 'intensifiers').map((f) => lineOf(f, text)));
            const queued: string[] = [];
            const results = [];
            for (const f of view.findings) results.push(await dismissProseFinding(ctx, own, { findingId: f.id }, { enqueue: async (payload) => void queued.push(payload.sceneId) }));
            if (!view.batch.more) {
                expect(results.every((r) => r.nextBatch === null)).toBe(true);
                expect(queued).toEqual([]);
                break;
            }
            expect(results.slice(0, -1).every((r) => r.nextBatch === null)).toBe(true);
            expect(results[results.length - 1].nextBatch).toBe('SCHEDULED');
            expect(queued).toEqual([sceneId]);
            const handled = await getSceneProseChecks(ctx, own, sceneId);
            expect(handled.batch).toEqual({ number: batch, more: true, handled: true });
            expect(await notReviewed()).toMatchObject({ lacks: ['MORE_NOTES'] });
            await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
            view = await getSceneProseChecks(ctx, own, sceneId);
            if (batch > 10) throw new Error('no progress');
        }
        // Every line's intensifier was shown exactly once, over the batches, and the scene now reads reviewed.
        expect(seenLines).toEqual(Array.from({ length: LINES }, (_, i) => i));
        expect(view.batch.number).toBeGreaterThanOrEqual(3);
        expect(await notReviewed()).toBeUndefined();

        // A changed text starts again from the first batch; batches whose notes are all handled already are passed
        // over in the same job, so the author is shown only what is new.
        await saveSceneText(ctx, own, sceneId, { html: `${html}<p>At the end he was really very cold.</p>`, baseRevision: saved.revision }, { enqueueProseCheck: async () => undefined });
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const changed = await getSceneProseChecks(ctx, own, sceneId);
        expect(changed.batch.number).toBeGreaterThan(1);
        expect(changed.findings.length).toBeGreaterThan(0);
        expect(changed.findings.every((f) => f.matched !== '' && f.start >= text.length)).toBe(true);
        // A hang guard, not a speed bound: some hundreds of dismissals, each its own transaction, took past Jest's
        // 5 s default on a loaded host (#111 review run).
    }, 30_000);
});

describe('the job', () => {
    it('a newer save supersedes a running check: nothing stale is stored', async () => {
        const { sceneId, revision } = await newScene('<p>He was very tired.</p>', 'Superseded');
        const r = await executeProseCheck(
            { workspaceId: ctx.workspaceId, sceneId },
            { beforeStore: async () => void (await saveSceneText(ctx, bookId, sceneId, { html: '<p>He was tired.</p>', baseRevision: revision }, { enqueueProseCheck: async () => undefined })) },
        );
        expect(r.outcome).toBe('SUPERSEDED');
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).status).toBe('NOT_CHECKED');
        // Its own check then runs over the newer text.
        expect((await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId })).outcome).toBe('CHECKED');
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).findings).toEqual([]);
    });

    it('a details-only save (a new revision, the same text) leaves the check standing', async () => {
        const { sceneId } = await newScene('<p>He was very tired.</p>', 'Details only');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        await prisma.manuscriptScene.update({ where: { id: sceneId }, data: { revision: { increment: 1 } } });
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).status).toBe('CHECKED');
    });

    it('a dismissal holds while its sentence is unchanged and the note returns when the sentence changes', async () => {
        const { sceneId, revision } = await newScene('<p>He was very tired. The sea rose.</p>', 'Dismissal');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const first = await getSceneProseChecks(ctx, bookId, sceneId);
        const note = first.findings.find((f) => f.ruleId === 'intensifiers')!;
        await dismissProseFinding(ctx, bookId, { findingId: note.id });
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).findings.map((f) => f.ruleId)).not.toContain('intensifiers');
        // Another sentence changes: the note stays dismissed.
        const r2 = await saveSceneText(ctx, bookId, sceneId, { html: '<p>He was very tired. The sea fell.</p>', baseRevision: revision }, { enqueueProseCheck: async () => undefined });
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const second = await getSceneProseChecks(ctx, bookId, sceneId);
        expect(second.findings.map((f) => f.ruleId)).not.toContain('intensifiers');
        expect(second.dismissed).toBe(1);
        // Its own sentence changes: the note is raised again.
        await saveSceneText(ctx, bookId, sceneId, { html: '<p>He was very weary. The sea fell.</p>', baseRevision: r2.revision }, { enqueueProseCheck: async () => undefined });
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).findings.map((f) => f.ruleId)).toContain('intensifiers');
        // Clearing brings every dismissed note back.
        expect((await clearProseDismissals(ctx, bookId)).cleared).toBeGreaterThanOrEqual(1);
    });

    it('a rule turned off for the book hides its notes at once, and on again shows them', async () => {
        const { sceneId } = await newScene('<p>The the harbour was empty.</p>', 'Rule off');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).findings.map((f) => f.ruleId)).toContain('repeated-words');
        await saveProseCheckSettings(ctx, bookId, { alexEnabled: false, rulesOff: ['repeated-words'], rulesOn: [] });
        const off = await getSceneProseChecks(ctx, bookId, sceneId);
        expect(off.findings.map((f) => f.ruleId)).not.toContain('repeated-words');
        expect(off.hiddenByRule).toBeGreaterThanOrEqual(1);
        await saveProseCheckSettings(ctx, bookId, { alexEnabled: false, rulesOff: [], rulesOn: [] });
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).findings.map((f) => f.ruleId)).toContain('repeated-words');
        await expect(saveProseCheckSettings(ctx, bookId, { alexEnabled: false, rulesOff: ['inclusive-language'], rulesOn: [] })).rejects.toMatchObject({ details: { reason: 'UNKNOWN_RULE' } });
    });

    it('an opt-in rule (5.H-b review) is checked but hidden until the author turns it on, and off again hides it', async () => {
        const { sceneId } = await newScene('<p>She saw the gulls in order to count them.</p>', 'Opt in');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const before = await getSceneProseChecks(ctx, bookId, sceneId);
        expect(before.findings.map((f) => f.ruleId)).not.toContain('filter-words');
        expect(before.findings.map((f) => f.ruleId)).not.toContain('wordy');
        expect(before.hiddenByRule).toBeGreaterThanOrEqual(2);
        // Naming an opt-in rule in rulesOff says nothing; rulesOn turns it on (no re-check: it was checked all along).
        const saved = await saveProseCheckSettings(ctx, bookId, { alexEnabled: false, rulesOff: ['filter-words'], rulesOn: ['filter-words'] });
        expect(saved).toMatchObject({ rulesOff: [], rulesOn: ['filter-words'] });
        const on = await getSceneProseChecks(ctx, bookId, sceneId);
        expect(on.status).toBe('CHECKED');
        expect(on.findings.filter((f) => f.ruleId === 'filter-words').map((f) => f.matched)).toEqual(['saw']);
        expect(on.findings.map((f) => f.ruleId)).not.toContain('wordy');
        await saveProseCheckSettings(ctx, bookId, { alexEnabled: false, rulesOff: [], rulesOn: [] });
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).findings.map((f) => f.ruleId)).not.toContain('filter-words');
        // Only an opt-in rule is turned on.
        await expect(saveProseCheckSettings(ctx, bookId, { alexEnabled: false, rulesOff: [], rulesOn: ['repeated-words'] })).rejects.toMatchObject({ details: { reason: 'UNKNOWN_RULE' } });
    });

    it('the inclusive-language check, turned on, reads narration and never speech; turning it on marks old checks OUTDATED', async () => {
        const book = (await createBook(ctx, { title: 'Alex book' })).id;
        const chapter = await createChapter(ctx, book, { title: 'One' });
        const scene = await createScene(ctx, book, { chapterId: chapter.id, title: 'Alex' });
        // 5.H-b: the check keeps only slurs and loaded terms, never a relation, a title or an occupation ("fireman").
        await saveSceneText(ctx, book, scene.id, { html: '<p>“The eskimo is late,” she said. The eskimo waited by the fireman’s wife.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: scene.id });
        expect((await getSceneProseChecks(ctx, book, scene.id)).findings.map((f) => f.ruleId)).not.toContain('inclusive-language');
        await saveProseCheckSettings(ctx, book, { alexEnabled: true, rulesOff: [], rulesOn: [] });
        expect((await getSceneProseChecks(ctx, book, scene.id)).status).toBe('OUTDATED');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: scene.id });
        const view = await getSceneProseChecks(ctx, book, scene.id);
        expect(view.status).toBe('CHECKED');
        expect(view.findings.filter((f) => f.ruleId === 'inclusive-language').map((f) => f.matched)).toEqual(['eskimo']);
    });

    it('a style sheet change marks a check OUTDATED, and the new check runs its rules', async () => {
        const book = (await createBook(ctx, { title: 'Sheet book' })).id;
        bookId = book;
        const { sceneId } = await newScene('<p>The colour faded. She walks home.</p>', 'Sheet');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const before = await getSceneProseChecks(ctx, bookId, sceneId);
        expect(before.rulesNotRun).toEqual(expect.arrayContaining(['tense-slip', 'spelling-variant']));
        const sheetId = await styleSheet([
            { key: 'check_tense', value: 'past' },
            { key: 'check_spelling', value: 'american' },
        ]);
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).status).toBe('OUTDATED');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const after = await getSceneProseChecks(ctx, bookId, sceneId);
        expect(after.styleSheetElementId).toBe(sheetId);
        expect(after.findings.map((f) => [f.ruleId, f.matched])).toEqual(
            expect.arrayContaining([
                ['spelling-variant', 'colour'],
                ['tense-slip', 'walks'],
            ]),
        );
        expect((await getProseCheckSettings(ctx, bookId)).styleSheet?.elementId).toBe(sheetId);
    });

    it('stores nothing in clear: the detail and the baseline are envelopes, a dismissal is a keyed hash', async () => {
        const MARK = 'Zephyrquill';
        bookId = (await createBook(ctx, { title: 'Clear book' })).id;
        const { sceneId } = await newScene(`<p>${'The harbour was quiet. '.repeat(40)}${MARK} ${MARK} ${MARK} ${MARK} was very loud.</p>`, 'Clear');
        await styleSheet([{ key: 'avoided_words', value: [MARK.toLowerCase()] }]);
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const view = await getSceneProseChecks(ctx, bookId, sceneId);
        const banned = view.findings.find((f) => f.ruleId === 'banned-words')!;
        expect(banned.params.word).toBe(MARK);
        await dismissProseFinding(ctx, bookId, { findingId: banned.id });
        const pg = new Client({ connectionString: process.env.DATABASE_URL });
        await pg.connect();
        try {
            const findings = await pg.query('SELECT detail, "sentenceKey" FROM "ProseFinding" WHERE "workspaceId" = $1', [ctx.workspaceId]);
            expect(findings.rows.length).toBeGreaterThan(0);
            for (const row of findings.rows) {
                expect(row.detail).toMatch(/^v2:/);
                expect(row.sentenceKey).toMatch(/^[0-9a-f]{64}$/);
            }
            const all = JSON.stringify((await pg.query('SELECT * FROM "ProseFinding" WHERE "workspaceId" = $1', [ctx.workspaceId])).rows);
            const dismissals = JSON.stringify((await pg.query('SELECT * FROM "ProseDismissal" WHERE "workspaceId" = $1', [ctx.workspaceId])).rows);
            const checks = JSON.stringify((await pg.query('SELECT * FROM "SceneProseCheck" WHERE "workspaceId" = $1', [ctx.workspaceId])).rows);
            const baselines = (await pg.query('SELECT baseline FROM "ProseBookBaseline" WHERE "workspaceId" = $1', [ctx.workspaceId])).rows;
            for (const blob of [all, dismissals, checks, JSON.stringify(baselines)]) expect(blob.toLowerCase()).not.toContain(MARK.toLowerCase());
            for (const b of baselines) expect(b.baseline).toMatch(/^v2:/);
        } finally {
            await pg.end();
        }
    });

    it('another workspace reads none of it; a reader reads and cannot act', async () => {
        const { sceneId } = await newScene('<p>He was very tired.</p>', 'Isolation');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const stranger = workspaceCtx(await createAccount());
        await expect(getSceneProseChecks(stranger, bookId, sceneId)).rejects.toBeInstanceOf(NotFoundError);
        const reader = { ...workspaceCtx({ userId: ctx.userId, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'READER') };
        expect((await getSceneProseChecks(reader, bookId, sceneId)).status).toBe('CHECKED');
        await expect(requestSceneProseCheck(reader, bookId, sceneId, { enqueue: async () => undefined })).rejects.toMatchObject({ status: 403 });
    });

    it('a chapter re-run queues every scene; a deleted scene is checked no more (5.H-a), and its purge takes its check', async () => {
        const chapter = await createChapter(ctx, bookId, { title: 'Re-run' });
        const a = await createScene(ctx, bookId, { chapterId: chapter.id, title: 'A' });
        const b = await createScene(ctx, bookId, { chapterId: chapter.id, title: 'B' });
        const queued: string[] = [];
        const r = await rerunChapterProseChecks(ctx, bookId, chapter.id, { enqueue: async (p) => void queued.push(p.sceneId) });
        expect(r).toEqual({ queued: 2, notQueued: 0, scheduled: 'SCHEDULED' });
        expect(queued.sort()).toEqual([a.id, b.id].sort());
        await saveSceneText(ctx, bookId, a.id, { html: '<p>Very well.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: a.id });
        await deleteScene(ctx, bookId, a.id);
        expect((await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: a.id })).outcome).toBe('SCENE_GONE');
        expect(await getSceneProseChecks(ctx, bookId, a.id).catch((e) => e)).toBeInstanceOf(NotFoundError);
        // A re-run of the chapter no longer queues it.
        const again: string[] = [];
        await rerunChapterProseChecks(ctx, bookId, chapter.id, { enqueue: async (p) => void again.push(p.sceneId) });
        expect(again).toEqual([b.id]);
        await purgeScene(a.id);
        expect(await prisma.sceneProseCheck.count({ where: { sceneId: a.id } })).toBe(0);
    });

    it('the store takes the scene’s row before its check’s: a chapter deletion meanwhile neither deadlocks nor fails', async () => {
        // A chapter's PURGE takes no scene lock: its cascade locks the scene row, then the scene's check (since the D36
        // addendum a chapter is deleted for good only 30 days after its soft deletion, so the purge is that cascade).
        const { chapterId, sceneId } = await newScene('<p>He was very tired.</p>', 'Lock order');
        expect((await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId })).outcome).toBe('CHECKED');
        const deletion = new Client({ connectionString: process.env.DATABASE_URL });
        await deletion.connect();
        try {
            await deletion.query('BEGIN');
            await deletion.query(`SET LOCAL lock_timeout = '20s'`);
            await deletion.query('SELECT id FROM "ManuscriptScene" WHERE id = $1 FOR UPDATE', [sceneId]);
            const pid = (await deletion.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
            const job = executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
            // The job's store now waits on the scene row the deletion holds (a condition, polled).
            await until(async () => {
                const r = await deletion.query('SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND pid <> $1', [pid]);
                return r.rows[0].n > 0;
            });
            await deletion.query(`UPDATE "ManuscriptChapter" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - interval '31 days' WHERE id = $1`, [chapterId]);
            await deletion.query('DELETE FROM "ManuscriptChapter" WHERE id = $1', [chapterId]);
            await deletion.query('COMMIT');
            expect(await job).toEqual({ outcome: 'SCENE_GONE', findings: 0 });
        } finally {
            await deletion.end();
        }
        expect(await prisma.sceneProseCheck.count({ where: { sceneId } })).toBe(0);
    });

    it('two dismissals of one note at once both succeed (a double click is not an error)', async () => {
        const { sceneId } = await newScene('<p>He was very tired.</p>', 'Double dismissal');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId });
        const note = (await getSceneProseChecks(ctx, bookId, sceneId)).findings.find((f) => f.ruleId === 'intensifiers')!;
        const results = await Promise.allSettled(Array.from({ length: 6 }, () => dismissProseFinding(ctx, bookId, { findingId: note.id })));
        expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).findings.map((f) => f.ruleId)).not.toContain('intensifiers');
    });

    it('a check past the workspace’s minute goes back on the queue and runs nothing', async () => {
        const { sceneId } = await newScene('<p>He was very tired.</p>', 'Rate');
        const requeued: unknown[] = [];
        const r = await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId }, { charge: () => 5_000, requeue: async (p, o) => void requeued.push({ p, o }) });
        expect(r.outcome).toBe('RATE_LIMITED');
        expect(requeued).toEqual([{ p: { workspaceId: ctx.workspaceId, sceneId }, o: expect.objectContaining({ delay: 5_000 }) }]);
        expect((await getSceneProseChecks(ctx, bookId, sceneId)).status).toBe('NOT_CHECKED');
    });

    it('a workspace whose key will not unwrap fails only its own check, named, and another workspace’s runs', async () => {
        const broken = workspaceCtx(await createAccount());
        const book = (await createBook(broken, { title: 'Broken key' })).id;
        const chapter = await createChapter(broken, book, { title: 'One' });
        const scene = await createScene(broken, book, { chapterId: chapter.id, title: 'Locked' });
        await saveSceneText(broken, book, scene.id, { html: '<p>He was very tired.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        const row = await runWithoutRls({ reason: 'test' }, (db) => db.workspace.findUniqueOrThrow({ where: { id: broken.workspaceId }, select: { encryptedDek: true } }));
        const wrapped = row.encryptedDek!;
        const at = Math.floor(wrapped.length * 0.6);
        try {
            await runWithoutRls({ reason: 'test' }, (db) => db.workspace.update({ where: { id: broken.workspaceId }, data: { encryptedDek: wrapped.slice(0, at) + (wrapped[at] === 'A' ? 'B' : 'A') + wrapped.slice(at + 1) } }));
            workspaceKeys.clear(broken.workspaceId);
            await expect(executeProseCheck({ workspaceId: broken.workspaceId, sceneId: scene.id })).resolves.toEqual({ outcome: 'FAILED', findings: 0 });
            const { sceneId } = await newScene('<p>He was very tired.</p>', 'Healthy');
            expect((await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId })).outcome).toBe('CHECKED');
        } finally {
            await runWithoutRls({ reason: 'test' }, (db) => db.workspace.update({ where: { id: broken.workspaceId }, data: { encryptedDek: wrapped } }));
            workspaceKeys.clear(broken.workspaceId);
        }
    });
});
