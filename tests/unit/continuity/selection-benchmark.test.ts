/**
 * The deep check's selection benchmark (reasoning roadmap I0): the case set is frozen (its digest pinned), the baseline
 * of the newest-first plan reproduces exactly, every boundary records the cause it was built to exercise, the replay is
 * deterministic whatever order equal-timestamp facts arrive in, and THE LIVE PLAN (the typed selector) loses no new fact
 * it has a place for, at one new fact a subject and at many (2026-12-24). Counted, never timed.
 */
import { selectHistory } from '@/lib/continuity/history-select';
import { ARM_SELECTORS } from '@/lib/continuity/evals/selection/arms';
import { MANY_NEW_COUNTS, manyNewRow, withNewFacts, withOneHalving } from '@/lib/continuity/evals/selection/many-new';
import { allSelectionCases, boundaryCases, mulberry32, selectionCasesDigest, splitCases, type SelectionCase } from '@/lib/continuity/evals/selection/cases';
import { scoreCase, summarise } from '@/lib/continuity/evals/selection/benchmark';
import { readOrder, replayPass, SHIPPED_LIMITS } from '@/lib/continuity/evals/selection/pipeline';
import { shapePrevalence, subjectSizes } from '@/lib/continuity/evals/selection/prevalence';

/**
 * Pinned when the holdout was frozen. v1 (I0) was 2012cc37…; v2 (I1) added the same-predicate TRAIT family after the
 * development run showed every positive pair crossed predicates (a bias against the SAME_PREDICATE arm), before any
 * candidate saw the holdout. A change here is a NEW case set: it needs a fresh holdout run.
 */
const FROZEN_DIGEST = 'e5fca7b4435fb564f7ecf3a5b721e2567ac70d86792c8d56de47a7d4dc21da32';

describe('the case set', () => {
    it('is frozen: the generator reproduces the pinned digest', () => {
        expect(selectionCasesDigest()).toBe(FROZEN_DIGEST);
    });

    it('splits by book, and by vocabulary for objects and places: no such development word occurs in a holdout case', () => {
        const words = (cs: SelectionCase[]) => new Set(cs.flatMap((c) => c.facts.flatMap((f) => f.statement.toLowerCase().split(/[^\p{L}]+/u))));
        const dev = words(splitCases('dev'));
        const holdout = words(splitCases('holdout'));
        for (const w of ['vault', 'compass', 'reliquary', 'signet', 'casket', 'mirror', 'spyglass', 'gauntlet', 'varn', 'saltmarch', 'hollin']) {
            expect(dev.has(w) && holdout.has(w)).toBe(false);
        }
        const ids = new Set(splitCases('dev').map((c) => c.id));
        expect(splitCases('holdout').some((c) => ids.has(c.id))).toBe(false);
    });

    it('shares its other pools: three kinds have four distinct pairs each, most already seen in development', () => {
        // The limit the case set's header and docs/reasoning/ROADMAP.md state. The names are what differ.
        const pairs = (split: 'dev' | 'holdout', kind: string) =>
            splitCases(split)
                .filter((c) => c.family === 'POSITIVE' && c.kind === kind)
                .map((c) => c.expect.flatMap((e) => [e.a, e.b]).map((id) => c.facts.find((f) => f.id === id)!.statement.replace(/^\S+ /, '')).join(' / '));
        const row = (kind: string) => {
            const seen = new Set(pairs('dev', kind));
            const holdout = pairs('holdout', kind);
            return { cases: holdout.length, distinct: new Set(holdout).size, seenInDevelopment: holdout.filter((p) => seen.has(p)).length };
        };
        expect(row('TRAIT')).toEqual({ cases: 10, distinct: 4, seenInDevelopment: 10 });
        expect(row('ABILITY')).toEqual({ cases: 10, distinct: 4, seenInDevelopment: 8 });
        expect(row('PARAPHRASE')).toEqual({ cases: 10, distinct: 4, seenInDevelopment: 6 });
        expect(row('SECRET')).toEqual({ cases: 10, distinct: 8, seenInDevelopment: 0 });
        expect(row('LOCATION')).toEqual({ cases: 10, distinct: 10, seenInDevelopment: 0 });
        expect(row('POSSESSION')).toEqual({ cases: 10, distinct: 6, seenInDevelopment: 0 });
    });

    it('holds half POSITIVE cases in each split, every positive old fact outside the newest 100', () => {
        for (const split of ['dev', 'holdout'] as const) {
            const cs = splitCases(split);
            expect(cs.filter((c) => c.family === 'POSITIVE')).toHaveLength(cs.length / 2);
            for (const c of cs.filter((x) => x.family === 'POSITIVE')) {
                const target = c.facts.filter((f) => f.subjectId === c.target).sort((a, b) => b.arrivedAt - a.arrivedAt);
                const window = new Set(target.slice(0, 100).map((f) => f.id));
                expect(window.has(c.expect[0].a)).toBe(false);
                expect(window.has(c.expect[0].b)).toBe(true);
            }
        }
    });
});

