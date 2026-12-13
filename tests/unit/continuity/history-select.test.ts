/**
 * History selection for an oversized subject (reasoning roadmap I1): the indexed join returns exactly the pairs an
 * exhaustive enumeration returns, background words and incomparable story positions are excluded, the call keeps a new
 * fact beside its witnesses, and the production planner is unchanged when the hook is absent. Counted, never timed.
 */
import { enumerateWitnessPairs, joinWitnessPairs, predicatesRelated, selectHistory, type SelectableFact } from '@/lib/continuity/history-select';
import { planNight, type PlannedFact } from '@/lib/continuity/night-plan';
import { storyClock } from '@/lib/continuity/story-clock';
import { ARM_NAMES, runArm } from '@/lib/continuity/evals/selection/arms';
import { splitCases } from '@/lib/continuity/evals/selection/cases';

function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const PREDICATES = ['EVENT', 'KNOWLEDGE', 'LOCATION', 'TRAIT', 'POSSESSION', 'ABILITY', 'BACKSTORY', 'AGE', 'WANT'];
const WORDS = ['vault', 'code', 'river', 'lantern', 'mill', 'oath', 'horse', 'sword', 'harbour', 'letter', 'Mira', 'Mira', 'Mira'];

function randomBook(seed: number, n: number): SelectableFact[] {
    const r = mulberry32(seed);
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
    return Array.from({ length: n }, (_, i) => ({
        id: `f${String(i).padStart(3, '0')}`,
        predicate: pick(PREDICATES),
        statement: `${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)}`,
        createdAt: i,
        storyTimeFrom: null,
        storyTimeTo: null,
    }));
}

describe('the witness join', () => {
    it('returns exactly the pairs the exhaustive enumeration returns, on 200 seeded books', () => {
        let pairs = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const book = randomBook(seed, 3 + (seed % 37));
            const since = Math.floor(book.length * 0.7);
            const joined = joinWitnessPairs(book, since);
            expect(joined).toEqual(enumerateWitnessPairs(book, since));
            pairs += joined.length;
        }
        // A join that returned nothing would agree with an enumeration that returned nothing: prove it selects.
        expect(pairs).toBeGreaterThan(200);
    });

    it('never pairs on a background word (the subject’s own name) or across predicates the relation does not hold', () => {
        const facts: SelectableFact[] = [
            ...Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, predicate: 'WANT', statement: `Mira wants rest ${i}`, createdAt: i, storyTimeFrom: null, storyTimeTo: null })),
            { id: 'old', predicate: 'AGE', statement: 'Mira is old', createdAt: 20, storyTimeFrom: null, storyTimeTo: null },
            { id: 'new', predicate: 'EVENT', statement: 'Mira rode out', createdAt: 30, storyTimeFrom: null, storyTimeTo: null },
        ];
        expect(predicatesRelated('EVENT', 'AGE')).toBe(false);
        expect(joinWitnessPairs(facts, 25)).toEqual([]);
    });

    it('excludes two facts placed in different orders (incomparable story positions)', () => {
        const clock = storyClock([
            { id: 'beat', kind: 'PLOT_BEAT', name: 'The Fall', orderRank: 'a0' },
            { id: 'event', kind: 'TIMELINE_EVENT', name: 'The Flood', orderRank: 'a0' },
        ]);
        // Enough of the subject's other facts that its name is background and "vault code" is not (a word is background
        // past BACKGROUND_SHARE of the subject's facts, so in a two-fact subject every shared word would be).
        const facts: SelectableFact[] = [
            ...Array.from({ length: 10 }, (_, i): SelectableFact => ({ id: `w${i}`, predicate: 'WANT', statement: `Mira wants rest ${i}`, createdAt: 2, storyTimeFrom: null, storyTimeTo: null })),
            { id: 'old', predicate: 'KNOWLEDGE', statement: 'Mira does not know the vault code', createdAt: 1, storyTimeFrom: 'The Fall', storyTimeTo: null },
            { id: 'new', predicate: 'EVENT', statement: 'Mira used the vault code', createdAt: 9, storyTimeFrom: 'The Flood', storyTimeTo: null },
        ];
        expect(joinWitnessPairs(facts, 5).map((p) => p.oldId)).toEqual(['old']);
        expect(joinWitnessPairs(facts, 5, clock)).toEqual([]);
        expect(enumerateWitnessPairs(facts, 5, clock)).toEqual([]);
    });
});

