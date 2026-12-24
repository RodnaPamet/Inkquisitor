/**
 * The semantic arm (reasoning roadmap I2, owner decision 2026-12-22: a benchmark arm only; production
 * `history-select.ts` is unchanged). The similarities are a pinned fixture made once with the production embedding model
 * in a scratch TEI; this suite refuses the fixture when the cases it was made for have changed, proves the arm keeps
 * every fact the typed selector placed for a new fact or a witness, and pins the figures against TYPED and against the
 * same arm with its similarities shuffled (the control). No model call; a report, never a gate.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runArm, ARM_SELECTORS } from '@/lib/continuity/evals/selection/arms';
import { allSelectionCases, selectionCasesDigest, splitCases, type SelectionCase } from '@/lib/continuity/evals/selection/cases';
import { replayPass } from '@/lib/continuity/evals/selection/pipeline';
import {
    assertScoresCurrent,
    benchmarkStatementsDigest,
    runSemanticArm,
    semanticSelector,
    shuffledScores,
    type SemanticScores,
} from '@/lib/continuity/evals/selection/semantic';

const FIXTURE = path.join(__dirname, '../../fixtures/selection-semantic/scores.json');
const scores = JSON.parse(readFileSync(FIXTURE, 'utf8')) as SemanticScores;
const benchmarkCases = (): SelectionCase[] => [...splitCases('dev'), ...splitCases('holdout')];

describe('the similarity fixture', () => {
    it('names the production model, a pinned revision and TEI image, and matches the case set it was made for', () => {
        expect(scores.model).toBe('nomic-ai/nomic-embed-text-v1.5');
        expect(scores.revision).toMatch(/^[0-9a-f]{40}$/);
        expect(scores.teiImage).toMatch(/^ghcr\.io\/huggingface\/text-embeddings-inference:cpu-[0-9.]+@sha256:[0-9a-f]{64}$/);
        expect(scores.passagePrefix).toBe('search_document: ');
        expect(scores.dimensions).toBe(768);
        expect(scores.casesDigest).toBe(selectionCasesDigest(allSelectionCases()));
        expect(scores.statementsDigest).toBe(benchmarkStatementsDigest());
        expect(() => assertScoresCurrent(scores, benchmarkCases())).not.toThrow();
    });

    it('is refused when the case set or a statement changed since it was made', () => {
        expect(() => assertScoresCurrent({ ...scores, casesDigest: '0'.repeat(64) }, benchmarkCases())).toThrow('SEMANTIC_SCORES_STALE');
        expect(() => assertScoresCurrent({ ...scores, statementsDigest: '0'.repeat(64) }, benchmarkCases())).toThrow('SEMANTIC_SCORES_STALE');
        const edited = benchmarkCases().map((c, i) => (i === 0 ? { ...c, facts: c.facts.map((f, j) => (j === 0 ? { ...f, statement: `${f.statement} (edited)` } : f)) } : c));
        expect(benchmarkStatementsDigest(edited)).not.toBe(scores.statementsDigest);
    });

    it('is refused when a case has no row, or a row of the wrong length', () => {
        const [first] = benchmarkCases();
        const rest = Object.fromEntries(Object.entries(scores.scores).filter(([id]) => id !== first.id));
        expect(() => assertScoresCurrent({ ...scores, scores: rest }, benchmarkCases())).toThrow('SEMANTIC_SCORES_SHAPE');
        expect(() => assertScoresCurrent({ ...scores, scores: { ...scores.scores, [first.id]: [1] } }, benchmarkCases())).toThrow('SEMANTIC_SCORES_SHAPE');
    });
});

describe('the semantic arm', () => {
    it('keeps every new fact the typed selector placed, and every call keeps its size', () => {
        let compared = 0;
        for (const c of benchmarkCases()) {
            const typed = ARM_SELECTORS.TYPED!(c);
            const semantic = semanticSelector(c, scores);
            replayPass(c, {
                selectOversized: () => (facts, maxFacts) => {
                    const a = semantic(facts, maxFacts);
                    const b = typed(facts, maxFacts);
                    expect(a.length).toBe(b.length);
                    const shown = new Set(a.map((f) => f.id));
                    for (const f of b) if (f.createdAt > c.coveredThrough) expect(shown.has(f.id)).toBe(true);
                    compared++;
                    return a;
                },
            });
        }
        // Zero compared calls would make every assertion above vacuous (rule 6).
        expect(compared).toBeGreaterThan(0);
    });

    it('reproduces the recorded results against TYPED and the shuffled control', () => {
        const row = (split: 'dev' | 'holdout') => {
            const cases = splitCases(split);
            const pick = (r: { byFamily: Record<string, { recovered: number }>; displaced: number; factsSent: number; byKind: Record<string, { recovered: number }> }) => ({
                positive: r.byFamily.POSITIVE.recovered,
                inWindow: r.byFamily.IN_WINDOW.recovered,
                paraphrase: r.byKind.PARAPHRASE.recovered,
                displaced: r.displaced,
                factsSent: r.factsSent,
            });
            return { TYPED: pick(runArm('TYPED', cases)), SEMANTIC: pick(runSemanticArm(cases, scores)), CONTROL: pick(runSemanticArm(cases, shuffledScores(scores))) };
        };
        expect(row('dev')).toEqual({
            TYPED: { positive: 22, inWindow: 15, paraphrase: 2, displaced: 84, factsSent: 6_759 },
            SEMANTIC: { positive: 30, inWindow: 15, paraphrase: 5, displaced: 2_665, factsSent: 6_759 },
            CONTROL: { positive: 26, inWindow: 13, paraphrase: 3, displaced: 2_637, factsSent: 6_759 },
        });
        expect(row('holdout')).toEqual({
            TYPED: { positive: 44, inWindow: 30, paraphrase: 2, displaced: 141, factsSent: 13_753 },
            SEMANTIC: { positive: 60, inWindow: 30, paraphrase: 10, displaced: 5_026, factsSent: 13_753 },
            CONTROL: { positive: 55, inWindow: 28, paraphrase: 6, displaced: 5_091, factsSent: 13_753 },
        });
    });

    it('has targets of 106 to 270 facts, so the control reaches any one old fact by chance far more often than it would in a large entry', () => {
        // The limit docs/reasoning/ROADMAP.md states beside the control's figures. New sizes change what it says.
        const sizes = splitCases('holdout').map((c) => c.facts.filter((f) => f.subjectId === c.target).length);
        expect([Math.min(...sizes), Math.max(...sizes)]).toEqual([106, 270]);
    });

    it('beats every one of twenty shuffles of its own similarities on the holdout split', () => {
        const cases = splitCases('holdout');
        const semantic = runSemanticArm(cases, scores).byFamily.POSITIVE.recovered;
        const shuffled = Array.from({ length: 20 }, (_, i) => runSemanticArm(cases, shuffledScores(scores, i + 1)).byFamily.POSITIVE.recovered);
        expect(Math.max(...shuffled)).toBeLessThan(semantic);
    });
});
