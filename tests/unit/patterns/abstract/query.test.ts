/**
 * A pattern rule read as a query (Phase 8.1, ABSTRACT): what it holds (closed orders, SAME merged, a tie's ends
 * DISTINCT, an INSIDE between frames as the engine reads it), what it refuses and in which order, what removing a unit
 * leaves, and that a relabelled pattern reads as an isomorphic query.
 */
import type { BodyItem, Rule } from '@/lib/tensor-logic';
import type { PatternDef } from '@/lib/patterns/input-shape';
import { entailed, frameSpansWritable, queryOfRule, removeUnit, type PatternQuery } from '@/lib/patterns/abstract/query';
import { bruteIsomorphic, randomPattern, relabel, rng, ruleOf } from '../../../helpers/pattern-queries';

const THREE: PatternDef = {
    name: 'Three',
    roles: ['hero', 'host'],
    steps: [
        { key: 'arrive', move: 'TEST', slots: { tester: 'host', tested: 'hero' } },
        { key: 'mark', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'host', recognised: 'hero' } },
        { key: 'leave', move: 'DISGUISE', slots: { disguiser: 'hero' } },
    ],
    ties: [{ tie: 'GUIDANCE', a: 'host', b: 'hero', at: 'mark' }],
    constraints: [
        { kind: 'BEFORE', a: 'arrive', b: 'mark', order: 'TELLING' },
        { kind: 'AFTER', a: 'leave', b: 'mark', order: 'TELLING' },
    ],
};

function read(def: PatternDef): PatternQuery {
    const r = queryOfRule(ruleOf(def));
    if (!r.ok) throw new Error(`refused: ${r.reason}`);
    return r.query;
}

const v = (q: PatternQuery, name: string) => {
    const i = q.vars.findIndex((x) => x.name === name);
    if (i < 0) throw new Error(`no variable ${name}`);
    return i;
};

/** A rule with its body changed. */
const withBody = (rule: Rule, body: (items: readonly BodyItem[]) => BodyItem[]): Rule => ({ ...rule, body: body(rule.body) });

