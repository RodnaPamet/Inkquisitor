/**
 * The deep check's selection benchmark (reasoning roadmap I0): the case set is frozen (its digest pinned), the shipped
 * pipeline's baseline reproduces exactly, every boundary records the cause it was built to exercise, and the replay is
 * deterministic whatever order equal-timestamp facts arrive in. Counted, never timed.
 */
import { allSelectionCases, boundaryCases, selectionCasesDigest, splitCases, type SelectionCase } from '@/lib/continuity/evals/selection/cases';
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

    it('splits by book and by vocabulary: no development object or place word occurs in a holdout case', () => {
        const words = (cs: SelectionCase[]) => new Set(cs.flatMap((c) => c.facts.flatMap((f) => f.statement.toLowerCase().split(/[^\p{L}]+/u))));
        const dev = words(splitCases('dev'));
        const holdout = words(splitCases('holdout'));
        for (const w of ['vault', 'compass', 'reliquary', 'signet', 'casket', 'mirror', 'spyglass', 'gauntlet', 'varn', 'saltmarch', 'hollin']) {
            expect(dev.has(w) && holdout.has(w)).toBe(false);
        }
        const ids = new Set(splitCases('dev').map((c) => c.id));
        expect(splitCases('holdout').some((c) => ids.has(c.id))).toBe(false);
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

describe('the shipped baseline', () => {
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

    it('cannot score a pair outside the loaded set as recovered', () => {
        const c = boundaryCases().find((x) => x.id === 'b-read-cap')!;
        const all = new Set(replayPass(c).calls.flat());
        // Under the current order the read drops the OLD fact; the pair is lost all the same.
        expect(all.has(c.expect[0].a)).toBe(false);
        expect(scoreCase(c).recovered).toBe(0);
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
