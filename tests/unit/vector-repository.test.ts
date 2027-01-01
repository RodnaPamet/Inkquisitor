/**
 * The vector store's seam, held to its behaviour over the in-process backend.
 *
 * Every assertion goes through `createVectorRepository` — the seam callers
 * use — so a guarantee the repository makes (one workspace per call, vectors
 * only, one space per revision, rebuildable, bounded, idempotent, scoped
 * search) is proved where it is made, not inside a backend that could be
 * swapped. The pgvector backend is held to the same behaviour against a real
 * PostgreSQL in tests/integration/vector-store.test.ts.
 *
 * The isolation cases are two workspaces: B writes, reads, lists, deletes and
 * rebuilds, and A's rows are untouched by every one of them.
 *
 * Adapted from inflect-compliance's `tests/unit/vector-repository.test.ts`.
 */

// The two signals: every request adds to the counter and records its latency,
// labelled by operation, backend and outcome.
const counted: Array<Record<string, string>> = [];
const timed: Array<{ ms: number; labels: Record<string, string> }> = [];
jest.mock('@opentelemetry/api', () => {
    const actual = jest.requireActual('@opentelemetry/api');
    const meter = {
        createCounter: (name: string) => ({
            add: (_n: number, labels: Record<string, string>) => {
                if (name === 'vector_store.requests') counted.push(labels);
            },
        }),
        createHistogram: (name: string) => ({
            record: (ms: number, labels: Record<string, string>) => {
                if (name === 'vector_store.request.duration') timed.push({ ms, labels });
            },
        }),
    };
    return { ...actual, metrics: { ...actual.metrics, getMeter: () => meter } };
});

import {
    createVectorRepository,
    getVectorRepository,
    MAX_SEARCH_K,
    MAX_SIMILARITY_COMPARISONS,
    MAX_SIMILARITY_IDS,
    VectorStoreError,
    type InWorkspace,
    type RebuildSource,
    type VectorDb,
    type VectorRecord,
    type VectorRepository,
} from '@/app-layer/repositories/vector.repository';
// The backend is imported directly here only to construct the reference
// store; the ESLint seam rule covers src/.
import { createInProcessVectorStore } from '@/app-layer/repositories/vector/in-process-store';
import { vectorContentHash } from '@/lib/ai/embeddings/content-hash';

/** The in-process backend reads no transaction. */
const DB = {} as VectorDb;
const IN_WS: InWorkspace = (fn) => fn(DB);
const A = 'ws-a';
const B = 'ws-b';
const REV = 'test-embed@4:d4:p00000000';
const BOOK = 'book-1';

const hash = (s: string) => vectorContentHash(A, s);

function rec(sourceId: string, chunkIndex: number, embedding: number[], text = `${sourceId}#${chunkIndex}`, bookId: string | null = BOOK): VectorRecord {
    return { sourceModel: 'Question', sourceId, chunkIndex, embeddingRevision: REV, bookId, contentHash: hash(text), embedding };
}

const DOC1 = [rec('q1', 0, [1, 0, 0, 0]), rec('q1', 1, [0.9, 0.1, 0, 0])];
const DOC2 = [rec('q2', 0, [0, 1, 0, 0])];
/** The population every rebuild here judges: the fixture records are questions. */
const QUESTIONS = { sourceModels: ['Question'] } as const;

async function refusal(p: Promise<unknown>): Promise<string> {
    try {
        await p;
    } catch (e) {
        if (e instanceof VectorStoreError) return e.reason;
        throw e;
    }
    throw new Error('expected a refusal');
}

/** A rebuild source (#32 item 4): a factory the rebuild calls after its start point. */
function batchesOf(...batches: VectorRecord[][]): RebuildSource {
    return async function* () {
        for (const b of batches) yield b;
    };
}

let repo: VectorRepository;
beforeEach(() => {
    repo = createVectorRepository(createInProcessVectorStore());
});

