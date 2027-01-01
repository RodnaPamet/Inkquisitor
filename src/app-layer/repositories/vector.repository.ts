/**
 * VectorRepository — the ONLY way into the vector store (subphase 2.0, owner
 * decision D8).
 *
 * Domain-neutral: callers in 2.1 (question dedupe) and 4.1 (elements, facts,
 * answers) upsert or delete vectors keyed by (workspace, revision,
 * sourceModel, sourceId, chunkIndex) with a content hash, and search top-k by
 * cosine within a workspace, optionally within one book and some source
 * models. Every reader and writer of vectors goes through this module; the
 * backends under `./vector/` are importable from here and from each other
 * only (ESLint `local/vector-store-single-seam`, which also refuses the
 * table's name and its Prisma delegate in any other file under `src/`).
 *
 * Carved from inflect-compliance's `src/app-layer/repositories/VectorRepository.ts`
 * (docs/carve-manifest.md): tenant → workspace; methods take the caller's
 * transaction (`db`, from `runInWorkspaceContext`) and the workspace id, as
 * every Inkquisitor repository does; the deployment switch, the search
 * strategies and the tenant-wide delete are gone; a record carries its book.
 *
 * ── What it guarantees, whatever the backend ─────────────────────────
 *
 *  1. ONE WORKSPACE PER CALL. A call names its workspace, and the pgvector
 *     backend refuses a transaction not bound to it (`NOT_IN_WORKSPACE_CONTEXT`);
 *     RLS then confines every statement to it, and every statement also
 *     filters on it. No method searches or lists across workspaces.
 *  2. VECTORS ONLY. A record is a key, a book scope, a content hash and a
 *     vector. A record carrying any other member — `text`, `content`, a whole
 *     source row spread into it — is refused `UNKNOWN_RECORD_FIELD`, never
 *     trimmed. Search returns REFERENCES and scores, never text: reading a
 *     hit's text is the caller's read of the source row through its own
 *     repository, under RLS, decrypted there.
 *  3. ONE VECTOR SPACE PER REVISION. A call writes one embedding revision of
 *     one dimension count; search compares a query only with vectors of its
 *     own revision, and a dimension mismatch is refused, never coerced.
 *  4. REBUILDABLE FROM THE SOURCE ROWS. `rebuildRevision` makes the
 *     workspace's rows of a revision, OF THE SOURCE MODELS IT NAMES
 *     (`sourceModels`, required), EXACTLY the records a source yields —
 *     re-running it is a no-op. Every model files its vectors under the
 *     provider's one revision, so a rebuild never judges a model it does not
 *     name: a question rebuild leaves the revision's elements, facts, chunks
 *     and answers alone, and a record of an unnamed model is refused
 *     `SOURCE_MODEL_OUTSIDE_REBUILD`. A source that yields nothing is refused
 *     unless the caller says the workspace really has nothing of those models
 *     to embed (`allowEmpty`): "rebuild from an empty read" and "the source is
 *     broken" look the same, and only one of them should erase the index
 *     (rule 6, zero is never complete), and even then it erases only the
 *     named models' rows. The source is a factory the rebuild calls after its
 *     start point, so it is read lazily by type (`RebuildSource`).
 *  5. BOUNDED. `k ≤ MAX_SEARCH_K`, a write batch ≤ `MAX_UPSERT_BATCH`, a key
 *     listing ≤ `MAX_LIST_KEYS`, a similarity reading ≤ `MAX_SIMILARITY_IDS` ids
 *     a side and `MAX_SIMILARITY_COMPARISONS` (`./vector-search-params.ts`).
 *  6. IDEMPOTENT. Upserting a key whose stored hash and scope are the
 *     record's writes nothing and reports it `unchanged`.
 *
 *  7. REGISTERED SOURCES ONLY (#32 item 3). A source model is one of
 *     `VECTOR_SOURCE_MODELS`, each a table whose migration attaches both the
 *     delete-with-source trigger and the require-source guard
 *     (`tests/guards/vector-source-registry.test.ts` reads the migrations for
 *     both). Any other name — written, searched, listed or deleted — is refused
 *     `UNREGISTERED_SOURCE_MODEL`, so a vector can never belong to a table that
 *     neither checks it exists nor takes it away. A new source table joins the
 *     registry in the change that attaches its two triggers. Only a test passes
 *     its own list (`createVectorRepository`'s `sourceModels`), for fixture
 *     names below the seam.
 *
 * Deleting with the source: a usecase that deletes a source row calls
 * `deleteSource` on the same `db`; the source table's migration also attaches
 * `vector_embedding_delete_with_source()`, which deletes the vectors whoever
 * deletes the row. A book's vectors go with the book (a cascade), and a
 * workspace's with the workspace.
 */
