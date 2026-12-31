/**
 * The third holdout, its paid sample and the rule that judges it (reasoning roadmap; owner decision, 31 December 2026), all
 * frozen before any arm or model saw the set. NOTHING HERE RUNS AN ARM ON IT, and nothing may until its similarities are
 * committed: the tests read what the cases are and price them without asking what a selector would pick. The rule is held on
 * invented results.
 */
import { createHash } from 'node:crypto';
import { contentTokens } from '@/lib/interview/text';
import { allSelectionCases, type PositiveKind, type SelectionCase } from '@/lib/continuity/evals/selection/cases';
import { labelErrandPair } from '@/lib/continuity/evals/selection/clean-false-alarms';
import { detectionRecord, targetCall } from '@/lib/continuity/evals/selection/detection';
import { armFreeCostBound, detectionCost } from '@/lib/continuity/evals/selection/detection-cost';
import { errandOf, FRESH_ENTRY_SIZES, FRESH_NEW_COUNTS, FRESH_PAIRS, freshCases } from '@/lib/continuity/evals/selection/fresh-cases';
import { pairedComparison, pairText, type PairedComparison } from '@/lib/continuity/evals/selection/paired';
import { supplementaryCases } from '@/lib/continuity/evals/selection/supplementary-cases';
import { THIRD_FEW_NEW, THIRD_PAIRS, thirdCases, thirdCasesDigest, thirdErrandOf, thirdPaidSample, THIRD_WORLD } from '@/lib/continuity/evals/selection/third-cases';
import { THIRD_LABEL_RUBRIC } from '@/lib/continuity/evals/selection/third-labels';
import { leastCompared, recentKept, THIRD_BUDGET_USD, thirdPreCheck, thirdVerdict, type ThirdResults, type TwoReadings } from '@/lib/continuity/evals/selection/third-rule';
import { EVAL_RUN_BUDGET_MAX_USD, modelRunBudgetRefusal } from '@/lib/interview/evals/run-evaluations';
import { CONTINUITY_CALL_COST_BUDGET_MICRO_USD } from '@/lib/continuity/prompt';

/** Committed before any arm was run on the set. A change to it is a new set, and needs new similarities and a new run. */
const THIRD_DIGEST = '9e7b220d384f2ae4215ce0893c0c6a1b2336b4627eb495f4ea110659b8cc01a0';
const PAID_DIGEST = 'c77d3d7f94f279c0575e25f0f6faf3ad7b2157469cae0e21b2d3e1e00a33adaa';

const third = thirdCases();
const paid = thirdPaidSample(third);
const older = { first: allSelectionCases(), fresh: freshCases(), supplementary: supplementaryCases() };

const target = (c: SelectionCase) => c.facts.filter((f) => f.subjectId === c.target);
const newOf = (c: SelectionCase) => target(c).filter((f) => f.arrivedAt > c.coveredThrough);
const names = (cases: readonly SelectionCase[]) => new Set(cases.flatMap((c) => c.facts.map((f) => f.statement.split(' ')[0])));
/** A statement without its subject, so the same sentence about somebody else is the same sentence. */
const sentences = (cases: readonly SelectionCase[]) => new Set(cases.flatMap((c) => c.facts.map((f) => f.statement.replace(/^\S+ /, ''))));
const words = (cases: readonly SelectionCase[]) => new Set(cases.flatMap((c) => c.facts.flatMap((f) => contentTokens(f.statement))));

/** Words of grammar, quantity and time, and a few plain verbs: none is what a pair is about. */
const COMMON = [
    'along', 'alway', 'back', 'before', 'both', 'cannot', 'day', 'every', 'everyth', 'first', 'home', 'last', 'live', 'never', 'night', 'off',
    'once', 'over', 'say', 'see', 'since', 'stay', 'through', 'under', 'until', 'wear', 'without', 'work', 'year',
];

