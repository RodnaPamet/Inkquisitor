/**
 * The typed selector in shadow (reasoning roadmap I3): the comparison counts what the shadow plan shows together that
 * the live plan does not, what it displaces, and which subjects differ — and reports zero for a night where the
 * selector would change nothing. Counted, never timed.
 */
import type { SelectableFact } from '@/lib/continuity/history-select';
import { planNight, type PlannedFact } from '@/lib/continuity/night-plan';
import { compareShadowPlan } from '@/lib/continuity/shadow-plan';

interface F extends PlannedFact {
    readonly predicate: string;
    readonly statement: string;
}

const fact = (id: string, createdAt: number, predicate: string, statement: string): F => ({ id, createdAt, predicate, statement });
const selectable = (f: F): SelectableFact => ({ id: f.id, createdAt: f.createdAt, predicate: f.predicate, statement: f.statement, storyTimeFrom: null, storyTimeTo: null });

function night(subjects: Array<{ key: string; facts: F[] }>, maxFacts: number, changedSince: number) {
    const params = { subjects, cursor: null, maxCalls: 2, maxFacts, minFacts: 1, budget: 1e12, worst: () => 0 };
    const live = planNight(params);
    return compareShadowPlan({ ...params, live, changedSince, selectable });
}

describe('compareShadowPlan', () => {
    it('counts a witness pair the shadow shows together and the live plan does not, and what it displaced', () => {
        const filler = Array.from({ length: 30 }, (_, i) => fact(`f${String(i).padStart(2, '0')}`, 10 + i, 'TRAIT', `Mira is calm on day ${i}`));
        const subjects = [
            {
                key: 'CHARACTER:mira',
                facts: [fact('old', 1, 'KNOWLEDGE', 'Mira does not know the vault code'), ...filler, fact('new', 100, 'EVENT', 'Mira used the vault code')],
            },
        ];
        expect(night(subjects, 10, 50)).toEqual({ subjectsAffected: 1, witnessPairsShown: 1, factsDisplaced: 1 });
    });

    it('reports nothing when no subject is past one call', () => {
        const subjects = [{ key: 'CHARACTER:a', facts: [fact('a1', 1, 'EVENT', 'Ada rode out'), fact('a2', 99, 'EVENT', 'Ada rode home')] }];
        expect(night(subjects, 10, 50)).toEqual({ subjectsAffected: 0, witnessPairsShown: 0, factsDisplaced: 0 });
    });

    it('carries no id, statement or name: only the three counts', () => {
        const subjects = [{ key: 'CHARACTER:a', facts: [fact('secret-id', 1, 'EVENT', 'Ada hid the letter')] }];
        expect(Object.keys(night(subjects, 10, 0)).sort()).toEqual(['factsDisplaced', 'subjectsAffected', 'witnessPairsShown']);
    });
});