describe("a workspace never reaches another workspace's vectors", () => {
    beforeEach(async () => {
        await repo.upsert(DB, A, [...DOC1, ...DOC2]);
    });

    it("B searching with A's exact vector finds nothing", async () => {
        expect(await repo.search(DB, B, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: 10 })).toEqual([]);
        expect((await repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: 10 }))[0]).toMatchObject({
            sourceId: 'q1',
            chunkIndex: 0,
        });
    });

    it("B listing A's revision sees no keys", async () => {
        expect(await repo.listKeys(DB, B, REV)).toEqual([]);
        expect(await repo.listKeys(DB, A, REV)).toHaveLength(3);
    });

    it("B deleting A's source id removes nothing of A's", async () => {
        expect(await repo.deleteSource(DB, B, 'Question', 'q1')).toBe(0);
        expect(await repo.listKeys(DB, A, REV)).toHaveLength(3);
    });

    it("B writing the same key keeps a row of its own and leaves A's hash alone", async () => {
        await repo.upsert(DB, B, [rec('q1', 0, [0, 0, 0, 1], 'b text')]);
        const aRow = (await repo.listKeys(DB, A, REV)).find((k) => k.sourceId === 'q1' && k.chunkIndex === 0);
        expect(aRow?.contentHash).toBe(hash('q1#0'));
        const bHits = await repo.search(DB, B, { embeddingRevision: REV, embedding: [0, 0, 0, 1], k: 10 });
        expect(bHits.map((h) => h.contentHash)).toEqual([hash('b text')]);
    });

    it("B rebuilding the revision deletes nothing of A's", async () => {
        await repo.rebuildRevision(IN_WS, B, REV, batchesOf([rec('other', 0, [0, 0, 1, 0])]), QUESTIONS);
        expect(await repo.listKeys(DB, A, REV)).toHaveLength(3);
    });
});

describe('search: top-k by cosine, within a book and source models when asked', () => {
    beforeEach(async () => {
        await repo.upsert(DB, A, [
            rec('q1', 0, [1, 0, 0, 0]),
            rec('q2', 0, [0.8, 0.6, 0, 0]),
            rec('q3', 0, [0, 1, 0, 0], 'q3', 'book-2'),
            { ...rec('e1', 0, [0.99, 0.01, 0, 0]), sourceModel: 'BibleElement' },
            rec('w1', 0, [0.95, 0.05, 0, 0], 'w1', null),
        ]);
    });

    it('orders by cosine similarity, highest first, at most k', async () => {
        const hits = await repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: 3 });
        expect(hits.map((h) => h.sourceId)).toEqual(['q1', 'e1', 'w1']);
        expect(hits[0].score).toBeCloseTo(1, 10);
        expect(hits[0].score).toBeGreaterThanOrEqual(hits[1].score);
    });

    it('a book scope returns that book only (not other books, not workspace-level vectors)', async () => {
        const hits = await repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: 10, bookId: BOOK });
        expect(hits.map((h) => h.sourceId)).toEqual(['q1', 'e1', 'q2']);
        expect(new Set(hits.map((h) => h.bookId))).toEqual(new Set([BOOK]));
    });

    it('a source-model filter returns those models only', async () => {
        const hits = await repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: 10, sourceModels: ['BibleElement'] });
        expect(hits.map((h) => h.sourceId)).toEqual(['e1']);
    });

    it('equal scores are ordered by the key, so the order is deterministic', async () => {
        await repo.upsert(DB, A, [rec('z9', 0, [0, 0, 1, 0]), rec('a1', 0, [0, 0, 2, 0])]);
        const hits = await repo.search(DB, A, { embeddingRevision: REV, embedding: [0, 0, 1, 0], k: 2 });
        expect(hits.map((h) => h.sourceId)).toEqual(['a1', 'z9']);
    });
});

