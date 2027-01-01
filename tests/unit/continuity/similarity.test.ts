/**
 * Search by meaning in the nightly check (the owner's rule met on 1 January 2027): what was tested is what runs.
 * `selectHistory`, given each older fact's similarity, makes the call the benchmark arm made before it was built: the
 * arm's own code of that day is kept here as the oracle and compared fact for fact over every case the arm was judged
 * on. Then the rule by hand (ties, what is never moved, all or nothing), and that the score and the embedder the check
 * trusts are the fixtures' and production's. No model call; nothing here is a new figure.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { embeddingRevisionOf } from '@/lib/ai/embeddings/revision';
import { splitCases, type SelectionCase } from '@/lib/continuity/evals/selection/cases';
import { freshCases } from '@/lib/continuity/evals/selection/fresh-cases';
import { replayPass, SHIPPED_LIMITS, type OversizedSelector, type PlannedSelectionFact } from '@/lib/continuity/evals/selection/pipeline';
import { semanticSelector, type SemanticScores } from '@/lib/continuity/evals/selection/semantic';
import { thirdCases } from '@/lib/continuity/evals/selection/third-cases';
import { selectHistory, type SelectableFact } from '@/lib/continuity/history-select';
import { SIMILARITY_EMBEDDING, SIMILARITY_EMBEDDING_REVISION, SIMILARITY_SCALE, similarityScore } from '@/lib/continuity/similarity';
import { PRODUCTION_EMBEDDING } from '@/lib/launch/checklist';

const fixture = (name: string) => JSON.parse(readFileSync(path.join(__dirname, '../../fixtures/selection-semantic', name), 'utf8')) as SemanticScores;
const SETS: Array<[string, SemanticScores, () => SelectionCase[]]> = [
    ['the first set', fixture('scores.json'), () => [...splitCases('dev'), ...splitCases('holdout')]],
    ['the fresh holdout', fixture('fresh-scores.json'), freshCases],
    ['the third holdout', fixture('third-scores.json'), thirdCases],
];

const newestFirst = (a: PlannedSelectionFact, b: PlannedSelectionFact): number => b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** THE ORACLE: the semantic arm as it stood when the paid run judged it, over a typed selection that knows no similarity. */
function armAsJudged(c: SelectionCase, scores: SemanticScores): OversizedSelector {
    const scoreOf = new Map(c.facts.map((f, i) => [f.id, scores.scores[c.id][i]] as const));
    return (facts, maxFacts) => {
        const typed = selectHistory({
            facts: facts.map((f) => ({ ...f, predicate: f.fact.predicate, statement: f.fact.statement, storyTimeFrom: f.fact.storyTimeFrom, storyTimeTo: f.fact.storyTimeTo })),
            maxFacts,
            fullCall: SHIPPED_LIMITS.maxFacts,
            changedSince: c.coveredThrough,
        });
        const byId = new Map(facts.map((f) => [f.id, f] as const));
        const out: PlannedSelectionFact[] = [];
        const shown = new Set<string>();
        for (const f of typed.facts) {
            if (f.createdAt > c.coveredThrough || typed.witnessIds.has(f.id)) {
                shown.add(f.id);
                out.push(byId.get(f.id)!);
            }
        }
        const older = facts.filter((f) => f.createdAt <= c.coveredThrough && !shown.has(f.id)).sort((a, b) => scoreOf.get(b.id)! - scoreOf.get(a.id)! || newestFirst(a, b));
        for (const f of older) {
            if (out.length >= maxFacts) break;
            out.push(f);
        }
        return out;
    };
}

describe('what was tested is what runs', () => {
    it.each(SETS)('over %s, every call is the one the judged arm made, fact for fact and in its order', (_name, scores, cases) => {
        let compared = 0;
        for (const c of cases()) {
            const oracle = armAsJudged(c, scores);
            const arm = semanticSelector(c, scores);
            const similarity = new Map(c.facts.map((f, i) => [f.id, scores.scores[c.id][i]] as const));
            replayPass(c, {
                selectOversized: () => (facts, maxFacts) => {
                    const wanted = oracle(facts, maxFacts).map((f) => f.id);
                    // As the nightly check calls it: one argument more than the typed selector's.
                    const live = selectHistory({
                        facts: facts.map((f) => ({ ...f, predicate: f.fact.predicate, statement: f.fact.statement, storyTimeFrom: f.fact.storyTimeFrom, storyTimeTo: f.fact.storyTimeTo })),
                        maxFacts,
                        fullCall: SHIPPED_LIMITS.maxFacts,
                        changedSince: c.coveredThrough,
                        similarity,
                    });
                    // A test that asked only for the benchmark's arm would not notice the check going another way.
                    expect([c.id, live.facts.map((f) => f.id)]).toEqual([c.id, wanted]);
                    expect([c.id, arm(facts, maxFacts).map((f) => f.id)]).toEqual([c.id, wanted]);
                    compared++;
                    return arm(facts, maxFacts);
                },
            });
        }
        expect(compared).toBeGreaterThanOrEqual(60);
    });
});