describe('the previous newest-first baseline (production until 2026-12-18)', () => {
    it('reproduces exactly on rerun', () => {
        const run = () => summarise(splitCases('dev').map((c) => scoreCase(c)));
        expect(run()).toEqual(run());
    });

    it('recovers no POSITIVE pair (by construction) and every IN_WINDOW pair, on both splits', () => {
        const dev = summarise(splitCases('dev').map((c) => scoreCase(c)));
        expect(dev.byFamily.POSITIVE).toEqual({ cases: 30, expected: 30, recovered: 0 });
        expect(dev.byFamily.IN_WINDOW).toEqual({ cases: 15, expected: 15, recovered: 15 });
        expect(dev.causes).toEqual({ SUBJECT_CUT: 30 });
        expect(dev.factsSent).toBe(6759);
        const holdout = summarise(splitCases('holdout').map((c) => scoreCase(c)));
        expect(holdout.byFamily.POSITIVE).toEqual({ cases: 60, expected: 60, recovered: 0 });
        expect(holdout.byFamily.IN_WINDOW).toEqual({ cases: 30, expected: 30, recovered: 30 });
        expect(holdout.causes).toEqual({ SUBJECT_CUT: 60 });
        expect(holdout.factsSent).toBe(13_753);
    });

    /** The boundary cases were built for the order shipped before the 2026-12-13 fact-loss fix. */
    const v1 = (c: SelectionCase) => scoreCase(c, replayPass(c, { mode: 'SHIPPED_V1' }), SHIPPED_LIMITS, 'SHIPPED_V1');

    it('records, under the order shipped before the fix, the cause each boundary case was built for', () => {
        for (const c of boundaryCases()) {
            const s = v1(c);
            if (c.expectCause === null) {
                expect([c.id, s.recovered, s.causes]).toEqual([c.id, c.expect.length, []]);
            } else {
                expect([c.id, s.causes.includes(c.expectCause as never)]).toEqual([c.id, true]);
            }
        }
        const by = new Map(boundaryCases().map((c) => [c.id, v1(c)] as const));
        expect(by.get('b-101')!.causes).toEqual(['SUBJECT_CUT']);
        expect(by.get('b-read-cap')!.causes).toEqual(['READ_CAP']);
        expect(by.get('b-halved')!.causes).toEqual(['HALVED_OLDEST']);
        // The rule sweep's group never compares the newer AGE fact, and the deep check's window never shows the older.
        expect(by.get('b-rule-group')!.causes).toEqual(['RULE_GROUP_CAP', 'SUBJECT_CUT']);
    });

    it('the order shipped before the fix lost three NEW facts on the boundary cases; the newest-first order loses none', () => {
        const lost = (mode: 'SHIPPED_V1' | 'NEWEST_FIRST') =>
            summarise(boundaryCases().map((c) => scoreCase(c, replayPass(c, { mode }), SHIPPED_LIMITS, mode))).newFactsLost;
        expect(lost('SHIPPED_V1')).toEqual({ unread: 1, uncompared: 1, unshown: 1 });
        expect(lost('NEWEST_FIRST')).toEqual({ unread: 0, uncompared: 0, unshown: 0 });
    });

    it('the newest-first order keeps the new fact and drops the OLD half of a pair past a bound (the owner’s chosen trade)', () => {
        const by = new Map(boundaryCases().map((c) => [c.id, scoreCase(c)] as const));
        expect(by.get('b-read-cap')!.causes).toEqual(['READ_CAP']);
        expect(by.get('b-halved')!.causes).toEqual(['HALVED']);
        expect(by.get('b-rule-group')!.causes).toEqual(['RULE_GROUP_CAP', 'SUBJECT_CUT']);
        const c = boundaryCases().find((x) => x.id === 'b-read-cap')!;
        const cut = replayPass(c).readCut;
        expect([cut.size, cut.has(c.expect[0].a), cut.has(c.expect[0].b)]).toEqual([1, true, false]);
    });

    it('the order shipped before the fix lost the NEWEST fact of the subject at the read boundary', () => {
        const c = boundaryCases().find((x) => x.id === 'b-read-cap')!;
        const replay = replayPass(c, { mode: 'SHIPPED_V1' });
        const target = readOrder(c.facts, 'SHIPPED_V1').filter((f) => f.subjectId === c.target);
        expect(replay.readCut.size).toBe(1);
        expect(replay.readCut.has(target[target.length - 1].id)).toBe(true);
    });

    it('both orders give the same split results (no halving or read cut occurs in them)', () => {
        for (const split of ['dev', 'holdout'] as const) {
            const now = summarise(splitCases(split).map((c) => scoreCase(c)));
            const before = summarise(splitCases(split).map((c) => scoreCase(c, replayPass(c, { mode: 'SHIPPED_V1' }), SHIPPED_LIMITS, 'SHIPPED_V1')));
            expect(now).toEqual(before);
        }
    });

    it('is deterministic whatever order facts with equal timestamps arrive in', () => {
        const c = splitCases('dev').find((x) => x.family === 'POSITIVE')!;
        const flat = { ...c, facts: c.facts.map((f) => ({ ...f, statedAt: 7, arrivedAt: f.arrivedAt > c.coveredThrough ? c.coveredThrough + 1 : 7 })) };
        const reversed = { ...flat, facts: [...flat.facts].reverse() };
        expect(replayPass(reversed).calls).toEqual(replayPass(flat).calls);
    });

    it.each([['b-99', 'NEWEST_FIRST'], ['b-100', 'NEWEST_FIRST'], ['b-101', 'NEWEST_FIRST'], ['b-99', 'TYPED'], ['b-100', 'TYPED'], ['b-101', 'TYPED']] as const)(
        'at %s facts, all stamped together but the new one, ten shuffles plan the same calls (%s)',
        (id, arm) => {
            const c = boundaryCases().find((x) => x.id === id)!;
            // The pair's old half included: which of the hundred equal facts goes is decided by the id alone.
            const flat = c.facts.map((f) => ({ ...f, statedAt: 7, arrivedAt: f.arrivedAt > c.coveredThrough ? c.coveredThrough + 1 : 7 }));
            const plan = (facts: typeof flat) => replayPass({ ...c, facts }, { selectOversized: ARM_SELECTORS[arm] });
            const first = plan(flat);
            expect(first.calls.flat()).toHaveLength(Math.min(100, flat.length));
            const orders = new Set<string>();
            for (let seed = 1; seed <= 10; seed++) {
                const r = mulberry32(seed);
                const shuffled = [...flat];
                for (let i = shuffled.length - 1; i > 0; i--) {
                    const j = Math.floor(r() * (i + 1));
                    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
                }
                orders.add(shuffled.map((f) => f.id).join());
                expect(plan(shuffled).calls).toEqual(first.calls);
            }
            expect(orders.size).toBe(10);
        },
    );

    it('cannot score a pair outside the loaded set as recovered', () => {
        const c = boundaryCases().find((x) => x.id === 'b-read-cap')!;
        const all = new Set(replayPass(c).calls.flat());
        // Under the current order the read drops the OLD fact; the pair is lost all the same.
        expect(all.has(c.expect[0].a)).toBe(false);
        expect(scoreCase(c).recovered).toBe(0);
    });
});