describe('how close each row is to the nearest of some others', () => {
    const ask = (over: Partial<Parameters<VectorRepository['similarityToAnchors']>[2]> = {}) => ({ embeddingRevision: REV, sourceModel: 'Question', bookId: BOOK, sourceIds: ['q1', 'q2'], anchorIds: ['n1', 'n2'], ...over });
    const scoresOf = (r: { scores: Array<{ sourceId: string; score: number }> }) => Object.fromEntries(r.scores.map((s) => [s.sourceId, Number(s.score.toFixed(3))]));

    beforeEach(async () => {
        await repo.upsert(DB, A, [...DOC1, ...DOC2, rec('n1', 0, [0, 0, 2, 0]), rec('n2', 0, [3, 3, 0, 0])]);
    });

    it('the highest cosine over its chunks and the anchors, whatever the vectors’ lengths', async () => {
        const r = await repo.similarityToAnchors(DB, A, ask());
        // q1's second chunk leans towards n2 a little more than its first.
        expect(scoresOf(r)).toEqual({ q1: 0.781, q2: 0.707 });
        expect(r.missing).toEqual([]);
    });

    it('names every id, on either side, that holds no vector, and no other; with no anchor left, nothing is scored', async () => {
        expect(await repo.similarityToAnchors(DB, A, ask({ sourceIds: ['q1', 'gone'], anchorIds: ['n1', 'unread'] }))).toMatchObject({ missing: ['gone', 'unread'] });
        const none = await repo.similarityToAnchors(DB, A, ask({ anchorIds: ['unread'] }));
        expect(none).toEqual({ scores: [], missing: ['unread'] });
    });

    it('never another workspace’s, another book’s or another revision’s vector; one filed under no book is read', async () => {
        await repo.upsert(DB, B, [rec('q9', 0, [1, 0, 0, 0])]);
        await repo.upsert(DB, A, [rec('q8', 0, [1, 0, 0, 0], 'q8', 'book-2'), rec('q7', 0, [0, 0, 1, 0], 'q7', null)]);
        await repo.upsert(DB, A, [{ ...rec('q6', 0, [1, 0, 0, 0]), embeddingRevision: 'other@4:d4:p00000000' }]);
        const r = await repo.similarityToAnchors(DB, A, ask({ sourceIds: ['q9', 'q8', 'q7', 'q6'] }));
        expect([scoresOf(r), r.missing]).toEqual([{ q7: 1 }, ['q9', 'q8', 'q6']]);
        // Nor as an anchor.
        expect((await repo.similarityToAnchors(DB, A, ask({ anchorIds: ['q9', 'q8', 'q6'] }))).scores).toEqual([]);
    });

    it('is bounded on each side and in their product, and takes a registered model and no other member', async () => {
        const many = (n: number) => Array.from({ length: n }, (_, i) => `x${i}`);
        expect(await refusal(repo.similarityToAnchors(DB, A, ask({ sourceIds: many(MAX_SIMILARITY_IDS + 1) })))).toBe('INVALID_QUERY');
        expect(await refusal(repo.similarityToAnchors(DB, A, ask({ sourceIds: many(MAX_SIMILARITY_COMPARISONS / 1_000), anchorIds: many(1_001) })))).toBe('INVALID_QUERY');
        await expect(repo.similarityToAnchors(DB, A, ask({ sourceIds: many(2_000), anchorIds: many(2_000) }))).resolves.toMatchObject({ scores: [] });
        expect(await refusal(repo.similarityToAnchors(DB, A, ask({ sourceModel: 'Comment' })))).toBe('UNREGISTERED_SOURCE_MODEL');
        expect(await refusal(repo.similarityToAnchors(DB, A, { ...ask(), embedding: [1] } as never))).toBe('INVALID_QUERY');
    });
});

describe('registered source models only (#32 item 3)', () => {
    it('refuses a source model outside the registry in every method, and writes nothing', async () => {
        const stray = { ...rec('n1', 0, [1, 0, 0, 0]), sourceModel: 'FixtureNote' };
        expect(await refusal(repo.upsert(DB, A, [rec('q1', 0, [1, 1, 0, 0]), stray]))).toBe('UNREGISTERED_SOURCE_MODEL');
        expect(await repo.listKeys(DB, A, REV)).toEqual([]);
        expect(await refusal(repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: 1, sourceModels: ['FixtureNote'] }))).toBe('UNREGISTERED_SOURCE_MODEL');
        expect(await refusal(repo.deleteSource(DB, A, 'FixtureNote', 'n1'))).toBe('UNREGISTERED_SOURCE_MODEL');
        expect(await refusal(repo.listSourceKeys(DB, A, REV, 'FixtureNote', 'n1'))).toBe('UNREGISTERED_SOURCE_MODEL');
        expect(await refusal(repo.presentSources(DB, A, REV, 'FixtureNote', ['n1']))).toBe('UNREGISTERED_SOURCE_MODEL');
        expect(await refusal(repo.rebuildRevision(IN_WS, A, REV, batchesOf([stray]), QUESTIONS))).toBe('UNREGISTERED_SOURCE_MODEL');
        expect(await refusal(repo.rebuildRevision(IN_WS, A, REV, batchesOf([rec('q1', 0, [1, 0, 0, 0])]), { sourceModels: ['FixtureNote'] }))).toBe('UNREGISTERED_SOURCE_MODEL');
    });

    it('takes a model a test names in its own list, and only there', async () => {
        const widened = createVectorRepository(createInProcessVectorStore(), { sourceModels: ['Question', 'FixtureNote'] });
        const stray = { ...rec('n1', 0, [1, 0, 0, 0]), sourceModel: 'FixtureNote' };
        expect(await widened.upsert(DB, A, [stray])).toMatchObject({ inserted: 1 });
        expect(await refusal(widened.upsert(DB, A, [{ ...rec('e1', 0, [0, 1, 0, 0]), sourceModel: 'BibleElement' }]))).toBe('UNREGISTERED_SOURCE_MODEL');
    });
});

