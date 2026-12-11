/**
 * OFFLINE CALIBRATION OF THE PRODUCTION EMBEDDING MODEL (7.4; D41, issue #89): the deduplication thresholds and the
 * retrieval top-k are numbers that mean something only for the model that embedded them, so they are MEASURED for a
 * revision, never guessed. This module is the pure half: it reads the set (`set.json`, original text), and turns the
 * scores a model gave it into a report. `scripts/embedding-calibration.ts` is the other half, which embeds the set
 * with the deployment's provider (TEI, inside the deployment) and prints the report; it writes nothing. A reviewer
 * turns a report into a `CALIBRATED_COSINE_THRESHOLDS` row (`src/lib/interview/dedupe-thresholds.ts`) with the
 * report as its evidence, or into `DEDUPE_COSINE_THRESHOLDS` on the deployment.
 *
 *   THRESHOLDS  per target class (same field, another field): the lowest MATCH score and the highest DISTINCT score.
 *               When the first is above the second the model SEPARATES the set, and any threshold in between catches
 *               every paraphrase and keeps every near miss apart; the report names that interval and its midpoint.
 *               When it does not, the report says OVERLAPS and proposes nothing: a threshold that must trade one
 *               error for the other is the owner's call, not this module's.
 *   TOP-K       recall@k over the retrieval cases (each query against its own book's passages, relevant and
 *               distractors), and the smallest k in `TOP_K_CANDIDATES` whose recall reaches `TOP_K_RECALL_TARGET`.
 *   LATENCY     the p50 / p95 of single query embeddings, against `EMBED_QUERY_P95_BUDGET_MS` (the gate).
 *
 * Zero is never complete (rule 6): a set with no pair of a class reports that class NOT ASSESSED, never "separates".
 */
import { z } from 'zod';
import setJson from './set.json';

/** The recall a top-k must reach on the retrieval cases. An owner question (7.4): a conservative default. */
export const TOP_K_RECALL_TARGET = 0.95;
/** The k values the report measures. */
export const TOP_K_CANDIDATES = [1, 2, 4, 8, 16, 24, 32] as const;
/**
 * The p95 a single query embedding may take. A round's context embeds its query outside every transaction before the
 * model call (4.1), so it adds to the first question's wait; held to the 4.H-b page budget. An owner question (7.4).
 */
export const EMBED_QUERY_P95_BUDGET_MS = 300;

const PairSchema = z.object({ a: z.string().min(1), b: z.string().min(1), label: z.enum(['MATCH', 'DISTINCT']), sameTarget: z.boolean() }).strict();
const CaseSchema = z.object({ query: z.string().min(1), relevant: z.array(z.string().min(1)).min(1), distractors: z.array(z.string().min(1)).min(1) }).strict();
const SetSchema = z.object({ version: z.number().int(), note: z.string(), pairs: z.array(PairSchema).min(1), retrieval: z.array(CaseSchema).min(1) }).strict();

export type CalibrationSet = z.infer<typeof SetSchema>;
export type CalibrationPair = z.infer<typeof PairSchema>;

export function calibrationSet(): CalibrationSet {
    return SetSchema.parse(setJson);
}

export function cosine(a: readonly number[], b: readonly number[]): number {
    if (a.length !== b.length || a.length === 0) throw new Error('CALIBRATION_DIMENSIONS: vectors of different or no length');
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    if (na === 0 || nb === 0) throw new Error('CALIBRATION_ZERO_VECTOR');
    return dot / Math.sqrt(na * nb);
}

export type ThresholdVerdict =
    | { status: 'NOT_ASSESSED'; matches: number; distincts: number }
    | { status: 'SEPARATES'; lowestMatch: number; highestDistinct: number; interval: [number, number]; midpoint: number; matches: number; distincts: number }
    | { status: 'OVERLAPS'; lowestMatch: number; highestDistinct: number; missedAtMidpoint: number; mergedAtMidpoint: number; matches: number; distincts: number };

/** The verdict for one target class, from each pair's score. */
export function thresholdVerdict(scored: ReadonlyArray<{ label: 'MATCH' | 'DISTINCT'; score: number }>): ThresholdVerdict {
    const m = scored.filter((p) => p.label === 'MATCH').map((p) => p.score);
    const d = scored.filter((p) => p.label === 'DISTINCT').map((p) => p.score);
    if (m.length === 0 || d.length === 0) return { status: 'NOT_ASSESSED', matches: m.length, distincts: d.length };
    const lowestMatch = Math.min(...m);
    const highestDistinct = Math.max(...d);
    const midpoint = (lowestMatch + highestDistinct) / 2;
    if (lowestMatch > highestDistinct) return { status: 'SEPARATES', lowestMatch, highestDistinct, interval: [highestDistinct, lowestMatch], midpoint, matches: m.length, distincts: d.length };
    return { status: 'OVERLAPS', lowestMatch, highestDistinct, missedAtMidpoint: m.filter((s) => s < midpoint).length, mergedAtMidpoint: d.filter((s) => s >= midpoint).length, matches: m.length, distincts: d.length };
}

/** recall@k for each candidate k over the ranked cases, and the smallest k reaching the target (null: none does). */
export function topKReport(cases: ReadonlyArray<{ ranked: readonly string[]; relevant: readonly string[] }>): { recallAt: Record<number, number>; smallestK: number | null; cases: number } {
    const recallAt: Record<number, number> = {};
    if (cases.length === 0) return { recallAt, smallestK: null, cases: 0 };
    for (const k of TOP_K_CANDIDATES) {
        let found = 0;
        let total = 0;
        for (const c of cases) {
            const top = new Set(c.ranked.slice(0, k));
            total += c.relevant.length;
            found += c.relevant.filter((r) => top.has(r)).length;
        }
        recallAt[k] = total === 0 ? 0 : found / total;
    }
    const smallestK = TOP_K_CANDIDATES.find((k) => recallAt[k] >= TOP_K_RECALL_TARGET) ?? null;
    return { recallAt, smallestK, cases: cases.length };
}

/** The p-th percentile (nearest rank) of the samples; null for none. */
export function percentile(samples: readonly number[], p: number): number | null {
    if (samples.length === 0) return null;
    const sorted = [...samples].sort((x, y) => x - y);
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

export type LatencyVerdict = { status: 'NOT_CHECKED'; samples: 0 } | { status: 'PASS' | 'FAIL'; p50: number; p95: number; budget: number; samples: number };

export function latencyVerdict(samplesMs: readonly number[], budget = EMBED_QUERY_P95_BUDGET_MS): LatencyVerdict {
    const p95 = percentile(samplesMs, 95);
    const p50 = percentile(samplesMs, 50);
    if (p95 === null || p50 === null) return { status: 'NOT_CHECKED', samples: 0 };
    return { status: p95 <= budget ? 'PASS' : 'FAIL', p50, p95, budget, samples: samplesMs.length };
}
