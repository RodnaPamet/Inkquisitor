/**
 * SEARCH BY MEANING IN THE NIGHTLY CHECK (built 1 January 2027), against a real PostgreSQL: what a night SENDS of an
 * entry past one call, once its new facts and their witnesses have their places.
 *
 *   BY MEANING   an old fact that shares no word with the new one and is close to it in meaning is sent; the newest
 *                older facts, which the night used to send, are not
 *   OR AS BEFORE no embedder, another embedder, one fact (old or new) without a vector of this revision, a draft fact in
 *                the entry, a read that fails, the rollback: the newest-first call, fact for fact, and the night ends OK
 *   NO FACT LOST where the closest facts would put the call over its budget and the newest do not, the newest are sent
 *   REPAIRED     a fact found without a vector is queued to be embedded again, and the next night is by meaning
 *   ONCE         one reading an entry a night, however often the night is planned; none for an entry that goes whole
 *
 * The vectors are written by hand through the product's own store, so what is close to what is the test's to say. The
 * checker is scripted, and the embedder is asked for nothing but the name of its revision. Nothing reaches a network.
 */
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { getVectorRepository, type VectorRecord } from '@/app-layer/repositories/vector.repository';
import { EmbeddingBackfillRepository } from '@/app-layer/repositories/embedding-backfill.repository';
import { createElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { createBook } from '@/app-layer/usecases/books';
import { getContinuityPage, saveContinuitySettings } from '@/app-layer/usecases/continuity';
import type { ContinuityCheckDeps } from '@/app-layer/usecases/continuity-check';
import { executeDraftRead } from '@/app-layer/usecases/draft-read';
import { executeDraftReadDispatch } from '@/app-layer/usecases/draft-read-dispatch';
import { embedWorkspaceTasks } from '@/app-layer/usecases/fact-layer-dispatch';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import type { EmbeddingProvider } from '@/lib/ai/embeddings';
import { vectorContentHash } from '@/lib/ai/embeddings/content-hash';
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { SIMILARITY_EMBEDDING, SIMILARITY_EMBEDDING_REVISION } from '@/lib/continuity/similarity';
import { CONTINUITY_PASS_SETTLE_MS } from '@/lib/continuity/vocabulary';
import { EMBEDDING_TASK_ATTEMPTS_MAX } from '@/lib/facts/vocabulary';
import { logger } from '@/lib/observability/logger';
import type { FactExtractor } from '@/lib/sources/extractor';
import { nextTestNight, runNight } from '../helpers/continuity';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { cloneFact, extractPending } from '../helpers/facts';
import { countStatements } from '../helpers/statement-count';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(60_000);
afterEach(() => jest.restoreAllMocks());
afterAll(() => prisma.$disconnect());

const LIKES = ['plums', 'chess', 'thunder', 'velvet', 'geese', 'marzipan', 'fog', 'bells', 'amber', 'nettles'];
const swim = (name: string) => `${name} never learned to swim`;
const crosses = (name: string) => `${name} dives from the pier at noon`;
const likes = (name: string, what: string) => `${name} likes ${what}`;
const dot = (s: string) => `${s}.`;

/** One fact a sentence of the entry, and never one a shared word would make a witness of the new one. */
function extractor(name: string): () => FactExtractor {
    return () => ({
        async extract(request) {
            const text = request.data.find((b) => b.label === 'entry.text')?.text ?? '';
            const facts = [...text.matchAll(new RegExp(`${name} [^.]+(?=\\.)`, 'g'))].map(([quote]) => ({
                subject: name,
                predicate: quote === swim(name) ? 'ABILITY' : quote === crosses(name) ? 'EVENT' : 'TRAIT',
                object: '',
                statement: dot(quote),
                quote,
                storyTimeFrom: '',
                storyTimeTo: '',
                contradicts: [],
            }));
            return { ok: true, output: { facts }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
        },
    });
}

interface Row {
    id: string;
    statement: string;
}
/** An entry's live facts as the night reads them: the newest first, then by id. */
const factsOf = (ctx: WorkspaceRequestContext, elementId: string): Promise<Row[]> =>
    runInWorkspaceContext(ctx, (db) => db.storyFact.findMany({ where: { subjectElementId: elementId, supersededAt: null, sourceKind: { not: 'SCENE_TEXT' } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: { id: true, statement: true } }));

interface Entry {
    ctx: WorkspaceRequestContext;
    bookId: string;
    id: string;
    name: string;
    /** The entry's older facts, the newest first. */
    older: Row[];
    newer: Row;
}

/** An entry of eleven facts, checked one night; then a new one. Four facts a call, so it does not go whole. */
async function entry(ctx: WorkspaceRequestContext, bookId: string, name: string, extra: readonly string[] = []): Promise<Omit<Entry, 'newer'>> {
    const summary = [swim(name), ...[...LIKES, ...extra].map((l) => likes(name, l))].map(dot).join(' ');
    const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name, summary });
    expect(await extractPending(ctx, bookId, extractor(name))).toEqual(['OK']);
    const older = await factsOf(ctx, el.id);
    expect(older).toHaveLength(11 + extra.length);
    return { ctx, bookId, id: el.id, name, older };
}
async function changed(e: Omit<Entry, 'newer'>): Promise<Entry> {
    const summary = [crosses(e.name), swim(e.name), ...e.older.filter((f) => f.statement !== dot(swim(e.name))).map((f) => f.statement.slice(0, -1))].map(dot).join(' ');
    await updateElement(e.ctx, e.bookId, e.id, { summary, baseVersion: 1 });
    expect(await extractPending(e.ctx, e.bookId, extractor(e.name))).toEqual(['OK']);
    const fresh = (await factsOf(e.ctx, e.id)).filter((f) => !e.older.some((o) => o.id === f.id));
    expect(fresh.map((f) => f.statement)).toEqual([dot(crosses(e.name))]);
    return { ...e, newer: fresh[0] };
}

/** A unit vector at cosine `c` to the new fact's. */
const at = (c: number): number[] => [c, Math.sqrt(1 - c * c), ...Array.from({ length: SIMILARITY_EMBEDDING.dimensions - 2 }, () => 0)];
/** Swimming is close to the dive; the rest are far, and the OLDER the closer: the reverse of what the newest-first fill takes. */
async function embed(e: Entry, over: { skip?: ReadonlySet<string>; revision?: string } = {}): Promise<void> {
    const revision = over.revision ?? SIMILARITY_EMBEDDING_REVISION;
    const closeness = (f: Row, i: number) => (f.id === e.newer.id ? 1 : f.statement === dot(swim(e.name)) ? 0.9 : 0.1 + i / 100);
    const records = [...e.older.map((f, i) => ({ f, i })), { f: e.newer, i: 0 }]
        .filter(({ f }) => !over.skip?.has(f.id))
        .map(({ f, i }): VectorRecord => ({ sourceModel: 'StoryFact', sourceId: f.id, chunkIndex: 0, embeddingRevision: revision, bookId: e.bookId, contentHash: vectorContentHash(e.ctx.workspaceId, f.statement), embedding: at(closeness(f, i)) }));
    await runInWorkspaceContext(e.ctx, (db) => getVectorRepository().upsert(db, e.ctx.workspaceId, records));
}

/** What the night's calls held, as statements, in the order shown. */
function recording(seen: string[][], during: (call: number) => Promise<void> = async () => undefined): ContinuityCheckDeps['checker'] {
    const lines = (data: readonly AuthorDataBlock[]) => data.filter((b) => b.label === 'facts' || b.label === 'draft-facts').flatMap((b) => b.text.split('\n')).filter((l) => l.trim() !== '');
    return () => ({
        extract: async (r) => {
            seen.push(lines(r.data));
            await during(seen.length);
            return { ok: true, output: { contradictions: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
        },
    });
}
const measured = () => ({ revision: SIMILARITY_EMBEDDING_REVISION });
const NIGHT: ContinuityCheckDeps = { callsPerNight: 2, factsPerCall: 4, nightlyCapMicroUsd: 1_000_000_000, embedder: measured };
const holds = (call: readonly string[], facts: readonly Row[]) => facts.filter((f) => call.some((l) => l.includes(f.statement.slice(0, -1)))).map((f) => f.statement);
/** Exactly these facts of the entry, and no other of it. */
const sent = (e: Entry, call: readonly string[]) => new Set(holds(call, [e.newer, ...e.older]));
const byMeaning = (e: Entry, n = 4) => {
    const near = e.older.find((f) => f.statement === dot(swim(e.name)))!;
    return new Set([e.newer, near, ...e.older.filter((f) => f.id !== near.id).reverse().slice(0, n - 2)].map((f) => f.statement));
};
const asBefore = (e: Entry, n = 4) => new Set([e.newer, ...e.older.slice(0, n - 1)].map((f) => f.statement));
const fillOf = (bookId: string) => runWithoutRls({ reason: 'test' }, async (db) => ((await db.continuityRun.findFirstOrThrow({ where: { bookId }, orderBy: { createdAt: 'desc' }, select: { metrics: true } })).metrics as { selection?: { fill?: unknown } }).selection?.fill);

async function one(name = 'Ada', extra: readonly string[] = []): Promise<Entry> {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'By meaning' })).id;
    const e = await entry(ctx, bookId, name, extra);
    expect(await runNight(ctx, { ...NIGHT, checker: recording([]) })).toEqual(['OK']);
    // A first pass: everything is new, and there is nothing older to order.
    expect(await fillOf(bookId)).toEqual({ NOTHING_OLDER: 1 });
    return changed(e);
}