describe('vectors only: a record carries a key, a scope, a content hash and a vector, never text', () => {
    it('refuses a record carrying text, and writes nothing from that call', async () => {
        const withText = { ...rec('q1', 0, [1, 0, 0, 0]), text: 'What does Mara fear?' } as VectorRecord;
        expect(await refusal(repo.upsert(DB, A, [rec('q9', 0, [1, 1, 0, 0]), withText]))).toBe('UNKNOWN_RECORD_FIELD');
        expect(await repo.listKeys(DB, A, REV)).toEqual([]);
    });

    it('returns references and scores from a search, never a vector or text', async () => {
        await repo.upsert(DB, A, DOC1);
        const [hit] = await repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: 1 });
        expect(Object.keys(hit).sort()).toEqual(['bookId', 'chunkIndex', 'contentHash', 'score', 'sourceId', 'sourceModel']);
    });

    it('refuses a content hash that is not 64 hex characters — a place text could hide', async () => {
        expect(await refusal(repo.upsert(DB, A, [{ ...rec('q1', 0, [1, 0, 0, 0]), contentHash: 'plain words' }]))).toBe('INVALID_RECORD');
    });

    it('refuses a record with no stated scope (bookId must be named, even as null)', async () => {
        const noScope: Partial<VectorRecord> = rec('q1', 0, [1, 0, 0, 0]);
        delete noScope.bookId;
        expect(await refusal(repo.upsert(DB, A, [noScope as VectorRecord]))).toBe('INVALID_RECORD');
    });

    it.each([
        ['a lower-case source model', { sourceModel: 'question' }],
        ['a source id with a space', { sourceId: 'q 1' }],
        ['a negative chunk', { chunkIndex: -1 }],
        ['a revision with a space', { embeddingRevision: 'my model' }],
        ['a non-finite number', { embedding: [1, Number.NaN, 0, 0] }],
        // pgvector holds 32-bit floats: what it would refuse (out of range) or
        // read as the zero vector (every component underflows) is refused here,
        // never handed to the database as a raw error quoting the value.
        ['a component past the 32-bit float range', { embedding: [1, 1e39, 0, 0] }],
        ['a vector that is zero in 32 bits', { embedding: [1e-50, 0, 0, 0] }],
    ])('refuses %s', async (_label, change) => {
        expect(await refusal(repo.upsert(DB, A, [{ ...rec('q1', 0, [1, 0, 0, 0]), ...change } as VectorRecord]))).toBe('INVALID_RECORD');
    });

    it('admits the 32-bit extremes the database holds: the largest float and a subnormal', async () => {
        expect(await repo.upsert(DB, A, [rec('q1', 0, [3.4e38, 0, 0, 0]), rec('q2', 0, [1e-40, 0, 0, 0])])).toEqual({
            inserted: 2,
            updated: 0,
            unchanged: 0,
        });
    });

    it('refuses a query that is zero in 32 bits (its cosine is NaN), or past the float range', async () => {
        await repo.upsert(DB, A, DOC1);
        for (const embedding of [[1e-50, 0, 0, 0], [1e39, 0, 0, 0]]) {
            expect(await refusal(repo.search(DB, A, { embeddingRevision: REV, embedding, k: 1 }))).toBe('INVALID_QUERY');
        }
    });
});

describe('idempotent by content hash', () => {
    it('the same key with the same hash and scope writes nothing; a moved hash or scope rewrites', async () => {
        expect(await repo.upsert(DB, A, DOC1)).toEqual({ inserted: 2, updated: 0, unchanged: 0 });
        expect(await repo.upsert(DB, A, DOC1)).toEqual({ inserted: 0, updated: 0, unchanged: 2 });
        expect(await repo.upsert(DB, A, [rec('q1', 0, [0, 1, 0, 0], 'edited')])).toEqual({ inserted: 0, updated: 1, unchanged: 0 });
        expect(await repo.upsert(DB, A, [rec('q1', 1, [0.9, 0.1, 0, 0], 'q1#1', 'book-2')])).toEqual({ inserted: 0, updated: 1, unchanged: 0 });
        const keys = await repo.listKeys(DB, A, REV);
        expect(keys.map((k) => [k.chunkIndex, k.contentHash === hash('edited'), k.bookId])).toEqual([
            [0, true, BOOK],
            [1, false, 'book-2'],
        ]);
    });
});

