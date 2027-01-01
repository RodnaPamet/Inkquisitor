/**
 * What the Continuity page is told of an oversized subject's call (`explainSelection`, `boundSelection`): the counts and
 * the reasons come from the facts the call HELD, never from what the selector meant to put in it.
 */
import { boundSelection, explainSelection } from '@/app-layer/usecases/continuity-check';
import { enumerateWitnessPairs, selectHistory, WITNESSES_PER_FACT_MAX, type HistorySelection, type SelectableFact } from '@/lib/continuity/history-select';

const KEY = 'CHARACTER:mira';
/** Letters only: the engine's content words hold no digit. */
const word = (n: number): string => `w${String(n).padStart(4, '0').replace(/\d/g, (d) => 'abcdefghij'[Number(d)])}`;
const fact = (id: string, createdAt: number, topic: string): SelectableFact => ({ id, predicate: 'EVENT', statement: `Mira ${topic}`, createdAt, storyTimeFrom: null, storyTimeTo: null });

/** The selection as the job holds it, and the call it makes (cut to `sent` when given). */
function night(facts: readonly SelectableFact[], changedSince: number, maxFacts = 100, sent?: number) {
    const selection = selectHistory({ facts, maxFacts, changedSince });
    const call = new Set(selection.facts.slice(0, sent ?? maxFacts).map((f) => f.id));
    const newFactIds = facts.filter((f) => f.createdAt > changedSince).map((f) => f.id);
    return { call, newFactIds, explained: explainSelection(KEY, { selection, factIds: facts.map((f) => f.id), newFactIds }, call) };
}

describe('explainSelection', () => {
    it('counts every pair the call held, past the witnesses the selector placed, and leaves out only those it did not', () => {
        // Three new facts, each sharing its topic with 20 older ones that lie among 80 others: far more witnesses than a
        // new fact is given places for, and the filler brings more of them into the call.
        const facts = [
            ...Array.from({ length: 140 }, (_, i) => fact(`old${String(i).padStart(3, '0')}`, i, i % 7 < 3 ? word(i % 7) : word(100 + i))),
            ...[0, 1, 2].map((n) => fact(`new${n}`, 1_000 + n, word(n))),
        ];
        const { call, explained } = night(facts, 500);
        const found = enumerateWitnessPairs(facts, 500);
        const together = found.filter((p) => call.has(p.newId) && call.has(p.oldId));
        expect(found).toHaveLength(60);
        expect(together.length).toBeGreaterThan(3 * WITNESSES_PER_FACT_MAX);
        expect(together.length).toBeLessThan(found.length);
        expect(explained.subject).toMatchObject({ pairsShown: together.length, pairsOmitted: found.length - together.length });
        const id = (p: { newId: string; oldId: string }) => `${p.newId}:${p.oldId}`;
        expect(explained.pairs.map((p) => `${p.newFactId}:${p.oldFactId}`).sort()).toEqual(together.map(id).sort());
        expect(explained.pairs.every((p) => p.shown)).toBe(true);
    });

    it('says new facts were cut exactly when the call lacks one', () => {
        // 60 of 140 new, none sharing a topic: all 60 are in the call.
        const facts = Array.from({ length: 140 }, (_, i) => fact(`f${i}`, i, word(i)));
        const all = night(facts, 79);
        expect(all.newFactIds.filter((id) => !all.call.has(id))).toEqual([]);
        expect(all.explained.subject).toMatchObject({ newFacts: 60, factsSent: 100, factsOmitted: 40, reasons: ['NO_WITNESS'] });
        // The same selection sent as its first 20 facts: the call lacks 40 of the new ones, and says so.
        const some = night(facts, 79, 100, 20);
        expect(some.explained.subject).toMatchObject({ newFacts: 60, factsSent: 20, factsOmitted: 120, reasons: ['NEW_FACTS_CUT', 'NO_WITNESS'] });
        // A first pass: nothing is older, so nothing is said of older facts.
        expect(night(facts, Number.NEGATIVE_INFINITY).explained.subject).toMatchObject({ newFacts: 140, factsSent: 100, factsOmitted: 40, reasons: ['NEW_FACTS_CUT'] });
    });

    it('a placed pair the call does not hold is not shown, and is counted as left out', () => {
        const selection: HistorySelection<SelectableFact> = {
            facts: [],
            pairs: [
                { newId: 'n', oldId: 'a', words: ['key'] },
                { newId: 'n', oldId: 'b', words: ['key'] },
            ],
            witnessIds: new Set(['a', 'b']),
            pairsOmitted: 3,
            omitted: 1,
            reasons: [],
            rest: 'NEWEST_FIRST',
        };
        const { subject, pairs } = explainSelection(KEY, { selection, factIds: ['n', 'a', 'b', 'c'], newFactIds: ['n'] }, new Set(['n', 'a']));
        expect(pairs.map((p) => [p.newFactId, p.oldFactId, p.shown])).toEqual([['n', 'a', true], ['n', 'b', false]]);
        expect(subject).toEqual({ subjectKey: KEY, newFacts: 1, factsSent: 2, factsOmitted: 2, pairsShown: 1, pairsOmitted: 4, reasons: [], pairsCut: false });
    });
});

describe('boundSelection', () => {
    const subject = (key: string) => ({ subjectKey: key, newFacts: 1, factsSent: 2, factsOmitted: 0, pairsShown: 0, pairsOmitted: 0, reasons: [], pairsCut: false });
    const of = (key: string, n: number) => ({ subject: subject(key), pairs: Array.from({ length: n }, (_, i) => ({ subjectKey: key, newFactId: 'n', oldFactId: `o${i}`, shown: true })) });

    it('keeps the first pairs up to the bound, and marks only the subjects whose pairs did not all fit', () => {
        const { subjects, pairs } = boundSelection([of('CHARACTER:a', 2), of('CHARACTER:b', 3), of('CHARACTER:c', 1), of('CHARACTER:d', 0)], 4);
        expect(pairs.map((p) => `${p.subjectKey}:${p.oldFactId}`)).toEqual(['CHARACTER:a:o0', 'CHARACTER:a:o1', 'CHARACTER:b:o0', 'CHARACTER:b:o1']);
        expect(subjects.map((s) => [s.subjectKey, s.pairsCut])).toEqual([['CHARACTER:a', false], ['CHARACTER:b', true], ['CHARACTER:c', true], ['CHARACTER:d', false]]);
    });

    it('cuts nothing that fits exactly', () => {
        const { subjects, pairs } = boundSelection([of('CHARACTER:a', 2), of('CHARACTER:b', 2)], 4);
        expect(pairs).toHaveLength(4);
        expect(subjects.map((s) => s.pairsCut)).toEqual([false, false]);
    });
});
