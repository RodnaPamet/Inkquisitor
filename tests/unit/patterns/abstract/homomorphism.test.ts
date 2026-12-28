/**
 * The bounded homomorphism search (Phase 8.1, ABSTRACT) against the definition, and the definition against the engine.
 *
 *   - FOUND exactly when a brute-force map exists, over 2,000 seeded pairs of small patterns (`bruteHomomorphism` closes
 *     the target's comparisons itself, so a query that forgot to close them disagrees on chains);
 *   - soundness against the ENGINE: on 200 seeded complete small works, a homomorphism src → dst and dst holding imply
 *     src holds (`evaluate`, the public API), and again with up to three frames, nested and of one span, in patterns and
 *     works alike (the engine answers INSIDE(f, f) false);
 *   - the bound: a pathological search answers UNDECIDED at a tiny cap, its nodes within the cap, and a shared budget
 *     stops it the same way.
 */
import { patternRule, type PatternDef, type WorkDissection } from '@/lib/patterns/input-shape';
import { findHomomorphism } from '@/lib/patterns/abstract/homomorphism';
import { entailed, queryOfRule, type PatternQuery } from '@/lib/patterns/abstract/query';
import { bruteHomomorphism, collapseFrames, randomPattern, randomWork, rng, ruleOf, specialise, verdicts } from '../../../helpers/pattern-queries';

function queryOf(def: PatternDef): PatternQuery | null {
    const r = queryOfRule(ruleOf(def));
    return r.ok ? r.query : null;
}

describe('the search finds a homomorphism exactly when the definition allows one', () => {
    it('agrees with brute force over 2,000 seeded pairs, half of them a pattern and a specialisation of it', () => {
        let compared = 0;
        let found = 0;
        for (let seed = 1; seed <= 2000; seed++) {
            const next = rng(seed);
            const a = randomPattern(next, 'A');
            const b = seed % 2 === 0 ? specialise(next, a, 'B') : randomPattern(next, 'B');
            const qa = queryOf(a);
            const qb = queryOf(b);
            if (qa === null || qb === null) continue;
            for (const [src, dst] of [
                [qa, qb],
                [qb, qa],
            ] as const) {
                const r = findHomomorphism(src, dst);
                expect([seed, r.status]).toEqual([seed, bruteHomomorphism(src, dst) ? 'FOUND' : 'NONE']);
                if (r.status === 'FOUND') found++;
                compared++;
            }
        }
        expect(compared).toBeGreaterThan(3500);
        expect(found).toBeGreaterThan(1000);
    });

    it('reads an order through a chain: a before c follows from a before b and b before c', () => {
        const chain = queryOf({
            name: 'Chain',
            roles: ['x'],
            steps: [
                { key: 'a', move: 'TEST', slots: { tester: 'x' } },
                { key: 'b', move: 'TEST', slots: { tester: 'x' } },
                { key: 'c', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'x' } },
            ],
            constraints: [
                { kind: 'BEFORE', a: 'a', b: 'b', order: 'TELLING' },
                { kind: 'BEFORE', a: 'b', b: 'c', order: 'TELLING' },
            ],
        })!;
        const ends = queryOf({
            name: 'Ends',
            roles: ['x'],
            steps: [
                { key: 'a', move: 'TEST', slots: { tester: 'x' } },
                { key: 'c', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'x' } },
            ],
            constraints: [{ kind: 'BEFORE', a: 'a', b: 'c', order: 'TELLING' }],
        })!;
        expect(findHomomorphism(ends, chain).status).toBe('FOUND');
        expect(findHomomorphism(chain, ends).status).toBe('NONE');
        const a = chain.vars.findIndex((v) => v.name === 's_a');
        const c = chain.vars.findIndex((v) => v.name === 's_c');
        expect(entailed(chain, 'BEFORE', a, c)).toBe(true);
    });

    it('matches a symmetric tie in either order, and a directed one only as written', () => {
        const tied = (tie: string, a: string, b: string) =>
            queryOf({ name: 'Tied', roles: ['p', 'q'], steps: [{ key: 's', move: 'TEST', slots: { tester: 'p', tested: 'q' } }], ties: [{ tie, a, b }] })!;
        expect(findHomomorphism(tied('KIN', 'p', 'q'), tied('KIN', 'q', 'p')).status).toBe('FOUND');
        expect(findHomomorphism(tied('GUIDANCE', 'p', 'q'), tied('GUIDANCE', 'q', 'p')).status).toBe('NONE');
    });
});