import { metrics } from '@opentelemetry/api';
import { z } from 'zod';
import { EMBEDDING_REVISION_PATTERN } from '@/lib/ai/embeddings/revision';
import { logger } from '@/lib/observability/logger';
import { createPgvectorStore } from './vector/pgvector-store';
import {
    MAX_CHUNK_INDEX,
    MAX_DIMENSIONS,
    MAX_LIST_KEYS,
    MAX_SEARCH_K,
    MAX_SEARCH_SOURCE_MODELS,
    MAX_UPSERT_BATCH,
    MAX_WITHIN_IDS,
    MAX_PRESENT_IDS,
    MAX_SIMILARITY_COMPARISONS,
    MAX_SIMILARITY_IDS,
    VECTOR_SCOPES,
    VectorStoreError,
    keyOf,
    type AnchorSimilarities,
    type AnchorSimilarityQuery,
    type InWorkspace,
    type RebuildOutcome,
    type RevisionCount,
    type RebuiltElsewhere,
    type RevisionRetirement,
    type SourceHash,
    type StoredVectorKey,
    type UpsertOutcome,
    type VectorDb,
    type VectorMatch,
    type VectorRecord,
    type VectorSearchQuery,
    type VectorStoreBackend,
} from './vector/types';

export { MAX_LIST_KEYS, MAX_SEARCH_K, MAX_SIMILARITY_COMPARISONS, MAX_SIMILARITY_IDS, MAX_UPSERT_BATCH, VectorStoreError };
export type {
    AnchorSimilarities,
    AnchorSimilarityQuery,
    InWorkspace,
    RebuildOutcome,
    RebuiltElsewhere,
    RevisionCount,
    RevisionRetirement,
    SourceHash,
    StoredVectorKey,
    UpsertOutcome,
    VectorDb,
    VectorMatch,
    VectorRecord,
    VectorSearchQuery,
    VectorStoreBackend,
};
export type { VectorStoreRefusal } from './vector/types';

// ─── Validation ──────────────────────────────────────────────────────
// The same patterns as the table's CHECK constraints (migration
// 20261119300000_vector_store).

const SOURCE_MODEL = z.string().regex(/^[A-Z][A-Za-z0-9]{0,63}$/);

/**
 * The source models a vector may belong to (guarantee 7): each a table with the delete-with-source trigger and the
 * require-source guard. The values are the models' own constants' (`QUESTION`'s literal, `SOURCE_CHUNK_MODEL`,
 * `BIBLE_ELEMENT_MODEL`, `STORY_FACT_MODEL`, `ANSWER_MODEL`), held equal by the registry guard.
 */
export const VECTOR_SOURCE_MODELS = ['Question', 'SourceChunk', 'BibleElement', 'StoryFact', 'Answer'] as const;
export type VectorSourceModel = (typeof VECTOR_SOURCE_MODELS)[number];
const ROW_ID = z.string().regex(/^[A-Za-z0-9_:.-]{1,128}$/);
const EMBEDDING_REVISION = z.string().regex(EMBEDDING_REVISION_PATTERN);
const CONTENT_HASH = z.string().regex(/^[0-9a-f]{64}$/);
/**
 * pgvector stores 32-bit floats, so a component is judged as the database
 * will hold it (`Math.fround`, the same round-to-nearest as its `strtof`): a
 * double past the float range is refused here rather than as a raw
 * out-of-range error quoting the value, and a vector whose every component
 * rounds to zero is the zero vector the table's CHECK refuses (and, as a
 * query, a cosine of NaN).
 */
const COMPONENT = z
    .number()
    .finite()
    .refine((x) => Number.isFinite(Math.fround(x)), 'outside the 32-bit float range the store holds');
const EMBEDDING = z
    .array(COMPONENT)
    .min(1)
    .max(MAX_DIMENSIONS)
    .refine((v) => v.some((x) => Math.fround(x) !== 0), 'a zero vector has no direction');

/** `.strict()` is the vectors-only rule at run time: an unnamed member is refused. */
const RECORD = z
    .object({
        sourceModel: SOURCE_MODEL,
        sourceId: ROW_ID,
        chunkIndex: z.number().int().min(0).max(MAX_CHUNK_INDEX),
        embeddingRevision: EMBEDDING_REVISION,
        bookId: ROW_ID.nullable(),
        contentHash: CONTENT_HASH,
        embedding: EMBEDDING,
    })
    .strict();