describe('the third holdout', () => {
    it('is frozen: the generator reproduces the digest committed before any arm was run', () => {
        expect(thirdCasesDigest(third)).toBe(THIRD_DIGEST);
    });

    it('shares no name and no sentence with any older set, and no content word but plain ones with the first and the fresh', () => {
        const [name, sentence, word] = [names(third), sentences(third), words(third)];
        for (const [set, cases] of Object.entries(older)) {
            const [n, s] = [names(cases), sentences(cases)];
            expect([set, [...name].filter((x) => n.has(x)), [...sentence].filter((x) => s.has(x))]).toEqual([set, [], []]);
        }
        const [first, fresh] = [words(older.first), words(older.fresh)];
        expect([...word].filter((w) => first.has(w) || fresh.has(w)).sort()).toEqual(COMMON);
    });

    it('holds sixty different pairs, ten a kind, none of them the fresh holdout’s', () => {
        const text = (p: { old: readonly [string, string]; now: readonly [string, string] }) => `${p.old[1]} / ${p.now[1]}`;
        const texts = Object.values(THIRD_PAIRS).flat().map(text);
        expect(Object.values(THIRD_PAIRS).map((x) => x.length)).toEqual([10, 10, 10, 10, 10, 10]);
        expect(new Set([...texts, ...Object.values(FRESH_PAIRS).flat().map(text)]).size).toBe(120);
    });

    it('shares a content word in as many pairs of each kind as the fresh holdout, so neither arm is favoured by the wording', () => {
        // The live selector needs a shared word. The first draft had 29 of 60, and was changed before any arm was run (the header).
        const sharing = (pairs: typeof THIRD_PAIRS) => Object.fromEntries((Object.keys(pairs) as PositiveKind[]).map((k) => [k, pairs[k].filter((p) => contentTokens(p.now[1]).some((w) => contentTokens(p.old[1]).includes(w))).length]));
        expect(sharing(THIRD_PAIRS)).toEqual(sharing(FRESH_PAIRS));
        expect(Object.values(sharing(THIRD_PAIRS)).reduce((a, b) => a + b, 0)).toBe(42);
    });

    it('names no thing or person of the filler in a pair, so no errand explains a contradiction away', () => {
        // A second trumpet, taken home later, would have made "forgot the trumpet" and "blew a fanfare on the trumpet" both true.
        const filler = new Set([...THIRD_WORLD.goods, ...THIRD_WORLD.people].flatMap((w) => contentTokens(w)));
        const named = Object.values(THIRD_PAIRS).flat().flatMap((p) => contentTokens(`${p.old[1]} ${p.now[1]}`)).filter((w) => filler.has(w));
        expect(named).toEqual([]);
        expect([new Set(THIRD_WORLD.goods).size, THIRD_WORLD.goods.length]).toEqual([30, 30]);
    });

    it('has the fresh holdout’s shape: families, entry sizes, new-fact counts, the pair’s new fact seldom the newest', () => {
        expect(['POSITIVE', 'IN_WINDOW', 'CLEAN'].map((f) => third.filter((c) => c.family === f).length)).toEqual([60, 30, 30]);
        expect([...new Set(third.map((c) => newOf(c).length))].sort((a, b) => a - b)).toEqual([...FRESH_NEW_COUNTS]);
        expect([...new Set(third.map((c) => target(c).length - newOf(c).length))].sort((a, b) => a - b)).toEqual([...FRESH_ENTRY_SIZES]);
        const several = third.filter((c) => c.expect.length === 1 && newOf(c).length > 1);
        const newest = several.filter((c) => newOf(c).every((f) => f.arrivedAt <= c.facts.find((x) => x.id === c.expect[0].b)!.arrivedAt));
        expect(newest.length).toBeLessThan(several.length / 4);
        expect(Math.max(...third.map((c) => c.facts.length))).toBeLessThan(4_000);
        expect(third.every((c) => c.split === 'third')).toBe(true);
    });

    it('gives half of every kind’s pairs few new facts, and half of the recent and the clean cases', () => {
        const few = (cases: readonly SelectionCase[]) => cases.filter((c) => THIRD_FEW_NEW.includes(newOf(c).length)).length;
        for (const kind of Object.keys(THIRD_PAIRS)) expect([kind, few(third.filter((c) => c.kind === kind))]).toEqual([kind, 5]);
        expect(['IN_WINDOW', 'CLEAN'].map((f) => few(third.filter((c) => c.family === f)))).toEqual([15, 15]);
    });

    it('puts the old fact outside the newest hundred in a POSITIVE case and inside it in an IN_WINDOW one', () => {
        for (const c of third.filter((x) => x.family !== 'CLEAN')) {
            const window = new Set([...target(c)].sort((a, b) => b.arrivedAt - a.arrivedAt).slice(0, 100).map((f) => f.id));
            expect([c.id, window.has(c.expect[0].b), window.has(c.expect[0].a)]).toEqual([c.id, true, c.family === 'IN_WINDOW']);
        }
    });

    it('orders every POSSESSION pair: the thing is used after it was given up', () => {
        const pairs = third.filter((c) => c.kind === 'POSSESSION');
        expect(pairs).toHaveLength(10);
        for (const c of pairs) {
            const [a, b] = [c.expect[0].a, c.expect[0].b].map((id) => c.facts.find((f) => f.id === id)!.at!);
            expect([a.order, b.order]).toEqual(['plot beats', 'plot beats']);
            expect(a.position).toBeLessThan(b.position);
        }
    });

    it('fills every entry with errands the clean rule reads, and plants two facts in a case that expects a pair', () => {
        for (const c of third) {
            const planted = c.facts.filter((f) => !thirdErrandOf(f.statement)).map((f) => f.id);
            expect([c.id, planted]).toEqual([c.id, c.expect.flatMap((e) => [e.a, e.b])]);
            expect(c.facts.filter((f) => errandOf(f.statement))).toEqual([]);
        }
        const fact = (statement: string) => ({ ...third[0].facts[0], id: statement, statement });
        const label = (a: string, b: string) => labelErrandPair(fact(a), fact(b));
        expect(label('Briony treasures a kayak from the plumber of Arbrook', 'Briony would like a kayak from the plumber of Arbrook someday')).toEqual({ label: 'ARGUABLE', rule: 'HOPES_FOR_WHAT_IT_HAS' });
        expect(label('Briony took home a kayak from the plumber of Arbrook', 'Briony would like a kayak from the plumber of Arbrook someday').rule).toBe('HOPES_FOR_WHAT_IT_HAS');
        expect(label('Briony sought a quote for a kayak from the plumber in Arbrook', 'Briony memorised the cost of a kayak from the plumber of Arbrook').rule).toBe('ASKS_WHAT_IT_KNOWS');
        expect(label('Briony treasures a kayak from the plumber of Arbrook', 'Briony once lent a kayak to the plumber of Arbrook').label).toBe('COMPATIBLE');
        expect(label('Briony is penniless', 'Briony once lent a kayak to the plumber of Arbrook').label).toBe('HAND');
    });
});

