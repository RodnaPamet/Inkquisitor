/**
 * The canonical form (Phase 8.1, ABSTRACT): one hash for every way of writing a pattern, and different hashes for
 * patterns that are not the same. Checked against brute-force isomorphism (every bijection per domain) on seeded small
 * patterns, a symmetric tie's ends written in either order included, and bounded.
 */
import type { PatternDef } from '@/lib/patterns/input-shape';
import { canonicalForm } from '@/lib/patterns/abstract/canonical';
import { assemble, queryOfRule, type PatternQuery } from '@/lib/patterns/abstract/query';
import { bruteIsomorphic, randomPattern, relabel, rng, ruleOf, specialise } from '../../../helpers/pattern-queries';

/**
 * Steps of one move whose DISTINCT pairs form the given cycles, its variables named in the order `names` gives. Every
 * step has two DISTINCT neighbours, so colour refinement leaves them all in one cell whatever the cycles are: the
 * individualisation has to try each member, since one in a three-cycle and one in a four-cycle are not alike.
 */
function cycles(names: readonly string[], lengths: readonly number[]): PatternQuery {
    const domains = new Map(names.map((n) => [n, 'occ' as const]));
    const atoms = names.map((n) => ({ rel: 'Occ', args: [{ v: n }, { c: 'TEST' }] }));
    const distinct: [string, string][] = [];
    let at = 0;
    for (const length of lengths) {
        for (let i = 0; i < length; i++) distinct.push([names[at + i], names[at + ((i + 1) % length)]]);
        at += length;
    }
    return assemble({ domains, atoms, before: [], story: [], inside: [], distinct });
}

function queryOf(def: PatternDef): PatternQuery | null {
    const r = queryOfRule(ruleOf(def));
    return r.ok ? r.query : null;
}

function hashOf(q: PatternQuery): string {
    const c = canonicalForm(q);
    if (c.status !== 'CANONICAL') throw new Error('not canonicalised within the default bound');
    return c.hash;
}

describe('one hash for every way of writing a pattern', () => {
    it('does not move when roles, steps and frames are renamed and every list is reordered, on 1,000 seeds', () => {
        for (let seed = 1; seed <= 1000; seed++) {
            const def = randomPattern(rng(seed), 'P', { steps: [1, 4] });
            const a = queryOf(def);
            if (a === null) continue;
            const b = queryOf(relabel(rng(seed + 99), def));
            expect(b).not.toBeNull();
            expect([seed, hashOf(a)]).toEqual([seed, hashOf(b!)]);
        }
    });

    it('does not move when a symmetric tie is written from its other end, and does for a directed one', () => {
        const tied = (tie: string, a: string, b: string): PatternQuery =>
            queryOf({ name: 'Tied', roles: ['p', 'q'], steps: [{ key: 's', move: 'TEST', slots: { tester: 'p' } }], ties: [{ tie, a, b }] })!;
        expect(hashOf(tied('KIN', 'p', 'q'))).toBe(hashOf(tied('KIN', 'q', 'p')));
        expect(hashOf(tied('GUIDANCE', 'p', 'q'))).not.toBe(hashOf(tied('GUIDANCE', 'q', 'p')));
    });

    it('does not move for patterns with up to three frames, nested and stated inside each other, on 500 seeds', () => {
        let framed = 0;
        for (let seed = 1; seed <= 500; seed++) {
            const def = randomPattern(rng(150_000 + seed), 'P', { framesMax: 3 });
            const a = queryOf(def);
            if (a === null) continue;
            if (a.frames.length >= 2) framed++;
            const b = queryOf(relabel(rng(seed + 7), def));
            expect([seed, b !== null && hashOf(a) === hashOf(b)]).toEqual([seed, true]);
        }
        expect(framed).toBeGreaterThan(100);
    });

    it('is sha256 over the canonical JSON, named with its version', () => {
        expect(hashOf(queryOf(randomPattern(rng(1), 'P'))!)).toMatch(/^sha256:[0-9a-f]{64}$/);
    });
});

describe('equal hashes exactly when the patterns are isomorphic', () => {
    it('agrees with brute-force isomorphism over 1,500 seeded pairs', () => {
        let equal = 0;
        let compared = 0;
        for (let seed = 1; seed <= 1500; seed++) {
            const next = rng(20_000 + seed);
            const a = randomPattern(next, 'A', { steps: [1, 3], roles: [1, 3] });
            const kind = seed % 3;
            const b = kind === 0 ? relabel(next, a) : kind === 1 ? specialise(next, a) : randomPattern(next, 'B', { steps: [1, 3], roles: [1, 3] });
            const qa = queryOf(a);
            const qb = queryOf(b);
            if (qa === null || qb === null) continue;
            const same = hashOf(qa) === hashOf(qb);
            expect([seed, same]).toEqual([seed, bruteIsomorphic(qa, qb)]);
            if (same) equal++;
            compared++;
        }
        expect(compared).toBeGreaterThan(1300);
        expect(equal).toBeGreaterThan(400);
    });

    it('orders a pattern whose roles refinement leaves in one cell the same whichever way it is written', () => {
        // Two steps of one move whose fillers cross: in the crossed pattern both roles, and both steps, keep one colour
        // after refinement, so only trying each member of a cell orders them, and the same pattern written in the other
        // order must reach the same least leaf.
        const crossed: PatternDef = {
            name: 'Crossed',
            roles: ['a', 'b'],
            steps: [
                { key: 'x', move: 'TEST', slots: { tester: 'a', tested: 'b' } },
                { key: 'y', move: 'TEST', slots: { tester: 'b', tested: 'a' } },
            ],
        };
        const parallel: PatternDef = {
            name: 'Parallel',
            roles: ['a', 'b'],
            steps: [
                { key: 'x', move: 'TEST', slots: { tester: 'a', tested: 'b' } },
                { key: 'y', move: 'TEST', slots: { tester: 'a', tested: 'b' } },
            ],
        };
        const qc = queryOf(crossed)!;
        const qp = queryOf(parallel)!;
        expect(bruteIsomorphic(qc, qp)).toBe(false);
        expect(hashOf(qc)).not.toBe(hashOf(qp));
        expect(hashOf(qc)).toBe(hashOf(queryOf({ ...crossed, steps: [...crossed.steps].reverse() })!));
    });
});

