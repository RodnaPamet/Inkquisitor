/**
 * THE EMBEDDING SWITCH (7.4; D41, issue #89), against a real PostgreSQL with pgvector: a workspace embedded under one
 * revision is backfilled under a new one — resumably, a bounded tick at a time, every vector source model — and the old
 * revision is deleted only by the explicit, audited retirement, which is REFUSED until the backfill has VERIFIED every
 * workspace in scope. Two stub providers of different dimensions stand for the old and the new model; nothing reaches
 * a network.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { createBook, deleteBook, restoreBook } from '@/app-layer/usecases/books';
import { createElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { startInterview } from '@/app-layer/usecases/interviews';
import { executeFactLayerDispatch } from '@/app-layer/usecases/fact-layer-dispatch';
import {
    embeddingCoverage,
    EmbeddingRetirementRefused,
    executeEmbeddingBackfill,
    restartEmbeddingBackfill,
    retireEmbeddingRevision,
    workspaceCursorName,
} from '@/app-layer/usecases/embedding-backfill';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { ingestText } from '../helpers/sources';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const OLD = new StubEmbeddingProvider();
const NEW = new StubEmbeddingProvider(32);
const MODELS = ['Question', 'SourceChunk', 'BibleElement', 'StoryFact', 'Answer'] as const;

async function vectorCount(workspaceId: string, revision: string): Promise<number> {
    return runWithoutRls({ reason: 'test' }, async (db) =>
        Number((await db.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM "VectorEmbedding" WHERE "workspaceId" = ${workspaceId} AND "embeddingRevision" = ${revision}`)[0].n),
    );
}

/** Every vector source row of the workspace that has text, and whether each holds a vector under `revision`. */
async function missingUnder(workspaceId: string, revision: string): Promise<string[]> {
    return runWithoutRls({ reason: 'test' }, async (db) => {
        const rows = await db.$queryRaw<Array<{ model: string; id: string }>>`
            SELECT 'Question' AS model, id FROM "Question" WHERE "workspaceId" = ${workspaceId}
            UNION ALL SELECT 'SourceChunk', id FROM "SourceChunk" WHERE "workspaceId" = ${workspaceId}
            UNION ALL SELECT 'BibleElement', id FROM "BibleElement" WHERE "workspaceId" = ${workspaceId}
            UNION ALL SELECT 'StoryFact', id FROM "StoryFact" WHERE "workspaceId" = ${workspaceId} AND "sourceKind" <> 'SCENE_TEXT'
            UNION ALL SELECT 'Answer', id FROM "Answer" WHERE "workspaceId" = ${workspaceId} AND status = 'ANSWERED'`;
        const held = new Set(
            (await db.$queryRaw<Array<{ k: string }>>`SELECT "sourceModel" || ':' || "sourceId" AS k FROM "VectorEmbedding" WHERE "workspaceId" = ${workspaceId} AND "embeddingRevision" = ${revision}`).map((r) => r.k),
        );
        return rows.map((r) => `${r.model}:${r.id}`).filter((k) => !held.has(k));
    });
}

/** A workspace with a row of every vector source model, embedded under OLD by the product's own paths. */
async function seededWorkspace() {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'Switch' })).id;
    const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren', summary: 'Wren keeps the lock at Harrow Weir.' });
    const view = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId: el.id, depth: 2, detail: 3 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
    const q = view.round!.questions.find((x) => x.kind === 'OPEN')!;
    await answerQuestion(ctx, bookId, view.session.id, q.id, { text: 'She keeps the tide table by lamplight.' });
    await ingestText(ctx, { kind: 'book', bookId }, '# Chapter One\n\nThe weir was older than the town. Wren knew every stone of it.');
    await executeFactLayerDispatch({ enqueue: async () => undefined, extractionOpen: () => false, embedder: () => OLD, workspaceIds: [ctx.workspaceId] });
    return ctx;
}