describe('a rule read as a query', () => {
    it('closes the telling order and reads AFTER as BEFORE the other way round', () => {
        const q = read(THREE);
        expect(entailed(q, 'BEFORE', v(q, 's_arrive'), v(q, 's_mark'))).toBe(true);
        expect(entailed(q, 'BEFORE', v(q, 's_mark'), v(q, 's_leave'))).toBe(true);
        expect(entailed(q, 'BEFORE', v(q, 's_arrive'), v(q, 's_leave'))).toBe(true);
        expect(entailed(q, 'BEFORE', v(q, 's_leave'), v(q, 's_arrive'))).toBe(false);
    });

    it('reads the ends of every tie as distinct, a directed one too', () => {
        const q = read(THREE);
        expect(entailed(q, 'DISTINCT', v(q, 'r_host'), v(q, 'r_hero'))).toBe(true);
        expect(entailed(q, 'DISTINCT', v(q, 'r_hero'), v(q, 'r_host'))).toBe(true);
    });

    it('merges SAME into the variable of least name, and refuses a tie whose ends it made one', () => {
        const merged = read({ ...THREE, ties: [], constraints: [{ kind: 'SAME', a: 'hero', b: 'host' }] });
        expect(merged.vars.map((x) => x.name)).toEqual(['r_hero', 's_arrive', 's_leave', 's_mark']);
        expect(queryOfRule(ruleOf({ ...THREE, constraints: [{ kind: 'SAME', a: 'hero', b: 'host' }] }))).toEqual({ ok: false, reason: 'CONTRADICTORY' });
    });

    it('refuses an order that runs both ways, or a role distinct from the one SAME made it', () => {
        const cycle: PatternDef = { ...THREE, ties: [], constraints: [{ kind: 'BEFORE', a: 'arrive', b: 'mark', order: 'TELLING' }, { kind: 'BEFORE', a: 'mark', b: 'arrive', order: 'TELLING' }] };
        expect(queryOfRule(ruleOf(cycle))).toEqual({ ok: false, reason: 'CONTRADICTORY' });
        const story: PatternDef = { ...THREE, ties: [], constraints: [{ kind: 'BEFORE', a: 'arrive', b: 'mark', order: 'STORY' }, { kind: 'AFTER', a: 'arrive', b: 'mark', order: 'STORY' }] };
        expect(queryOfRule(ruleOf(story))).toEqual({ ok: false, reason: 'CONTRADICTORY' });
        const both: PatternDef = { ...THREE, ties: [], constraints: [{ kind: 'SAME', a: 'hero', b: 'host' }, { kind: 'DISTINCT', a: 'hero', b: 'host' }] };
        expect(queryOfRule(ruleOf(both))).toEqual({ ok: false, reason: 'CONTRADICTORY' });
    });

    it('refuses what a pattern never writes, before a stray constant, before a contradiction', () => {
        const rule = ruleOf(THREE);
        const not = withBody(rule, (b) => [...b, { kind: 'NOT', items: [{ kind: 'ATOM', rel: 'Occ', args: [{ var: 's_arrive' }, { const: 'DEPART' }] }] }]);
        expect(queryOfRule(not)).toEqual({ ok: false, reason: 'UNSUPPORTED_ITEM' });
        const storyAtom = withBody(rule, (b) => [...b, { kind: 'ATOM', rel: 'StoryBefore', args: [{ var: 's_arrive' }, { var: 's_mark' }] }]);
        expect(queryOfRule(storyAtom)).toEqual({ ok: false, reason: 'UNSUPPORTED_ITEM' });
        const storyCompare = withBody(rule, (b) => [...b, { kind: 'BEFORE', a: 's_arrive', b: 's_mark', order: 'STORY' }]);
        expect(queryOfRule(storyCompare)).toEqual({ ok: false, reason: 'UNSUPPORTED_ITEM' });
        const unbound = withBody(rule, (b) => [...b, { kind: 'DISTINCT', a: 'r_hero', b: 'r_nobody' }]);
        expect(queryOfRule(unbound)).toEqual({ ok: false, reason: 'UNSUPPORTED_ITEM' });
        const twice = withBody(rule, (b) => [...b, { kind: 'ATOM', rel: 'Arg_tester', args: [{ var: 's_arrive' }, { var: 'r_hero' }] }]);
        expect(queryOfRule(twice)).toEqual({ ok: false, reason: 'UNSUPPORTED_ITEM' });
        const stray = withBody(rule, (b) => [...b, { kind: 'ATOM', rel: 'Arg_tested', args: [{ var: 's_mark' }, { const: 'someone' }] }]);
        expect(queryOfRule(stray)).toEqual({ ok: false, reason: 'CONSTANT_OUTSIDE_CODES' });
        const twoMoves = withBody(rule, (b) => [...b, { kind: 'ATOM', rel: 'Occ', args: [{ var: 's_arrive' }, { const: 'DEPART' }] }]);
        expect(queryOfRule(twoMoves)).toEqual({ ok: false, reason: 'CONTRADICTORY' });
        const strayAndTwo = withBody(twoMoves, (b) => [...b, { kind: 'ATOM', rel: 'Arg_tested', args: [{ var: 's_mark' }, { const: 'someone' }] }]);
        expect(queryOfRule(strayAndTwo)).toEqual({ ok: false, reason: 'CONSTANT_OUTSIDE_CODES' });
    });

    it('a relabelled, reordered pattern reads as an isomorphic query, on 500 seeds', () => {
        for (let seed = 1; seed <= 500; seed++) {
            const def = randomPattern(rng(seed), 'P');
            const a = queryOfRule(ruleOf(def));
            const b = queryOfRule(ruleOf(relabel(rng(seed + 1), def)));
            expect([seed, a.ok, b.ok]).toEqual([seed, a.ok, a.ok]);
            if (a.ok && b.ok) expect([seed, bruteIsomorphic(a.query, b.query)]).toEqual([seed, true]);
        }
    });
});

describe('removing a unit', () => {
    it('drops a step, the tie statement placed at it, and the variables nothing else names', () => {
        const q = read(THREE);
        const mark = q.units.findIndex((u) => u.kind === 'STEP' && q.vars[u.anchor].name === 's_mark');
        const r = removeUnit(q, mark);
        expect(r.vars.map((x) => x.name)).toEqual(['r_hero', 'r_host', 's_arrive', 's_leave', 't_0']);
        expect(r.atoms.some((a) => a.rel === 'TieAt')).toBe(false);
        expect(r.ties).toEqual([expect.objectContaining({ code: 'GUIDANCE', at: null })]);
        // The closed order survives the cut: arrive is still before leave.
        expect(entailed(r, 'BEFORE', v(r, 's_arrive'), v(r, 's_leave'))).toBe(true);
    });

    it('drops a role only the removed unit named', () => {
        const q = read({ ...THREE, roles: ['hero', 'host', 'guest'], steps: [...THREE.steps, { key: 'visit', move: 'TEST', slots: { tester: 'guest' } }] });
        const visit = q.units.findIndex((u) => u.kind === 'STEP' && q.vars[u.anchor].name === 's_visit');
        expect(removeUnit(q, visit).vars.some((x) => x.name === 'r_guest')).toBe(false);
    });
});