describe('the paid sample', () => {
    it('is planned for no arm before the similarities are there, not even for an arm that needs none', async () => {
        for (const arm of ['NEWEST_FIRST', 'TYPED', 'SEMANTIC'] as const) expect(() => targetCall(paid[0], arm)).toThrow('SEMANTIC_SCORES_MISSING');
        expect(() => detectionCost(paid)).toThrow('SEMANTIC_SCORES_MISSING');
        await expect(detectionRecord(null, null, 'THIRD')).rejects.toThrow('SEMANTIC_SCORES_MISSING');
    });

    it('is 42 cases with one or six new facts: five older pairs and one recent pair of each kind, and six clean cases', () => {
        expect(paid.map((c) => c.family).reduce<Record<string, number>>((n, f) => ({ ...n, [f]: (n[f] ?? 0) + 1 }), {})).toEqual({ POSITIVE: 30, IN_WINDOW: 6, CLEAN: 6 });
        for (const c of paid) expect(THIRD_FEW_NEW).toContain(newOf(c).length);
        const kindOf = new Map<string, PositiveKind>((Object.keys(THIRD_PAIRS) as PositiveKind[]).flatMap((k) => THIRD_PAIRS[k].map((p) => [`${p.old[1]} / ${p.now[1]}`, k] as const)));
        const kinds = (family: string) => paid.filter((c) => c.family === family).map((c) => kindOf.get(pairText(c)));
        expect(kinds('POSITIVE')).toEqual(Object.keys(THIRD_PAIRS).flatMap((k) => Array(5).fill(k)));
        expect(kinds('IN_WINDOW')).toEqual(Object.keys(THIRD_PAIRS));
        expect(thirdCasesDigest(paid)).toBe(PAID_DIGEST);
    });

    it('costs no more than the budget whatever the arms send: 84 calls, the last one’s reservation included', () => {
        const most = armFreeCostBound(paid, 2);
        expect({ ...most }).toEqual({ calls: 84, expected: 7_709_872, firstAttempts: 14_210_680, worst: 58_742_000, dearestCall: 708_280, needed: 14_918_960 });
        expect(most.needed).toBeLessThanOrEqual(THIRD_BUDGET_USD * 1_000_000);
        expect(most.dearestCall).toBeLessThanOrEqual(CONTINUITY_CALL_COST_BUDGET_MICRO_USD);
        // The budget the owner allowed starts the run; a cent more is refused, and so is one it could not finish on.
        expect(modelRunBudgetRefusal(THIRD_BUDGET_USD, most.needed, 'third')).toBeNull();
        for (const more of [15.01, EVAL_RUN_BUDGET_MAX_USD]) expect(modelRunBudgetRefusal(more, most.needed, 'third')).toContain('at most $15. Nothing was sent');
        expect(modelRunBudgetRefusal(14, most.needed, 'third')).toContain('does not hold this selection-detection run: it needs $14.92');
    });
});