/** A scene that says something of each of `names`, read by the night's draft reading, and the deep check allowed to see it. */
async function draftOf(e: { ctx: WorkspaceRequestContext; bookId: string }, names: readonly string[]): Promise<void> {
    const chapterId = (await createChapter(e.ctx, e.bookId, { title: 'One' })).id;
    const sceneId = (await createScene(e.ctx, e.bookId, { chapterId, title: 'The pier' })).id;
    await saveSceneText(e.ctx, e.bookId, sceneId, { html: names.map((n) => `<p>${n} whistles in the rain.</p>`).join(''), baseRevision: 0 });
    const reader = (): FactExtractor => ({
        extract: async () => ({ ok: true, output: { facts: names.map((n) => ({ subject: n, predicate: 'EVENT', object: '', statement: `${n} whistles in the rain.`, quote: `${n} whistles in the rain`, storyTimeFrom: '', storyTimeTo: '' })), threads: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] }),
    });
    const queued: string[] = [];
    await executeDraftReadDispatch({ enqueue: async (_n, p) => void queued.push((p as { runId: string }).runId), workspaceIds: [e.ctx.workspaceId], nightKey: nextTestNight() });
    const undo = setFakeApiKey();
    try {
        for (const runId of queued) expect((await executeDraftRead({ workspaceId: e.ctx.workspaceId, runId }, { reader, charge: () => undefined, gate: () => ({ mounted: true, recordKind: 'structural' }), nightlyCapMicroUsd: 1_000_000_000 })).outcome).toBe('OK');
    } finally {
        undo();
    }
    await saveContinuitySettings(e.ctx, e.bookId, { deepReadsDraft: true });
}

