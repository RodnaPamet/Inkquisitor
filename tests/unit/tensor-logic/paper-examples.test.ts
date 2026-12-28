/**
 * The paper's own examples (Domingos, arXiv:2510.12269v3; `docs/tensor-logic.md`, the last row of its table).
 *
 * §3.1: "Aunt(x, z) ← Sister(x, y), Parent(y, z)", read as A_xz = H(Σ_y S_xy P_yz): the engine's Aunt tuples are
 * exactly the matrix product's nonzero entries, and a tuple's support is the product's value before the step ("more
 * than one y for which S_xy = P_yz = 1, leading to a result greater than 1"). §2.1: "Ancestor(x, y) ← Parent(x, y)"
 * and "Ancestor(x, z) ← Ancestor(x, y), Parent(y, z)", with the facts Parent(Bob, Charlie) and Ancestor(Alice, Bob):
 * "the answer to the query Ancestor(Alice, x) … is {Bob, Charlie}".
 */
import { answer, compile, evaluate, type Program } from '@/lib/tensor-logic';
import { rng } from '../../helpers/random-graph';

const AUNT: Program = {
    version: 1,
    inputs: [
        { name: 'Sister', columns: ['person', 'person'], kind: 'CLOSED' },
        { name: 'Parent', columns: ['person', 'person'], kind: 'CLOSED' },
    ],
    rules: [{ head: { rel: 'Aunt', args: ['x', 'z'] }, body: [{ kind: 'ATOM', rel: 'Sister', args: [{ var: 'x' }, { var: 'y' }] }, { kind: 'ATOM', rel: 'Parent', args: [{ var: 'y' }, { var: 'z' }] }] }],
};

const ANCESTOR: Program = {
    version: 1,
    inputs: [
        { name: 'Parent', columns: ['person', 'person'], kind: 'CLOSED' },
        { name: 'AncestorFact', columns: ['person', 'person'], kind: 'CLOSED' },
    ],
    rules: [
        { head: { rel: 'Ancestor', args: ['x', 'y'] }, body: [{ kind: 'ATOM', rel: 'Parent', args: [{ var: 'x' }, { var: 'y' }] }] },
        { head: { rel: 'Ancestor', args: ['x', 'y'] }, body: [{ kind: 'ATOM', rel: 'AncestorFact', args: [{ var: 'x' }, { var: 'y' }] }] },
        { head: { rel: 'Ancestor', args: ['x', 'z'] }, body: [{ kind: 'ATOM', rel: 'Ancestor', args: [{ var: 'x' }, { var: 'y' }] }, { kind: 'ATOM', rel: 'Parent', args: [{ var: 'y' }, { var: 'z' }] }] },
    ],
};

function compiled(p: Program) {
    const c = compile(p);
    if (!c.ok) throw new Error(JSON.stringify(c.refusals));
    return c.program;
}

describe("the paper's Aunt rule is an einsum with a step", () => {
    it('matches H(S·P) entry for entry, its support the product before the step, over seeded matrices', () => {
        const program = compiled(AUNT);
        for (let seed = 1; seed <= 60; seed++) {
            const next = rng(seed);
            const n = 2 + Math.floor(next() * 5);
            const people = Array.from({ length: n }, (_, i) => `p${i}`);
            const S = people.map(() => people.map(() => (next() < 0.35 ? 1 : 0)));
            const P = people.map(() => people.map(() => (next() < 0.35 ? 1 : 0)));
            const tuples = (m: number[][]) => m.flatMap((row, i) => row.flatMap((v, j) => (v === 1 ? [[people[i], people[j]]] : [])));
            const e = evaluate(program, { relations: { Sister: { tuples: tuples(S) }, Parent: { tuples: tuples(P) } } });
            const aunt = e.heads.find((h) => h.name === 'Aunt')!;
            const expected: { keys: string[]; support: number }[] = [];
            for (let x = 0; x < n; x++) {
                for (let z = 0; z < n; z++) {
                    let sum = 0;
                    for (let y = 0; y < n; y++) sum += S[x][y] * P[y][z];
                    if (sum > 0) expected.push({ keys: [people[x], people[z]], support: sum });
                }
            }
            if (tuples(S).length === 0 || tuples(P).length === 0) continue;
            expect(aunt.tuples.map((t) => ({ keys: t.keys, support: t.support!.count }))).toEqual(expected);
            // The witness is the least y: the first sibling of x who is a parent of z.
            for (const t of aunt.tuples) {
                const [x, z] = t.keys.map((k) => people.indexOf(k));
                const y = people.findIndex((_, j) => S[x][j] === 1 && P[j][z] === 1);
                expect(t.witness.binding).toEqual([['x', people[x]], ['y', people[y]], ['z', people[z]]]);
            }
        }
    });

    it('answers FALSE for a pair no sister is a parent of', () => {
        const e = evaluate(compiled(AUNT), { relations: { Sister: { tuples: [['Ann', 'Bea']] }, Parent: { tuples: [['Bea', 'Cal']] } } });
        expect(answer(e, 'Aunt', ['Ann', 'Cal']).value).toBe('TRUE');
        expect(answer(e, 'Aunt', ['Bea', 'Cal'])).toEqual({ value: 'FALSE' });
    });
});

describe("the paper's Ancestor rules", () => {
    it('Ancestor(Alice, x) is {Bob, Charlie}, and Ancestor(Alice, Charlie) is proved from Ancestor(Alice, Bob) and Parent(Bob, Charlie)', () => {
        const e = evaluate(compiled(ANCESTOR), { relations: { Parent: { tuples: [['Bob', 'Charlie']] }, AncestorFact: { tuples: [['Alice', 'Bob']] } } });
        const ancestor = e.heads.find((h) => h.name === 'Ancestor')!;
        expect(ancestor.recursive).toBe(true);
        expect(ancestor.tuples.filter((t) => t.keys[0] === 'Alice').map((t) => t.keys[1])).toEqual(['Bob', 'Charlie']);
        const proof = answer(e, 'Ancestor', ['Alice', 'Charlie']);
        expect(proof).toMatchObject({ value: 'TRUE', support: null });
        if (proof.value !== 'TRUE') throw new Error('unreachable');
        expect(proof.witness).toEqual({ rule: 2, binding: [['x', 'Alice'], ['y', 'Bob'], ['z', 'Charlie']], round: 2, paths: [] });
        expect(answer(e, 'Ancestor', ['Alice', 'Bob'])).toMatchObject({ value: 'TRUE', witness: { rule: 1, round: 1 } });
        expect(answer(e, 'Ancestor', ['Charlie', 'Alice'])).toEqual({ value: 'FALSE' });
    });

    it('a longer line of parents is closed transitively, each ancestor one round after its parent', () => {
        const line = ['a', 'b', 'c', 'd', 'e', 'f'];
        const parent = line.slice(1).map((child, i) => [line[i], child]);
        const e = evaluate(compiled(ANCESTOR), { relations: { Parent: { tuples: parent }, AncestorFact: { tuples: [] } } });
        const ancestor = e.heads.find((h) => h.name === 'Ancestor')!;
        expect(ancestor.tuples).toHaveLength((line.length * (line.length - 1)) / 2);
        for (const t of ancestor.tuples) expect(t.witness.round).toBe(line.indexOf(t.keys[1]) - line.indexOf(t.keys[0]));
    });
});