const QUERY = z
    .object({
        embeddingRevision: EMBEDDING_REVISION,
        embedding: EMBEDDING,
        k: z.number().int().min(1).max(MAX_SEARCH_K),
        bookId: ROW_ID.optional(),
        sourceModels: z.array(SOURCE_MODEL).min(1).max(MAX_SEARCH_SOURCE_MODELS).optional(),
        within: z
            .object({ scope: z.enum(VECTOR_SCOPES), sourceIds: z.array(ROW_ID).max(MAX_WITHIN_IDS), bookId: ROW_ID.optional() })
            .strict()
            .refine((w) => w.scope !== 'facts-of-book' || w.bookId !== undefined, 'facts-of-book names its book')
            .optional(),
    })
    .strict();

const SIMILARITY = z
    .object({
        embeddingRevision: EMBEDDING_REVISION,
        sourceModel: SOURCE_MODEL,
        bookId: ROW_ID,
        sourceIds: z.array(ROW_ID).max(MAX_SIMILARITY_IDS),
        anchorIds: z.array(ROW_ID).max(MAX_SIMILARITY_IDS),
    })
    .strict()
    .refine((q) => q.sourceIds.length * q.anchorIds.length <= MAX_SIMILARITY_COMPARISONS, { path: ['anchorIds'], message: 'too many comparisons' });

const WORKSPACE_ID = z.string().min(1);

/** Parse a scalar argument, refusing with a named reason rather than a ZodError. */
function must<T>(schema: z.ZodType<T>, value: unknown, field: string): T {
    const result = schema.safeParse(value);
    if (!result.success) throw new VectorStoreError('INVALID_QUERY', `invalid ${field}`);
    return result.data;
}

/** The issue paths name fields, never values: no vector or text reaches a message. */
function fieldsOf(error: z.ZodError): string {
    return [...new Set(error.issues.map((i) => i.path.join('.')))].join(', ');
}

function validateBatch(records: readonly VectorRecord[], revision?: string): VectorRecord[] {
    if (records.length > MAX_UPSERT_BATCH) {
        throw new VectorStoreError('BATCH_TOO_LARGE', `at most ${MAX_UPSERT_BATCH} records per call`);
    }
    const parsed: VectorRecord[] = [];
    for (const raw of records) {
        const result = RECORD.safeParse(raw);
        if (!result.success) {
            const unknown = result.error.issues.some((i) => i.code === 'unrecognized_keys');
            throw new VectorStoreError(
                unknown ? 'UNKNOWN_RECORD_FIELD' : 'INVALID_RECORD',
                unknown
                    ? 'a vector record carries only its key, bookId, contentHash and embedding (vectors-only rule)'
                    : `invalid field(s): ${fieldsOf(result.error)}`,
            );
        }
        parsed.push(result.data);
    }
    const first = parsed[0];
    const seen = new Set<string>();
    for (const r of parsed) {
        if (r.embeddingRevision !== (revision ?? first.embeddingRevision)) {
            throw new VectorStoreError('MIXED_REVISIONS', 'one call writes one embedding revision');
        }
        if (r.embedding.length !== first.embedding.length) {
            throw new VectorStoreError('DIMENSION_MISMATCH', 'one call writes one dimension count');
        }
        const key = keyOf(r);
        if (seen.has(key)) throw new VectorStoreError('DUPLICATE_KEY_IN_BATCH', 'a key appears twice in one call');
        seen.add(key);
    }
    return parsed;
}

/** 1..MAX_LIST_KEYS; an absent or non-finite limit (NaN would reach SQL's LIMIT) is the maximum. */
function boundedLimit(limit: number | undefined): number {
    const asked = limit !== undefined && Number.isFinite(limit) ? Math.trunc(limit) : MAX_LIST_KEYS;
    return Math.min(Math.max(1, asked), MAX_LIST_KEYS);
}

// ─── Outcome metric ──────────────────────────────────────────────────

type Operation = 'upsert' | 'search' | 'similarity' | 'list_keys' | 'list_source_keys' | 'delete_source' | 'rebuild' | 'revision_counts' | 'delete_revision';
let requestCounter: ReturnType<ReturnType<typeof metrics.getMeter>['createCounter']> | undefined;
let requestDuration: ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']> | undefined;