it('an old fact close in meaning that shares no word with the new one is sent, and the newest older facts are not', async () => {
    const e = await one();
    await embed(e);
    // The premise: newest first, the swimming is not among the facts a call would hold.
    expect(asBefore(e)).not.toContain(dot(swim('Ada')));
    const seen: string[][] = [];
    expect(await runNight(e.ctx, { ...NIGHT, checker: recording(seen) })).toEqual(['OK']);
    expect(seen.map((c) => [c.length, sent(e, c)])).toEqual([[4, byMeaning(e)]]);
    for (const f of e.older.slice(0, 2).filter((x) => !byMeaning(e).has(x.statement))) expect(holds(seen[0], [f])).toEqual([]);
    expect(await fillOf(e.bookId)).toEqual({ BY_MEANING: 1 });
    // No pair was found, and the page says so: closeness is not a reason two facts were put side by side.
    expect((await getContinuityPage(e.ctx, e.bookId)).selection.subjects).toEqual([expect.objectContaining({ factsSent: 4, pairsShown: 0, reasons: ['NO_WITNESS'] })]);
});

describe('when closeness cannot be known for every fact, the call is the one the typed selector makes', () => {
    const failing = () => jest.spyOn(getVectorRepository(), 'similarityToAnchors').mockRejectedValue(Object.assign(new Error(`could not read "${crosses('Ada')}"`), { name: 'PrismaClientKnownRequestError' }));
    const CASES: Array<[string, unknown, (e: Entry) => Promise<ContinuityCheckDeps>]> = [
        ['the deployment embeds nothing', { NO_EMBEDDER: 1 }, async (e) => (await embed(e), { embedder: () => null })],
        ['it embeds with another model than the one measured', { OTHER_EMBEDDER: 1 }, async (e) => (await embed(e), { embedder: () => ({ revision: 'another-model@768:d768:p00000000' }) })],
        ['the tests’ own embedder, asked as production asks', { OTHER_EMBEDDER: 1 }, async (e) => (await embed(e), { embedder: undefined })],
        ['one older fact has no vector yet', { VECTORS_MISSING: 1 }, async (e) => (await embed(e, { skip: new Set([e.older[5].id]) }), {})],
        ['the new fact has none', { VECTORS_MISSING: 1 }, async (e) => (await embed(e, { skip: new Set([e.newer.id]) }), {})],
        ['one fact’s vector is of an older revision', { VECTORS_MISSING: 1 }, async (e) => {
            await embed(e, { skip: new Set([e.older[5].id]) });
            await embed(e, { skip: new Set([e.newer, ...e.older].map((f) => f.id).filter((id) => id !== e.older[5].id)), revision: 'nomic-ai/older@768:d768:p00000000' });
            return {};
        }],
        ['the vectors cannot be read', { READ_FAILED: 1 }, async (e) => (await embed(e), failing(), {})],
        ['THE ROLLBACK: the one argument taken away, every vector in place', undefined, async (e) => (await embed(e), { fillByMeaning: false })],
    ];
    it.each(CASES)('%s', async (_name, fill, setUp) => {
        const e = await one();
        const warned = jest.spyOn(logger, 'warn');
        const deps = await setUp(e);
        const seen: string[][] = [];
        expect(await runNight(e.ctx, { ...NIGHT, ...deps, checker: recording(seen) })).toEqual(['OK']);
        expect(seen.map((c) => [c.length, sent(e, c)])).toEqual([[4, asBefore(e)]]);
        expect(await fillOf(e.bookId)).toEqual(fill);
        // A failed read is logged as a code with ids: never the error's own words, which may quote the query.
        const said = warned.mock.calls.filter(([m]) => m === 'continuity.similarity_read_failed');
        expect(said.map(([, f]) => (f as { error: string }).error)).toEqual(fill && 'READ_FAILED' in (fill as object) ? ['PrismaClientKnownRequestError'] : []);
        expect(JSON.stringify(said)).not.toContain('pier');
    });

    it('the entry also holds claims of the draft, which are never embedded', async () => {
        const e = await one();
        await embed(e);
        await draftOf(e, ['Ada']);
        const asked = jest.spyOn(getVectorRepository(), 'similarityToAnchors');
        const seen: string[][] = [];
        expect(await runNight(e.ctx, { ...NIGHT, checker: recording(seen) })).toEqual(['OK']);
        // The draft's claim is new to the pass too: it and the dive, then the newest two.
        expect(seen[0].some((l) => l.includes('whistles in the rain'))).toBe(true);
        expect(sent(e, seen[0])).toEqual(asBefore(e, 3));
        expect(await fillOf(e.bookId)).toEqual({ DRAFT_FACTS: 1 });
        expect(asked).not.toHaveBeenCalled();
    });
});

