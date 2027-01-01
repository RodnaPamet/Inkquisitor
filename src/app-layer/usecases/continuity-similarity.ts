/**
 * HOW CLOSE AN OVERSIZED ENTRY'S OLDER FACTS ARE IN MEANING TO ITS NEW ONES (search by meaning in the nightly deep check;
 * docs/reasoning/ROADMAP.md). Read for one entry at a time, before its call is planned, from the vectors the fact layer
 * already stored (`fact-layer-dispatch.ts`): nothing is embedded here, and no model is called.
 *
 * ALL OR NOTHING. Scores are given only when every older fact AND every new one has a stored vector of the measured
 * embedder's revision (`SIMILARITY_EMBEDDING_REVISION`); otherwise there are none, and the code says why. The check then
 * chooses exactly as the typed selector does alone. A read that fails is one of those reasons, never the night's failure.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { getVectorRepository, VectorStoreError } from '@/app-layer/repositories/vector.repository';
import type { EmbeddingProvider } from '@/lib/ai/embeddings';
import { SIMILARITY_EMBEDDING_REVISION, similarityScore } from '@/lib/continuity/similarity';
import type { SelectionFill } from '@/lib/continuity/vocabulary';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { STORY_FACT_MODEL } from '@/lib/facts/vocabulary';
import { logger } from '@/lib/observability/logger';

export interface EntryCloseness {
    readonly fill: SelectionFill;
    /** Each older fact's score, when `fill` is BY_MEANING. */
    readonly scores?: ReadonlyMap<string, number>;
}

export interface EntryFacts {
    readonly bookId: string;
    /** The entry's facts from before the pass. */
    readonly olderIds: readonly string[];
    /** Its facts new to the pass. */
    readonly newIds: readonly string[];
    /** Whether any of its facts is a scene's: a draft fact is never embedded. */
    readonly holdsDraft: boolean;
}

export async function readEntryCloseness(ctx: WorkspaceRequestContext, entry: EntryFacts, embedder: Pick<EmbeddingProvider, 'revision'> | null, runId: string): Promise<EntryCloseness> {
    if (entry.olderIds.length === 0 || entry.newIds.length === 0) return { fill: 'NOTHING_OLDER' };
    if (entry.holdsDraft) return { fill: 'DRAFT_FACTS' };
    if (!embedder) return { fill: 'NO_EMBEDDER' };
    if (embedder.revision !== SIMILARITY_EMBEDDING_REVISION) return { fill: 'OTHER_EMBEDDER' };
    try {
        const { scores, missing } = await runInWorkspaceContext(ctx, (db) =>
            getVectorRepository().similarityToAnchors(db, ctx.workspaceId, {
                embeddingRevision: embedder.revision,
                sourceModel: STORY_FACT_MODEL,
                bookId: entry.bookId,
                sourceIds: entry.olderIds,
                anchorIds: entry.newIds,
            }),
        );
        if (missing.length > 0) return { fill: 'VECTORS_MISSING' };
        return { fill: 'BY_MEANING', scores: new Map(scores.map((s) => [s.sourceId, similarityScore(s.score)] as const)) };
    } catch (err) {
        logger.warn('continuity.similarity_read_failed', { component: 'continuity', workspaceId: ctx.workspaceId, runId, error: err instanceof VectorStoreError ? err.reason : err instanceof Error ? err.name : 'unknown' });
        return { fill: 'READ_FAILED' };
    }
}