/**
 * The vector store's two signals: an outcome counter and a latency histogram,
 * labelled by operation, backend and outcome (`ok`, a refusal reason, or
 * `error`). No workspace id is a label (it is in the failure's log line).
 * `/api/readyz` does not gate on the store.
 */
function recordRequest(operation: Operation, backend: VectorStoreBackend['kind'], outcome: string, durationMs: number): void {
    const meter = metrics.getMeter('inkquisitor');
    requestCounter ??= meter.createCounter('vector_store.requests', { description: 'Vector store requests by outcome', unit: '1' });
    requestDuration ??= meter.createHistogram('vector_store.request.duration', {
        description: 'Vector store request latency by operation and outcome',
        unit: 'ms',
    });
    const labels = { operation, backend, outcome };
    requestCounter.add(1, labels);
    requestDuration.record(durationMs, labels);
}

// ─── The repository ──────────────────────────────────────────────────

export interface VectorRepository {
    readonly backend: VectorStoreBackend['kind'];
    upsert(db: VectorDb, workspaceId: string, records: readonly VectorRecord[]): Promise<UpsertOutcome>;
    search(db: VectorDb, workspaceId: string, query: VectorSearchQuery): Promise<VectorMatch[]>;
    listKeys(db: VectorDb, workspaceId: string, embeddingRevision: string, options?: { limit?: number }): Promise<StoredVectorKey[]>;
    /** The stored keys of ONE source's chunks for one revision, in chunk order. */
    listSourceKeys(
        db: VectorDb,
        workspaceId: string,
        embeddingRevision: string,
        sourceModel: string,
        sourceId: string,
        options?: { limit?: number },
    ): Promise<StoredVectorKey[]>;
    /** Which of `sourceIds` (of one model) hold a vector of this revision. */
    presentSources(db: VectorDb, workspaceId: string, embeddingRevision: string, sourceModel: string, sourceIds: readonly string[]): Promise<string[]>;
    /** The content hash chunk 0 of each of `sourceIds` holding one was embedded from (A-68: is the vector of the text as it stands?). */
    presentSourceHashes(db: VectorDb, workspaceId: string, embeddingRevision: string, sourceModel: string, sourceIds: readonly string[]): Promise<SourceHash[]>;
    /**
     * How close each of `sourceIds` is in meaning to the nearest of `anchorIds`: its highest cosine similarity to any of
     * them, and every id (on either side) that holds no vector of this revision the book may read. Scores only.
     */
    similarityToAnchors(db: VectorDb, workspaceId: string, query: AnchorSimilarityQuery): Promise<AnchorSimilarities>;
    /** Every vector of one source row, every revision: call it in the transaction that deletes the row. */
    deleteSource(db: VectorDb, workspaceId: string, sourceModel: string, sourceId: string): Promise<number>;
    /** The workspace's vectors counted by revision and source model (7.4: a model switch's coverage). */
    revisionCounts(db: VectorDb, workspaceId: string): Promise<RevisionCount[]>;
    /**
     * Delete the vectors of one revision that the kept revision COVERS (7.4: an old model RETIRED): a row goes only
     * when its key (source model, source id, chunk) holds a row under `keep`; the rest remain and are counted. Never the
     * provider's current revision: asking to delete `keep` itself is refused `REVISION_IN_USE`. `rebuiltElsewhere`
     * names rows that go covered or not, because they are rebuilt another way when needed (A-69).
     */
    deleteRevision(db: VectorDb, workspaceId: string, embeddingRevision: string, options: { keep: string; rebuiltElsewhere?: RebuiltElsewhere }): Promise<RevisionRetirement>;
    /**
     * Re-embed a whole revision: `inWorkspace` opens each transaction
     * (`(fn) => runInWorkspaceContext(ctx, fn)`).
     *
     * `source` is a FACTORY, called only once the rebuild has recorded its
     * start point (#32 item 4, from #23 item 2): a source read before that
     * point could miss a write that commits in between, and the rebuild would
     * then delete that write's vector. It must return an async iterable that
     * reads its source rows as it is iterated; an array is not one, so a
     * precomputed list cannot be passed.
     *
     * `sourceModels` is the population the source yields, and the only rows
     * the rebuild may delete (guarantee 4): required, so no caller can rebuild
     * one model and erase the others filed under the same revision.
     */
    rebuildRevision(
        inWorkspace: InWorkspace,
        workspaceId: string,
        embeddingRevision: string,
        source: RebuildSource,
        options: { sourceModels: readonly string[]; allowEmpty?: boolean },
    ): Promise<RebuildOutcome & { seen: number }>;
}