describe('a fact found without a vector is queued to be embedded again', () => {
    const tasksOf = (e: Entry) => runInWorkspaceContext(e.ctx, async (db) => (await db.embeddingTask.findMany({ where: { workspaceId: e.ctx.workspaceId, sourceModel: 'StoryFact' }, orderBy: { sourceId: 'asc' }, select: { sourceId: true } })).map((t) => t.sourceId));
    /** As after an outage of five minutes: the dispatcher has given every task up, and two facts never got a vector. */
    async function lost(): Promise<{ e: Entry; without: string[] }> {
        const e = await one();
        const without = [e.older[5].id, e.newer.id].sort();
        await embed(e, { skip: new Set(without) });
        const down: EmbeddingProvider = { ...embedder(), embed: async () => ({ ok: false, reason: 'NETWORK_ERROR' }) };
        for (let minute = 0; minute < EMBEDDING_TASK_ATTEMPTS_MAX; minute++) await embedWorkspaceTasks(e.ctx.workspaceId, down, 64);
        expect(await tasksOf(e)).toEqual([]);
        return { e, without };
    }
    /** The deployment's embedder, its vectors by hand: everything far from the dive, which is what a lost one is compared with. */
    const embedder = (): EmbeddingProvider => ({ providerId: 'tei', model: SIMILARITY_EMBEDDING.model, dimensions: SIMILARITY_EMBEDDING.dimensions, revision: SIMILARITY_EMBEDDING_REVISION, embed: async (texts) => ({ ok: true, vectors: texts.map((t) => at(t.includes('dives') ? 1 : 0.1)), model: SIMILARITY_EMBEDDING.model, dimensions: SIMILARITY_EMBEDDING.dimensions, revision: SIMILARITY_EMBEDDING_REVISION }) });
    const night = async (e: Entry, seen: string[][]) => runNight(e.ctx, { ...NIGHT, checker: recording(seen) });

    it('the night it is found goes as the typed selector has it; the dispatcher embeds it, and the next night is by meaning', async () => {
        const { e, without } = await lost();
        const first: string[][] = [];
        expect(await night(e, first)).toEqual(['OK']);
        expect([sent(e, first[0]), await fillOf(e.bookId)]).toEqual([asBefore(e), { VECTORS_MISSING: 1 }]);
        // Those two and no other.
        expect(await tasksOf(e)).toEqual(without);

        expect(await embedWorkspaceTasks(e.ctx.workspaceId, embedder(), 32)).toMatchObject({ embedded: 2, failed: 0 });
        await updateElement(e.ctx, e.bookId, e.id, { summary: [`Ada owns a kite`, crosses('Ada'), ...e.older.map((f) => f.statement.slice(0, -1))].map(dot).join(' '), baseVersion: 2 });
        expect(await extractPending(e.ctx, e.bookId, extractor('Ada'))).toEqual(['OK']);
        expect(await embedWorkspaceTasks(e.ctx.workspaceId, embedder(), 32)).toMatchObject({ failed: 0 });
        expect(await night(e, [])).toEqual(['OK']);
        expect(await fillOf(e.bookId)).toEqual({ BY_MEANING: 1 });
    });

    it('a task already waiting is left as it is', async () => {
        const { e, without } = await lost();
        await runInWorkspaceContext(e.ctx, async (db) => {
            await EmbeddingBackfillRepository.queueTasks(db, e.ctx.workspaceId, 'StoryFact', [without[0]]);
            await db.embeddingTask.updateMany({ where: { workspaceId: e.ctx.workspaceId }, data: { attempts: 3 } });
        });
        expect(await night(e, [])).toEqual(['OK']);
        const waiting = await runInWorkspaceContext(e.ctx, (db) => db.embeddingTask.findMany({ where: { workspaceId: e.ctx.workspaceId }, select: { sourceId: true, attempts: true } }));
        expect(new Map(waiting.map((t) => [t.sourceId, t.attempts]))).toEqual(new Map([[without[0], 3], [without[1], 0]]));
    });

    it('a queue that cannot be written is a code in the log, and the night goes on', async () => {
        const { e } = await lost();
        jest.spyOn(EmbeddingBackfillRepository, 'queueTasks').mockRejectedValue(Object.assign(new Error('Ada dives from the pier'), { name: 'PrismaClientKnownRequestError' }));
        const warned = jest.spyOn(logger, 'warn');
        const seen: string[][] = [];
        expect(await night(e, seen)).toEqual(['OK']);
        expect([sent(e, seen[0]), await fillOf(e.bookId)]).toEqual([asBefore(e), { VECTORS_MISSING: 1 }]);
        const said = warned.mock.calls.filter(([m]) => m === 'continuity.similarity_requeue_failed');
        expect(said.map(([, f]) => (f as { error: string }).error)).toEqual(['PrismaClientKnownRequestError']);
        expect(JSON.stringify(said)).not.toContain('pier');
        expect(await tasksOf(e)).toEqual([]);
    });
});

