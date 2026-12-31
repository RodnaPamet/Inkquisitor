/**
 * Comparing two patterns (Phase 8.1, ABSTRACT): RECOVERED when each maps into the other, MORE_GENERAL or MORE_SPECIFIC
 * when only one does, UNRELATED when neither, UNDECIDED at the bound. The named cases, then the table against brute
 * force on seeded pairs.
 */
import type { PatternDef, WorkDissection } from '@/lib/patterns/input-shape';
import { comparePatterns, containmentOf, type ContainmentOutcome } from '@/lib/patterns/abstract/containment';
import { queryOfRule, type PatternQuery } from '@/lib/patterns/abstract/query';
import { bruteHomomorphism, collapseFrames, randomPattern, randomWork, relabel, rng, ruleOf, specialise, verdicts } from '../../../helpers/pattern-queries';

function queryOf(def: PatternDef): PatternQuery {
    const r = queryOfRule(ruleOf(def));
    if (!r.ok) throw new Error(`refused: ${r.reason}`);
    return r.query;
}

const BASE: PatternDef = {
    name: 'Base',
    roles: ['hero', 'host'],
    steps: [
        { key: 'arrive', move: 'TEST', slots: { tester: 'host', tested: 'hero' } },
        { key: 'mark', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'host', recognised: 'hero' } },
    ],
    constraints: [{ kind: 'BEFORE', a: 'arrive', b: 'mark', order: 'TELLING' }],
};

/** The table, from the two searches' answers. */
function expected(a: PatternQuery, b: PatternQuery): ContainmentOutcome {
    const ab = bruteHomomorphism(a, b);
    const ba = bruteHomomorphism(b, a);
    return ab && ba ? 'RECOVERED' : ab ? 'MORE_GENERAL' : ba ? 'MORE_SPECIFIC' : 'UNRELATED';
}

describe('the named cases', () => {
    it('a renamed pattern is RECOVERED', () => {
        expect(comparePatterns(queryOf(BASE), queryOf(relabel(rng(4), BASE)))).toBe('RECOVERED');
    });

    it('dropping a constraint is MORE_GENERAL, and the other way round MORE_SPECIFIC', () => {
        const loose = queryOf({ ...BASE, constraints: [] });
        expect(comparePatterns(loose, queryOf(BASE))).toBe('MORE_GENERAL');
        expect(comparePatterns(queryOf(BASE), loose)).toBe('MORE_SPECIFIC');
    });

    it('adding a step is MORE_SPECIFIC', () => {
        const more = queryOf({ ...BASE, steps: [...BASE.steps, { key: 'hide', move: 'DISGUISE', slots: { disguiser: 'hero' } }] });
        expect(comparePatterns(more, queryOf(BASE))).toBe('MORE_SPECIFIC');
    });

    it('patterns of different moves are UNRELATED', () => {
        const other = queryOf({ name: 'Other', roles: ['x'], steps: [{ key: 'hide', move: 'DISGUISE', slots: { disguiser: 'x' } }] });
        expect(comparePatterns(queryOf(BASE), other)).toBe('UNRELATED');
    });

    it('a redundant copy is RECOVERED by the pattern it copies', () => {
        const copied = queryOf({ ...BASE, roles: [...BASE.roles, 'h2'], steps: [...BASE.steps, { key: 'again', move: 'TEST', slots: { tester: 'host', tested: 'h2' } }] });
        expect(comparePatterns(copied, queryOf(BASE))).toBe('RECOVERED');
    });

    it('answers UNDECIDED at the bound, and counts both searches', () => {
        const r = containmentOf(queryOf(BASE), queryOf(relabel(rng(4), BASE)), { nodesMax: 1 });
        expect(r.outcome).toBe('UNDECIDED');
        expect(r.nodes).toBeLessThanOrEqual(2);
    });
});

