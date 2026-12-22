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
 * case's new facts, scaled to integers. The fixture names the model revision, the TEI image, the case set's digest and
 * the statements' digest; `assertScoresCurrent` refuses it when either digest no longer matches, so an edited case set
 * cannot be scored with stale similarities. This arm is a NEW candidate, added after the frozen arms (`arms.ts`): its
 * holdout figures are reported beside TYPED's and nothing is tuned on them.
 */
import { createHash } from 'node:crypto';
import { selectHistory } from '../../history-select';
import { allSelectionCases, selectionCasesDigest, splitCases, type SelectionCase } from './cases';
import { scoreCase, summarise, type ArmSummary } from './benchmark';
import { replayPass, type OversizedSelector, type PlannedSelectionFact } from './pipeline';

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

/** The dev and holdout splits' distinct statements, sorted, hashed as the fixture's maker hashed them. */
export function benchmarkStatementsDigest(cases: readonly SelectionCase[] = [...splitCases('dev'), ...splitCases('holdout')]): string {
    const statements = [...new Set(cases.flatMap((c) => c.facts.map((f) => f.statement)))].sort();
    return createHash('sha256').update(statements.join('\n')).digest('hex');
}

/** Refuses a fixture made for another case set, or one whose shape does not match the cases. */
export function assertScoresCurrent(s: SemanticScores, cases: readonly SelectionCase[]): void {
    if (s.casesDigest !== selectionCasesDigest(allSelectionCases())) throw new Error('SEMANTIC_SCORES_STALE: the case set changed since the similarities were made');
    if (s.statementsDigest !== benchmarkStatementsDigest()) throw new Error('SEMANTIC_SCORES_STALE: the statements changed since the similarities were made');
    for (const c of cases) {
        const row = s.scores[c.id];
        if (!row || row.length !== c.facts.length) throw new Error(`SEMANTIC_SCORES_SHAPE: case ${c.id}`);
    }
}

const newestFirst = (a: PlannedSelectionFact, b: PlannedSelectionFact): number => b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function semanticSelector(c: SelectionCase, scores: SemanticScores): OversizedSelector {
    const row = scores.scores[c.id];
    const scoreOf = new Map(c.facts.map((f, i) => [f.id, row ? row[i] : -1] as const));
    return (facts, maxFacts) => {
        const typed = selectHistory({
            facts: facts.map((f) => ({ ...f, predicate: f.fact.predicate, statement: f.fact.statement, storyTimeFrom: f.fact.storyTimeFrom, storyTimeTo: f.fact.storyTimeTo })),
            maxFacts,
            changedSince: c.coveredThrough,
        });
        if (facts.length <= maxFacts) return typed.facts.map((f) => facts.find((x) => x.id === f.id)!);
        // Keep, in TYPED's order, every new fact it placed and every witness of a pair; drop only the older facts its
        // newest-first fill added, and fill their room with the older facts most similar to the pass's new facts.
        const witnesses = new Set(typed.pairs.map((p) => p.oldId));
        const byId = new Map(facts.map((f) => [f.id, f] as const));
        const out: PlannedSelectionFact[] = [];
        const shown = new Set<string>();
        for (const f of typed.facts) {
            if (f.createdAt > c.coveredThrough || witnesses.has(f.id)) {
                shown.add(f.id);
                out.push(byId.get(f.id)!);
            }
        }
        const older = facts
            .filter((f) => f.createdAt <= c.coveredThrough && !shown.has(f.id))
            .sort((a, b) => (scoreOf.get(b.id) ?? -1) - (scoreOf.get(a.id) ?? -1) || newestFirst(a, b));
        for (const f of older) {
            if (out.length >= maxFacts) break;
            out.push(f);
        }
        return out;
    };
}

export interface SemanticArmResult extends ArmSummary {
    readonly arm: 'SEMANTIC';
    /** Facts of the target the newest-first plan showed that this arm did not. */
    readonly displaced: number;
}

export function runSemanticArm(cases: readonly SelectionCase[], scores: SemanticScores): SemanticArmResult {
    assertScoresCurrent(scores, cases);
    const perCase = cases.map((c) => {
        const replay = replayPass(c, { selectOversized: (x) => semanticSelector(x, scores) });
        const base = replayPass(c);
        const shown = new Set(replay.calls.flat());
        const baseShown = base.calls.flat().filter((id) => c.facts.some((f) => f.id === id && f.subjectId === c.target));
        return { ...scoreCase(c, replay), displaced: baseShown.filter((id) => !shown.has(id)).length };
    });
    return { arm: 'SEMANTIC', ...summarise(perCase), displaced: perCase.reduce((n, s) => n + s.displaced, 0) };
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
