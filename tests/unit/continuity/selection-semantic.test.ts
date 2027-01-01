/**
 * The semantic arm (reasoning roadmap I2, owner decision 2026-12-22). A benchmark arm only until 1 January 2027, when
 * the nightly check took the same way of filling a call; `similarity.test.ts` holds the two equal. The similarities are a pinned fixture made once with the production embedding model
 * in a scratch TEI; this suite refuses the fixture when the cases it was made for have changed, proves the arm keeps
 * every fact the typed selector placed for a new fact or a witness, and pins the figures against TYPED and against the
 * same arm with its similarities shuffled (the control). No model call; a report, never a gate.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ARM_NAMES, ARM_SELECTORS, runArm, runArms } from '@/lib/continuity/evals/selection/arms';
import { allSelectionCases, selectionCasesDigest, splitCases, type SelectionCase } from '@/lib/continuity/evals/selection/cases';
import { freshCases, freshCasesDigest } from '@/lib/continuity/evals/selection/fresh-cases';
import { compareArms } from '@/lib/continuity/evals/selection/paired';
import { replayPass } from '@/lib/continuity/evals/selection/pipeline';
import { compareScores, makeSemanticScores, SCORE_SCALE, type EmbedStatements } from '@/lib/continuity/evals/selection/semantic-make';
import { supplementaryCases } from '@/lib/continuity/evals/selection/supplementary-cases';
import { PRODUCTION_EMBEDDING } from '@/lib/launch/checklist';
import {
    assertScoresCurrent,
    benchmarkStatementsDigest,
    embeddingMismatch,
    runSemanticArm,
    semanticSelector,
    semanticWork,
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

describe('the vectors it may be given', () => {
    const wanted = PRODUCTION_EMBEDDING;

    it('the committed fixture was made with the production model, size and prefix; anything else is named', () => {
        expect(embeddingMismatch(scores, wanted)).toEqual([]);
        expect(embeddingMismatch(scores, { ...wanted, model: 'nomic-ai/nomic-embed-text-v2' })).toEqual(['model']);
        expect(embeddingMismatch(scores, { ...wanted, dimensions: 512, passagePrefix: '' })).toEqual(['dimensions', 'passagePrefix']);
        // The Hub revision is the deployment's setting (TEI_MODEL_REVISION): compared when it is given.
        expect(embeddingMismatch(scores, { ...wanted, revision: scores.revision })).toEqual([]);
        expect(embeddingMismatch(scores, { ...wanted, revision: '0'.repeat(40) })).toEqual(['revision']);
    });

    it('with none, or none it may use, the call is the typed selector’s, fact for fact, over the holdout', () => {
        const cases = splitCases('holdout');
        const semanticCall = (c: SelectionCase, s: SemanticScores | null, w?: Parameters<typeof semanticSelector>[2]) => replayPass(c, { selectOversized: () => semanticSelector(c, s, w) }).calls;
        const row = (c: SelectionCase, change: (r: number[]) => number[]): SemanticScores => ({ ...scores, scores: { ...scores.scores, [c.id]: change([...scores.scores[c.id]]) } });
        let differs = 0;
        for (const c of cases) {
            const typed = replayPass(c, { selectOversized: ARM_SELECTORS.TYPED }).calls;
            const older = c.facts.findIndex((f) => f.subjectId === c.target && f.arrivedAt <= c.coveredThrough);
            const unusable: Array<[string, SemanticScores | null, Parameters<typeof semanticSelector>[2]?]> = [
                ['a provider that gave nothing', null],
                ['no row for the case', { ...scores, scores: {} }],
                ['a row cut short', row(c, (r) => r.slice(0, -1))],
                ['one older fact with no vector', row(c, (r) => r.map((v, i) => (i === older ? -1 : v)))],
                ['another model revision', scores, { ...wanted, revision: '0'.repeat(40) }],
            ];
            for (const [why, s, w] of unusable) expect([c.id, why, semanticCall(c, s, w)]).toEqual([c.id, why, typed]);
            if (JSON.stringify(semanticCall(c, scores, wanted)) !== JSON.stringify(typed)) differs++;
        }
        // With usable vectors nearly every call is another one, so the equality above says something.
        expect(cases).toHaveLength(120);
        expect(differs).toBeGreaterThan(100);
    });
});

describe('what similarity may not decide', () => {
    it('ranks a sentence, its negation and its restatements alike, and still adds no pair and no contradiction', () => {
        // The worst a similarity can do: every fact about the negated thing scores as high as the contradiction itself.
        // (The model's own scores for these cases, made once, are in negation-2026-12-25.json: 0.94 to 0.99.)
        const negated = supplementaryCases().filter((c) => c.kind === 'NEGATED');
        expect(negated).toHaveLength(6);
        for (const c of negated) {
            const about = (id: string) => c.facts.find((f) => f.id === id)!;
            const planted = new Set(c.facts.filter((f) => f.predicate === about(c.expect[0].a).predicate && f.predicate !== 'EVENT').map((f) => f.id));
            expect(planted.size).toBeGreaterThanOrEqual(4);
            const s: SemanticScores = { ...scores, scores: { [c.id]: c.facts.map((f) => (f.arrivedAt > c.coveredThrough ? -1 : planted.has(f.id) ? 950 : 700)) } };
            const typed = replayPass(c, { selectOversized: ARM_SELECTORS.TYPED });
            const semantic = replayPass(c, { selectOversized: () => semanticSelector(c, s) });
            // It fills places; what the rules raise, what is new and what the typed part placed are untouched.
            expect(semantic.rulePairs).toEqual(typed.rulePairs);
            expect(semantic.calls.map((x) => x.length)).toEqual(typed.calls.map((x) => x.length));
            for (const id of [c.expect[0].a, c.expect[0].b]) expect(semantic.calls.flat()).toContain(id);
        }
    });
});

describe('I2.3: is it worth its cost?', () => {
    const arms = (split: 'dev' | 'holdout') => {
        const cases = splitCases(split);
        const semantic = runSemanticArm(cases, scores);
        const positive = cases.filter((c) => c.family === 'POSITIVE');
        return Object.fromEntries(runArms(ARM_NAMES, cases).map((a) => {
            const p = compareArms(positive, semantic.perCase, a.perCase, 'byBook');
            return [a.arm, [p.onlyA, p.onlyB, semantic.displaced - a.displaced]];
        }));
    };

    it('on development it recovers no pair the best simpler arm misses, so the rule (3 more in 60) says: not promoted', () => {
        // [pairs only SEMANTIC shows, pairs only the other shows, facts it displaces more]
        expect(arms('dev')).toEqual({ NEWEST_FIRST: [30, 0, 2_665], SAME_PREDICATE: [25, 0, 1_306], OVERLAP: [0, 0, 293], OVERLAP_UNNAMED: [8, 0, 2_517], TYPED: [8, 0, 2_581] });
        expect(arms('holdout')).toEqual({ NEWEST_FIRST: [60, 0, 5_026], SAME_PREDICATE: [50, 0, 2_520], OVERLAP: [5, 0, 352], OVERLAP_UNNAMED: [16, 0, 4_738], TYPED: [16, 0, 4_885] });
    });

    it('and what it would read: every fact’s stored vector, and one comparison an older fact and a new one', () => {
        expect(semanticWork(splitCases('holdout'))).toEqual({ entries: 120, vectorsRead: 22_359, embeddings: 22_359, requests: 405, comparisons: 22_239 });
        // An entry that fits one call, or holds nothing new, is never ordered, so it costs nothing.
        const small = { ...splitCases('dev')[0], facts: splitCases('dev')[0].facts.slice(0, 100) };
        expect(semanticWork([small])).toEqual({ entries: 0, vectorsRead: 0, embeddings: 0, requests: 0, comparisons: 0 });
    });
});

describe('making the fixture (semantic-make.ts, npm run continuity:embeddings)', () => {
    const cases = splitCases('dev').slice(0, 2);
    const provenance = { model: 'm', revision: 'r', teiImage: 'i', passagePrefix: 'p: ', dimensions: 2 };
    /** Two directions: a statement that names the pair's subject matter, and the rest. */
    const about = new Set(cases.flatMap((c) => c.expect.flatMap((e) => [e.a, e.b]).map((id) => c.facts.find((f) => f.id === id)!.statement)));
    const vector = (t: string) => (about.has(t) ? [1, 0] : [0.6, 0.8]);
    const embed: EmbedStatements = async (texts) => ({ ok: true, vectors: texts.map(vector) });

    it('embeds each distinct statement once and scores each older fact against the case’s new ones, in fact order', async () => {
        const sent: string[] = [];
        const { scores: made, work } = await makeSemanticScores(cases, 'digest', provenance, async (texts) => {
            expect(texts.length).toBeLessThanOrEqual(64);
            sent.push(...texts);
            return embed(texts);
        });
        expect(new Set(sent).size).toBe(sent.length);
        expect(work).toEqual({ requests: Math.ceil(sent.length / 64), statements: sent.length, characters: sent.join('').length });
        expect(made).toMatchObject({ ...provenance, scale: SCORE_SCALE, casesDigest: 'digest', statementsDigest: benchmarkStatementsDigest(cases), statements: sent.length });
        for (const c of cases) {
            const row = made.scores[c.id];
            expect(row).toHaveLength(c.facts.length);
            const fresh = c.facts.filter((f) => f.arrivedAt > c.coveredThrough).map((f) => vector(f.statement));
            const nearest = (v: number[]) => Math.round(1_000 * Math.max(...fresh.map((n) => n[0] * v[0] + n[1] * v[1])));
            c.facts.forEach((f, i) => expect(row[i]).toBe(f.arrivedAt > c.coveredThrough ? -1 : nearest(vector(f.statement))));
        }
        // The committed fixture has the same shape: -1 for a new fact, a score for every other.
        for (const c of benchmarkCases()) c.facts.forEach((f, i) => expect(scores.scores[c.id][i] === -1).toBe(f.arrivedAt > c.coveredThrough));
        expect(compareScores(made, made)).toEqual({ compared: cases.reduce((n, c) => n + c.facts.length, 0), same: cases.reduce((n, c) => n + c.facts.length, 0), largest: 0 });
    });

    it('makes the fresh holdout’s fixture as one the arm can read, and neither set’s fixture passes for the other’s', async () => {
        // A stand-in's vectors: what it recovers means nothing, so nothing here is a figure of the model's.
        const fresh = freshCases();
        const spread: EmbedStatements = async (texts) => ({ ok: true, vectors: texts.map((t) => [Math.cos(t.length), Math.sin(t.length)]) });
        const { scores: made } = await makeSemanticScores(fresh, freshCasesDigest(fresh), provenance, spread, 'ENTRY');
        const inWindow = fresh.filter((c) => c.family === 'IN_WINDOW');
        const semantic = runSemanticArm(inWindow, made, 'FRESH');
        const typed = runArm('TYPED', inWindow);
        expect([semantic.perCase.length, semantic.factsSent]).toEqual([30, typed.factsSent]);
        // Read, not fallen back on: a row the arm may not use would give the typed selector's own calls.
        expect(semantic.displaced).not.toBe(typed.displaced);
        expect(() => runSemanticArm(inWindow, made)).toThrow('SEMANTIC_SCORES_STALE');
        expect(() => assertScoresCurrent(scores, benchmarkCases(), 'FRESH')).toThrow('SEMANTIC_SCORES_STALE');
        expect(() => assertScoresCurrent({ ...made, statementsDigest: scores.statementsDigest }, fresh, 'FRESH')).toThrow('the statements changed');
    });

    it('scores a fact against its own entry’s new facts when told to, never another entry’s', async () => {
        const [c] = cases;
        const other = { ...c.facts[0], id: 'other.old', subjectId: 'other', statement: 'Pell sailed at dusk' };
        const made = await makeSemanticScores([{ ...c, facts: [...c.facts, other] }], 'd', provenance, embed, 'ENTRY');
        expect(made.scores.scores[c.id].at(-1)).toBe(-1);
    });

    it('a call that fails, or half an answer, makes nothing', async () => {
        await expect(makeSemanticScores(cases, 'd', provenance, async () => ({ ok: false, reason: 'NETWORK_ERROR' }))).rejects.toThrow('SEMANTIC_SCORES_EMBEDDING: NETWORK_ERROR');
        await expect(makeSemanticScores(cases, 'd', provenance, async (t) => ({ ok: true, vectors: t.slice(1).map(() => [1, 0]) }))).rejects.toThrow('COUNT_MISMATCH');
    });
});