describe('the live plan: the typed selector', () => {
    const typed = (c: SelectionCase) => replayPass(c, { selectOversized: ARM_SELECTORS.TYPED });

    it('loses no new fact to the window or a halving, over the boundary, development and holdout cases', () => {
        const lost = (cases: SelectionCase[]) => cases.filter((c) => typed(c).newFactsLost.unshown > 0).map((c) => c.id);
        expect(lost(allSelectionCases())).toEqual([]);
    });

    it('keeps the pair the newest-first halving lost: a halving selects again', () => {
        const c = boundaryCases().find((x) => x.id === 'b-halved')!;
        expect(scoreCase(c, typed(c))).toMatchObject({ recovered: 1, causes: [] });
        expect(scoreCase(c).recovered).toBe(0);
    });
});

/** `[new facts sent, targets that lost one, seeded pairs shown]` at each of `MANY_NEW_COUNTS`. */
type Row = Record<number, [number, number, number]>;

describe('many new facts on one subject (many-new.ts)', () => {
    const rows = (arm: 'NEWEST_FIRST' | 'TYPED', split: 'dev' | 'holdout', halved = false): Row =>
        Object.fromEntries(
            MANY_NEW_COUNTS.map((k) => {
                const r = manyNewRow(arm, k, halved ? splitCases(split).map((c) => withOneHalving(c, SHIPPED_LIMITS.maxFacts)) : splitCases(split));
                return [k, [r.newFactsSent, r.casesLosing, r.pairsShown]];
            }),
        );

    it('gives each target the new facts it says (all of them, for a target smaller than that)', () => {
        const asked = (split: 'dev' | 'holdout') => MANY_NEW_COUNTS.map((k) => manyNewRow('NEWEST_FIRST', k, splitCases(split)).newFacts);
        expect(asked('dev')).toEqual([60, 600, 1_800, 3_600, 8_716]);
        expect(asked('holdout')).toEqual([120, 1_200, 3_600, 7_200, 17_494]);
    });

    it('reproduces the recorded figures: every new fact up to the share of a call, and more pairs than newest-first at every count', () => {
        expect(rows('NEWEST_FIRST', 'dev')).toEqual({ 1: [60, 0, 15], 10: [600, 0, 15], 30: [1_800, 0, 15], 60: [3_600, 0, 15], 150: [6_000, 60, 15] });
        expect(rows('TYPED', 'dev')).toEqual({ 1: [60, 0, 37], 10: [600, 0, 37], 30: [1_800, 0, 36], 60: [3_426, 57, 34], 150: [5_608, 60, 34] });
        expect(rows('NEWEST_FIRST', 'holdout')).toEqual({ 1: [120, 0, 30], 10: [1_200, 0, 30], 30: [3_600, 0, 30], 60: [7_200, 0, 30], 150: [12_000, 120, 30] });
        expect(rows('TYPED', 'holdout')).toEqual({ 1: [120, 0, 74], 10: [1_200, 0, 74], 30: [3_600, 0, 71], 60: [6_868, 109, 67], 150: [11_277, 120, 67] });
    });

    it('and in a call the budget halved', () => {
        expect(rows('TYPED', 'dev', true)).toEqual({ 1: [60, 0, 37], 10: [600, 0, 34], 30: [1_800, 0, 36], 60: [2_776, 60, 34], 150: [2_954, 60, 34] });
        expect(rows('TYPED', 'holdout', true)).toEqual({ 1: [120, 0, 74], 10: [1_200, 0, 68], 30: [3_600, 0, 71], 60: [5_567, 120, 67], 150: [5_928, 120, 67] });
    });

    it('a target of 50 new facts loses none, and one that loses a fact says so', () => {
        expect(manyNewRow('TYPED', 50, splitCases('holdout'))).toMatchObject({ newFacts: 6_000, newFactsSent: 6_000, casesLosing: 0 });
        const cut = splitCases('holdout').map((c) => {
            const w = withNewFacts(c, 60);
            const target = w.facts.filter((f) => f.subjectId === w.target);
            const s = selectHistory({ facts: target.map((f) => ({ ...f, createdAt: f.arrivedAt })), maxFacts: SHIPPED_LIMITS.maxFacts, changedSince: w.coveredThrough });
            const shown = new Set(s.facts.map((f) => f.id));
            return [s.reasons.includes('NEW_FACTS_CUT'), target.some((f) => f.arrivedAt > w.coveredThrough && !shown.has(f.id))];
        });
        expect(cut.filter(([said]) => said)).toHaveLength(109);
        for (const [said, lost] of cut) expect(said).toBe(lost);
    });
});

describe('prevalence', () => {
    it('spreads exactly the stated facts over the subjects, largest first', () => {
        const sizes = subjectSizes({ totalFacts: 2_000, subjects: 100, zipf: 1 });
        expect(sizes.reduce((a, b) => a + b, 0)).toBe(2_000);
        expect([...sizes].sort((a, b) => b - a)).toEqual(sizes);
    });

    it('states the modelled figures the report prints', () => {
        expect(shapePrevalence({ totalFacts: 2_000, subjects: 100, zipf: 1 })).toMatchObject({ largestSubject: 386, oversizedSubjects: 3, factsOutsideWindow: 408, readCutFacts: 0 });
        expect(shapePrevalence({ totalFacts: 10_000, subjects: 500, zipf: 1 })).toMatchObject({ oversizedSubjects: 14, readCutFacts: 6_000, ruleHiddenFacts: 1_499 });
    });

    it('covers every case in allSelectionCases', () => {
        expect(allSelectionCases()).toHaveLength(60 + 120 + boundaryCases().length);
    });
});
