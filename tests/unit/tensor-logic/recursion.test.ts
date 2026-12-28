/**
 * Recursion to a fixpoint and the closure built-in (Phase 8.0, TESTS: "the fixpoint equals naive iteration and a BFS
 * closure"; "every recursive witness is a finite proof tree").
 *
 * Over seeded graphs, the recursive rules R(x, y) ← E(x, y); R(x, z) ← R(x, y), E(y, z), the closure built-in
 * CLOSURE(E, x, y) and an independent breadth-first search all reach the same pairs, and both agree with naive
 * iteration of the rule to a fixpoint. A tuple's round is its distance; a closure's path is a shortest path whose
 * every step goes back to the least node of the previous layer. Over seeded random programs every recursive tuple's
 * witness names premises that hold and were derived in strictly earlier rounds, so expanding it ends in input facts.
 */
import { answer, compile, evaluate, type BodyItem, type CompiledProgram, type Evaluation, type EvaluationInput, type Program } from '@/lib/tensor-logic';
import { rng } from '../../helpers/random-graph';
import { randomCase } from './random-programs';

const atom = (rel: string, ...args: string[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => ({ var: a })) });

const GRAPH: Program = {
    version: 1,
    inputs: [
        { name: 'E', columns: ['node', 'node'], kind: 'CLOSED' },
        { name: 'N', columns: ['node'], kind: 'CLOSED' },
    ],
    rules: [
        { head: { rel: 'R', args: ['x', 'y'] }, body: [atom('E', 'x', 'y')] },
        { head: { rel: 'R', args: ['x', 'z'] }, body: [atom('R', 'x', 'y'), atom('E', 'y', 'z')] },
        { head: { rel: 'C', args: ['x', 'y'] }, body: [atom('N', 'x'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] },
    ],
};

function randomGraph(seed: number) {
    const next = rng(seed);
    const n = 1 + Math.floor(next() * 7);
    const nodes = Array.from({ length: n }, (_, i) => `n${i}`);
    const edges: string[][] = [];
    for (const a of nodes) for (const b of nodes) if (next() < 0.3) edges.push([a, b]);
    return { nodes, edges };
}

/** Breadth-first from each node: distance (≥ 1 edge) and the least-predecessor parent of each reached node. */
function bfs(nodes: string[], edges: string[][]) {
    const out = new Map<string, Map<string, { dist: number; parent: string }>>();
    for (const s of nodes) {
        const reached = new Map<string, { dist: number; parent: string }>();
        let frontier = [s];
        let dist = 0;
        while (frontier.length > 0) {
            dist++;
            const nextFrontier: string[] = [];
            for (const u of [...frontier].sort()) {
                for (const [a, b] of [...edges].sort((x, y) => (x[1] < y[1] ? -1 : 1))) {
                    if (a !== u || reached.has(b)) continue;
                    reached.set(b, { dist, parent: u });
                    nextFrontier.push(b);
                }
            }
            frontier = nextFrontier;
        }
        out.set(s, reached);
    }
    return out;
}

function naive(edges: string[][]): Set<string> {
    const s = new Set(edges.map(([a, b]) => `${a}|${b}`));
    for (;;) {
        const before = s.size;
        for (const p of [...s]) {
            const [x, y] = p.split('|');
            for (const [a, b] of edges) if (a === y) s.add(`${x}|${b}`);
        }
        if (s.size === before) return s;
    }
}

describe('recursion and closure', () => {
    const compiled = compile(GRAPH);
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.refusals));

    it('the recursive rules, the closure built-in, naive iteration and BFS reach the same pairs (300 seeded graphs)', () => {
        let reachedPairs = 0;
        for (let seed = 1; seed <= 300; seed++) {
            const { nodes, edges } = randomGraph(seed);
            const e = evaluate(compiled.program, { relations: { E: { tuples: edges }, N: { tuples: nodes.map((n) => [n]) } } });
            const R = e.heads.find((h) => h.name === 'R')!;
            const C = e.heads.find((h) => h.name === 'C')!;
            const search = bfs(nodes, edges);
            const expected = [...search.entries()].flatMap(([s, m]) => [...m.keys()].map((t) => [s, t])).sort((a, b) => (a.join('|') < b.join('|') ? -1 : 1));
            reachedPairs += expected.length;
            expect(R.tuples.map((t) => t.keys)).toEqual(expected);
            expect(C.tuples.map((t) => t.keys)).toEqual(expected);
            expect(new Set(R.tuples.map((t) => t.keys.join('|')))).toEqual(naive(edges));
            for (const t of R.tuples) {
                expect(t.witness.round).toBe(search.get(t.keys[0])!.get(t.keys[1])!.dist);
                // A recursive head carries no support: a proof's rounds, not a count of bindings.
                expect(t.support).toBeNull();
            }
            for (const t of C.tuples) {
                const [s, target] = t.keys;
                const nodesOnPath = t.witness.paths[0].nodes;
                expect(nodesOnPath[0]).toBe(s);
                expect(nodesOnPath[nodesOnPath.length - 1]).toBe(target);
                expect(nodesOnPath.length - 1).toBe(search.get(s)!.get(target)!.dist);
                for (let i = 1; i < nodesOnPath.length; i++) {
                    expect(edges.some(([a, b]) => a === nodesOnPath[i - 1] && b === nodesOnPath[i])).toBe(true);
                }
                // The step into the target is from its BFS parent: the least node of the previous layer.
                expect(nodesOnPath[nodesOnPath.length - 2]).toBe(search.get(s)!.get(target)!.parent);
            }
        }
        expect(reachedPairs).toBeGreaterThan(1000);
    });

    it('a node reaches itself only through a cycle', () => {
        const e = evaluate(compiled.program, { relations: { E: { tuples: [['a', 'b'], ['b', 'a'], ['b', 'c']] }, N: { tuples: [['a'], ['b'], ['c']] } } });
        expect(answer(e, 'C', ['a', 'a'])).toMatchObject({ value: 'TRUE', witness: { paths: [{ item: 1, nodes: ['a', 'b', 'a'] }] } });
        expect(answer(e, 'C', ['c', 'c'])).toEqual({ value: 'FALSE' });
        expect(answer(e, 'R', ['c', 'c'])).toEqual({ value: 'FALSE' });
    });
});