describe('one vector space per embedding revision', () => {
    it('never compares a query with vectors of another revision', async () => {
        await repo.upsert(DB, A, DOC1);
        await repo.upsert(DB, A, [{ ...rec('q1', 0, [1, 0, 0, 0]), embeddingRevision: 'other@4' }]);
        const hits = await repo.search(DB, A, { embeddingRevision: 'other@4', embedding: [1, 0, 0, 0], k: 10 });
        expect(hits).toHaveLength(1);
    });

    it("refuses a write whose dimensions disagree with the revision's stored vectors", async () => {
        await repo.upsert(DB, A, DOC1);
        expect(await refusal(repo.upsert(DB, A, [rec('q3', 0, [1, 0, 0])]))).toBe('REVISION_DIMENSION_MISMATCH');
    });

    it('refuses a query of the wrong dimension rather than comparing it', async () => {
        await repo.upsert(DB, A, DOC1);
        expect(await refusal(repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0], k: 5 }))).toBe('DIMENSION_MISMATCH');
    });

    it('refuses one call mixing revisions, and a zero vector', async () => {
        expect(await refusal(repo.upsert(DB, A, [DOC1[0], { ...DOC2[0], embeddingRevision: 'other@4' }]))).toBe('MIXED_REVISIONS');
        expect(await refusal(repo.upsert(DB, A, [rec('q1', 0, [0, 0, 0, 0])]))).toBe('INVALID_RECORD');
    });
});

describe('every read and write is bounded', () => {
    it(`refuses k above ${MAX_SEARCH_K} and returns at most k`, async () => {
        await repo.upsert(DB, A, [...DOC1, ...DOC2]);
        expect(await refusal(repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: MAX_SEARCH_K + 1 }))).toBe('INVALID_QUERY');
        expect(await repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: 2 })).toHaveLength(2);
    });

    it('reads a non-finite listing limit as the bound, never as NaN', async () => {
        await repo.upsert(DB, A, DOC1);
        for (const limit of [Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(await repo.listKeys(DB, A, REV, { limit })).toHaveLength(DOC1.length);
            expect(await repo.listSourceKeys(DB, A, REV, 'Question', 'q1', { limit })).toHaveLength(DOC1.length);
        }
    });

    it('refuses a key repeated in one call, and an unknown query member', async () => {
        expect(await refusal(repo.upsert(DB, A, [DOC1[0], DOC1[0]]))).toBe('DUPLICATE_KEY_IN_BATCH');
        expect(
            await refusal(repo.search(DB, A, { embeddingRevision: REV, embedding: [1, 0, 0, 0], k: 1, workspaceId: B } as never)),
        ).toBe('INVALID_QUERY');
    });
});

describe('a source row takes its vectors with it', () => {
    it('deleteSource removes every chunk of that source, every revision, and nothing else', async () => {
        await repo.upsert(DB, A, [...DOC1, ...DOC2]);
        await repo.upsert(DB, A, [{ ...DOC1[0], embeddingRevision: 'other@4' }]);
        expect(await repo.deleteSource(DB, A, 'Question', 'q1')).toBe(3);
        expect((await repo.listKeys(DB, A, REV)).map((k) => k.sourceId)).toEqual(['q2']);
        expect(await repo.listKeys(DB, A, 'other@4')).toEqual([]);
    });
});