/** One subject: `old` older facts about nothing in particular, one witness, and new facts after them. */
const fact = (id: string, createdAt: number, statement: string, predicate = 'EVENT'): SelectableFact => ({ id, createdAt, statement, predicate, storyTimeFrom: null, storyTimeTo: null });
const OLD = Array.from({ length: 8 }, (_, i) => fact(`o${i}`, i, `filler${i} thing${i}`));
const WITNESS = fact('w', 3, 'the lantern burned');
const NEW = fact('n', 20, 'the lantern drowned');
const LATE = fact('late', 30, 'something later');
const scored = (over: Record<string, number> = {}) => new Map([...OLD, WITNESS].map((f) => [f.id, over[f.id] ?? 100] as const));
const pick = (similarity: ReadonlyMap<string, number> | undefined, over: Partial<Parameters<typeof selectHistory>[0]> = {}) =>
    selectHistory({ facts: [...OLD, WITNESS, NEW, LATE], maxFacts: 5, changedSince: 10, changedThrough: 25, ...(similarity ? { similarity } : {}), ...over });
const ids = (s: { facts: readonly SelectableFact[] }) => s.facts.map((f) => f.id);

describe('the rest of a call, by meaning', () => {
    it('the new fact and its witness first, then the closest; equal scores the newest first; the next pass’s facts last', () => {
        const chosen = pick(scored({ o1: 900, o5: 300, o2: 300 }));
        expect([ids(chosen), chosen.rest]).toEqual([['n', 'w', 'o1', 'o5', 'o2'], 'BY_MEANING']);
        expect([...chosen.witnessIds]).toEqual(['w']);
        // Without scores: the same places, and the newest of the older facts in what is left.
        expect([ids(pick(undefined)), pick(undefined).rest]).toEqual([['n', 'w', 'o7', 'o6', 'o5'], 'NEWEST_FIRST']);
        // A late fact is closer than anything and still waits for every older one.
        expect(ids(pick(new Map([...scored(), ['late', 1_000]]), { maxFacts: 10 }))).not.toContain('late');
    });

    it('a witness keeps its place however far its meaning is, and a fact’s score moves no other place', () => {
        expect(ids(pick(scored({ w: 0, o1: 900 })))).toEqual(['n', 'w', 'o1', 'o7', 'o6']);
        expect(ids(pick(new Map([...scored({ o1: 900 }), ['n', 5]])))).toEqual(['n', 'w', 'o1', 'o7', 'o6']);
    });

    it('all or nothing: one older fact without a score, or a score that is none, and it is the typed call exactly', () => {
        const typed = pick(undefined);
        const short = scored({ o1: 900 });
        short.delete('o0');
        for (const s of [short, scored({ o1: 900, o0: -1 }), scored({ o1: 900, o0: Number.NaN }), new Map<string, number>()]) expect(pick(s)).toEqual(typed);
    });

    it('the pairs and the reasons are of the call as made', () => {
        // Nothing is a witness of a new fact that shares no word; the two closest old facts are what the call holds of history.
        const alone = { facts: [...OLD, fact('n', 20, 'quite another matter')], maxFacts: 3 };
        const chosen = pick(scored({ o1: 900, o3: 800 }), alone);
        expect([ids(chosen), chosen.reasons, chosen.pairs, chosen.omitted]).toEqual([['n', 'o1', 'o3'], ['NO_WITNESS'], [], 6]);
    });

    it('with nothing older there is nothing to order, whatever it is given', () => {
        const fresh = Array.from({ length: 6 }, (_, i) => fact(`n${i}`, 11 + i, `matter${i}`));
        expect(pick(new Map(fresh.map((f) => [f.id, 500])), { facts: fresh, maxFacts: 4 }).rest).toBe('NEWEST_FIRST');
    });
});

describe('the score, and the embedder it may come from', () => {
    it('a similarity is scaled and rounded as the fixtures’ maker did, and one below zero is no closeness', () => {
        expect([0.9994, 0.9996, 0.12349, 0, -0.4, 1].map(similarityScore)).toEqual([999, 1_000, 123, 0, 0, 1_000]);
        for (const [, s] of SETS) expect(s.scale).toBe(SIMILARITY_SCALE);
    });

    it('is the one every test was made with, and the one production runs', () => {
        for (const [name, s] of SETS) expect([name, s.model, s.dimensions, s.passagePrefix]).toEqual([name, SIMILARITY_EMBEDDING.model, SIMILARITY_EMBEDDING.dimensions, SIMILARITY_EMBEDDING.passagePrefix]);
        expect(SIMILARITY_EMBEDDING).toEqual(PRODUCTION_EMBEDDING);
        expect(SIMILARITY_EMBEDDING_REVISION).toBe(embeddingRevisionOf(PRODUCTION_EMBEDDING));
    });
});
