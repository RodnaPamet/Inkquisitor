/**
 * History selection for an oversized subject (reasoning roadmap I1): the indexed join returns exactly the pairs an
 * exhaustive enumeration returns, background words and incomparable story positions are excluded, new facts get their
 * places before any witness does (2026-12-24), what the pass or the check does not allow is no witness, and the planner
 * without the hook is the newest-first plan production ran before the selector. Counted, never timed.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { enumerateWitnessPairs, joinWitnessPairs, predicatesRelated, selectHistory, type SelectableFact } from '@/lib/continuity/history-select';
import { planNight, type PlannedFact } from '@/lib/continuity/night-plan';
import { storyClock } from '@/lib/continuity/story-clock';
import { ARM_NAMES, runArm, runArms } from '@/lib/continuity/evals/selection/arms';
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

    it('holds the same under the pass’s target and a pair the check may not compare', () => {
        const limits = { changedThrough: 0, comparable: (a: SelectableFact, b: SelectableFact) => (Number(a.id.slice(1)) + Number(b.id.slice(1))) % 3 !== 0 };
        let pairs = 0;
        let newWithNew = 0;
        let unlimited = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const book = randomBook(seed, 3 + (seed % 37));
            const since = Math.floor(book.length * 0.5);
            const through = Math.floor(book.length * 0.9);
            const joined = joinWitnessPairs(book, since, undefined, { ...limits, changedThrough: through });
            expect(joined).toEqual(enumerateWitnessPairs(book, since, undefined, { ...limits, changedThrough: through }));
            const at = new Map(book.map((f) => [f.id, f.createdAt] as const));
            for (const p of joined) {
                expect(at.get(p.newId)! > since && at.get(p.newId)! <= through).toBe(true);
                expect(at.get(p.oldId)!).toBeLessThan(at.get(p.newId)!);
                if (at.get(p.oldId)! > since) newWithNew++;
            }
            pairs += joined.length;
            unlimited += joinWitnessPairs(book, since).length;
        }
        // Each limit bites, and two facts of one pass are paired: neither property holds vacuously.
        expect(pairs).toBeGreaterThan(200);
        expect(unlimited).toBeGreaterThan(pairs);
        expect(newWithNew).toBeGreaterThan(0);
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
        expect(selectHistory({ facts: base, maxFacts: 100, changedSince: 140 }).reasons).toEqual(['NO_WITNESS']);
    });

    it('says no new fact had a witness only of a call that holds new facts and older ones (K2)', () => {
        const reasons = (changedSince: number) => selectHistory({ facts: base, maxFacts: 100, changedSince }).reasons;
        // A first pass: all 150 are new, there is no older fact, and the rest of the call is more new facts.
        expect(reasons(Number.NEGATIVE_INFINITY)).toEqual(['NEW_FACTS_CUT']);
        // 120 of 150 new: the call holds nothing but new facts.
        expect(reasons(29)).toEqual(['NEW_FACTS_CUT']);
        // 60 of 150 new: every one of them is in the call, beside older facts.
        expect(reasons(89)).toEqual(['NO_WITNESS']);
        // Nothing new: there is no new fact to have had one.
        expect(reasons(149)).toEqual([]);
    });
});

/** A fact whose words are its own: `topic` is what it shares with its witnesses. */
const fact = (id: string, createdAt: number, topic: string, predicate = 'EVENT'): SelectableFact => ({ id, predicate, statement: `Mira ${topic}`, createdAt, storyTimeFrom: null, storyTimeTo: null });
/** Letters only: the engine's content words hold no digit. */
const word = (n: number): string => `w${String(n).padStart(4, '0').replace(/\d/g, (d) => 'abcdefghij'[Number(d)])}`;
const fillerFacts = (count: number, at = 0): SelectableFact[] => Array.from({ length: count }, (_, i) => fact(`z${String(i).padStart(4, '0')}`, at + i, word(5_000 + i), 'WANT'));