/** Ticks of the backfill and the minutely dispatcher under `provider` (NEW), until the workspace is verified (bounded). */
async function backfillUntilDone(workspaceIds: string[], cursorName: string, bounds: { scanRows?: number; textsPerWorkspace?: number } = {}, provider: StubEmbeddingProvider = NEW) {
    let ticks = 0;
    for (; ticks < 40; ticks++) {
        const r = await executeEmbeddingBackfill({ provider: () => provider, workspaceIds, cursorName, ...bounds });
        await executeFactLayerDispatch({ enqueue: async () => undefined, extractionOpen: () => false, embedder: () => provider, workspaceIds });
        if (r.alreadyDone === workspaceIds.length) return ticks;
    }
    throw new Error('the backfill never verified the workspace');
}

/** The content hash each revision's vector of one element was embedded from. */
async function elementHashes(workspaceId: string, elementId: string): Promise<Record<string, string>> {
    const rows = await runWithoutRls({ reason: 'test' }, (db) =>
        db.$queryRaw<Array<{ embeddingRevision: string; contentHash: string }>>`SELECT "embeddingRevision", "contentHash" FROM "VectorEmbedding" WHERE "workspaceId" = ${workspaceId} AND "sourceModel" = 'BibleElement' AND "sourceId" = ${elementId}`,
    );
    return Object.fromEntries(rows.map((r) => [r.embeddingRevision, r.contentHash]));
}