/** Steps told by one teller, and frames of it: `inside` names [item, frame] pairs. */
function framed(name: string, frames: readonly string[], inside: readonly (readonly [string, string])[]): PatternDef {
    return {
        name,
        roles: ['teller'],
        steps: [
            { key: 'one', move: 'TEST', slots: { tester: 'teller' } },
            { key: 'two', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'teller' } },
        ],
        frames: frames.map((key) => ({ key, teller: 'teller' })),
        constraints: inside.map(([item, frame]) => ({ kind: 'INSIDE' as const, item, frame })),
    };
}

describe('an INSIDE between frames, as the engine reads it', () => {
    it('holds its span containment and its two frames DISTINCT: never a frame inside itself', () => {
        const q = read(framed('Nested', ['outer', 'inner'], [['inner', 'outer']]));
        const [inner, outer] = [v(q, 'f_inner'), v(q, 'f_outer')];
        expect(entailed(q, 'INSIDE', inner, outer)).toBe(true);
        expect(entailed(q, 'DISTINCT', inner, outer)).toBe(true);
        expect(entailed(q, 'INSIDE', outer, outer)).toBe(false);
        expect(entailed(q, 'INSIDE', outer, inner)).toBe(false);
    });

    it('a containment the closure derives between frames carries no DISTINCT: two frames of one span may be one', () => {
        // INSIDE(a, b) and INSIDE(b, c) hold of a frame a, another b of its span, and a itself as c.
        const q = read(framed('Chain', ['a', 'b', 'c'], [['a', 'b'], ['b', 'c']]));
        const [a, c] = [v(q, 'f_a'), v(q, 'f_c')];
        expect(q.inside).toContainEqual([a, c]);
        expect(entailed(q, 'DISTINCT', a, c)).toBe(false);
        expect(entailed(q, 'INSIDE', a, c)).toBe(false);
        const stated = read(framed('ChainPlus', ['a', 'b', 'c'], [['a', 'b'], ['b', 'c'], ['a', 'c']]));
        expect(entailed(stated, 'INSIDE', v(stated, 'f_a'), v(stated, 'f_c'))).toBe(true);
    });

    it('frames of one span stated inside each other are two frames, not a contradiction', () => {
        const q = read(framed('Equal', ['a', 'b'], [['a', 'b'], ['b', 'a']]));
        expect(entailed(q, 'INSIDE', v(q, 'f_a'), v(q, 'f_b'))).toBe(true);
        expect(entailed(q, 'INSIDE', v(q, 'f_b'), v(q, 'f_a'))).toBe(true);
    });

    it('a frame stated inside itself is CONTRADICTORY', () => {
        const rule = ruleOf(framed('Self', ['a'], []));
        expect(queryOfRule(withBody(rule, (b) => [...b, { kind: 'INSIDE', item: 'f_a', frame: 'f_a' }]))).toEqual({ ok: false, reason: 'CONTRADICTORY' });
    });

    it('refuses a DISTINCT or SAME between anything but two roles: no pattern writes one', () => {
        const rule = ruleOf(framed('Two', ['a', 'b'], []));
        expect(queryOfRule(withBody(rule, (b) => [...b, { kind: 'DISTINCT', a: 'f_a', b: 'f_b' }]))).toEqual({ ok: false, reason: 'UNSUPPORTED_ITEM' });
        expect(queryOfRule(withBody(rule, (b) => [...b, { kind: 'SAME', a: 'f_a', b: 'f_b' }]))).toEqual({ ok: false, reason: 'UNSUPPORTED_ITEM' });
        expect(queryOfRule(withBody(rule, (b) => [...b, { kind: 'DISTINCT', a: 's_one', b: 's_two' }]))).toEqual({ ok: false, reason: 'UNSUPPORTED_ITEM' });
    });

    it('removing the middle of a chain of frames leaves no span containment a pattern cannot state', () => {
        const q = read(framed('Chain', ['a', 'b', 'c'], [['a', 'b'], ['b', 'c']]));
        const middle = q.units.findIndex((u) => u.kind === 'FRAME' && q.vars[u.anchor].name === 'f_b');
        const r = removeUnit(q, middle);
        expect(r.frames).toHaveLength(2);
        // a in c was derived through b, with no DISTINCT of its own: no INSIDE could state it once b is gone.
        expect(r.inside.filter(([x]) => r.vars[x].domain === 'frame')).toEqual([]);
        expect(frameSpansWritable(r)).toBe(true);
        // An occurrence's containment through b is an INSIDE from a step, which a pattern can state: it stays.
        const withStep = read(framed('StepChain', ['a', 'b', 'c'], [['one', 'b'], ['b', 'c']]));
        const cut = removeUnit(withStep, withStep.units.findIndex((u) => u.kind === 'FRAME' && withStep.vars[u.anchor].name === 'f_b'));
        expect(cut.inside).toEqual([[v(cut, 's_one'), v(cut, 'f_c')]]);
    });
});
