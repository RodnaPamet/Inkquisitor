/**
 * Witnesses (Phase 8.0, WITNESSES).
 *
 * A true tuple's witness is its LEAST binding: by rule index, then by the binding's ids in the rule's variable order
 * (ids are key order), so it is the same binding whatever order the input came in. `furtherWitnesses` lists up to
 * TL_FURTHER_WITNESSES_MAX more, in the same order, and says when there are more; it answers NOT_TRUE for a tuple
 * that does not hold and RECURSIVE_HEAD for a head whose witnesses are proof rounds. Every binding it returns
 * satisfies the rule, and together with the least witness they are exactly the first bindings an exhaustive
 * enumeration finds.
 */
import { compile, evaluate, furtherWitnesses, TL_FURTHER_WITNESSES_MAX, type BodyItem, type EvaluationInput, type Program } from '@/lib/tensor-logic';
import { rng } from '../../helpers/random-graph';
import { shuffleInput } from './random-programs';

const atom = (rel: string, ...args: string[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => ({ var: a })) });
const pad = (i: number) => String(i).padStart(3, '0');

// Two rules for one head, the second reading a third relation.
const AUNT: Program = {
    version: 1,
    inputs: [
        { name: 'Sister', columns: ['person', 'person'], kind: 'CLOSED' },
        { name: 'Parent', columns: ['person', 'person'], kind: 'CLOSED' },
        { name: 'Godparent', columns: ['person', 'person'], kind: 'CLOSED' },
    ],
    rules: [
        { head: { rel: 'Aunt', args: ['x', 'z'] }, body: [atom('Sister', 'x', 'y'), atom('Parent', 'y', 'z')] },
        { head: { rel: 'Aunt', args: ['x', 'z'] }, body: [atom('Godparent', 'x', 'z')] },
        { head: { rel: 'Anc', args: ['x', 'y'] }, body: [atom('Parent', 'x', 'y')] },
        { head: { rel: 'Anc', args: ['x', 'z'] }, body: [atom('Anc', 'x', 'y'), atom('Parent', 'y', 'z')] },
    ],
};

function compiled() {
    const c = compile(AUNT);
    if (!c.ok) throw new Error(JSON.stringify(c.refusals));
    return c.program;
}

/** `n` siblings of x who are each a parent of z, and a godparent link when asked. */
function family(n: number, godparent: boolean): EvaluationInput {
    const ys = Array.from({ length: n }, (_, i) => `y${pad(i)}`);
    return {
        relations: {
            Sister: { tuples: ys.map((y) => ['x', y]) },
            Parent: { tuples: ys.map((y) => [y, 'z']) },
            Godparent: { tuples: godparent ? [['x', 'z']] : [] },
        },
    };
}