describe('switching the embedding model (7.4, D41)', () => {
    it('backfills every vector source model under the new revision, and retirement waits for verification', async () => {
        const ctx = await seededWorkspace();
        const ws = [ctx.workspaceId];
        const cursorName = `embedding-backfill:test-${randomUUID().slice(0, 8)}`;
        // Every model holds old vectors, and nothing is under the new revision yet (so neither half is vacuous).
        for (const m of MODELS) expect({ m, missing: (await missingUnder(ctx.workspaceId, OLD.revision)).filter((k) => k.startsWith(`${m}:`)) }).toEqual({ m, missing: [] });
        const oldCount = await vectorCount(ctx.workspaceId, OLD.revision);
        expect((await missingUnder(ctx.workspaceId, NEW.revision)).map((k) => k.split(':')[0]).sort()).toEqual(expect.arrayContaining([...MODELS]));

        // Refused before the backfill has verified: nothing is deleted.
        await expect(retireEmbeddingRevision(OLD.revision, NEW.revision, { workspaceIds: ws })).rejects.toMatchObject({ reason: 'BACKFILL_NOT_VERIFIED', pending: 1 });
        expect(await vectorCount(ctx.workspaceId, OLD.revision)).toBe(oldCount);

        // A tick bounded to one text at a time: resumable, and it gets there.
        const ticks = await backfillUntilDone(ws, cursorName, { textsPerWorkspace: 1, scanRows: 3 });
        expect(ticks).toBeGreaterThan(1);
        expect(await missingUnder(ctx.workspaceId, NEW.revision)).toEqual([]);
        const coverage = await embeddingCoverage(NEW.revision, { workspaceIds: ws });
        expect(coverage).toMatchObject({ workspaces: 1, done: 1, pending: [] });
        expect(coverage.vectorsByRevision[OLD.revision]).toBe(oldCount);

        // The same revision is never retired.
        await expect(retireEmbeddingRevision(NEW.revision, NEW.revision, { workspaceIds: ws })).rejects.toBeInstanceOf(EmbeddingRetirementRefused);

        const retired = await retireEmbeddingRevision(OLD.revision, NEW.revision, { workspaceIds: ws });
        expect(retired).toEqual({ workspaces: 1, deleted: oldCount, remaining: 0, restarted: 0, skipped: 0 });
        expect(await vectorCount(ctx.workspaceId, OLD.revision)).toBe(0);
        expect(await missingUnder(ctx.workspaceId, NEW.revision)).toEqual([]);
        const audit = await runWithoutRls({ reason: 'test' }, (db) => db.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'EMBEDDING_REVISION_RETIRED' }, take: 5 }));
        expect(audit).toHaveLength(1);
        expect(JSON.stringify(audit[0].detailsJson)).not.toContain(OLD.revision);
        expect(audit[0].detailsJson).toMatchObject({ deleted: oldCount });
    }, 120_000);

    it('a restart puts a verified workspace back to pending, and the next passes verify it again', async () => {
        const ctx = await seededWorkspace();
        const ws = [ctx.workspaceId];
        const cursorName = `embedding-backfill:test-${randomUUID().slice(0, 8)}`;
        await backfillUntilDone(ws, cursorName);
        expect(await restartEmbeddingBackfill({ workspaceIds: ws })).toEqual({ restarted: 1, truncated: false, nextAfter: null });
        expect((await embeddingCoverage(NEW.revision, { workspaceIds: ws })).pending).toEqual([ctx.workspaceId]);
        await backfillUntilDone(ws, cursorName);
        expect((await embeddingCoverage(NEW.revision, { workspaceIds: ws })).done).toBe(1);
    }, 120_000);

    it('a restart never stops silently at its bound: it says it was cut, and where to go on', async () => {
        const a = workspaceCtx(await createAccount());
        const b = workspaceCtx(await createAccount());
        const ids = [a.workspaceId, b.workspaceId].sort();
        const first = await restartEmbeddingBackfill({ workspaceIds: ids, max: 1 });
        expect(first).toEqual({ restarted: 1, truncated: true, nextAfter: ids[0] });
        expect(await restartEmbeddingBackfill({ workspaceIds: ids, max: 1, after: first.nextAfter! })).toEqual({ restarted: 1, truncated: false, nextAfter: null });
    }, 60_000);

    it('a vector written under the old revision AFTER the workspace was verified is kept by the retirement, rebuilt, and only then retired (7.4 review, b)', async () => {
        const ctx = await seededWorkspace();
        const ws = [ctx.workspaceId];
        const cursorName = `embedding-backfill:test-${randomUUID().slice(0, 8)}`;
        await backfillUntilDone(ws, cursorName);
        expect((await embeddingCoverage(NEW.revision, { workspaceIds: ws })).pending).toEqual([]);
        // A stale writer (a container still on the old model) embeds a new element under OLD only.
        const bookId = (await createBook(ctx, { title: 'Late' })).id;
        const late = await createElement(ctx, bookId, { kind: 'SETTING', name: 'Harrow Weir', summary: 'The weir below the town.' });
        await executeFactLayerDispatch({ enqueue: async () => undefined, extractionOpen: () => false, embedder: () => OLD, workspaceIds: ws });
        expect(await missingUnder(ctx.workspaceId, NEW.revision)).toContain(`BibleElement:${late.id}`);
        expect((await embeddingCoverage(NEW.revision, { workspaceIds: ws })).pending).toEqual([]); // still "verified"

        const first = await retireEmbeddingRevision(OLD.revision, NEW.revision, { workspaceIds: ws });
        // The uncovered vector is KEPT (before the fix it was deleted and never rebuilt), and the workspace starts over.
        expect(first).toMatchObject({ workspaces: 1, remaining: 1, restarted: 1, skipped: 0 });
        expect(await vectorCount(ctx.workspaceId, OLD.revision)).toBe(1);
        expect((await embeddingCoverage(NEW.revision, { workspaceIds: ws })).pending).toEqual([ctx.workspaceId]);

        await backfillUntilDone(ws, cursorName);
        expect(await missingUnder(ctx.workspaceId, NEW.revision)).toEqual([]);
        expect(await retireEmbeddingRevision(OLD.revision, NEW.revision, { workspaceIds: ws })).toMatchObject({ deleted: 1, remaining: 0, restarted: 0 });
        expect(await vectorCount(ctx.workspaceId, OLD.revision)).toBe(0);
    }, 180_000);

    it('a book deleted across the switch and restored after the retirement gets its vectors back (7.4 review, a)', async () => {
        const ctx = await seededWorkspace();
        const ws = [ctx.workspaceId];
        const cursorName = `embedding-backfill:test-${randomUUID().slice(0, 8)}`;
        const bookId = (await createBook(ctx, { title: 'Shelved' })).id;
        const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Osric', summary: 'Osric mends the sluice gates.' });
        await executeFactLayerDispatch({ enqueue: async () => undefined, extractionOpen: () => false, embedder: () => OLD, workspaceIds: ws });
        await deleteBook(ctx, bookId);

        // The backfill verifies without it (a deleted book's elements are outside its population)...
        await backfillUntilDone(ws, cursorName);
        expect(await missingUnder(ctx.workspaceId, NEW.revision)).toEqual([`BibleElement:${el.id}`]);
        // ...and the retirement deletes its old vector too (A-69): nothing but the restore would rebuild it, so keeping
        // it left the retirement unfinished, restarting a backfill that could never cover it, until the book's purge.
        const retired = await retireEmbeddingRevision(OLD.revision, NEW.revision, { workspaceIds: ws });
        expect(retired).toMatchObject({ remaining: 0, restarted: 0 });
        expect(await vectorCount(ctx.workspaceId, OLD.revision)).toBe(0);
        expect((await embeddingCoverage(NEW.revision, { workspaceIds: ws })).pending).toEqual([]);

        // Restoring hands its elements to the dispatcher, which embeds them under the current revision.
        await restoreBook(ctx, bookId);
        await executeFactLayerDispatch({ enqueue: async () => undefined, extractionOpen: () => false, embedder: () => NEW, workspaceIds: ws });
        expect(await missingUnder(ctx.workspaceId, NEW.revision)).toEqual([]);
    }, 180_000);

    it('an element edited under the new model, then the switch rolled back: its stale old vector is embedded again before the rollback verifies (A-68)', async () => {
        const ctx = await seededWorkspace();
        const ws = [ctx.workspaceId];
        const bookId = (await createBook(ctx, { title: 'Rollback' })).id;
        const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Maud', summary: 'Maud keeps the ferry at Harrow Weir.' });
        await executeFactLayerDispatch({ enqueue: async () => undefined, extractionOpen: () => false, embedder: () => OLD, workspaceIds: ws });
        await backfillUntilDone(ws, `embedding-backfill:test-${randomUUID().slice(0, 8)}`);

        // Edited while NEW serves: only NEW's vector follows the edit; OLD's still describes the old text.
        await updateElement(ctx, bookId, el.id, { summary: 'Maud sold the ferry and keeps bees above the weir.', baseVersion: 1 });
        await executeFactLayerDispatch({ enqueue: async () => undefined, extractionOpen: () => false, embedder: () => NEW, workspaceIds: ws });
        const edited = await elementHashes(ctx.workspaceId, el.id);
        expect(edited[OLD.revision]).toBeDefined();
        expect(edited[OLD.revision]).not.toBe(edited[NEW.revision]);

        // Rolled back to OLD: a pass that found Maud's vector merely PRESENT would verify the stale one.
        await backfillUntilDone(ws, `embedding-backfill:test-${randomUUID().slice(0, 8)}`, {}, OLD);
        const rolledBack = await elementHashes(ctx.workspaceId, el.id);
        expect(rolledBack[OLD.revision]).toBe(edited[NEW.revision]);

        // So retiring NEW leaves Maud a vector of the text she holds now.
        await retireEmbeddingRevision(NEW.revision, OLD.revision, { workspaceIds: ws });
        expect(await elementHashes(ctx.workspaceId, el.id)).toEqual({ [OLD.revision]: edited[NEW.revision] });
    }, 180_000);

    it('an empty workspace is verified by a pass that read every population, never by counting nothing', async () => {
        const ctx = workspaceCtx(await createAccount());
        const ws = [ctx.workspaceId];
        const cursorName = `embedding-backfill:test-${randomUUID().slice(0, 8)}`;
        expect((await embeddingCoverage(NEW.revision, { workspaceIds: ws })).pending).toEqual([ctx.workspaceId]);
        const first = await executeEmbeddingBackfill({ provider: () => NEW, workspaceIds: ws, cursorName });
        expect(first).toMatchObject({ workspaces: 1, completed: 1, embedded: 0, tasksQueued: 0 });
        const cursor = await runWithoutRls({ reason: 'test' }, (db) => db.jobCursor.findUnique({ where: { name: workspaceCursorName(ctx.workspaceId) } }));
        expect(cursor?.cursor).toMatch(/^[0-9a-f]{8}D$/);
    }, 60_000);

    it('with no embedding provider, the tick does nothing and says so', async () => {
        const r = await executeEmbeddingBackfill({ provider: () => null, workspaceIds: [] });
        expect(r).toMatchObject({ providerUnavailable: true, workspaces: 0 });
    });
});
