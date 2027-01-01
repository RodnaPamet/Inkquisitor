/**
 * SEARCH BY MEANING IN THE NIGHTLY CHECK (reasoning roadmap I2; the owner's rule of 31 December 2026, met on 1 January
 * 2027). Pure. Once the typed selector (`history-select.ts`) has placed a pass's new facts and their witnesses, the rest
 * of an oversized entry's call is filled with the older facts closest in meaning to the new ones. The nightly check and
 * the benchmark arm it was judged by (`evals/selection/semantic.ts`) hand their scores to the same function
 * (`selectHistory`'s `similarity`); this file holds what both must read alike: how a similarity becomes a score, and
 * which vectors the measurement was made with.
 *
 * The scores only ORDER facts the call already has room for. They add no pair, take no new fact's or witness's place,
 * and say nothing of who, when or whether two facts agree.
 */
import { embeddingRevisionOf } from '@/lib/ai/embeddings/revision';

/** A score is a cosine similarity times this, rounded: closer ones than a thousandth are a tie (the newer fact first). */
export const SIMILARITY_SCALE = 1_000;

/** A fact's highest cosine similarity to the new facts, as a score. One below zero is none at all. */
export function similarityScore(highestCosine: number): number {
    return Math.max(0, Math.round(highestCosine * SIMILARITY_SCALE));
}

/**
 * The embedder the rule was measured with, and the only one whose vectors the check orders by: every test of the arm
 * used it (`tests/fixtures/selection-semantic/`), and production runs it (deploy/docker-compose.prod.yml). Another
 * model, size or prefix is an order nobody has measured. Moving production's embedder means measuring again first;
 * until then the check chooses as the typed selector does. `similarity.test.ts` holds the three equal.
 */
export const SIMILARITY_EMBEDDING = Object.freeze({
    model: 'nomic-ai/nomic-embed-text-v1.5',
    dimensions: 768,
    queryPrefix: 'search_query: ',
    passagePrefix: 'search_document: ',
});

/** The revision those vectors are filed under. */
export const SIMILARITY_EMBEDDING_REVISION = embeddingRevisionOf(SIMILARITY_EMBEDDING);
