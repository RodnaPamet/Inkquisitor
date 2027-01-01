/**
 * HOW CLOSE AN OVERSIZED ENTRY'S OLDER FACTS ARE IN MEANING TO ITS NEW ONES (search by meaning in the nightly deep check;
 * docs/reasoning/ROADMAP.md). Read for one entry at a time, before its call is planned, from the vectors the fact layer
 * already stored (`fact-layer-dispatch.ts`): nothing is embedded here, and no model is called.
 *
 * A LOST VECTOR IS ASKED FOR AGAIN. The dispatcher gives a fact up after `EMBEDDING_TASK_ATTEMPTS_MAX` failures (one a
 * minute: an outage of the embedding service of a few minutes), and a finished backfill does not come back, so the entry
 * would be chosen without closeness for good. So the facts found without one are queued once more, the way the backfill
 * queues them (`queueTasks`: one already waiting is left as it is), and the dispatcher embeds them; the entry's next check
 * finds them. At most `SIMILARITY_REQUEUE_MAX` an entry a night, in a transaction of its own; if that fails, the night goes on.
 *
 * ALL OR NOTHING. Scores are given only when every older fact AND every new one has a stored vector of the measured
 * embedder's revision (`SIMILARITY_EMBEDDING_REVISION`); otherwise there are none, and the code says why. The check then
 * chooses exactly as the typed selector does alone. A read that fails is one of those reasons, never the night's failure.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { EmbeddingBackfillRepository } from '@/app-layer/repositories/embedding-backfill.repository';
import { getVectorRepository, VectorStoreError } from '@/app-layer/repositories/vector.repository';
import type { EmbeddingProvider } from '@/lib/ai/embeddings';
import { SIMILARITY_EMBEDDING_REVISION, similarityScore } from '@/lib/continuity/similarity';
import { SIMILARITY_REQUEUE_MAX, type SelectionFill } from '@/lib/continuity/vocabulary';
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

/** Never a word of an error: its message may quote the query. */
const codeOf = (err: unknown): string => (err instanceof VectorStoreError ? err.reason : err instanceof Error ? err.name : 'unknown');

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
        if (missing.length > 0) {
            await requeue(ctx, missing, runId);
            return { fill: 'VECTORS_MISSING' };
        }
        return { fill: 'BY_MEANING', scores: new Map(scores.map((s) => [s.sourceId, similarityScore(s.score)] as const)) };
    } catch (err) {
        logger.warn('continuity.similarity_read_failed', { component: 'continuity', workspaceId: ctx.workspaceId, runId, error: codeOf(err) });
        return { fill: 'READ_FAILED' };
    }
}

/** Queue these facts to be embedded again. Only bible and source facts reach here: an entry with a draft fact was answered above. */
async function requeue(ctx: WorkspaceRequestContext, missing: readonly string[], runId: string): Promise<void> {
    try {
        const queued = await runInWorkspaceContext(ctx, (db) => EmbeddingBackfillRepository.queueTasks(db, ctx.workspaceId, STORY_FACT_MODEL, missing.slice(0, SIMILARITY_REQUEUE_MAX)));
        logger.info('continuity.similarity_vectors_missing', { component: 'continuity', workspaceId: ctx.workspaceId, runId, missing: missing.length, queued });
    } catch (err) {
        logger.warn('continuity.similarity_requeue_failed', { component: 'continuity', workspaceId: ctx.workspaceId, runId, error: codeOf(err) });
    }
}
