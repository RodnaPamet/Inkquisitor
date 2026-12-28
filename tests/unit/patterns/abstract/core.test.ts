/**
 * Minimisation (Phase 8.1, ABSTRACT) against the definition of a core: on seeded small patterns the core is equivalent
 * to the pattern (homomorphisms both ways, by brute force), has the fewest units any equivalent sub-pattern has (every
 * subset of units tried), is a fixed point, and does not depend on how the pattern was written. A core written back as
 * a pattern (`patternDefOfQuery`) reads back as the same query, an undecided search keeps its unit, and the core
 * written back holds in exactly the works its pattern holds in, by the ENGINE, frames inside frames among them.
 */
import { patternRule, type PatternDef } from '@/lib/patterns/input-shape';
import { canonicalForm } from '@/lib/patterns/abstract/canonical';
import { minimiseToCore, patternDefOfQuery } from '@/lib/patterns/abstract/core';
import { queryOfRule, removeUnit, type PatternQuery } from '@/lib/patterns/abstract/query';
import { bruteHomomorphism, bruteIsomorphic, randomPattern, randomWork, relabel, rng, ruleOf, specialise, verdicts } from '../../../helpers/pattern-queries';

function queryOf(def: PatternDef): PatternQuery | null {
    const r = queryOfRule(ruleOf(def));
    return r.ok ? r.query : null;
}

/** The fewest units of any sub-pattern equivalent to q, by trying every subset of units to remove. */
function bruteCoreUnits(q: PatternQuery): number {
    const anchors = q.units.map((u) => q.vars[u.anchor].name);
    let best = q.units.length;
    for (let mask = 1; mask < 1 << anchors.length; mask++) {
        let sub = q;
        for (let i = 0; i < anchors.length; i++) {
            if ((mask & (1 << i)) === 0) continue;
            const at = sub.units.findIndex((u) => sub.vars[u.anchor].name === anchors[i]);
            if (at >= 0) sub = removeUnit(sub, at);
        }
        if (sub.units.length < best && bruteHomomorphism(q, sub)) best = sub.units.length;
    }
    return best;
}

/** A pattern with a redundant copy of part of itself, so its core is strictly smaller (seeds tried until one reads). */
function redundant(seed: number): PatternDef {
    for (let k = 0; ; k++) {
        const next = rng(seed * 1_000 + k);
        const base = randomPattern(next, 'Base', { steps: [1, 2], roles: [1, 2] });
        const copy = base.steps.map((s, i) => ({ key: `copy${i}`, move: s.move, slots: Object.fromEntries(Object.keys(s.slots).map((slot) => [slot, `${s.slots[slot]}2`])) }));
        const roles2 = [...new Set(copy.flatMap((s) => Object.values(s.slots)))];
        const def: PatternDef = { ...base, name: 'Redundant', roles: [...base.roles, ...roles2], steps: [...base.steps, ...copy] };
        const rule = patternRule(def);
        if (rule.ok && queryOfRule(rule.rule).ok) return def;
    }
}

describe('minimisation reaches the core', () => {
    it('on 400 seeded patterns: equivalent, as small as brute force allows, and a fixed point', () => {
        let shrank = 0;
        for (let seed = 1; seed <= 400; seed++) {
            const def = seed % 3 === 0 ? redundant(seed) : seed % 3 === 1 ? specialise(rng(seed), randomPattern(rng(seed), 'P'), 'S') : randomPattern(rng(seed), 'P', { steps: [2, 4] });
            const q = queryOf(def);
            if (q === null) continue;
            const core = minimiseToCore(q);
            expect(core.undecided).toBe(0);
            expect([seed, bruteHomomorphism(q, core.query), bruteHomomorphism(core.query, q)]).toEqual([seed, true, true]);
            expect([seed, core.query.units.length]).toEqual([seed, bruteCoreUnits(q)]);
            expect(core.removed).toBe(q.units.length - core.query.units.length);
            expect(minimiseToCore(core.query).removed).toBe(0);
            if (core.removed > 0) shrank++;
        }
        expect(shrank).toBeGreaterThan(100);
    });

    it('a pattern and a relabelling of it reach isomorphic cores', () => {
        for (let seed = 1; seed <= 300; seed++) {
            const def = redundant(seed);
            const q = queryOf(def)!;
            const r = queryOf(relabel(rng(seed + 7), def));
            expect(r).not.toBeNull();
            if (r === null) continue;
            const a = minimiseToCore(q).query;
            const b = minimiseToCore(r).query;
            expect([seed, bruteIsomorphic(a, b)]).toEqual([seed, true]);
            const ha = canonicalForm(a);
            const hb = canonicalForm(b);
            expect(ha.status).toBe('CANONICAL');
            expect([seed, ha.status === 'CANONICAL' && hb.status === 'CANONICAL' && ha.hash === hb.hash]).toEqual([seed, true]);
        }
    });

    it('drops a copied step and the role only it used', () => {
        const def: PatternDef = {
            name: 'Twice',
            roles: ['hero', 'other'],
            steps: [
                { key: 'first', move: 'TEST', slots: { tester: 'hero', tested: 'hero' } },
                { key: 'again', move: 'TEST', slots: { tester: 'other' } },
            ],
        };
        const core = minimiseToCore(queryOf(def)!);
        expect(core.removed).toBe(1);
        expect(core.query.vars.map((v) => v.name)).toEqual(['r_hero', 's_first']);
    });

    it('keeps a unit whose search is undecided, and says so', () => {
        const core = minimiseToCore(queryOf(redundant(3))!, { nodesMax: 0 });
        expect(core.removed).toBe(0);
        expect(core.undecided).toBeGreaterThan(0);
    });

    it('stops when a shared budget runs out, and says so', () => {
        const budget = { remaining: 1 };
        const core = minimiseToCore(queryOf(redundant(5))!, { budget });
        expect(core.exhausted).toBe(true);
        expect(budget.remaining).toBe(0);
    });
});