describe('the store is rebuildable from the source rows', () => {
    it('a rebuild into an empty store reproduces exactly the keys and hashes incremental writes produced', async () => {
        await repo.upsert(DB, A, DOC1);
        await repo.upsert(DB, A, DOC2);
        await repo.upsert(DB, A, [rec('q1', 1, [0.8, 0.2, 0, 0], 'edited')]);
        const incremental = await repo.listKeys(DB, A, REV);

        const fresh = createVectorRepository(createInProcessVectorStore());
        const source = [DOC1[0], rec('q1', 1, [0.8, 0.2, 0, 0], 'edited'), DOC2[0]];
        const outcome = await fresh.rebuildRevision(IN_WS, A, REV, batchesOf(source.slice(0, 2), source.slice(2)), QUESTIONS);
        expect(outcome).toMatchObject({ inserted: 3, deleted: 0, seen: 3 });
        expect(await fresh.listKeys(DB, A, REV)).toEqual(incremental);
    });

    it('re-running a rebuild is a no-op', async () => {
        await repo.rebuildRevision(IN_WS, A, REV, batchesOf([...DOC1, ...DOC2]), QUESTIONS);
        expect(await repo.rebuildRevision(IN_WS, A, REV, batchesOf([...DOC1, ...DOC2]), QUESTIONS)).toEqual({ inserted: 0, updated: 0, unchanged: 3, deleted: 0, seen: 3 });
    });

    it("deletes the rows the source no longer yields, and only that revision's", async () => {
        await repo.upsert(DB, A, [...DOC1, ...DOC2]);
        await repo.upsert(DB, A, [{ ...DOC2[0], embeddingRevision: 'other@4' }]);
        const outcome = await repo.rebuildRevision(IN_WS, A, REV, batchesOf(DOC1), QUESTIONS);
        expect(outcome.deleted).toBe(1);
        expect((await repo.listKeys(DB, A, REV)).map((k) => k.sourceId)).toEqual(['q1', 'q1']);
        expect(await repo.listKeys(DB, A, 'other@4')).toHaveLength(1);
    });

    it('a source that fails part-way deletes nothing', async () => {
        await repo.upsert(DB, A, [...DOC1, ...DOC2]);
        async function* failing(): AsyncGenerator<VectorRecord[]> {
            yield [DOC1[0]];
            throw new Error('source read failed');
        }
        await expect(repo.rebuildRevision(IN_WS, A, REV, failing, QUESTIONS)).rejects.toThrow('source read failed');
        expect(await repo.listKeys(DB, A, REV)).toHaveLength(3);
    });

    it('an empty source is refused and erases nothing, unless the caller says there is nothing to embed', async () => {
        await repo.upsert(DB, A, DOC1);
        expect(await refusal(repo.rebuildRevision(IN_WS, A, REV, batchesOf(), QUESTIONS))).toBe('EMPTY_REBUILD_SOURCE');
        expect(await repo.listKeys(DB, A, REV)).toHaveLength(2);
        expect((await repo.rebuildRevision(IN_WS, A, REV, batchesOf(), { ...QUESTIONS, allowEmpty: true })).deleted).toBe(2);
        expect(await repo.listKeys(DB, A, REV)).toEqual([]);
    });

    it('refuses a rebuild batch of another revision', async () => {
        expect(await refusal(repo.rebuildRevision(IN_WS, A, 'other@4', batchesOf(DOC1), QUESTIONS))).toBe('MIXED_REVISIONS');
    });
});

describe('a rebuild judges only the source models it names (every model files under the one revision)', () => {
    const element = { ...rec('e1', 0, [0, 0, 1, 0]), sourceModel: 'BibleElement' };
    const fact = { ...rec('f1', 0, [0, 0, 0, 1]), sourceModel: 'StoryFact' };
    beforeEach(async () => {
        await repo.upsert(DB, A, [...DOC1, ...DOC2, element, fact]);
    });
    const models = async () => (await repo.listKeys(DB, A, REV)).map((k) => `${k.sourceModel}:${k.sourceId}`);

    it("a question rebuild deletes the questions its source no longer yields and no element's or fact's vector", async () => {
        const outcome = await repo.rebuildRevision(IN_WS, A, REV, batchesOf(DOC1), QUESTIONS);
        expect(outcome).toMatchObject({ unchanged: 2, deleted: 1, seen: 2 });
        expect(await models()).toEqual(['BibleElement:e1', 'Question:q1', 'Question:q1', 'StoryFact:f1']);
    });

    it('an empty source the caller allows erases the named models only, never the whole revision', async () => {
        const outcome = await repo.rebuildRevision(IN_WS, A, REV, batchesOf(), { ...QUESTIONS, allowEmpty: true });
        expect(outcome.deleted).toBe(3);
        expect(await models()).toEqual(['BibleElement:e1', 'StoryFact:f1']);
    });

    it('judges every model it names, and only those', async () => {
        const outcome = await repo.rebuildRevision(IN_WS, A, REV, batchesOf(DOC2), { sourceModels: ['Question', 'BibleElement'] });
        expect(outcome.deleted).toBe(3);
        expect(await models()).toEqual(['Question:q2', 'StoryFact:f1']);
    });

    it('refuses a record of a model it does not name, and deletes nothing', async () => {
        expect(await refusal(repo.rebuildRevision(IN_WS, A, REV, batchesOf([DOC1[0], element]), QUESTIONS))).toBe('SOURCE_MODEL_OUTSIDE_REBUILD');
        expect(await models()).toHaveLength(5);
    });

    it('refuses a rebuild that names no population, before it reads its source', async () => {
        let read = false;
        const source: RebuildSource = async function* () {
            read = true;
            yield DOC1;
        };
        for (const options of [{ sourceModels: [] }, {}, undefined] as never[]) {
            expect(await refusal(repo.rebuildRevision(IN_WS, A, REV, source, options))).toBe('INVALID_QUERY');
        }
        expect(read).toBe(false);
        expect(await models()).toHaveLength(5);
    });
});