describe('the required slots are chased: the input shape refuses an occurrence that leaves one empty', () => {
    // TEST's tester and tested are required, its token optional; RECOGNISE_BY_A_SIGN's two figures are required.
    const LEFT_OUT: PatternDef = {
        name: 'LeftOut',
        roles: ['hero', 'host'],
        steps: [
            { key: 'arrive', move: 'TEST', slots: { tested: 'hero' } },
            { key: 'mark', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'host', recognised: 'hero' } },
        ],
        constraints: [{ kind: 'BEFORE', a: 'arrive', b: 'mark', order: 'TELLING' }],
    };
    const withTester = (tester: string, extra: Partial<PatternDef> = {}): PatternDef => ({
        ...LEFT_OUT,
        name: 'Bound',
        roles: LEFT_OUT.roles.includes(tester) ? LEFT_OUT.roles : [...LEFT_OUT.roles, tester],
        steps: [{ ...LEFT_OUT.steps[0], slots: { ...LEFT_OUT.steps[0].slots, tester } }, LEFT_OUT.steps[1]],
        ...extra,
    });

    it('a required slot bound to a role used nowhere else is the same pattern as the slot left out, both ways', () => {
        expect(comparePatterns(queryOf(withTester('examiner')), queryOf(LEFT_OUT))).toBe('RECOVERED');
        expect(comparePatterns(queryOf(LEFT_OUT), queryOf(withTester('examiner')))).toBe('RECOVERED');
    });

    it('bound to a role that plays another part, it is a constraint: MORE_SPECIFIC', () => {
        expect(comparePatterns(queryOf(withTester('host')), queryOf(LEFT_OUT))).toBe('MORE_SPECIFIC');
        expect(comparePatterns(queryOf(LEFT_OUT), queryOf(withTester('host')))).toBe('MORE_GENERAL');
    });

    it('stated apart from another role by a DISTINCT, it is a constraint too: MORE_SPECIFIC', () => {
        const apart = withTester('examiner', { constraints: [...(LEFT_OUT.constraints ?? []), { kind: 'DISTINCT', a: 'examiner', b: 'hero' }] });
        expect(comparePatterns(queryOf(apart), queryOf(LEFT_OUT))).toBe('MORE_SPECIFIC');
    });

    it('an OPTIONAL slot is never chased: binding one to a role used nowhere else is MORE_SPECIFIC', () => {
        const token: PatternDef = { ...BASE, name: 'Token', roles: [...BASE.roles, 'proof'], steps: [{ ...BASE.steps[0], slots: { ...BASE.steps[0].slots, token: 'proof' } }, BASE.steps[1]] };
        expect(comparePatterns(queryOf(token), queryOf(BASE))).toBe('MORE_SPECIFIC');
    });

    it('the two hold in exactly the same works, against the engine, on 200 seeded complete works', () => {
        const bound = withTester('examiner');
        let held = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const v = verdicts([LEFT_OUT, bound], randomWork(rng(seed)));
            expect([seed, v.get('Bound')]).toEqual([seed, v.get('LeftOut')]);
            if (v.get('LeftOut') === 'TRUE') held++;
        }
        expect(held).toBeGreaterThan(20);
    });
});

describe('the table against brute force', () => {
    it('matches on 1,000 seeded pairs, every outcome reached', () => {
        const seen = new Set<ContainmentOutcome>();
        for (let seed = 1; seed <= 1000; seed++) {
            const next = rng(30_000 + seed);
            const a = randomPattern(next, 'A');
            const b = seed % 4 === 0 ? relabel(next, a) : seed % 4 === 1 ? specialise(next, a) : randomPattern(next, 'B');
            const qa = queryOfRule(ruleOf(a));
            const qb = queryOfRule(ruleOf(b));
            if (!qa.ok || !qb.ok) continue;
            const outcome = comparePatterns(qa.query, qb.query);
            expect([seed, outcome]).toEqual([seed, expected(qa.query, qb.query)]);
            seen.add(outcome);
        }
        expect([...seen].sort()).toEqual(['MORE_GENERAL', 'MORE_SPECIFIC', 'RECOVERED', 'UNRELATED']);
    });
});