describe('a homomorphism is sound against the engine', () => {
    it('on 200 seeded complete works, src → dst found and dst holding imply src holds', () => {
        const pairs: [PatternDef, PatternDef][] = [];
        for (let seed = 1; pairs.length < 30; seed++) {
            const next = rng(10_000 + seed);
            const src = randomPattern(next, `Src${pairs.length}`);
            const dst = specialise(next, src, `Dst${pairs.length}`);
            const qs = queryOf(src);
            const qd = queryOf(dst);
            if (qs !== null && qd !== null && findHomomorphism(qs, qd).status === 'FOUND') pairs.push([src, dst]);
        }
        let dstHeld = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const v = verdicts(pairs.flat(), randomWork(rng(50_000 + seed)));
            for (const [src, dst] of pairs) {
                if (v.get(dst.name) !== 'TRUE') continue;
                dstHeld++;
                expect([seed, src.name, v.get(src.name)]).toEqual([seed, src.name, 'TRUE']);
            }
        }
        expect(dstHeld).toBeGreaterThan(100);
    });
});

describe('frames inside frames, as the engine reads INSIDE', () => {
    // The engine answers INSIDE(f, f) false for a frame f, and a span containment the closure derives between two frames
    // holds of two frames of one span that are one frame: patterns with up to three frames, some nested and some stated
    // inside each other, over works with frames of one span and frames nested in others.
    const FRAMED = { framesMax: 3 } as const;

    it('agrees with brute force over 1,000 seeded pairs of patterns with up to three frames', () => {
        let compared = 0;
        let framed = 0;
        for (let seed = 1; seed <= 1000; seed++) {
            const next = rng(70_000 + seed);
            const a = randomPattern(next, 'A', FRAMED);
            const b = seed % 2 === 0 ? specialise(next, a, 'B') : randomPattern(next, 'B', FRAMED);
            const qa = queryOf(a);
            const qb = queryOf(b);
            if (qa === null || qb === null) continue;
            if (qa.frames.length >= 2) framed++;
            for (const [src, dst] of [
                [qa, qb],
                [qb, qa],
            ] as const) {
                expect([seed, findHomomorphism(src, dst).status]).toEqual([seed, bruteHomomorphism(src, dst) ? 'FOUND' : 'NONE']);
                compared++;
            }
        }
        expect(compared).toBeGreaterThan(1500);
        expect(framed).toBeGreaterThan(150);
    });

    it('is sound against the engine: src → dst found and dst holding imply src holds, on 300 works with nested frames', () => {
        // Each pair: a framed pattern, and a specialisation of it or the same pattern with two of its frames folded into
        // one (`collapseFrames`), kept when the search finds src → dst.
        const pairs: [PatternDef, PatternDef][] = [];
        let folded = 0;
        for (let seed = 1; pairs.length < 40; seed++) {
            const next = rng(80_000 + seed);
            const src = randomPattern(next, `Src${pairs.length}`, { ...FRAMED, steps: [1, 2], roles: [1, 2] });
            if ((src.frames ?? []).length < 2) continue;
            const fold = seed % 2 === 0 ? collapseFrames(src, `Dst${pairs.length}`) : null;
            const dst = fold ?? specialise(next, src, `Dst${pairs.length}`);
            const qs = queryOf(src);
            const qd = queryOf(dst);
            if (qs !== null && qd !== null && findHomomorphism(qs, qd).status === 'FOUND') {
                pairs.push([src, dst]);
                if (fold !== null) folded++;
            }
        }
        expect(folded).toBeGreaterThan(5);
        let dstHeld = 0;
        // Ten pairs a program, within the engine's program bound.
        const groups = Array.from({ length: pairs.length / 10 }, (_, g) => pairs.slice(g * 10, g * 10 + 10));
        for (let seed = 1; seed <= 300; seed++) {
            const work = randomWork(rng(90_000 + seed), FRAMED);
            for (const group of groups) {
                const v = verdicts(group.flat(), work);
                for (const [src, dst] of group) {
                    if (v.get(dst.name) !== 'TRUE') continue;
                    dstHeld++;
                    expect([seed, src.name, v.get(src.name)]).toEqual([seed, src.name, 'TRUE']);
                }
            }
        }
        expect(dstHeld).toBeGreaterThan(40);
    });

    it('never maps two frames, one stated inside the other, onto one frame', () => {
        const steps: PatternDef['steps'] = [
            { key: 'one', move: 'TEST', slots: { tester: 'teller' } },
            { key: 'two', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'teller' } },
        ];
        const nested: PatternDef = { name: 'Nested', roles: ['teller'], steps, frames: [{ key: 'outer', teller: 'teller' }, { key: 'inner', teller: 'teller' }], constraints: [{ kind: 'INSIDE', item: 'inner', frame: 'outer' }] };
        const single: PatternDef = { name: 'Single', roles: ['teller'], steps, frames: [{ key: 'outer', teller: 'teller' }] };
        expect(findHomomorphism(queryOf(nested)!, queryOf(single)!).status).toBe('NONE');
        expect(findHomomorphism(queryOf(single)!, queryOf(nested)!).status).toBe('FOUND');
        // And the engine agrees: one frame in the work holds Single and not Nested.
        const work: WorkDissection = {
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
            frames: [{ key: 'f1', teller: 'e1', listeners: [], opens: { unit: 'u1', offset: 5 }, closes: { unit: 'u1', offset: 30 } }],
            storyOrder: [],
        };
        const v = verdicts([nested, single], work);
        expect([v.get('Nested'), v.get('Single')]).toEqual(['NOT_FOUND', 'TRUE']);
    });
});

