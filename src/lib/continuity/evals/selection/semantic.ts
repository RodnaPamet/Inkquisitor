/**
 * THE SEMANTIC ARM (reasoning roadmap I2, owner decision 2026-12-22: a benchmark arm only, production unchanged). Pure.
 *
 *   SEMANTIC  `selectHistory` exactly as TYPED for the new facts and their witnesses; the REST of the call — which TYPED
 *             fills newest first — is filled by similarity instead: the pass's remaining new facts first (newest first,
 *             as TYPED), then the older facts by their highest cosine similarity to any of the pass's new facts,
 *             ties to the newest, then the id.
 *
 * Similarity only ORDERS candidates the call already permits (the roadmap's rule): it never adds a pair, never removes
 * a fact the typed part placed, and never changes the call's size. It establishes no truth, identity or chronology.
 *
 * The similarities are not computed here. They are a pinned fixture made ONCE with the production embedding model
 * (nomic-embed-text-v1.5 behind TEI, its passage prefix), per case: each older fact's highest cosine similarity to the
 * case's new facts, scaled to integers (`semantic-make.ts`, `npm run continuity:embeddings`). The fixture names the
 * model revision, the TEI image, the case set's digest and the statements' digest; `assertScoresCurrent` refuses it
 * when either digest is not that of the set asked for (`ScoreSet`: the FIRST set, the FRESH holdout or the THIRD), so an edited
 * case set cannot be scored with stale similarities, nor one set with the other's. Both fixtures are committed
 * (`scores.json`, `fresh-scores.json`; what they showed: docs/reasoning/ROADMAP.md). This arm is a NEW candidate, added
 * after the frozen arms (`arms.ts`), on holdouts already used by them: its figures are reported beside TYPED's and
 * nothing is tuned on them.
 *
 * WITHOUT SIMILARITIES IT IS TYPED, EXACTLY (`usableScores`): a fixture of another model, revision, size or prefix than
 * the one asked for, a case with no row, or a row missing any older fact's score. Never a partial ranking: a fact with
 * no vector would sort last, and look irrelevant for having been missed.
 *
 * I2.3's rule was applied on 2026-12-24 (docs/reasoning/ROADMAP.md): NOT PROMOTED. One more test was made, by a rule fixed
 * before it (`third-rule.ts`), on a third holdout and with a model (Evals run 53071662312, 2027-01-01): the rule is met.
 */
import { createHash } from 'node:crypto';
import { MAX_EMBED_BATCH } from '@/lib/ai/embeddings/types';
import { selectHistory } from '../../history-select';
import { allSelectionCases, selectionCasesDigest, splitCases, type SelectionCase } from './cases';
import { scoreArm, type ArmResult } from './arms';
import { freshCases, freshCasesDigest } from './fresh-cases';
import { replayPass, SHIPPED_LIMITS, type OversizedSelector, type PlannedSelectionFact } from './pipeline';
import { thirdCases, thirdCasesDigest } from './third-cases';

export interface SemanticScores {
    readonly model: string;
    readonly revision: string;
    readonly teiImage: string;
    readonly passagePrefix: string;
    readonly dimensions: number;
    /** Scores are cosine similarities times `scale`, rounded; a new fact (or a case with none) is -1. */
    readonly scale: number;
    readonly casesDigest: string;
    readonly statementsDigest: string;
    readonly statements: number;
    readonly calibration: unknown;
    /** Per case, one score per fact, in the case's own fact order. */
    readonly scores: Readonly<Record<string, readonly number[]>>;
}

/** The cases' distinct statements (the dev and holdout splits', unless told), sorted, hashed as the fixture's maker hashed them. */
export function benchmarkStatementsDigest(cases: readonly SelectionCase[] = [...splitCases('dev'), ...splitCases('holdout')]): string {
    const statements = [...new Set(cases.flatMap((c) => c.facts.map((f) => f.statement)))].sort();
    return createHash('sha256').update(statements.join('\n')).digest('hex');
}