describe('frames inside frames, against the engine', () => {
    const steps: PatternDef['steps'] = [
        { key: 'one', move: 'TEST', slots: { tester: 'teller', tested: 'other' } },
        { key: 'two', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'teller', recognised: 'other' } },
    ];
    /** Frames told by one teller, `inside` naming [item, frame] pairs. */
    const framed = (name: string, frames: readonly string[], inside: readonly (readonly [string, string])[]): PatternDef => ({
        name,
        roles: ['teller', 'other'],
        steps,
        frames: frames.map((key) => ({ key, teller: 'teller' })),
        ...(inside.length > 0 ? { constraints: inside.map(([item, frame]) => ({ kind: 'INSIDE' as const, item, frame })) } : {}),
    });
    /** A work of two steps told by e1 and frames of e1, each [opens, closes] in one unit. */
    const workOf = (spans: readonly (readonly [number, number])[]): WorkDissection => ({
        work: { own: true },
        workUnits: ['u1'],
        units: [{ key: 'u1', state: 'READ' }],
        entities: [
            { key: 'e1', kind: 'CHARACTER' },
            { key: 'e2', kind: 'CHARACTER' },
        ],
        occurrences: [
            { key: 'o1', move: 'TEST', at: { unit: 'u1', offset: 10 }, args: { tester: 'e1', tested: 'e2' } },
            { key: 'o2', move: 'RECOGNISE_BY_A_SIGN', at: { unit: 'u1', offset: 20 }, args: { recogniser: 'e1', recognised: 'e2' } },
        ],
        ties: [],
        frames: spans.map(([a, b], i) => ({ key: `f${i}`, teller: 'e1', listeners: [], opens: { unit: 'u1', offset: a }, closes: { unit: 'u1', offset: b } })),
        storyOrder: [],
    });

    it('two frames, one stated inside the other, are MORE_SPECIFIC than one frame: the engine holds them apart', () => {
        const nested = framed('Nested', ['outer', 'inner'], [['inner', 'outer']]);
        const single = framed('Single', ['outer'], []);
        expect(comparePatterns(queryOf(nested), queryOf(single))).toBe('MORE_SPECIFIC');
        const v = verdicts([nested, single], workOf([[5, 30]]));
        expect([v.get('Nested'), v.get('Single')]).toEqual(['NOT_FOUND', 'TRUE']);
    });

    it('a chain of frames is MORE_GENERAL than the same chain with its ends stated apart: two frames of one span tell them apart', () => {
        const chain = framed('Chain', ['a', 'b', 'c'], [['a', 'b'], ['b', 'c']]);
        const plus = framed('ChainPlus', ['a', 'b', 'c'], [['a', 'b'], ['b', 'c'], ['a', 'c']]);
        expect(comparePatterns(queryOf(chain), queryOf(plus))).toBe('MORE_GENERAL');
        const v = verdicts([chain, plus], workOf([[5, 30], [5, 30]]));
        expect([v.get('Chain'), v.get('ChainPlus')]).toEqual(['TRUE', 'NOT_FOUND']);
    });

    it('RECOVERED patterns hold in the same works and a MORE_GENERAL one wherever the other holds, on 200 seeded pairs', () => {
        const pairs: [PatternDef, PatternDef, ReturnType<typeof comparePatterns>][] = [];
        for (let seed = 1; pairs.length < 60 && seed < 5_000; seed++) {
            const next = rng(130_000 + seed);
            const a = randomPattern(next, `A${pairs.length}`, { framesMax: 3, steps: [1, 2], roles: [1, 2] });
            const b = seed % 3 === 0 ? collapseFrames(a, `B${pairs.length}`) : seed % 3 === 1 ? relabel(next, a, `B${pairs.length}`) : specialise(next, a, `B${pairs.length}`);
            if (b === null || (a.frames ?? []).length < 2) continue;
            const [qa, qb] = [queryOfRule(ruleOf(a)), queryOfRule(ruleOf(b))];
            if (!qa.ok || !qb.ok) continue;
            const outcome = comparePatterns(qa.query, qb.query);
            if (outcome === 'RECOVERED' || outcome === 'MORE_GENERAL' || outcome === 'MORE_SPECIFIC') pairs.push([a, b, outcome]);
        }
        expect(pairs.length).toBe(60);
        let compared = 0;
        for (let w = 1; w <= 200; w++) {
            const work = randomWork(rng(140_000 + w), { framesMax: 3 });
            for (let g = 0; g < pairs.length; g += 10) {
                const group = pairs.slice(g, g + 10);
                const v = verdicts(group.flatMap(([a, b]) => [a, b]), work);
                for (const [a, b, outcome] of group) {
                    const [ta, tb] = [v.get(a.name) === 'TRUE', v.get(b.name) === 'TRUE'];
                    if (outcome === 'RECOVERED') expect([w, a.name, ta]).toEqual([w, a.name, tb]);
                    if (outcome === 'MORE_GENERAL' && tb) expect([w, a.name, ta]).toEqual([w, a.name, true]);
                    if (outcome === 'MORE_SPECIFIC' && ta) expect([w, b.name, tb]).toEqual([w, b.name, true]);
                    compared++;
                }
            }
        }
        expect(compared).toBe(200 * 60);
    });
});