describe('a rebuild never erases a write that landed while it ran', () => {
    it('a source embedded between two of its batches survives the final delete', async () => {
        const ingested = rec('q-new', 0, [0, 0, 1, 0]);
        async function* source(): AsyncGenerator<VectorRecord[]> {
            yield [DOC1[0]];
            await repo.upsert(DB, A, [ingested]);
            yield [DOC1[1]];
        }
        const outcome = await repo.rebuildRevision(IN_WS, A, REV, source, QUESTIONS);
        expect(outcome.deleted).toBe(0);
        expect((await repo.listKeys(DB, A, REV)).map((k) => k.sourceId)).toEqual(['q-new', 'q1', 'q1']);
    });

    it('two overlapping rebuilds of one workspace and revision do not erase each other’s rows', async () => {
        const later = rec('q-later', 0, [0, 0, 0, 1]);
        async function* outer(): AsyncGenerator<VectorRecord[]> {
            yield [DOC1[0]];
            await repo.rebuildRevision(IN_WS, A, REV, batchesOf([DOC1[0], later]), QUESTIONS);
            yield [DOC1[1]];
        }
        await repo.rebuildRevision(IN_WS, A, REV, outer, QUESTIONS);
        expect((await repo.listKeys(DB, A, REV)).map((k) => k.sourceId)).toEqual(['q-later', 'q1', 'q1']);
    });

    it('a row written before the rebuild began and absent from its source is still deleted', async () => {
        await repo.upsert(DB, A, [...DOC1, ...DOC2]);
        async function* source(): AsyncGenerator<VectorRecord[]> {
            yield [DOC1[0]];
            await repo.upsert(DB, A, [rec('q-new', 0, [0, 0, 1, 0])]);
            yield [DOC1[1]];
        }
        const outcome = await repo.rebuildRevision(IN_WS, A, REV, source, QUESTIONS);
        expect(outcome.deleted).toBe(1);
        expect((await repo.listKeys(DB, A, REV)).map((k) => k.sourceId)).not.toContain('q2');
    });
});

describe('a rebuild reads its source only after its start point (#32 item 4)', () => {
    it('calls the source factory once the backend has begun, never before', async () => {
        const order: string[] = [];
        const inner = createInProcessVectorStore();
        const backend = {
            ...inner,
            async rebuildRevision(...args: Parameters<typeof inner.rebuildRevision>) {
                order.push('start point');
                return inner.rebuildRevision(...args);
            },
        };
        const seam = createVectorRepository(backend);
        // Calling the factory before the backend's start point would read the source rows too early.
        const pending = seam.rebuildRevision(
            IN_WS,
            A,
            REV,
            () => {
                order.push('source read');
                return (async function* () {
                    yield DOC1;
                })();
            },
            QUESTIONS,
        );
        await pending;
        expect(order).toEqual(['start point', 'source read']);
    });
});

describe("the deployment's vector store is pgvector, always", () => {
    it('getVectorRepository constructs the pgvector backend, once', () => {
        expect(getVectorRepository().backend).toBe('pgvector');
        expect(getVectorRepository()).toBe(getVectorRepository());
    });
});

describe('every request is counted and timed, by outcome (vector_store.requests and its histogram)', () => {
    it('records one counter increment and one latency per request, with the same labels', async () => {
        counted.length = 0;
        timed.length = 0;
        await repo.upsert(DB, A, DOC1);
        await refusal(repo.search(DB, A, { embeddingRevision: REV, embedding: [0, 0, 0, 0], k: 1 }));
        expect(counted).toEqual([
            { operation: 'upsert', backend: 'in-process', outcome: 'ok' },
            { operation: 'search', backend: 'in-process', outcome: 'INVALID_QUERY' },
        ]);
        expect(timed.map((t) => t.labels)).toEqual(counted);
        for (const t of timed) expect(t.ms).toBeGreaterThanOrEqual(0);
    });
});