/** The case sets a fixture may be made for, as `npm run continuity:embeddings` names them (`--fresh`, `--third`). */
export type ScoreSet = 'FIRST' | 'FRESH' | 'THIRD';
const SCORE_SET_DIGESTS: Readonly<Record<ScoreSet, () => Pick<SemanticScores, 'casesDigest' | 'statementsDigest'>>> = {
    FIRST: () => ({ casesDigest: selectionCasesDigest(allSelectionCases()), statementsDigest: benchmarkStatementsDigest() }),
    FRESH: () => {
        const cases = freshCases();
        return { casesDigest: freshCasesDigest(cases), statementsDigest: benchmarkStatementsDigest(cases) };
    },
    THIRD: () => {
        const cases = thirdCases();
        return { casesDigest: thirdCasesDigest(cases), statementsDigest: benchmarkStatementsDigest(cases) };
    },
};

/** Refuses a fixture made for another case set than `set`, or one whose shape does not match the cases. */
export function assertScoresCurrent(s: SemanticScores, cases: readonly SelectionCase[], set: ScoreSet = 'FIRST'): void {
    const current = SCORE_SET_DIGESTS[set]();
    if (s.casesDigest !== current.casesDigest) throw new Error('SEMANTIC_SCORES_STALE: the case set changed since the similarities were made');
    if (s.statementsDigest !== current.statementsDigest) throw new Error('SEMANTIC_SCORES_STALE: the statements changed since the similarities were made');
    for (const c of cases) {
        const row = s.scores[c.id];
        if (!row || row.length !== c.facts.length) throw new Error(`SEMANTIC_SCORES_SHAPE: case ${c.id}`);
    }
}

/** The vectors a fixture must have been made with. The Hub revision is a deployment setting, compared when it is known. */
export type EmbeddingIdentity = Pick<SemanticScores, 'model' | 'dimensions' | 'passagePrefix'> & { readonly revision?: string };

/** What differs between the fixture's vectors and the ones asked for; empty when they are the same. */
export function embeddingMismatch(s: SemanticScores, wanted: EmbeddingIdentity): string[] {
    return [
        ...(s.model === wanted.model ? [] : ['model']),
        ...(s.dimensions === wanted.dimensions ? [] : ['dimensions']),
        ...(s.passagePrefix === wanted.passagePrefix ? [] : ['passagePrefix']),
        ...(wanted.revision === undefined || s.revision === wanted.revision ? [] : ['revision']),
    ];
}

/** The case's scores by fact, or null when they may not be used (the header): the caller then selects as TYPED. */
export function usableScores(c: SelectionCase, scores: SemanticScores | null, wanted?: EmbeddingIdentity): Map<string, number> | null {
    if (!scores || (wanted && embeddingMismatch(scores, wanted).length > 0)) return null;
    const row = scores.scores[c.id];
    if (!row || row.length !== c.facts.length) return null;
    if (c.facts.some((f, i) => f.arrivedAt <= c.coveredThrough && !(row[i] >= 0))) return null;
    return new Map(c.facts.map((f, i) => [f.id, row[i]] as const));
}

/** For a comparison whose point is that the two arms differ: refuses a case the arm would quietly select as TYPED. */
export function assertScoresUsable(c: SelectionCase, scores: SemanticScores): void {
    if (!usableScores(c, scores)) throw new Error(`SEMANTIC_SCORES_MISSING: case ${c.id} has no usable similarities`);
}