describe('the least witness and the further witnesses', () => {
    it('names the least binding, then up to the cap more in binding order, and says when there are more', () => {
        const p = compiled();
        for (const n of [1, 2, TL_FURTHER_WITNESSES_MAX, TL_FURTHER_WITNESSES_MAX + 1, TL_FURTHER_WITNESSES_MAX + 2, 40]) {
            const input = family(n, false);
            const e = evaluate(p, input);
            const t = e.heads.find((h) => h.name === 'Aunt')!.tuples[0];
            expect(t.keys).toEqual(['x', 'z']);
            expect(t.support).toEqual({ count: n, atLeast: false });
            expect(t.witness).toMatchObject({ rule: 0, binding: [['x', 'x'], ['y', 'y000'], ['z', 'z']] });
            const f = furtherWitnesses(p, input, 'Aunt', ['x', 'z']);
            if (f.status !== 'OK') throw new Error(f.status);
            const shown = Math.min(n - 1, TL_FURTHER_WITNESSES_MAX);
            expect(f.witnesses.map((w) => w.binding)).toEqual(Array.from({ length: shown }, (_, i) => [['x', 'x'], ['y', `y${pad(i + 1)}`], ['z', 'z']]));
            expect(f.cut).toBe(n - 1 > TL_FURTHER_WITNESSES_MAX ? 'MORE_WITNESSES' : null);
        }
    });

    it('orders by rule first: a second rule’s binding follows every binding of the first', () => {
        const p = compiled();
        const input = family(3, true);
        const t = evaluate(p, input).heads.find((h) => h.name === 'Aunt')!.tuples[0];
        expect(t.support).toEqual({ count: 4, atLeast: false });
        expect(t.witness.rule).toBe(0);
        const f = furtherWitnesses(p, input, 'Aunt', ['x', 'z']);
        if (f.status !== 'OK') throw new Error(f.status);
        expect(f.witnesses.map((w) => [w.rule, w.binding])).toEqual([
            [0, [['x', 'x'], ['y', 'y001'], ['z', 'z']]],
            [0, [['x', 'x'], ['y', 'y002'], ['z', 'z']]],
            [1, [['x', 'x'], ['z', 'z']]],
        ]);
        // With the first rule's evidence gone, the second rule's binding is the least.
        const only = evaluate(p, family(0, true)).heads.find((h) => h.name === 'Aunt')!.tuples[0];
        expect(only.witness).toMatchObject({ rule: 1, binding: [['x', 'x'], ['z', 'z']] });
    });

    it('answers NOT_TRUE for a tuple that does not hold (unknown included) and RECURSIVE_HEAD for a recursive head', () => {
        const p = compiled();
        const input = family(2, false);
        expect(furtherWitnesses(p, input, 'Aunt', ['z', 'x'])).toEqual({ status: 'NOT_TRUE' });
        expect(furtherWitnesses(p, input, 'Aunt', ['nobody', 'z'])).toEqual({ status: 'NOT_TRUE' });
        expect(furtherWitnesses(p, input, 'Anc', ['y000', 'z'])).toEqual({ status: 'RECURSIVE_HEAD' });
        const cut: EvaluationInput = { relations: { ...input.relations, Godparent: { tuples: [['x', 'w']], truncated: true } } };
        const e = evaluate(p, cut);
        expect(e.heads.find((h) => h.name === 'Aunt')!.absent.value).toBe('UNKNOWN');
        expect(furtherWitnesses(p, cut, 'Aunt', ['q', 'w'])).toEqual({ status: 'NOT_TRUE' });
        expect(() => furtherWitnesses(p, input, 'Nope', ['x'])).toThrow(RangeError);
    });

    it('a hub tuple with a support past a million still gets its further witnesses: the search stops after the ones it shows', () => {
        // Every departure and every guide names one entity: H(dante) has 1,000 × 1,000 bindings, saturated support.
        const hub = compile({
            version: 1,
            inputs: [
                { name: 'Occ', columns: ['occ', 'code'], kind: 'CLOSED' },
                { name: 'Who', columns: ['occ', 'entity'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['d'] }, body: [{ kind: 'ATOM', rel: 'Occ', args: [{ var: 'o1' }, { const: 'depart' }] }, atom('Who', 'o1', 'd'), { kind: 'ATOM', rel: 'Occ', args: [{ var: 'o2' }, { const: 'guide' }] }, atom('Who', 'o2', 'd')] }],
        });
        if (!hub.ok) throw new Error(JSON.stringify(hub.refusals));
        const occ = Array.from({ length: 2_000 }, (_, i) => [`o${String(i).padStart(6, '0')}`, i % 2 === 0 ? 'depart' : 'guide']);
        const input: EvaluationInput = { relations: { Occ: { tuples: occ }, Who: { tuples: occ.map(([o]) => [o, 'dante']) } } };
        const e = evaluate(hub.program, input, { mode: 'REQUEST' });
        const t = e.heads[0].tuples[0];
        expect(t.support).toEqual({ count: 1_000_000, atLeast: true });
        expect(t.witness.binding).toEqual([['o1', 'o000000'], ['d', 'dante'], ['o2', 'o000001']]);
        const f = furtherWitnesses(hub.program, input, 'H', ['dante'], { mode: 'REQUEST' });
        if (f.status !== 'OK') throw new Error(f.status);
        expect(f.cut).toBe('MORE_WITNESSES');
        expect(f.witnesses.map((w) => w.binding)).toEqual(Array.from({ length: TL_FURTHER_WITNESSES_MAX }, (_, i) => [['o1', 'o000000'], ['d', 'dante'], ['o2', `o${String(2 * i + 3).padStart(6, '0')}`]]));
    });

    it('the least witness and the further ones are the first bindings an exhaustive search finds, in any input order', () => {
        const p = compiled();
        let checked = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const next = rng(seed);
            const people = Array.from({ length: 2 + Math.floor(next() * 6) }, (_, i) => `p${pad(i)}`);
            const pairs = (q: number) => people.flatMap((a) => people.filter(() => next() < q).map((b) => [a, b]));
            const input: EvaluationInput = { relations: { Sister: { tuples: pairs(0.4) }, Parent: { tuples: pairs(0.4) }, Godparent: { tuples: pairs(0.1) } } };
            const sister = input.relations.Sister.tuples;
            const parent = input.relations.Parent.tuples;
            const god = input.relations.Godparent.tuples;
            const e = evaluate(p, shuffleInput(input, seed));
            for (const t of e.heads.find((h) => h.name === 'Aunt')!.tuples) {
                const [x, z] = t.keys;
                const bindings: [number, string[][]][] = [];
                for (const y of [...people].sort()) {
                    if (sister.some((s) => s[0] === x && s[1] === y) && parent.some((q) => q[0] === y && q[1] === z)) bindings.push([0, [['x', x], ['y', y], ['z', z]]]);
                }
                if (god.some((g) => g[0] === x && g[1] === z)) bindings.push([1, [['x', x], ['z', z]]]);
                expect(t.support!.count).toBe(bindings.length);
                expect([t.witness.rule, t.witness.binding]).toEqual(bindings[0]);
                const f = furtherWitnesses(p, shuffleInput(input, seed + 1), 'Aunt', t.keys);
                if (f.status !== 'OK') throw new Error(f.status);
                expect(f.witnesses.map((w) => [w.rule, w.binding])).toEqual(bindings.slice(1, 1 + TL_FURTHER_WITNESSES_MAX));
                checked++;
            }
        }
        expect(checked).toBeGreaterThan(300);
    });
});
