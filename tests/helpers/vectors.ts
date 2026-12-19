/**
 * Integration fixtures for the vector store (subphase 2.0): vectors written
 * through the product's pgvector backend (`fixtureVectorRepository`: the registry widened by the fixture models,
 * #32 item 3, inside `runInWorkspaceContext`), embedded by the deterministic stub provider, so a
 * fixture row is exactly what a caller would leave and no test reaches a
 * network.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createVectorRepository, VECTOR_SOURCE_MODELS, type InWorkspace, type RebuildSource, type VectorRecord } from '@/app-layer/repositories/vector.repository';
import { createPgvectorStore } from '@/app-layer/repositories/vector/pgvector-store';
import { vectorContentHash } from '@/lib/ai/embeddings/content-hash';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';

export const stub = new StubEmbeddingProvider();

/** Opens each transaction a rebuild needs, under the workspace's RLS. */
export function inWorkspace(ctx: WorkspaceRequestContext): InWorkspace {
    return (fn) => runInWorkspaceContext(ctx, fn);
}

/**
 * The fixture source models the store's own tests write below the seam: no table, so no guard (#32 item 3 keeps them
 * out of the product's repository, which refuses an unregistered model). Only `fixtureVectorRepository` takes them.
 */
export const FIXTURE_SOURCE_MODELS = ['FixtureNote', 'FixtureElement'] as const;

/** The pgvector repository with the registry widened by the fixture models (tests only). */
export const fixtureVectorRepository = createVectorRepository(createPgvectorStore(), { sourceModels: [...VECTOR_SOURCE_MODELS, ...FIXTURE_SOURCE_MODELS] });

/** The workspace scope a fixture record's content hash is keyed under when the test names none (Phase 2.H: hashes are per workspace). */
export const FIXTURE_HASH_SCOPE = 'fixture-workspace';

/** A record for `text`, embedded by the stub. */
export async function recordFor(
    text: string,
    key: { sourceModel?: string; sourceId: string; chunkIndex?: number; bookId: string | null; workspaceId?: string },
): Promise<VectorRecord> {
    const out = await stub.embed([text], { inputType: 'passage' });
    if (!out.ok) throw new Error(`stub embedding failed: ${out.reason}`);
    return {
        sourceModel: key.sourceModel ?? 'FixtureNote',
        sourceId: key.sourceId,
        chunkIndex: key.chunkIndex ?? 0,
        embeddingRevision: stub.revision,
        bookId: key.bookId,
        contentHash: vectorContentHash(key.workspaceId ?? FIXTURE_HASH_SCOPE, text),
        embedding: out.vectors[0],
    };
}

/** The stub's query vector for `text`. */
export async function queryFor(text: string): Promise<readonly number[]> {
    const out = await stub.embed([text], { inputType: 'query' });
    if (!out.ok) throw new Error(`stub embedding failed: ${out.reason}`);
    return out.vectors[0];
}

/** One vector in the workspace, for a fixture that needs a row in every scoped table. */
export async function seedVectors(ctx: WorkspaceRequestContext, bookId: string, marker = 'seed'): Promise<void> {
    const record = await recordFor(`What does the seed character ${marker} want?`, { sourceId: `seed-${marker}`, bookId });
    await runInWorkspaceContext(ctx, (db) => fixtureVectorRepository.upsert(db, ctx.workspaceId, [record]));
}

/** A rebuild source of fixed batches (#32 item 4: the rebuild calls it after its start point). */
export function rebuildSourceOf(...batches: (readonly VectorRecord[])[]): RebuildSource {
    return async function* () {
        for (const b of batches) yield b;
    };
}