const newestFirst = (a: PlannedSelectionFact, b: PlannedSelectionFact): number => b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function semanticSelector(c: SelectionCase, scores: SemanticScores | null, wanted?: EmbeddingIdentity): OversizedSelector {
    const scoreOf = usableScores(c, scores, wanted);
    return (facts, maxFacts) => {
        const typed = selectHistory({
            facts: facts.map((f) => ({ ...f, predicate: f.fact.predicate, statement: f.fact.statement, storyTimeFrom: f.fact.storyTimeFrom, storyTimeTo: f.fact.storyTimeTo })),
            maxFacts,
            fullCall: SHIPPED_LIMITS.maxFacts,
            changedSince: c.coveredThrough,
        });
        if (facts.length <= maxFacts || !scoreOf) return typed.facts.map((f) => facts.find((x) => x.id === f.id)!);
        // Keep, in TYPED's order, every new fact it placed and every witness it gave a place; drop only the older facts its
        // newest-first fill added, and fill their room with the older facts most similar to the pass's new facts.
        const byId = new Map(facts.map((f) => [f.id, f] as const));
        const out: PlannedSelectionFact[] = [];
        const shown = new Set<string>();
        for (const f of typed.facts) {
            if (f.createdAt > c.coveredThrough || typed.witnessIds.has(f.id)) {
                shown.add(f.id);
                out.push(byId.get(f.id)!);
            }
        }
        const older = facts
            .filter((f) => f.createdAt <= c.coveredThrough && !shown.has(f.id))
            .sort((a, b) => scoreOf.get(b.id)! - scoreOf.get(a.id)! || newestFirst(a, b));
        for (const f of older) {
            if (out.length >= maxFacts) break;
            out.push(f);
        }
        return out;
    };
}

export type SemanticArmResult = Omit<ArmResult, 'arm'> & { readonly arm: 'SEMANTIC' };

export function runSemanticArm(cases: readonly SelectionCase[], scores: SemanticScores, set: ScoreSet = 'FIRST'): SemanticArmResult {
    assertScoresCurrent(scores, cases, set);
    return { arm: 'SEMANTIC', ...scoreArm(cases, cases.map((c) => replayPass(c)), (c) => replayPass(c, { selectOversized: (x) => semanticSelector(x, scores) })) };
}

export interface SemanticSelectionWork {
    /** Entries of more facts than one call holds, with a new fact: the only ones whose call a similarity could order. */
    readonly entries: number;
    /** Stored vectors read: one a fact of such an entry (the product embeds every fact when it is written). */
    readonly vectorsRead: number;
    /** Texts to embed when no vector is stored: the same facts, in requests of `MAX_EMBED_BATCH`. */
    readonly embeddings: number;
    readonly requests: number;
    /** Dot products: every older fact against every new one. */
    readonly comparisons: number;
}

/** What ordering the cases' oversized entries by similarity costs: counted, so the same on every machine (I2.2). */
export function semanticWork(cases: readonly SelectionCase[]): SemanticSelectionWork {
    const work = { entries: 0, vectorsRead: 0, embeddings: 0, requests: 0, comparisons: 0 };
    for (const c of cases) {
        const sizes = new Map<string, { older: number; fresh: number }>();
        for (const f of c.facts) {
            const s = sizes.get(f.subjectId) ?? { older: 0, fresh: 0 };
            sizes.set(f.subjectId, s);
            if (f.arrivedAt > c.coveredThrough) s.fresh++;
            else s.older++;
        }
        for (const { older, fresh } of sizes.values()) {
            const facts = older + fresh;
            if (fresh === 0 || facts <= SHIPPED_LIMITS.maxFacts) continue;
            work.entries++;
            work.vectorsRead += facts;
            work.embeddings += facts;
            work.requests += Math.ceil(facts / MAX_EMBED_BATCH);
            work.comparisons += older * fresh;
        }
    }
    return work;
}

/**
 * THE CONTROL: the same arm with each case's older-fact scores shuffled among its older facts by a fixed seed. Any
 * order but newest-first reaches older facts the newest-first fill never shows, so part of what SEMANTIC recovers is
 * owed to leaving newest-first at all, not to similarity; this control measures that part. Deterministic (mulberry32).
 */
export function shuffledScores(s: SemanticScores, seed = 0x5eed): SemanticScores {
    let a = seed >>> 0;
    const rand = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const scores: Record<string, number[]> = {};
    for (const id of Object.keys(s.scores).sort()) {
        const row = [...s.scores[id]];
        const older = row.map((v, i) => (v >= 0 ? i : -1)).filter((i) => i >= 0);
        const values = older.map((i) => row[i]);
        for (let i = values.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [values[i], values[j]] = [values[j], values[i]];
        }
        older.forEach((i, k) => (row[i] = values[k]));
        scores[id] = row;
    }
    return { ...s, scores };
}