/** Expand a recursive tuple's witness: every premise holds, and a premise of the same stratum is from an earlier round. */
function checkProof(compiled: CompiledProgram, program: Program, e: Evaluation, input: EvaluationInput, head: string, keys: readonly string[], depth: number): number {
    if (depth > 1000) throw new Error('an infinite proof');
    const a = answer(e, head, keys);
    if (a.value !== 'TRUE' && a.value !== 'UNKNOWN') throw new Error(`a premise ${head}(${keys}) does not hold`);
    const w = a.witness!;
    const rel = compiled.relations.find((r) => r.name === head)!;
    const binding = new Map(w.binding);
    let steps = 1;
    for (const item of program.rules[w.rule].body) {
        if (item.kind !== 'ATOM') continue;
        const args = item.args.map((t) => ('var' in t ? binding.get(t.var)! : t.const));
        const premise = compiled.relations.find((r) => r.name === item.rel)!;
        if (!premise.derived) {
            expect(input.relations[item.rel].tuples.some((t) => t.every((k, i) => k === args[i]))).toBe(true);
            continue;
        }
        const pa = answer(e, item.rel, args);
        // A true tuple rests on true premises; an unknown one on true or unknown premises.
        if (a.value === 'TRUE') expect(pa.value).toBe('TRUE');
        else expect(pa.value === 'TRUE' || pa.value === 'UNKNOWN').toBe(true);
        if (premise.stratum === rel.stratum && rel.recursive) {
            // Rounds are counted within a phase: a premise of the same value comes from a strictly earlier round.
            if (pa.value === a.value) expect(pa.witness!.round!).toBeLessThan(w.round!);
            steps += checkProof(compiled, program, e, input, item.rel, args, depth + 1);
        }
    }
    return steps;
}

describe('every recursive witness is a finite proof tree', () => {
    it('over seeded random programs, expanding each recursive tuple ends in input facts', () => {
        let checked = 0;
        let deep = 0;
        let unknown = 0;
        for (let seed = 1; seed <= 500; seed++) {
            const c = randomCase(seed);
            const compiled = compile(c.program);
            if (!compiled.ok) continue;
            const e = evaluate(compiled.program, c.input);
            for (const h of e.heads) {
                if (!h.recursive) continue;
                for (const t of [...h.tuples, ...h.unknown]) {
                    const steps = checkProof(compiled.program, c.program, e, c.input, h.name, t.keys, 0);
                    checked++;
                    if (steps > 2) deep++;
                    if (h.unknown.includes(t as never)) unknown++;
                }
            }
        }
        expect(checked).toBeGreaterThan(500);
        expect(deep).toBeGreaterThan(50);
        expect(unknown).toBeGreaterThan(10);
    });
});
