/**
 * The fresh holdout and the supplementary cases (reasoning roadmap, 2026-12-24): both sets are frozen by digest, the fresh
 * one shares no text with the first set, and its shape is what its header says. The arms' figures over them are pinned
 * further down, as read once after the digest was committed. Counted, never timed; no model.
 */
import { contentTokens } from '@/lib/interview/text';
import { allSelectionCases, type PositiveKind } from '@/lib/continuity/evals/selection/cases';
import { ARM_NAMES, ARM_SELECTORS, runArms, type ArmName } from '@/lib/continuity/evals/selection/arms';
import { compareArms } from '@/lib/continuity/evals/selection/paired';
import { replayPass } from '@/lib/continuity/evals/selection/pipeline';
import { REAL_COSTING } from '@/lib/continuity/evals/selection/real-cost';
import { FRESH_ENTRY_SIZES, FRESH_NEW_COUNTS, FRESH_PAIRS, freshCases, freshCasesDigest } from '@/lib/continuity/evals/selection/fresh-cases';
import { supplementaryCases, supplementaryCasesDigest } from '@/lib/continuity/evals/selection/supplementary-cases';

/**
 * FRESH was committed before any arm was run on it. SUPPLEMENTARY holds scenarios, not a holdout: the arms were run on it
 * while it was written. A change to either is a new set, and its figures below then say nothing.
 */
const FRESH_DIGEST = 'c82ffbf7ee373a86c9ca258b09fb910292355d124bf10286900980dcb0cf4e1b';
const SUPPLEMENTARY_DIGEST = 'fe1bee9a16ace417b7ee101f663f1a78b83b8f1a8a129c6d47ed08248cc2bd13';

const fresh = freshCases();
const supplementary = supplementaryCases();

/** Words of grammar and quantity: sharing one says nothing about two sentences having a subject in common. */
const GRAMMAR = ['about', 'any', 'back', 'both', 'cannot', 'every', 'never', 'off', 'one', 'through', 'unable', 'without'];

describe('the fresh holdout', () => {
    it('is frozen: the generator reproduces the digest committed before any arm was run', () => {
        expect(freshCasesDigest(fresh)).toBe(FRESH_DIGEST);
    });

    it('shares no content word with the first set, in any statement', () => {
        const words = (cases: typeof fresh) => new Set(cases.flatMap((c) => c.facts.flatMap((f) => contentTokens(f.statement))));
        const first = words(allSelectionCases());
        expect([...words(fresh)].filter((w) => first.has(w)).sort()).toEqual(GRAMMAR);
    });

    it('holds sixty different pairs, ten a kind, and says how many of them share a word at all', () => {
        const texts = Object.values(FRESH_PAIRS).flat().map((p) => `${p.old[1]} / ${p.now[1]}`);
        expect(new Set(texts).size).toBe(60);
        const sharing = Object.fromEntries((Object.keys(FRESH_PAIRS) as PositiveKind[]).map((k) => [k, FRESH_PAIRS[k].filter((p) => contentTokens(p.now[1]).some((w) => contentTokens(p.old[1]).includes(w))).length]));
        // 42 of 60: what an arm that needs a shared word has to work with (which arms reach the other 18 is held below).
        expect(sharing).toEqual({ SECRET: 10, LOCATION: 10, POSSESSION: 10, ABILITY: 5, TRAIT: 7, PARAPHRASE: 0 });
    });

    it('has targets of 130 to 1,500 facts with 1 to 60 new ones, and the pair’s new fact is not always the newest', () => {
        const target = (c: (typeof fresh)[number]) => c.facts.filter((f) => f.subjectId === c.target);
        const news = fresh.map((c) => target(c).filter((f) => f.arrivedAt > c.coveredThrough).length);
        expect([...new Set(news)].sort((a, b) => a - b)).toEqual([...FRESH_NEW_COUNTS]);
        expect([...new Set(fresh.map((c, i) => target(c).length - news[i]))].sort((a, b) => a - b)).toEqual([...FRESH_ENTRY_SIZES]);
        const paired = fresh.filter((c) => c.expect.length === 1 && target(c).filter((f) => f.arrivedAt > c.coveredThrough).length > 1);
        const newest = paired.filter((c) => target(c).every((f) => f.arrivedAt <= c.facts.find((x) => x.id === c.expect[0].b)!.arrivedAt));
        expect(newest.length).toBeLessThan(paired.length / 4);
        // Inside the read, so no figure here is the read's.
        expect(Math.max(...fresh.map((c) => c.facts.length))).toBeLessThan(4_000);
    });

    it('puts the old fact outside newest-first’s call in a POSITIVE case and inside it in an IN_WINDOW one', () => {
        for (const c of fresh.filter((x) => x.family !== 'CLEAN')) {
            const window = new Set(c.facts.filter((f) => f.subjectId === c.target).sort((a, b) => b.arrivedAt - a.arrivedAt).slice(0, 100).map((f) => f.id));
            expect([c.id, window.has(c.expect[0].b), window.has(c.expect[0].a)]).toEqual([c.id, true, c.family === 'IN_WINDOW']);
        }
    });

    it('orders every POSSESSION pair: the thing is used after it was given up', () => {
        const pairs = fresh.filter((c) => c.kind === 'POSSESSION');
        expect(pairs).toHaveLength(10);
        for (const c of pairs) {
            const [a, b] = [c.expect[0].a, c.expect[0].b].map((id) => c.facts.find((f) => f.id === id)!.at!);
            expect([a.order, b.order]).toEqual(['plot beats', 'plot beats']);
            expect(a.position).toBeLessThan(b.position);
        }
    });
});