describe('selectHistory', () => {
    const base = Array.from({ length: 150 }, (_, i): SelectableFact => ({ id: `f${String(i).padStart(3, '0')}`, predicate: 'TRAIT', statement: `Mira is calm on day ${i}`, createdAt: i, storyTimeFrom: null, storyTimeTo: null }));
    const facts: SelectableFact[] = [
        { id: 'old', predicate: 'KNOWLEDGE', statement: 'Mira does not know the vault code', createdAt: -1, storyTimeFrom: null, storyTimeTo: null },
        ...base,
        { id: 'new', predicate: 'EVENT', statement: 'Mira used the vault code', createdAt: 500, storyTimeFrom: null, storyTimeTo: null },
    ];

    it('keeps the new fact first and its witness right after it, inside the call', () => {
        const s = selectHistory({ facts, maxFacts: 100, changedSince: 200 });
        expect(s.facts).toHaveLength(100);
        expect(s.facts.slice(0, 2).map((f) => f.id)).toEqual(['new', 'old']);
        expect(s.pairs).toEqual([{ newId: 'new', oldId: 'old', words: ['code', 'vault'] }]);
        expect(s.omitted).toBe(facts.length - 100);
        // A budget halving keeps the front: the pair survives being halved down to two facts.
        expect(s.facts.slice(0, 2).map((f) => f.id)).toContain('old');
    });

    it('leaves a subject that fits untouched (every fact, newest first)', () => {
        const small = facts.slice(0, 40);
        expect(selectHistory({ facts: small, maxFacts: 100, changedSince: 200 }).facts).toHaveLength(40);
    });

    it('names the reason when nothing new has a witness', () => {
        expect(selectHistory({ facts: base, maxFacts: 100, changedSince: 140 }).reasons).toContain('NO_WITNESS');
    });
});

describe('planNight with and without the hook', () => {
    const facts = (prefix: string, count: number): PlannedFact[] => Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, createdAt: i }));
    const subjects = [
        { key: 'CHARACTER:a', facts: facts('a', 30) },
        { key: 'CHARACTER:b', facts: facts('b', 130) },
        { key: 'SETTING:c', facts: facts('c', 12) },
    ];
    const base = { subjects, cursor: null, maxCalls: 3, maxFacts: 100, minFacts: 10, budget: 1e9, worst: () => 0 };

    it('without the hook, the plan is the newest-first plan (production passes none)', () => {
        const plan = planNight(base);
        expect(plan.calls[1].facts.map((f) => f.id)).toEqual(facts('b', 130).slice(30).reverse().map((f) => f.id));
    });

    it('the hook changes only the oversized subject’s call', () => {
        const hooked = planNight({ ...base, selectOversized: (fs, max) => [...fs].slice(0, max) });
        const plain = planNight(base);
        expect(hooked.calls[0]).toEqual(plain.calls[0]);
        expect(hooked.calls[2]).toEqual(plain.calls[2]);
        expect(hooked.calls[1].facts.map((f) => f.id)).toEqual(facts('b', 100).map((f) => f.id));
        expect([hooked.cut, hooked.cursor, hooked.covered]).toEqual([plain.cut, plain.cursor, plain.covered]);
    });

    it('a hook returning more than the call holds is cut to maxFacts', () => {
        const hooked = planNight({ ...base, selectOversized: (fs) => [...fs] });
        expect(hooked.calls[1].facts).toHaveLength(100);
    });
});

describe('the frozen arms (development and the one holdout run)', () => {
    it('reproduce the recorded results', () => {
        const row = (split: 'dev' | 'holdout') =>
            Object.fromEntries(
                ARM_NAMES.map((a) => {
                    const r = runArm(a, splitCases(split));
                    return [a, { positive: r.byFamily.POSITIVE.recovered, inWindow: r.byFamily.IN_WINDOW.recovered, displaced: r.displaced, factsSent: r.factsSent }];
                }),
            );
        expect(row('dev')).toEqual({
            NEWEST_FIRST: { positive: 0, inWindow: 15, displaced: 0, factsSent: 6_759 },
            SAME_PREDICATE: { positive: 5, inWindow: 14, displaced: 1_359, factsSent: 6_759 },
            TYPED: { positive: 22, inWindow: 15, displaced: 84, factsSent: 6_759 },
        });
        expect(row('holdout')).toEqual({
            NEWEST_FIRST: { positive: 0, inWindow: 30, displaced: 0, factsSent: 13_753 },
            SAME_PREDICATE: { positive: 10, inWindow: 30, displaced: 2_506, factsSent: 13_753 },
            TYPED: { positive: 44, inWindow: 30, displaced: 141, factsSent: 13_753 },
        });
    });

    it('the typed selector misses what it cannot see: paraphrases mostly, and irregular verbs', () => {
        const typed = runArm('TYPED', splitCases('holdout'));
        expect(typed.byKind.PARAPHRASE).toEqual({ expected: 10, recovered: 2 });
        expect(typed.byKind.ABILITY).toEqual({ expected: 10, recovered: 2 });
    });
});