describe('the search is bounded', () => {
    /** Steps of one move, each filled by its own role: every source step may land on every target step. */
    const fan = (name: string, n: number): PatternQuery => {
        const roles = Array.from({ length: n }, (_, i) => `r${i}`);
        const def: PatternDef = { name, roles, steps: roles.map((r, i) => ({ key: `s${i}`, move: 'TEST', slots: { tester: r } })) };
        if (!patternRule(def).ok) throw new Error('the fan pattern is malformed');
        return queryOf(def)!;
    };

    it('answers UNDECIDED at a tiny cap, its nodes within the cap', () => {
        // A target with one step more than the source, and an order the source asks that the target never gives: every
        // assignment is tried before NONE, so a small cap stops it first.
        const src = queryOf({
            name: 'Ordered',
            roles: ['a', 'b', 'c', 'd'],
            steps: ['a', 'b', 'c', 'd'].map((r, i) => ({ key: `s${i}`, move: 'TEST', slots: { tester: r } })),
            constraints: [{ kind: 'BEFORE', a: 's0', b: 's3', order: 'TELLING' }],
        })!;
        const dst = fan('Fan', 4);
        expect(findHomomorphism(src, dst).status).toBe('NONE');
        const r = findHomomorphism(src, dst, { nodesMax: 3 });
        expect(r.status).toBe('UNDECIDED');
        expect(r.nodes).toBeLessThanOrEqual(3);
    });

    it('stops when a shared budget runs out, and says so', () => {
        const budget = { remaining: 2 };
        // No target step of the move at all: NONE at once, spending nothing.
        const other = queryOf({ name: 'Other', roles: ['a'], steps: [{ key: 'x', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'a' } }] })!;
        expect(findHomomorphism(fan('Src', 4), other, { budget })).toEqual({ status: 'NONE', nodes: 0 });
        const ordered = queryOf({
            name: 'Ordered',
            roles: ['a', 'b', 'c', 'd'],
            steps: ['a', 'b', 'c', 'd'].map((role, i) => ({ key: `s${i}`, move: 'TEST', slots: { tester: role } })),
            constraints: [{ kind: 'BEFORE', a: 's0', b: 's3', order: 'TELLING' }],
        })!;
        expect(findHomomorphism(ordered, fan('Big', 4), { budget })).toMatchObject({ status: 'UNDECIDED', exhausted: true });
        expect(budget.remaining).toBe(0);
    });
});