/** Read ONCE, on 2026-12-24, after the digest above was committed. An arm that changes needs another fresh set. */
describe('the arms on the fresh holdout', () => {
    const results = runArms(ARM_NAMES, fresh);
    const of = (arm: ArmName) => results.find((r) => r.arm === arm)!;

    it('reproduce the recorded results: the typed selector shows the most pairs, and gives up in-window pairs newest-first keeps', () => {
        const row = (r: (typeof results)[number]) => ({ positive: r.byFamily.POSITIVE.recovered, inWindow: r.byFamily.IN_WINDOW.recovered, displaced: r.displaced, factsSent: r.factsSent });
        expect(Object.fromEntries(results.map((r) => [r.arm, row(r)]))).toEqual({
            NEWEST_FIRST: { positive: 0, inWindow: 30, displaced: 0, factsSent: 46_164 },
            SAME_PREDICATE: { positive: 12, inWindow: 18, displaced: 2_851, factsSent: 46_164 },
            OVERLAP: { positive: 25, inWindow: 13, displaced: 6_276, factsSent: 46_164 },
            OVERLAP_UNNAMED: { positive: 18, inWindow: 13, displaced: 5_009, factsSent: 46_164 },
            TYPED: { positive: 36, inWindow: 23, displaced: 3_271, factsSent: 46_164 },
        });
        expect(Object.entries(of('TYPED').byKind).filter(([, v]) => v.expected > 0).map(([k, v]) => [k, v.recovered])).toEqual([['SECRET', 7], ['LOCATION', 10], ['POSSESSION', 8], ['ABILITY', 4], ['TRAIT', 7], ['PARAPHRASE', 0]]);
    });

    it('and case by case, with 95% intervals: ahead of every simpler arm on the pairs it was built for', () => {
        const positive = fresh.filter((c) => c.family === 'POSITIVE');
        const against = (arm: ArmName) => {
            const p = compareArms(positive, of('TYPED').perCase, of(arm).perCase, 'byBook');
            return [p.onlyA, p.onlyB, ...p.interval!.map((n) => Number(n.toFixed(2)))];
        };
        // Against plain word overlap the interval reaches zero: this set cannot tell the two apart for certain.
        expect({ NEWEST_FIRST: against('NEWEST_FIRST'), SAME_PREDICATE: against('SAME_PREDICATE'), OVERLAP: against('OVERLAP'), OVERLAP_UNNAMED: against('OVERLAP_UNNAMED') }).toEqual({
            NEWEST_FIRST: [36, 0, 0.47, 0.72],
            SAME_PREDICATE: [28, 4, 0.25, 0.55],
            OVERLAP: [21, 10, 0, 0.35],
            OVERLAP_UNNAMED: [21, 3, 0.17, 0.43],
        });
    });

    it('shows a pair that shares no word only where the arm needs none: the typed selector never, plain overlap seven times', () => {
        const wordless = fresh.map((c) => {
            if (c.family !== 'POSITIVE') return false;
            // Without the subject's name, which its two statements always share.
            const [a, b] = [c.expect[0].a, c.expect[0].b].map((id) => contentTokens(c.facts.find((f) => f.id === id)!.statement.replace(/^\S+ /, '')));
            return !a.some((w) => b.includes(w));
        });
        expect(wordless.filter(Boolean)).toHaveLength(18);
        const shown = (arm: ArmName) => of(arm).perCase.filter((c, i) => wordless[i] && c.recovered > 0).length;
        expect(Object.fromEntries(ARM_NAMES.map((a) => [a, shown(a)]))).toEqual({ NEWEST_FIRST: 0, SAME_PREDICATE: 4, OVERLAP: 7, OVERLAP_UNNAMED: 0, TYPED: 0 });
    });

    it('the seven in-window pairs the typed selector loses are all in entries with 25 or 60 new facts', () => {
        const lost = fresh.filter((c, i) => c.family === 'IN_WINDOW' && of('TYPED').perCase[i].recovered === 0);
        const news = lost.map((c) => c.facts.filter((f) => f.subjectId === c.target && f.arrivedAt > c.coveredThrough).length).sort((a, b) => a - b);
        expect(news).toEqual([25, 25, 25, 60, 60, 60, 60]);
    });
});