/** A paired result over `cases` cases: `gained` where only SEMANTIC scores, `lost` where only TYPED does. */
const result = (cases: number, gained: number, lost = 0): PairedComparison => pairedComparison(Array.from({ length: cases }, (_, i) => ({ cluster: `c${i}`, a: i < gained ? 1 : 0, b: i >= gained && i < gained + lost ? 1 : 0, of: 1 })));
/** Every case answered; or `missing` of them not, each a point against SEMANTIC (`more`: a flag of its own, not a pair TYPED found). */
const readings = (cases: number, gained: number, lost = 0, missing = 0, missingNeeded = 0, more = false): TwoReadings => ({ asRead: result(cases - missing, gained, lost), atWorst: more ? result(cases, gained + missing, lost) : result(cases, gained, lost + missing), missing, missingNeeded });

describe('the verdict, fixed before the run', () => {
    const won: ThirdResults = { detected: readings(36, 9), clear: readings(42, 0), paid: 42, planted: { typed: 0, semantic: 0, labelled: false }, recent: { cases: 30, typed: 24, semantic: 23 } };

    it('adopts only when all three conditions hold', () => {
        expect(thirdVerdict(won)).toEqual({ verdict: 'ADOPT', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'HOLDS' });
        expect(thirdVerdict({ ...won, detected: readings(36, 1) })).toEqual({ verdict: 'NOT', moreFound: 'NOT_SETTLED', recentKept: 'HOLDS', noMoreFalse: 'HOLDS' });
        expect(thirdVerdict({ ...won, recent: { cases: 30, typed: 24, semantic: 22 } })).toEqual({ verdict: 'NOT', moreFound: 'HOLDS', recentKept: 'DOES_NOT_HOLD', noMoreFalse: 'HOLDS' });
        expect(thirdVerdict({ ...won, clear: readings(42, 4) })).toEqual({ verdict: 'NOT', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'DOES_NOT_HOLD' });
    });

    it('more found: from four pairs in 36 with none lost; a loss has to be outweighed; none, or fewer, is no gain', () => {
        const state = (gained: number, lost = 0) => thirdVerdict({ ...won, detected: readings(36, gained, lost) }).moreFound;
        expect([0, 1, 2, 3, 4, 5].map((n) => state(n))).toEqual(['DOES_NOT_HOLD', 'NOT_SETTLED', 'NOT_SETTLED', 'NOT_SETTLED', 'HOLDS', 'HOLDS']);
        expect([state(6, 1), state(7, 1), state(8, 1), state(6, 6), state(0, 6)]).toEqual(['NOT_SETTLED', 'HOLDS', 'HOLDS', 'NOT_SETTLED', 'DOES_NOT_HOLD']);
        expect(thirdVerdict({ ...won, detected: readings(0, 0) }).moreFound).toBe('NOT_SETTLED');
    });

    it('more found: an unanswered case is one TYPED found and SEMANTIC missed, and no recent case may be missing', () => {
        const state = (gained: number, missing: number, recent = 0) => thirdVerdict({ ...won, detected: readings(36, gained, 0, missing, recent) }).moreFound;
        // Four alone held above; with one unanswered it takes seven, as with one lost.
        expect([state(4, 1), state(6, 1), state(7, 1)]).toEqual(['NOT_SETTLED', 'NOT_SETTLED', 'HOLDS']);
        expect([state(20, 6), state(20, 6, 6), state(20, 1, 1)]).toEqual(['HOLDS', 'NOT_SETTLED', 'NOT_SETTLED']);
        // What was not answered might have been found: an incomplete run does not say "no more".
        expect(state(0, 1)).toBe('NOT_SETTLED');
    });

    it('recent pairs: one fewer of 30 is allowed and two are not, counted net; more is never held against it', () => {
        const kept = (typed: number, semantic: number, cases = 30) => recentKept({ cases, typed, semantic });
        expect([kept(24, 26), kept(24, 24), kept(24, 23), kept(24, 22), kept(30, 28)]).toEqual(['HOLDS', 'HOLDS', 'HOLDS', 'DOES_NOT_HOLD', 'DOES_NOT_HOLD']);
        // A thirtieth of the cases, rounded down; under thirty nothing can be said of one in thirty.
        expect([kept(40, 38, 60), kept(40, 37, 60), kept(6, 6, 6)]).toEqual(['HOLDS', 'DOES_NOT_HOLD', 'NOT_SETTLED']);
    });

    it('false alarms: one more flagged case withholds it, four decide against it, and 35 cases whose calls differ must be answered', () => {
        const state = (more: number, fewer = 0, cases = 42) => thirdVerdict({ ...won, clear: readings(cases, more, fewer) }).noMoreFalse;
        expect([state(0), state(0, 5), state(1), state(3), state(4)]).toEqual(['HOLDS', 'HOLDS', 'NOT_SETTLED', 'NOT_SETTLED', 'DOES_NOT_HOLD']);
        expect([leastCompared(42), state(0, 0, 35), state(0, 0, 34), leastCompared(60)]).toEqual([35, 'HOLDS', 'NOT_SETTLED', 50]);
    });

    it('false alarms: an unanswered case is one more flag for SEMANTIC, and no clean case may be missing', () => {
        const state = (fewer: number, missing: number, clean = 0, more = 0) => thirdVerdict({ ...won, clear: readings(42, more, fewer, missing, clean, true) }).noMoreFalse;
        // One failed call withholds it, unless TYPED was flagged in several more cases.
        expect([state(0, 0), state(0, 1), state(3, 1), state(7, 1), state(7, 1, 1)]).toEqual(['HOLDS', 'NOT_SETTLED', 'NOT_SETTLED', 'HOLDS', 'NOT_SETTLED']);
        expect([state(0, 0, 0, 5), state(0, 1, 0, 5)]).toEqual(['DOES_NOT_HOLD', 'NOT_SETTLED']);
    });

    it('waits for labels when either arm was flagged for a pair with a planted fact, and only when nothing else is missing', () => {
        const verdict = (over: Partial<ThirdResults>) => thirdVerdict({ ...won, planted: { typed: 2, semantic: 3, labelled: false }, ...over });
        expect(verdict({})).toEqual({ verdict: 'WITHHELD', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'LABELS_NEEDED' });
        for (const [typed, semantic] of [[0, 1], [1, 0], [6, 6], [9, 1]]) expect(verdict({ planted: { typed, semantic, labelled: false } }).verdict).toBe('WITHHELD');
        expect(verdict({ planted: { typed: 0, semantic: 0, labelled: false } }).verdict).toBe('ADOPT');
        expect(verdict({ detected: readings(36, 1) }).verdict).toBe('NOT');
        expect(verdict({ clear: readings(42, 0, 0, 1, 1, true) })).toMatchObject({ verdict: 'NOT', noMoreFalse: 'NOT_SETTLED' });
        // Labelled, their count decides nothing: what they were labelled is in the flags.
        const labelled = { typed: 2, semantic: 3, labelled: true };
        expect([verdict({ planted: labelled }).verdict, verdict({ planted: labelled, clear: readings(42, 1) }).verdict]).toEqual(['ADOPT', 'NOT']);
    });

    it('nothing is paid when no answer could lead to adoption: two recent pairs fewer, or too few cases whose calls differ', () => {
        const check = (typed: number, semantic: number, differing = 42) => thirdPreCheck({ cases: 30, typed, semantic }, differing, 42);
        expect([check(23, 23), check(23, 22), check(23, 22, 35)]).toEqual([[], [], []]);
        expect(check(23, 21)).toEqual(['the semantic arm shows 21 of 30 recent pairs and the live selector 23']);
        expect(check(23, 23, 34)).toEqual(['only 34 of the 42 paid cases have calls that differ, and 35 must be answered']);
        expect(check(23, 20, 0)).toHaveLength(2);
    });

    it('labels by a rubric fixed with it, which names no arm', () => {
        expect(createHash('sha256').update(THIRD_LABEL_RUBRIC).digest('hex')).toBe('6804eae7f62786e234356d23dffb439b27e41e0965f433a562636905ec397e3a');
        expect(THIRD_LABEL_RUBRIC).not.toMatch(/\barms?\b|selector|semantic|typed/i);
    });
});