it('a fact that arrived after the pass’s target is the next pass’s: with no vector, it changes nothing of this call’s', async () => {
    const e = await one();
    await embed(e);
    // The night was claimed a settle margin after the new fact, and this one was written since.
    const claim = new Date((await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.findUniqueOrThrow({ where: { id: e.newer.id }, select: { createdAt: true } }))).createdAt.getTime() + CONTINUITY_PASS_SETTLE_MS + 1);
    await cloneFact(e.older[0].id, 1);
    const asked = jest.spyOn(getVectorRepository(), 'similarityToAnchors');
    const seen: string[][] = [];
    expect(await runNight(e.ctx, { ...NIGHT, now: () => claim, checker: recording(seen) })).toEqual(['OK']);
    expect(asked.mock.calls.map(([, , q]) => [q.anchorIds, [...q.sourceIds].sort()])).toEqual([[[e.newer.id], e.older.map((f) => f.id).sort()]]);
    expect([sent(e, seen[0]), await fillOf(e.bookId)]).toEqual([byMeaning(e), { BY_MEANING: 1 }]);
});

describe('the call’s budget', () => {
    const over = (blocks: readonly AuthorDataBlock[], sentence: string) => blocks.some((b) => b.text.includes(sentence));

    it('where the closest facts are over it and the newest are not, the newest are sent, as many as ever', async () => {
        const e = await one();
        await embed(e);
        const seen: string[][] = [];
        expect(await runNight(e.ctx, { ...NIGHT, worstCase: (b) => (over(b, swim('Ada')) ? Number.MAX_SAFE_INTEGER : 1), checker: recording(seen) })).toEqual(['OK']);
        expect(seen.map((c) => [c.length, sent(e, c)])).toEqual([[4, asBefore(e)]]);
        expect(await fillOf(e.bookId)).toEqual({ OVER_BUDGET: 1 });
    });

    it('where the newest are over it and the closest are not, the night goes past the entry it would have stopped at, and the next is read for too', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Reached' })).id;
        const first = [await entry(ctx, bookId, 'Ada'), await entry(ctx, bookId, 'Bo')];
        expect(await runNight(ctx, { ...NIGHT, checker: recording([]) })).toEqual(['OK']);
        const both = [await changed(first[0]), await changed(first[1])].sort((a, b) => (a.id < b.id ? -1 : 1));
        for (const e of both) await embed(e);
        // Newest first, the first entry fits no call, and the night's first plan stops before the second one.
        const newest = both[0].older[0].statement.slice(0, -1);
        expect(byMeaning(both[0])).not.toContain(dot(newest));
        const asked = jest.spyOn(getVectorRepository(), 'similarityToAnchors');
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...NIGHT, worstCase: (b) => (over(b, newest) ? Number.MAX_SAFE_INTEGER : 1), checker: recording(seen) })).toEqual(['OK']);
        expect(both.map((e, i) => sent(e, seen[i]))).toEqual(both.map((e) => byMeaning(e)));
        expect(asked).toHaveBeenCalledTimes(2);
        expect(await fillOf(bookId)).toEqual({ BY_MEANING: 2 });
    });
});