describe('the supplementary cases', () => {
    it('are frozen, apart from the first set', () => {
        expect(supplementaryCasesDigest(supplementary)).toBe(SUPPLEMENTARY_DIGEST);
    });

    it('rename a character between the two facts, negate the same sentence, and explain nine pairs that only look contradictory', () => {
        const text = (c: (typeof supplementary)[number], id: string) => c.facts.find((f) => f.id === id)!.statement;
        const renamed = supplementary.filter((c) => c.kind === 'RENAMED');
        expect(renamed).toHaveLength(6);
        for (const c of renamed) expect(text(c, c.expect[0].a).split(' ')[0]).not.toBe(text(c, c.expect[0].b).split(' ')[0]);
        const negated = supplementary.filter((c) => c.kind === 'NEGATED');
        expect(negated).toHaveLength(6);
        const explained = supplementary.filter((c) => c.family === 'EXPLAINED');
        expect(explained.map((c) => c.kind)).toEqual([...Array(3).fill('AUTHOR_RESOLUTION'), ...Array(3).fill('FLASHBACK'), ...Array(3).fill('EARLIER_SOURCE')]);
        for (const c of explained) expect([c.expect, c.explained!.length]).toEqual([[], 1]);
    });

    const results = runArms(ARM_NAMES, supplementary);

    it('say what each arm shows: a character renamed, a sentence negated', () => {
        const kinds = (arm: ArmName) => Object.fromEntries(Object.entries(results.find((r) => r.arm === arm)!.byKind).filter(([, v]) => v.expected > 0).map(([k, v]) => [k, v.recovered]));
        expect(Object.fromEntries(ARM_NAMES.map((a) => [a, kinds(a)]))).toEqual({
            NEWEST_FIRST: { RENAMED: 0, NEGATED: 0 },
            SAME_PREDICATE: { RENAMED: 1, NEGATED: 6 },
            OVERLAP: { RENAMED: 5, NEGATED: 6 },
            OVERLAP_UNNAMED: { RENAMED: 5, NEGATED: 6 },
            TYPED: { RENAMED: 5, NEGATED: 6 },
        });
    });

    it('say when a pair that only looks contradictory is shown WITHOUT what explains it: the typed selector does it twice', () => {
        const shown = (arm: ArmName) => results.find((r) => r.arm === arm)!.perCase.flatMap((c, i) => (c.explainedShown > 0 ? [[supplementary[i].kind, c.explanationsShown > 0]] : []));
        expect(shown('NEWEST_FIRST')).toEqual([]);
        // The author's own resolution is a fact of predicate OTHER, which the relation joins to nothing but itself.
        expect(shown('TYPED')).toEqual([['AUTHOR_RESOLUTION', false], ['AUTHOR_RESOLUTION', false], ['FLASHBACK', true], ['EARLIER_SOURCE', true], ['EARLIER_SOURCE', true], ['EARLIER_SOURCE', true]]);
    });

    it.each(['NEWEST_FIRST', 'TYPED'] as const)('a pass of three nights carries its cursor and calls each entry once, at the production price (%s)', (arm) => {
        const c = supplementary.find((x) => x.id === 's-three-nights')!;
        const replay = replayPass(c, { selectOversized: ARM_SELECTORS[arm], costing: REAL_COSTING });
        const key = (n: number) => `CHARACTER:s-three-nights.s${n}`;
        expect(replay.nightly.map((n) => [n.cursorBefore, n.cursor, n.cut])).toEqual([[null, key(1), 40], [key(1), key(3), 40], [key(3), key(5), 40]]);
        expect(replay.nightly.flatMap((n) => n.calls.flatMap((x) => x.subjectKeys))).toEqual([0, 1, 2, 3, 4, 5].map(key));
        const calls = replay.nightly.flatMap((n) => n.calls);
        expect(calls.map((x) => x.facts)).toEqual(Array(6).fill(100));
        for (const x of calls) {
            expect(x.worstCase).toBeGreaterThan(0.85 * REAL_COSTING.budget);
            expect(x.worstCase).toBeLessThanOrEqual(REAL_COSTING.budget);
        }
        expect(results.find((r) => r.arm === arm)!.perCase.find((x) => x.id === c.id)!.recovered).toBe(arm === 'TYPED' ? 6 : 0);
    });

    it.each(['NEWEST_FIRST', 'TYPED'] as const)('an entry whose ten facts are over the budget is passed over, and the next is still checked (%s)', (arm) => {
        const c = supplementary.find((x) => x.id === 's-over-budget')!;
        const replay = replayPass(c, { selectOversized: ARM_SELECTORS[arm] });
        const key = (n: number) => `CHARACTER:s-over-budget.s${n}`;
        expect(replay.nightly.map((n) => [n.calls.map((x) => x.subjectKeys), n.blocked, n.cursor])).toEqual([[[[key(0)]], null, key(0)], [[], key(1), key(1)], [[[key(2)]], null, key(2)]]);
        expect([...replay.blocked]).toEqual([key(1)]);
        expect(results.find((r) => r.arm === arm)!.perCase.find((x) => x.id === c.id)!.causes).toEqual(['OVER_BUDGET']);
    });

    it('a source fact written long ago and confirmed tonight is read by its arrival, and lost by a read ordered by when it was written', () => {
        const c = supplementary.find((x) => x.id === 's-late-source')!;
        const trigger = c.expect[0].b;
        const read = (mode: 'BY_CREATION' | 'NEWEST_FIRST') => replayPass(c, { mode, selectOversized: ARM_SELECTORS.TYPED });
        expect([read('BY_CREATION').readCut.has(trigger), read('BY_CREATION').newFactsLost.unread, read('BY_CREATION').calls]).toEqual([true, 1, []]);
        expect([read('NEWEST_FIRST').readCut.has(trigger), read('NEWEST_FIRST').newFactsLost.unread]).toEqual([false, 0]);
        expect(results.find((r) => r.arm === 'TYPED')!.perCase.find((x) => x.id === c.id)!.recovered).toBe(1);
    });
});