describe('a pattern one constraint away is another hash', () => {
    // Each pair differs by exactly ONE stated constraint of one kind, so a hash that left a kind of constraint out of
    // its encoding would call the two the same (independent random pairs almost never differ by one constraint alone).
    type Kind = 'TELLING' | 'STORY' | 'DISTINCT' | 'INSIDE_STEP' | 'INSIDE_FRAME';
    /** The pattern with one more constraint of the kind, or null when it has nothing to state it over. */
    function withOne(def: PatternDef, kind: Kind, pick: number): PatternDef | null {
        const steps = def.steps.map((x) => x.key);
        const frames = (def.frames ?? []).map((f) => f.key);
        const pairs = <T,>(xs: readonly T[]) => xs.flatMap((x, i) => xs.filter((_, j) => j !== i).map((y) => [x, y] as const));
        const choose = <T,>(xs: readonly T[]) => (xs.length === 0 ? null : xs[pick % xs.length]);
        const add = (k: NonNullable<PatternDef['constraints']>[number]): PatternDef => ({ ...def, name: 'One', constraints: [...(def.constraints ?? []), k] });
        switch (kind) {
            case 'TELLING':
            case 'STORY': {
                const p = choose(pairs(steps));
                return p === null ? null : add({ kind: 'BEFORE', a: p[0], b: p[1], order: kind });
            }
            case 'DISTINCT': {
                const p = choose(pairs(def.roles));
                return p === null ? null : add({ kind: 'DISTINCT', a: p[0], b: p[1] });
            }
            case 'INSIDE_STEP': {
                const p = choose(steps.flatMap((x) => frames.map((f) => [x, f] as const)));
                return p === null ? null : add({ kind: 'INSIDE', item: p[0], frame: p[1] });
            }
            case 'INSIDE_FRAME': {
                const p = choose(pairs(frames));
                return p === null ? null : add({ kind: 'INSIDE', item: p[0], frame: p[1] });
            }
        }
    }

    it.each<Kind>(['TELLING', 'STORY', 'DISTINCT', 'INSIDE_STEP', 'INSIDE_FRAME'])('a %s constraint more is a different hash, unless the pattern already held it', (kind) => {
        let differed = 0;
        for (let seed = 1; seed <= 400; seed++) {
            const def = randomPattern(rng(160_000 + seed), 'P', { framesMax: 3, steps: [2, 4], roles: [2, 4], constraints: 1 });
            const one = withOne(def, kind, seed);
            const [a, b] = [queryOf(def), one === null ? null : queryOf(one)];
            if (a === null || b === null) continue;
            const iso = bruteIsomorphic(a, b);
            expect([seed, hashOf(a) === hashOf(b)]).toEqual([seed, iso]);
            if (!iso) differed++;
        }
        expect(differed).toBeGreaterThan(40);
    });
});

describe('a cell colour refinement cannot split', () => {
    const names = ['sa', 'sb', 'sc', 'sd', 'se', 'sf', 'sg'];

    it('gives one hash for a three-cycle and a four-cycle however the steps are named, on 60 namings', () => {
        const base = cycles(names, [3, 4]);
        const hash = hashOf(base);
        for (let seed = 1; seed <= 60; seed++) {
            const next = rng(90_000 + seed);
            const order = [...names];
            for (let i = order.length - 1; i > 0; i--) {
                const j = Math.floor(next() * (i + 1));
                [order[i], order[j]] = [order[j], order[i]];
            }
            const renamed = cycles(order, [3, 4]);
            expect(bruteIsomorphic(base, renamed)).toBe(true);
            expect([seed, hashOf(renamed)]).toEqual([seed, hash]);
        }
    });

    it('tells a three-cycle and a four-cycle from a seven-cycle, which refinement alone cannot', () => {
        expect(bruteIsomorphic(cycles(names, [3, 4]), cycles(names, [7]))).toBe(false);
        expect(hashOf(cycles(names, [3, 4]))).not.toBe(hashOf(cycles(names, [7])));
    });
});

describe('the canonical form is bounded', () => {
    it('answers NOT_CANONICALISED at a tiny cap, and spends a shared budget', () => {
        const q = queryOf({ name: 'Fan', roles: ['a', 'b', 'c'], steps: ['a', 'b', 'c'].map((r, i) => ({ key: `s${i}`, move: 'TEST', slots: { tester: r } })) })!;
        expect(canonicalForm(q, { nodesMax: 2 })).toMatchObject({ status: 'NOT_CANONICALISED' });
        const budget = { remaining: 1 };
        expect(canonicalForm(q, { budget }).status).toBe('NOT_CANONICALISED');
        expect(budget.remaining).toBe(0);
        const full = canonicalForm(q);
        expect(full.status).toBe('CANONICAL');
        expect(full.nodes).toBeLessThanOrEqual(64);
    });
});