describe('the roadmap’s own example (example.json, committed unchanged)', () => {
    const example = JSON.parse(readFileSync(path.join(__dirname, '../../fixtures/reasoning/mira-example.json'), 'utf8')) as {
        facts: Array<{ id: string; subject: string; beat: number; claim: string; createdOrder: number }>;
    };
    const ACTS = ['mended a sail', 'counted the barrels', 'slept past noon', 'fed the harbour cats', 'lit the stove', 'wrote to an aunt', 'swept the yard', 'peeled the apples'];
    const beat = (n: number) => `The ${['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'][n - 1]} beat`;
    const clock = storyClock(Array.from({ length: 12 }, (_, i) => ({ id: `beat${i + 1}`, kind: 'PLOT_BEAT' as const, name: beat(i + 1), orderRank: `a${String.fromCharCode(97 + i)}` })));
    const seeded = (id: string, subject: string): SelectableFact => {
        const f = example.facts.find((x) => x.id === id)!;
        return { id: `${subject}-${id}`, predicate: id === 'old' ? 'KNOWLEDGE' : 'EVENT', statement: `${subject} ${f.claim}`, createdAt: f.createdOrder, storyTimeFrom: beat(f.beat), storyTimeTo: null };
    };
    // "Insert 128 unrelated live facts for Mira at creation positions 2 through 129."
    const unrelated = Array.from({ length: 128 }, (_, i): SelectableFact => ({ id: `u${String(i).padStart(3, '0')}`, predicate: i % 2 ? 'TRAIT' : 'EVENT', statement: `Mira ${ACTS[i % ACTS.length]} on day ${i}`, createdAt: i + 2, storyTimeFrom: beat((i % 12) + 1), storyTimeTo: null }));
    /** The night's call for Mira, the second character's facts in the same pass. */
    const night = (mira: readonly SelectableFact[], other: readonly SelectableFact[]) => {
        const subjects = [{ key: 'CHARACTER:mira', facts: mira }, { key: 'CHARACTER:odo', facts: other }].filter((s) => s.facts.length > 0);
        const plan = planNight({ subjects, cursor: null, maxCalls: 2, maxFacts: 100, minFacts: 10, budget: 1, worst: () => 0, selectOversized: (facts, maxFacts) => selectHistory({ facts, maxFacts, changedSince: 129, clock }).facts });
        return plan.calls.find((c) => c.subjectKeys.includes('CHARACTER:mira'))!;
    };

    it('shows what she learned at beat 9 beside her using it at beat 4, and the newest-first call does not', () => {
        const mira = [seeded('old', 'Mira'), ...unrelated, seeded('new', 'Mira')];
        expect(mira).toHaveLength(130);
        const call = night(mira, []);
        expect(call.facts).toHaveLength(100);
        expect(call.facts.slice(0, 2).map((f) => f.id)).toEqual(['Mira-new', 'Mira-old']);
        const newestFirst = [...mira].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100).map((f) => f.id);
        expect(newestFirst).not.toContain('Mira-old');
        // For review, and nothing else: the pair is two ids and the word that joins them, no verdict and no edit.
        expect(selectHistory({ facts: mira, maxFacts: 100, changedSince: 129, clock }).pairs).toEqual([{ newId: 'Mira-new', oldId: 'Mira-old', words: ['code'] }]);
    });

    it('never fills a missing fact from another character, whatever that character learned', () => {
        const odo = [seeded('old', 'Odo'), ...unrelated.map((f) => ({ ...f, id: `odo-${f.id}`, statement: f.statement.replace('Mira', 'Odo') })), { ...seeded('new', 'Odo'), statement: 'Odo mentioned the code' }];
        const call = night([...unrelated, seeded('new', 'Mira')], odo);
        expect(call.subjectKeys).toEqual(['CHARACTER:mira']);
        expect(call.facts.map((f) => f.id)).toContain('Mira-new');
        expect(call.facts.filter((f) => f.id.startsWith('Odo') || f.id.startsWith('odo'))).toEqual([]);
        expect(call.facts.map((f) => f.statement).join(' ')).not.toContain('first learned the code');
    });
});