describe('an old revision is counted and retired, never the one in use (7.4)', () => {
    const OLD = 'old-embed@4:d4:p00000000';
    beforeEach(async () => {
        await repo.upsert(DB, A, [...DOC1, ...DOC2]);
        await repo.upsert(DB, A, [{ ...DOC1[0], embeddingRevision: OLD }, { ...DOC2[0], embeddingRevision: OLD }]);
        await repo.upsert(DB, B, [{ ...DOC1[0], embeddingRevision: OLD }]);
    });

    it("counts one workspace's vectors by revision and source model, and no other workspace's", async () => {
        const counts = await repo.revisionCounts(DB, A);
        const byRevision = Object.fromEntries(counts.map((c) => [`${c.embeddingRevision}|${c.sourceModel}`, c.count]));
        expect(byRevision).toEqual({ [`${REV}|Question`]: 3, [`${OLD}|Question`]: 2 });
    });

    it("deletes one revision in one workspace, leaving the revision in use and the other workspace's rows", async () => {
        expect(await repo.deleteRevision(DB, A, OLD, { keep: REV })).toEqual({ deleted: 2, remaining: 0 });
        expect(await repo.listKeys(DB, A, OLD)).toEqual([]);
        expect(await repo.listKeys(DB, A, REV)).toHaveLength(3);
        expect(await repo.listKeys(DB, B, OLD)).toHaveLength(1);
    });

    it('keeps (and counts) an old vector whose key holds no vector under the kept revision: coverage is proved, never assumed', async () => {
        // An old-revision row nobody rebuilt: a source written after the backfill verified, or one it never read.
        await repo.upsert(DB, A, [{ ...DOC1[0], sourceId: 'q-only-old', embeddingRevision: OLD }]);
        expect(await repo.deleteRevision(DB, A, OLD, { keep: REV })).toEqual({ deleted: 2, remaining: 1 });
        expect((await repo.listKeys(DB, A, OLD)).map((k) => k.sourceId)).toEqual(['q-only-old']);
    });

    it('refuses to delete the revision it is told to keep, and deletes nothing', async () => {
        expect(await refusal(repo.deleteRevision(DB, A, REV, { keep: REV }))).toBe('REVISION_IN_USE');
        expect(await repo.listKeys(DB, A, REV)).toHaveLength(3);
    });

    it('deletes, covered or not, the rows of the model and books the caller says are rebuilt elsewhere (A-69), and no others', async () => {
        await repo.upsert(DB, A, [
            { ...DOC1[0], sourceId: 'q-shelved', bookId: 'book-deleted', embeddingRevision: OLD },
            { ...DOC1[0], sourceId: 'q-elsewhere', bookId: 'book-2', embeddingRevision: OLD },
        ]);
        const r = await repo.deleteRevision(DB, A, OLD, { keep: REV, rebuiltElsewhere: { sourceModel: 'Question', bookIds: ['book-deleted'] } });
        expect(r).toEqual({ deleted: 3, remaining: 1 });
        expect((await repo.listKeys(DB, A, OLD)).map((k) => k.sourceId)).toEqual(['q-elsewhere']);
        expect(await refusal(repo.deleteRevision(DB, A, OLD, { keep: REV, rebuiltElsewhere: { sourceModel: 'FixtureNote', bookIds: ['b'] } }))).toBe('UNREGISTERED_SOURCE_MODEL');
    });

    it('reads back the content hash each row was embedded from, chunk 0 of the rows that hold one under the revision (A-68)', async () => {
        expect(await repo.presentSourceHashes(DB, A, REV, 'Question', ['q1', 'q2', 'q-none'])).toEqual(
            expect.arrayContaining([
                { sourceId: 'q1', contentHash: hash('q1#0') },
                { sourceId: 'q2', contentHash: hash('q2#0') },
            ]),
        );
        expect(await repo.presentSourceHashes(DB, A, REV, 'Question', ['q1', 'q2', 'q-none'])).toHaveLength(2);
        expect(await repo.presentSourceHashes(DB, B, REV, 'Question', ['q1'])).toEqual([]);
        expect(await refusal(repo.presentSourceHashes(DB, A, REV, 'FixtureNote', ['q1']))).toBe('UNREGISTERED_SOURCE_MODEL');
    });
});
