/**
 * The semantic arm on the fresh holdout (reasoning roadmap I2, run once on 31 December 2026, when it was a
 * benchmark arm only; "the live selector" below is the typed selector alone). Its similarities were made once, with the production embedding model in a scratch TEI.
 * This suite refuses them when a case or a statement has changed, and pins what the arm showed, what the live selector
 * showed, and what the same arm shows with its similarities shuffled. No model call; a report, never a gate.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runArm } from '@/lib/continuity/evals/selection/arms';
import { freshCases, freshCasesDigest } from '@/lib/continuity/evals/selection/fresh-cases';
import { compareArms } from '@/lib/continuity/evals/selection/paired';
import { assertScoresCurrent, benchmarkStatementsDigest, embeddingMismatch, runSemanticArm, semanticWork, shuffledScores, type SemanticScores } from '@/lib/continuity/evals/selection/semantic';
import { PRODUCTION_EMBEDDING } from '@/lib/launch/checklist';

const scores = JSON.parse(readFileSync(path.join(__dirname, '../../fixtures/selection-semantic/fresh-scores.json'), 'utf8')) as SemanticScores;
const cases = freshCases();
const semantic = runSemanticArm(cases, scores, 'FRESH');
const figures = (r: Pick<typeof semantic, 'byFamily' | 'byKind' | 'displaced' | 'factsSent'>) => ({
    positive: r.byFamily.POSITIVE.recovered,
    inWindow: r.byFamily.IN_WINDOW.recovered,
    displaced: r.displaced,
    factsSent: r.factsSent,
    byKind: Object.fromEntries(Object.entries(r.byKind).map(([kind, k]) => [kind, k.recovered])),
});

describe('the fresh holdout’s similarities', () => {
    it('were made for these cases and statements, with the production model, size and prefix', () => {
        expect(() => assertScoresCurrent(scores, cases, 'FRESH')).not.toThrow();
        expect(scores.casesDigest).toBe(freshCasesDigest(cases));
        expect(scores.statementsDigest).toBe(benchmarkStatementsDigest(cases));
        expect(embeddingMismatch(scores, PRODUCTION_EMBEDDING)).toEqual([]);
        expect(scores.teiImage).toMatch(/@sha256:[0-9a-f]{64}$/);
    });

    it('are refused for another case set, or once a statement has changed', () => {
        expect(() => assertScoresCurrent({ ...scores, casesDigest: '0'.repeat(64) }, cases, 'FRESH')).toThrow('SEMANTIC_SCORES_STALE');
        expect(() => assertScoresCurrent({ ...scores, statementsDigest: '0'.repeat(64) }, cases, 'FRESH')).toThrow('SEMANTIC_SCORES_STALE');
        expect(() => assertScoresCurrent(scores, cases)).toThrow('SEMANTIC_SCORES_STALE');
    });
});

describe('what the arm shows on it', () => {
    it('more older pairs than the live selector, one recent pair fewer, for twice the facts displaced', () => {
        const typed = runArm('TYPED', cases);
        expect(figures(semantic)).toEqual({
            positive: 47, inWindow: 22, displaced: 6_717, factsSent: 46_164,
            byKind: { SECRET: 8, LOCATION: 10, POSSESSION: 9, ABILITY: 7, TRAIT: 10, PARAPHRASE: 3 },
        });
        expect(figures(typed)).toEqual({
            positive: 36, inWindow: 23, displaced: 3_271, factsSent: 46_164,
            byKind: { SECRET: 7, LOCATION: 10, POSSESSION: 8, ABILITY: 4, TRAIT: 7, PARAPHRASE: 0 },
        });
        const positive = cases.filter((c) => c.family === 'POSITIVE');
        const paired = (arm: 'TYPED' | 'OVERLAP') => {
            const p = compareArms(positive, semantic.perCase, runArm(arm, cases).perCase, 'byBook');
            return [p.onlyA, p.onlyB];
        };
        // [pairs only SEMANTIC shows, pairs only the other shows]
        expect({ TYPED: paired('TYPED'), OVERLAP: paired('OVERLAP') }).toEqual({ TYPED: [11, 0], OVERLAP: [23, 1] });
    });

    it('part of the gain is the similarities’ own: shuffled, they show 40 to 43 pairs', () => {
        // Five of the twenty seeds the roadmap records (38 to 43 pairs, 17 to 20 recent ones): each run costs two seconds.
        const shuffled = Array.from({ length: 5 }, (_, i) => runSemanticArm(cases, shuffledScores(scores, i + 1), 'FRESH'));
        const range = (of: (r: (typeof shuffled)[number]) => number) => [Math.min(...shuffled.map(of)), Math.max(...shuffled.map(of))];
        expect({ positive: range((r) => r.byFamily.POSITIVE.recovered), inWindow: range((r) => r.byFamily.IN_WINDOW.recovered) }).toEqual({ positive: [40, 43], inWindow: [17, 19] });
    });

    it('for reading every stored vector of an entry too large for one call', () => {
        expect(semanticWork(cases)).toEqual({ entries: 322, vectorsRead: 104_910, embeddings: 104_910, requests: 1_803, comparisons: 1_780_295 });
    });
});