describe('the pass’s new facts get their places first (2026-12-24)', () => {
    /** `fresh` new facts, each with `each` older facts of its own that share its topic, among `rest` that share nothing. */
    const crowd = (fresh: number, each: number, rest: number): SelectableFact[] => [
        ...Array.from({ length: fresh }, (_, n) => Array.from({ length: each }, (_, o) => fact(`o${n}-${o}`, 100 + n * each + o, word(n)))).flat(),
        ...fillerFacts(rest),
        ...Array.from({ length: fresh }, (_, n) => fact(`n${String(n).padStart(2, '0')}`, 5_000 + n, word(n))),
    ];

    it('every one of 30 new facts is sent, each beside a witness, though six witnesses each would fill the call twice over', () => {
        const facts = crowd(30, 6, 60);
        const s = selectHistory({ facts, maxFacts: 100, changedSince: 4_000 });
        const shown = new Set(s.facts.map((f) => f.id));
        const fresh = facts.filter((f) => f.createdAt > 4_000).map((f) => f.id);
        expect(fresh.filter((id) => !shown.has(id))).toEqual([]);
        expect(new Set(s.pairs.map((p) => p.newId))).toEqual(new Set(fresh));
        // Round-robin: 70 places over 30 new facts is two or three each, never six for the first eleven and none after.
        const per = fresh.map((id) => s.pairs.filter((p) => p.newId === id).length);
        expect([Math.min(...per), Math.max(...per)]).toEqual([2, 3]);
        expect(s.reasons).toEqual([]);
        expect(s.pairsOmitted).toBe(30 * 6 - s.pairs.length);
    });

    it('lists the pairs it placed first, then the others, each round-robin: a bounded list starts with every new fact’s strongest', () => {
        // Three new facts of one topic, and the older ones that share it: they are each other's pairs as well.
        const facts = [...Array.from({ length: 6 }, (_, o) => fact(`old${o}`, 10 + o, 'the vault code')), ...fillerFacts(200, 100), ...Array.from({ length: 3 }, (_, n) => fact(`new${n}`, 5_000 + n, 'the vault code'))];
        const s = selectHistory({ facts, maxFacts: 100, changedSince: 4_000 });
        const placed = s.pairs.slice(0, 6);
        expect(new Set(placed.map((p) => p.oldId))).toEqual(s.witnessIds);
        expect(placed.map((p) => p.newId)).toEqual(['new2', 'new1', 'new0', 'new2', 'new1', 'new0']);
        // 21 = each new fact's six older ones, and the three pairs among the new.
        expect(s.pairs).toHaveLength(21);
        expect(new Set(s.pairs.slice(6, 9).map((p) => p.newId)).size).toBe(3);
        expect(s.pairs.slice(6, 8)).toEqual([expect.objectContaining({ newId: 'new2', oldId: 'new1' }), expect.objectContaining({ newId: 'new1', oldId: 'new0' })]);
    });

    it('45 new facts of 250 are all sent, and all sent again when the budget halves the call', () => {
        const facts = crowd(45, 4, 25);
        expect(facts).toHaveLength(250);
        const fresh = facts.filter((f) => f.createdAt > 4_000).map((f) => f.id);
        const run = (budget: number) =>
            planNight({
                subjects: [{ key: 'CHARACTER:a', facts }],
                cursor: null,
                maxCalls: 1,
                maxFacts: 100,
                minFacts: 10,
                budget,
                worst: (fs) => fs.length,
                selectOversized: (fs, max) => selectHistory({ facts: fs, maxFacts: max, fullCall: 100, changedSince: 4_000 }).facts,
            }).calls[0].facts.map((f) => f.id);
        for (const [budget, size] of [[100, 100], [50, 50]] as const) {
            const sent = run(budget);
            expect(sent).toHaveLength(size);
            expect(fresh.filter((id) => !sent.includes(id))).toEqual([]);
        }
    });

    it('a halved call keeps a place in ten for witnesses, however many facts are new', () => {
        const facts = crowd(60, 3, 40);
        const s = selectHistory({ facts, maxFacts: 50, fullCall: 100, changedSince: 4_000 });
        expect(s.witnessIds.size).toBe(5);
        expect(s.facts.filter((f) => f.createdAt > 4_000)).toHaveLength(45);
        expect(s.reasons).toEqual(['NEW_FACTS_CUT']);
    });

    it('past the new facts’ share, the ones with a witness go first, and the cut is said', () => {
        // 121 new facts, and the one older witness belongs to the OLDEST of them.
        const facts = [fact('old', 1, 'the vault code', 'KNOWLEDGE'), fact('paired', 5_000, 'used the vault code'), ...fillerFacts(120, 5_001)];
        const s = selectHistory({ facts, maxFacts: 100, changedSince: 4_000 });
        expect(s.facts.map((f) => f.id)).toEqual(expect.arrayContaining(['paired', 'old']));
        expect(s.pairs).toEqual([{ newId: 'paired', oldId: 'old', words: ['code', 'vault'] }]);
        expect(s.reasons).toEqual(['NEW_FACTS_CUT']);
    });

    it('a new fact past the share, held because there is room, has its pairs listed too: only a pair the call splits is left out', () => {
        // Sixty new facts over thirty older ones: fifty take the new facts' places, and the other ten still fit.
        const facts = [
            ...Array.from({ length: 30 }, (_, n) => fact(`o${n}`, 100 + n, word(n))),
            ...fillerFacts(40),
            ...Array.from({ length: 60 }, (_, n) => fact(`n${String(n).padStart(2, '0')}`, 5_000 + n, word(n % 30))),
        ];
        const s = selectHistory({ facts, maxFacts: 100, changedSince: 4_000 });
        const shown = new Set(s.facts.map((f) => f.id));
        expect(s.facts.filter((f) => f.createdAt > 4_000)).toHaveLength(60);
        const key = (p: { newId: string; oldId: string }) => `${p.newId}|${p.oldId}`;
        const all = joinWitnessPairs(facts, 4_000);
        const together = all.filter((p) => shown.has(p.newId) && shown.has(p.oldId));
        expect(new Set(s.pairs.map(key))).toEqual(new Set(together.map(key)));
        expect(new Set(s.pairs.map((p) => p.newId)).size).toBe(60);
        expect([s.pairs.length, s.pairsOmitted]).toEqual([90, all.length - 90]);
    });

    it('counts the pairs of a new fact that was cut, and never says none had a witness then', () => {
        const facts = crowd(120, 1, 0);
        const s = selectHistory({ facts, maxFacts: 100, changedSince: 4_000 });
        expect(s.pairs).toHaveLength(50);
        expect(s.pairsOmitted).toBe(70);
        expect(s.reasons).toEqual(['NEW_FACTS_CUT']);
    });

    it('pairs two facts of one pass: a first pass, all of it new, still shows a contradiction side by side', () => {
        const facts = [fact('old', 1, 'does not know the vault code', 'KNOWLEDGE'), ...fillerFacts(150, 2), fact('new', 900, 'used the vault code')];
        const s = selectHistory({ facts, maxFacts: 100, changedSince: Number.NEGATIVE_INFINITY });
        expect(s.facts.slice(0, 2).map((f) => f.id)).toEqual(['new', 'old']);
        expect(s.pairs).toEqual([{ newId: 'new', oldId: 'old', words: ['code', 'vault'] }]);
        expect(s.reasons).toEqual(['NEW_FACTS_CUT']);
    });
});