/**
 * A rebuild's source (#32 item 4): a factory the rebuild calls after its start
 * point, returning batches read lazily from the source rows.
 */
export type RebuildSource = () => AsyncIterable<readonly VectorRecord[]>;

export function createVectorRepository(store: VectorStoreBackend, options: { sourceModels?: readonly string[] } = {}): VectorRepository {
    const registered: ReadonlySet<string> = new Set(options.sourceModels ?? VECTOR_SOURCE_MODELS);
    /** Guarantee 7: a model outside the registry is refused, whichever method names it. */
    function mustBeRegistered(model: string): void {
        if (!registered.has(model)) throw new VectorStoreError('UNREGISTERED_SOURCE_MODEL', 'the source model is not a registered vector source');
    }
    async function observed<T>(op: Operation, workspaceId: string, fn: () => Promise<T>): Promise<T> {
        const started = performance.now();
        try {
            const result = await fn();
            recordRequest(op, store.kind, 'ok', performance.now() - started);
            return result;
        } catch (err) {
            const outcome = err instanceof VectorStoreError ? err.reason : 'error';
            recordRequest(op, store.kind, outcome, performance.now() - started);
            logger.warn('vector_store.request_failed', {
                component: 'vector-store',
                operation: op,
                backend: store.kind,
                outcome,
                workspaceId,
            });
            throw err;
        }
    }

    return {
        backend: store.kind,

        upsert(db, workspaceId, records) {
            return observed('upsert', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                const parsed = validateBatch(records);
                for (const r of parsed) mustBeRegistered(r.sourceModel);
                if (parsed.length === 0) return { inserted: 0, updated: 0, unchanged: 0 };
                return store.upsert(db, workspaceId, parsed);
            });
        },

        search(db, workspaceId, query) {
            return observed('search', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                const parsed = QUERY.safeParse(query);
                if (!parsed.success) throw new VectorStoreError('INVALID_QUERY', `invalid field(s): ${fieldsOf(parsed.error)}`);
                for (const model of parsed.data.sourceModels ?? []) mustBeRegistered(model);
                return store.search(db, workspaceId, parsed.data);
            });
        },

        presentSources(db, workspaceId, embeddingRevision, sourceModel, sourceIds) {
            return observed('list_source_keys', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                must(EMBEDDING_REVISION, embeddingRevision, 'embeddingRevision');
                must(SOURCE_MODEL, sourceModel, 'sourceModel');
                mustBeRegistered(sourceModel);
                const ids = must(z.array(ROW_ID).max(MAX_PRESENT_IDS), [...sourceIds], 'sourceIds');
                return store.presentSources(db, workspaceId, embeddingRevision, sourceModel, ids);
            });
        },

        presentSourceHashes(db, workspaceId, embeddingRevision, sourceModel, sourceIds) {
            return observed('list_source_keys', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                must(EMBEDDING_REVISION, embeddingRevision, 'embeddingRevision');
                must(SOURCE_MODEL, sourceModel, 'sourceModel');
                mustBeRegistered(sourceModel);
                const ids = must(z.array(ROW_ID).max(MAX_PRESENT_IDS), [...sourceIds], 'sourceIds');
                return store.presentSourceHashes(db, workspaceId, embeddingRevision, sourceModel, ids);
            });
        },

        similarityToAnchors(db, workspaceId, query) {
            return observed('similarity', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                const parsed = SIMILARITY.safeParse(query);
                if (!parsed.success) throw new VectorStoreError('INVALID_QUERY', `invalid field(s): ${fieldsOf(parsed.error)}`);
                mustBeRegistered(parsed.data.sourceModel);
                const { scores, anchorsFound } = await store.similarityToAnchors(db, workspaceId, parsed.data);
                const held = new Set([...scores.map((s) => s.sourceId), ...anchorsFound]);
                return { scores, missing: [...new Set([...parsed.data.sourceIds, ...parsed.data.anchorIds])].filter((id) => !held.has(id)) };
            });
        },

        listKeys(db, workspaceId, embeddingRevision, options) {
            return observed('list_keys', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                must(EMBEDDING_REVISION, embeddingRevision, 'embeddingRevision');
                return store.listKeys(db, workspaceId, embeddingRevision, boundedLimit(options?.limit));
            });
        },

        listSourceKeys(db, workspaceId, embeddingRevision, sourceModel, sourceId, options) {
            return observed('list_source_keys', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                must(EMBEDDING_REVISION, embeddingRevision, 'embeddingRevision');
                must(SOURCE_MODEL, sourceModel, 'sourceModel');
                mustBeRegistered(sourceModel);
                must(ROW_ID, sourceId, 'sourceId');
                return store.listSourceKeys(db, workspaceId, embeddingRevision, sourceModel, sourceId, boundedLimit(options?.limit));
            });
        },

        deleteSource(db, workspaceId, sourceModel, sourceId) {
            return observed('delete_source', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                must(SOURCE_MODEL, sourceModel, 'sourceModel');
                mustBeRegistered(sourceModel);
                must(ROW_ID, sourceId, 'sourceId');
                return store.deleteSource(db, workspaceId, sourceModel, sourceId);
            });
        },

        revisionCounts(db, workspaceId) {
            return observed('revision_counts', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                return store.revisionCounts(db, workspaceId);
            });
        },

        deleteRevision(db, workspaceId, embeddingRevision, options) {
            return observed('delete_revision', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                must(EMBEDDING_REVISION, embeddingRevision, 'embeddingRevision');
                must(EMBEDDING_REVISION, options.keep, 'keep');
                if (embeddingRevision === options.keep) throw new VectorStoreError('REVISION_IN_USE', 'the revision in use is never deleted');
                const elsewhere = options.rebuiltElsewhere;
                if (elsewhere) {
                    must(SOURCE_MODEL, elsewhere.sourceModel, 'rebuiltElsewhere.sourceModel');
                    mustBeRegistered(elsewhere.sourceModel);
                    must(z.array(ROW_ID).max(MAX_PRESENT_IDS), [...elsewhere.bookIds], 'rebuiltElsewhere.bookIds');
                }
                return store.deleteRevision(db, workspaceId, embeddingRevision, options.keep, elsewhere);
            });
        },

        rebuildRevision(inWorkspace, workspaceId, embeddingRevision, source, options) {
            return observed('rebuild', workspaceId, async () => {
                must(WORKSPACE_ID, workspaceId, 'workspaceId');
                must(EMBEDDING_REVISION, embeddingRevision, 'embeddingRevision');
                // The rebuilt population: named, registered, and the only rows the final delete may touch.
                const models = [...new Set(must(z.array(SOURCE_MODEL).min(1).max(MAX_SEARCH_SOURCE_MODELS), options?.sourceModels, 'sourceModels'))];
                for (const model of models) mustBeRegistered(model);
                const named: ReadonlySet<string> = new Set(models);
                // Validate every batch as it passes, and refuse an empty source
                // INSIDE the iteration — before it completes — so the backend's
                // delete-what-was-not-seen step is never reached on a read that
                // yielded nothing.
                // A generator body runs only at the backend's first `next()`, after its
                // start point, so the factory is called there and not before.
                async function* checked(): AsyncGenerator<readonly VectorRecord[]> {
                    let seen = 0;
                    let dimensions: number | null = null;
                    for await (const batch of source()) {
                        const parsed = validateBatch(batch, embeddingRevision);
                        for (const r of parsed) {
                            mustBeRegistered(r.sourceModel);
                            if (!named.has(r.sourceModel)) {
                                throw new VectorStoreError('SOURCE_MODEL_OUTSIDE_REBUILD', 'a rebuild writes only the source models it names');
                            }
                        }
                        if (parsed.length === 0) continue;
                        dimensions ??= parsed[0].embedding.length;
                        if (parsed[0].embedding.length !== dimensions) {
                            throw new VectorStoreError('DIMENSION_MISMATCH', 'one rebuild writes one dimension count');
                        }
                        seen += parsed.length;
                        yield parsed;
                    }
                    if (seen === 0 && !options?.allowEmpty) {
                        throw new VectorStoreError(
                            'EMPTY_REBUILD_SOURCE',
                            'the source yielded no records; pass allowEmpty only when the workspace has nothing of these models to embed',
                        );
                    }
                }
                return store.rebuildRevision(inWorkspace, workspaceId, embeddingRevision, checked(), models);
            });
        },
    };
}

let configured: VectorRepository | undefined;

/**
 * The deployment's vector repository: always pgvector (the 2.0 migration
 * creates the extension, so there is no deployment without it). The
 * in-process backend is never selected here; tests construct it by name
 * (`createVectorRepository(createInProcessVectorStore())`).
 */
export function getVectorRepository(): VectorRepository {
    configured ??= createVectorRepository(createPgvectorStore());
    return configured;
}