it('new facts that leave no place for an older one are counted so: the call is the same either way', async () => {
    const e = await one();
    await embed(e);
    await cloneFact(e.newer.id, 4);
    const clones = (await factsOf(e.ctx, e.id)).filter((f) => ![e.newer, ...e.older].some((o) => o.id === f.id));
    await runInWorkspaceContext(e.ctx, (db) => getVectorRepository().upsert(db, e.ctx.workspaceId, clones.map((f): VectorRecord => ({ sourceModel: 'StoryFact', sourceId: f.id, chunkIndex: 0, embeddingRevision: SIMILARITY_EMBEDDING_REVISION, bookId: e.bookId, contentHash: vectorContentHash(e.ctx.workspaceId, f.statement), embedding: at(1) }))));
    const seen: string[][] = [];
    expect(await runNight(e.ctx, { ...NIGHT, checker: recording(seen) })).toEqual(['OK']);
    expect(sent(e, seen[0])).toEqual(new Set([e.newer.statement]));
    expect(await fillOf(e.bookId)).toEqual({ NO_ROOM: 1 });
});

describe('a night that is planned more than once', () => {
    it('a call halved by its budget is chosen again at the smaller size, from the one reading', async () => {
        const e = await one('Ada', Array.from({ length: 12 }, (_, i) => `pattern${i}`));
        await embed(e);
        const asked = jest.spyOn(getVectorRepository(), 'similarityToAnchors');
        const seen: string[][] = [];
        const lines = (blocks: readonly AuthorDataBlock[]) => blocks.filter((b) => b.label === 'facts').flatMap((b) => b.text.split('\n')).filter((l) => l.trim() !== '').length;
        // Twenty-four facts, twenty a call; more than ten are over the budget, so ten are chosen again from them all.
        expect(await runNight(e.ctx, { ...NIGHT, factsPerCall: 20, worstCase: (b) => (lines(b) > 10 ? Number.MAX_SAFE_INTEGER : 1), checker: recording(seen) })).toEqual(['OK']);
        expect(seen.map((c) => [c.length, sent(e, c)])).toEqual([[10, byMeaning(e, 10)]]);
        expect(asked).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['which the draft also spoke of, is read for then', true],
        ['which the draft never spoke of, is not read for again', false],
    ])('the author turns the draft off while the first call is out, and the night is planned again: the next entry, %s', async (_name, ofBoth) => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Turned off' })).id;
        const first = [await entry(ctx, bookId, 'Ada'), await entry(ctx, bookId, 'Bo')];
        expect(await runNight(ctx, { ...NIGHT, checker: recording([]) })).toEqual(['OK']);
        const both = [await changed(first[0]), await changed(first[1])].sort((a, b) => (a.id < b.id ? -1 : 1));
        for (const e of both) await embed(e);
        await draftOf({ ctx, bookId }, ofBoth ? ['Ada', 'Bo'] : [both[0].name]);
        const asked = jest.spyOn(getVectorRepository(), 'similarityToAnchors');
        const seen: string[][] = [];
        const turnOff = async (call: number) => {
            if (call === 1) await saveContinuitySettings(ctx, bookId, { deepReadsDraft: false });
        };
        expect(await runNight(ctx, { ...NIGHT, checker: recording(seen, turnOff) })).toEqual(['OK']);
        expect([sent(both[0], seen[0]), sent(both[1], seen[1])]).toEqual([asBefore(both[0], 3), byMeaning(both[1])]);
        expect(await fillOf(bookId)).toEqual({ DRAFT_FACTS: 1, BY_MEANING: 1 });
        expect(asked).toHaveBeenCalledTimes(1);
    });
});

it('reads once for each entry it selects for, none for one that goes whole, and sends as many statements however large the entry is', async () => {
    const asked = jest.spyOn(getVectorRepository(), 'similarityToAnchors');
    const night = async (extra: readonly string[], factsPerCall = 4) => {
        const e = await one('Ada', extra);
        await embed(e);
        asked.mockClear();
        const { count, result } = await countStatements(() => runNight(e.ctx, { ...NIGHT, factsPerCall, checker: recording([]) }));
        expect(result).toEqual(['OK']);
        return [asked.mock.calls.length, count];
    };
    const small = await night([]);
    const large = await night(Array.from({ length: 30 }, (_, i) => `pattern${i}`));
    expect(small[0]).toBe(1);
    expect(large).toEqual(small);
    expect((await night([], 100))[0]).toBe(0);
});
