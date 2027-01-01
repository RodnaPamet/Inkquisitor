/**
 * MAKING THE SIMILARITY FIXTURE (reasoning roadmap I2.2). Pure: the embedding call is handed in.
 *
 * `tests/fixtures/selection-semantic/scores.json` was made once, outside the repository, so nobody could make it again.
 * This is that program: the case sets' distinct statements, sorted, embedded with the passage prefix; then, per case and
 * in the case's own fact order, each older fact's highest cosine similarity to the new facts (`against`), times
 * `SCORE_SCALE`, rounded, and -1 for a new fact. The committed fixture compared a fact with any of the CASE's new facts
 * (in the first set only a case's target has more than one call of facts); the fresh set compares it with its own
 * ENTRY's, as a selection of one entry would. `scripts/continuity-embeddings.ts` runs it against a TEI, and its
 * `--check` compares what that TEI gives with the committed fixture.
 *
 * An embedding call that fails throws (`SEMANTIC_SCORES_EMBEDDING`): half a fixture is never written.
 */
import { cosine } from '@/lib/ai/embeddings/calibration';
import { MAX_EMBED_BATCH } from '@/lib/ai/embeddings/types';
import { SIMILARITY_SCALE, similarityScore } from '../../similarity';
import type { SelectionCase } from './cases';
import { benchmarkStatementsDigest, type SemanticScores } from './semantic';

/** The check's own scale and rounding, so a tie here is a tie there. */
export const SCORE_SCALE = SIMILARITY_SCALE;

/** Embeds one batch, in order, or says why it could not. */
export type EmbedStatements = (texts: readonly string[]) => Promise<{ ok: true; vectors: ReadonlyArray<readonly number[]> } | { ok: false; reason: string }>;

export interface SemanticWork {
    /** Requests to the embedding service, at `MAX_EMBED_BATCH` statements each. */
    readonly requests: number;
    readonly statements: number;
    readonly characters: number;
}

export async function makeSemanticScores(
    cases: readonly SelectionCase[],
    casesDigest: string,
    provenance: Pick<SemanticScores, 'model' | 'revision' | 'teiImage' | 'passagePrefix' | 'dimensions'>,
    embed: EmbedStatements,
    against: 'CASE' | 'ENTRY' = 'CASE',
): Promise<{ scores: SemanticScores; work: SemanticWork }> {
    const statements = [...new Set(cases.flatMap((c) => c.facts.map((f) => f.statement)))].sort();
    const vectorOf = new Map<string, readonly number[]>();
    let requests = 0;
    for (let i = 0; i < statements.length; i += MAX_EMBED_BATCH) {
        const batch = statements.slice(i, i + MAX_EMBED_BATCH);
        requests++;
        const r = await embed(batch);
        if (!r.ok) throw new Error(`SEMANTIC_SCORES_EMBEDDING: ${r.reason}`);
        if (r.vectors.length !== batch.length) throw new Error('SEMANTIC_SCORES_EMBEDDING: COUNT_MISMATCH');
        batch.forEach((s, j) => vectorOf.set(s, r.vectors[j]));
    }
    const scores: Record<string, number[]> = {};
    for (const c of cases) {
        const fresh = c.facts.filter((f) => f.arrivedAt > c.coveredThrough);
        const newOf = new Map(against === 'ENTRY' ? [...new Set(fresh.map((f) => f.subjectId))].map((s) => [s, fresh.filter((f) => f.subjectId === s)] as const) : []);
        scores[c.id] = c.facts.map((f) => {
            const to = against === 'ENTRY' ? (newOf.get(f.subjectId) ?? []) : fresh;
            if (f.arrivedAt > c.coveredThrough || to.length === 0) return -1;
            // A similarity below zero is none at all: -1 is kept for "no score".
            return similarityScore(Math.max(...to.map((n) => cosine(vectorOf.get(f.statement)!, vectorOf.get(n.statement)!))));
        });
    }
    return {
        scores: { ...provenance, scale: SCORE_SCALE, casesDigest, statementsDigest: benchmarkStatementsDigest(cases), statements: statements.length, calibration: null, scores },
        work: { requests, statements: statements.length, characters: statements.reduce((n, s) => n + s.length, 0) },
    };
}

/** How far two fixtures over the same cases are apart: a rounding's worth on another processor, or another model. */
export function compareScores(a: SemanticScores, b: SemanticScores): { compared: number; same: number; largest: number } {
    let compared = 0;
    let same = 0;
    let largest = 0;
    for (const id of Object.keys(a.scores)) {
        const other = b.scores[id];
        if (!other || other.length !== a.scores[id].length) throw new Error(`SEMANTIC_SCORES_SHAPE: case ${id}`);
        a.scores[id].forEach((v, i) => {
            compared++;
            const d = Math.abs(v - other[i]);
            if (d === 0) same++;
            largest = Math.max(largest, d);
        });
    }
    return { compared, same, largest };
}