describe('what is no witness, and takes no witness’s place (2026-12-24)', () => {
    it('a fact past the pass’s target is not new and not a witness: only the last of the filler', () => {
        const inPass = Array.from({ length: 20 }, (_, n) => fact(`n${n}`, 5_000 + n, word(n)));
        const older = Array.from({ length: 20 }, (_, n) => fact(`o${n}`, 100 + n, word(n)));
        const late = Array.from({ length: 40 }, (_, n) => fact(`l${n}`, 9_000 + n, word(n % 20)));
        const facts = [...older, ...fillerFacts(280), ...inPass, ...late];
        const s = selectHistory({ facts, maxFacts: 100, changedSince: 4_000, changedThrough: 6_000 });
        const shown = new Set(s.facts.map((f) => f.id));
        for (const f of [...inPass, ...older]) expect(shown.has(f.id)).toBe(true);
        expect(late.some((f) => shown.has(f.id))).toBe(false);
        expect(s.pairs).toHaveLength(20);
        expect(s.reasons).toEqual([]);
        // Control: with no target, the 40 late facts are the new ones.
        expect(selectHistory({ facts, maxFacts: 100, changedSince: 4_000 }).facts.filter((f) => f.id.startsWith('l'))).toHaveLength(40);
    });

    it('a pair the check may not compare: eight draft siblings leave the bible fact its place', () => {
        const draft = new Set(['new', ...Array.from({ length: 8 }, (_, i) => `d${i}`)]);
        const facts = [
            fact('bible', 1, 'has an ivory prosthetic hand', 'APPEARANCE'),
            ...fillerFacts(200, 2),
            ...Array.from({ length: 8 }, (_, i) => fact(`d${i}`, 500 + i, 'has a wooden prosthetic hand', 'APPEARANCE')),
            fact('new', 5_000, 'lifts the wooden prosthetic hand', 'APPEARANCE'),
        ];
        const comparable = (a: SelectableFact, b: SelectableFact) => !(draft.has(a.id) && draft.has(b.id));
        const s = selectHistory({ facts, maxFacts: 100, changedSince: 4_000, comparable });
        expect(s.pairs.map((p) => p.oldId)).toEqual(['bible']);
        // Control: allowed, the siblings are the stronger witnesses and take all six places.
        expect(selectHistory({ facts, maxFacts: 100, changedSince: 4_000 }).witnessIds.has('bible')).toBe(false);
    });

    it('a pair that already has a proposal: six decided ones leave the undecided one its place', () => {
        const facts = [
            fact('undecided', 1, 'buried the silver locket'),
            ...fillerFacts(200, 2),
            ...Array.from({ length: 6 }, (_, i) => fact(`decided${i}`, 500 + i, 'opened the silver locket at the harbour')),
            fact('new', 5_000, 'opened the silver locket at the harbour gate'),
        ];
        const exclude = new Set(Array.from({ length: 6 }, (_, i) => [`new|decided${i}`, `decided${i}|new`]).flat());
        const s = selectHistory({ facts, maxFacts: 100, changedSince: 4_000, exclude });
        expect(s.pairs.map((p) => p.oldId)).toEqual(['undecided']);
        expect(s.pairsOmitted).toBe(0);
        expect(selectHistory({ facts, maxFacts: 100, changedSince: 4_000 }).witnessIds.has('undecided')).toBe(false);
        // Every pair decided: no witness is left to place, but the facts did share a topic, so the reason is not given.
        expect(selectHistory({ facts, maxFacts: 100, changedSince: 4_000, exclude: new Set([...exclude, 'new|undecided']) })).toMatchObject({ pairs: [], pairsOmitted: 0, reasons: [] });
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

    it('without the hook, the plan is the newest-first plan (production passes the typed selector)', () => {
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

    it('a halving selects again from the whole subject, whether or not it fitted by count', () => {
        // 100 facts fit one call by count and not by budget; the one fact the hook asks for first is the oldest.
        const asked: number[] = [];
        const lone = planNight({
            ...base,
            subjects: [{ key: 'CHARACTER:a', facts: facts('a', 100) }],
            budget: 50,
            worst: (fs) => fs.length,
            selectOversized: (fs, max) => {
                asked.push(max);
                expect(fs).toHaveLength(100);
                return [fs.find((f) => f.id === 'a0')!, ...[...fs].reverse()].slice(0, max);
            },
        });
        expect(asked).toEqual([50]);
        expect(lone.calls[0].facts).toHaveLength(50);
        expect(lone.calls[0].facts.map((f) => f.id)).toEqual(expect.arrayContaining(['a0', 'a99']));
        expect(lone.cut).toBe(50);
    });

    it('a hook returning more than the call holds is cut to maxFacts', () => {
        const hooked = planNight({ ...base, selectOversized: (fs) => [...fs] });
        expect(hooked.calls[1].facts).toHaveLength(100);
    });
});

describe('the arms on the first set (its holdout used three times: these arms, the detection sample, the semantic arm)', () => {
    it('reproduce the recorded results', () => {
        const row = (split: 'dev' | 'holdout') =>
            Object.fromEntries(
                runArms(ARM_NAMES, splitCases(split)).map((r) => {
                    return [r.arm, { positive: r.byFamily.POSITIVE.recovered, inWindow: r.byFamily.IN_WINDOW.recovered, displaced: r.displaced, factsSent: r.factsSent }];
                }),
            );
        expect(row('dev')).toEqual({
            NEWEST_FIRST: { positive: 0, inWindow: 15, displaced: 0, factsSent: 6_759 },
            SAME_PREDICATE: { positive: 5, inWindow: 14, displaced: 1_359, factsSent: 6_759 },
            OVERLAP: { positive: 30, inWindow: 15, displaced: 2_372, factsSent: 6_759 },
            OVERLAP_UNNAMED: { positive: 22, inWindow: 15, displaced: 148, factsSent: 6_759 },
            TYPED: { positive: 22, inWindow: 15, displaced: 84, factsSent: 6_759 },
        });
        expect(row('holdout')).toEqual({
            NEWEST_FIRST: { positive: 0, inWindow: 30, displaced: 0, factsSent: 13_753 },
            SAME_PREDICATE: { positive: 10, inWindow: 30, displaced: 2_506, factsSent: 13_753 },
            OVERLAP: { positive: 55, inWindow: 30, displaced: 4_674, factsSent: 13_753 },
            OVERLAP_UNNAMED: { positive: 44, inWindow: 30, displaced: 288, factsSent: 13_753 },
            TYPED: { positive: 44, inWindow: 30, displaced: 141, factsSent: 13_753 },
        });
    });

    it('the typed selector misses what it cannot see: paraphrases mostly, and irregular verbs', () => {
        const typed = runArm('TYPED', splitCases('holdout'));
        expect(typed.byKind.PARAPHRASE).toEqual({ expected: 10, recovered: 2 });
        expect(typed.byKind.ABILITY).toEqual({ expected: 10, recovered: 2 });
    });
});