describe('a core written back as a pattern', () => {
    it('reads back as the same query on 400 seeded patterns', () => {
        for (let seed = 1; seed <= 400; seed++) {
            const def = seed % 2 === 0 ? redundant(seed) : specialise(rng(seed), randomPattern(rng(seed), 'P'), 'S');
            const q = queryOf(def);
            if (q === null) continue;
            const core = minimiseToCore(q).query;
            const back = patternDefOfQuery(core, def, 'Core');
            const rule = patternRule(back);
            expect([seed, rule.ok]).toEqual([seed, true]);
            if (!rule.ok) continue;
            const again = queryOfRule(rule.rule);
            expect(again.ok).toBe(true);
            if (!again.ok) continue;
            expect([seed, bruteIsomorphic(core, again.query)]).toEqual([seed, true]);
        }
    });

    it('keeps the roles in the original order and writes the reduced orders only', () => {
        const def: PatternDef = {
            name: 'Ordered',
            roles: ['z', 'a'],
            steps: [
                { key: 'one', move: 'TEST', slots: { tester: 'z', tested: 'a' } },
                { key: 'two', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'a', recognised: 'z' } },
                { key: 'three', move: 'DISGUISE', slots: { disguiser: 'z' } },
            ],
            constraints: [
                { kind: 'BEFORE', a: 'one', b: 'two', order: 'TELLING' },
                { kind: 'BEFORE', a: 'two', b: 'three', order: 'TELLING' },
                { kind: 'BEFORE', a: 'one', b: 'three', order: 'TELLING' },
                { kind: 'DISTINCT', a: 'z', b: 'a' },
            ],
        };
        const back = patternDefOfQuery(queryOf(def)!, def, 'Back');
        expect(back.roles).toEqual(['z', 'a']);
        expect(back.steps.map((s) => s.key)).toEqual(['one', 'two', 'three']);
        expect(back.constraints).toEqual([
            { kind: 'BEFORE', a: 'one', b: 'two', order: 'TELLING' },
            { kind: 'BEFORE', a: 'two', b: 'three', order: 'TELLING' },
            { kind: 'DISTINCT', a: 'a', b: 'z' },
        ]);
    });
});

describe('the core holds where its pattern holds, by the engine', () => {
    // Patterns with up to three frames, nested and stated inside each other, and their cores written back as patterns,
    // evaluated over seeded works whose frames are nested and of one span: an INSIDE between frames is the engine's (a
    // frame is never inside itself), so a core that dropped a frame it could not drop would hold where its pattern
    // does not.
    it('on 150 seeded patterns over 60 works each, and reads back as the same query', () => {
        let shrank = 0;
        let checked = 0;
        const works = Array.from({ length: 60 }, (_, i) => randomWork(rng(120_000 + i), { framesMax: 3 }));
        for (let seed = 1; seed <= 150; seed++) {
            const next = rng(110_000 + seed);
            const base = randomPattern(next, 'P', { framesMax: 3, frameChance: 1 });
            const def = seed % 2 === 0 ? specialise(next, base, 'P') : base;
            const q = queryOf(def);
            if (q === null) continue;
            const core = minimiseToCore(q);
            expect(core.undecided).toBe(0);
            const back = patternDefOfQuery(core.query, def, 'Core');
            const rule = patternRule(back);
            expect([seed, rule.ok]).toEqual([seed, true]);
            const again = rule.ok ? queryOfRule(rule.rule) : null;
            expect([seed, again !== null && again.ok && bruteIsomorphic(core.query, again.query)]).toEqual([seed, true]);
            for (const [w, work] of works.entries()) {
                const v = verdicts([def, back], work);
                expect([seed, w, v.get('Core') === 'TRUE']).toEqual([seed, w, v.get(def.name) === 'TRUE']);
            }
            if (core.removed > 0) shrank++;
            checked++;
        }
        expect(checked).toBeGreaterThan(100);
        expect(shrank).toBeGreaterThan(20);
    });

    it('keeps both frames of a pattern that states one inside the other, even where a frame of the other could stand in', () => {
        const steps: PatternDef['steps'] = [
            { key: 'one', move: 'TEST', slots: { tester: 'teller' } },
            { key: 'two', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'teller' } },
        ];
        const nested: PatternDef = { name: 'Nested', roles: ['teller'], steps, frames: [{ key: 'outer', teller: 'teller' }, { key: 'inner', teller: 'teller' }], constraints: [{ kind: 'INSIDE', item: 'inner', frame: 'outer' }] };
        const core = minimiseToCore(queryOf(nested)!);
        expect(core.removed).toBe(0);
        expect(core.query.frames).toHaveLength(2);
        expect(patternDefOfQuery(core.query, nested, 'Core').constraints).toEqual([{ kind: 'INSIDE', item: 'inner', frame: 'outer' }]);
    });
});
