/**
 * `reach`'s contract, ported to chain programs over the engine (Phase 8.0, BESIDE reach;
 * `docs/reasoning/DECISION.md`, "The reach port test"). `src/lib/reasoning/reach.ts` is not changed and not replaced.
 *
 * A layered graph is a CHAIN PROGRAM: a source relation, and per layer the edges reified as From_l(e, x) and
 * To_l(e, y), with F_1(y) ← From_0(e, s), Src(s), To_0(e, y) and F_{l+1}(y) ← From_l(e, x), F_l(x), To_l(e, y). The
 * edge variable comes first in each rule's variable order, so the engine's least witness is reach's first edge in id
 * order, and a head tuple's support (Σ over e and x) is reach's count of distinct edges from the frontier. Each of
 * reach's own contract tests has its counterpart here:
 *   - an empty population is a named refusal that reads nothing (EMPTY_POPULATION, no work);
 *   - a non-empty population that reaches nothing is a different answer (FALSE);
 *   - a cut is detected at cap + 1 rows, not at cap, and keeps the first `cap` rows in key order;
 *   - a cut the caller reports is honoured; edges that do not leave the frontier are ignored;
 *   - over seeded graphs: uncut ⇒ exactly the exhaustive oracle, with the same support; cut ⇒ a subset that says so
 *     (UNKNOWN, never FALSE); and against reach itself the same reached nodes, supports and witness paths;
 *   - the witness does not depend on the order the edges are given in;
 *   - a layer whose frontier is empty is not read (its head spends no work);
 *   - a cap that is not a positive integer is refused (RangeError).
 * What differs, and why. First, what an empty population is: reach's is an empty SOURCE LIST, refused whatever its
 * layers hold; the engine's is an empty DOMAIN (rule 6 over a head's columns), so no sources over a node domain some
 * layer populates is judged, FALSE, and still reads nothing (an atom over an empty relation stops its rule at once).
 * Second, where a cap applies: reach reads each layer for the current frontier, one past its cap; the engine is handed
 * whole relations, so a cap bounds a layer's relation, not its frontier's share of it. `memoisedLayerRead` shares one
 * database read between frontiers, and the engine reads nothing, so it has no counterpart. The closure built-in is
 * reach's walk repeated to a fixpoint: CLOSURE(E, s, y) holds exactly when some k ≥ 1 layers of E reach y.
 */
import { answer, compile, evaluate, type BodyItem, type Evaluation, type Program } from '@/lib/tensor-logic';
import { reach, type ReachEdge, type ReachLayer } from '@/lib/reasoning/reach';
import { rng } from '../../helpers/random-graph';

const atom = (rel: string, ...args: string[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => ({ var: a })) });

/** The chain program for `layers` layers. */
function chain(layers: number): Program {
    const inputs: Program['inputs'] = [{ name: 'Src', columns: ['node'], kind: 'CLOSED' }];
    const rules: Program['rules'] = [];
    for (let l = 0; l < layers; l++) {
        inputs.push({ name: `From${l}`, columns: ['edge', 'node'], kind: 'CLOSED' }, { name: `To${l}`, columns: ['edge', 'node'], kind: 'CLOSED' });
        rules.push({ head: { rel: `F${l + 1}`, args: ['y'] }, body: [atom(`From${l}`, 'e', 'x'), atom(l === 0 ? 'Src' : `F${l}`, 'x'), atom(`To${l}`, 'e', 'y')] });
    }
    return { version: 1, inputs, rules };
}

interface Graph {
    readonly sources: string[];
    readonly layers: ReachEdge[][];
}

// reach's own random graphs (tests/unit/reasoning/reach.test.ts), by the same generator shape.
function randomGraph(seed: number): Graph {
    const next = rng(seed);
    const layerCount = 1 + Math.floor(next() * 3);
    const sizes = Array.from({ length: layerCount + 1 }, () => 1 + Math.floor(next() * 5));
    const node = (tier: number, i: number) => `t${tier}n${i}`;
    const layers: ReachEdge[][] = [];
    for (let l = 0; l < layerCount; l++) {
        const edges: ReachEdge[] = [];
        let k = 0;
        for (let i = 0; i < sizes[l]; i++) {
            for (let j = 0; j < sizes[l + 1]; j++) {
                if (next() < 0.35) edges.push({ id: `e${l}_${String(k++).padStart(3, '0')}`, from: node(l, i), to: node(l + 1, j) });
                if (next() < 0.05) edges.push({ id: `e${l}_${String(k++).padStart(3, '0')}`, from: node(l, i), to: node(l + 1, j) });
            }
        }
        layers.push(edges);
    }
    const sources = Array.from({ length: sizes[0] }, (_, i) => node(0, i)).filter(() => next() < 0.7);
    return { sources, layers };
}

function shuffled<T>(xs: readonly T[], next: () => number): T[] {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

function inputOf(graph: Graph, options: { cap?: number; shuffle?: () => number } = {}) {
    const relations: Record<string, { tuples: string[][]; cap?: number }> = { Src: { tuples: graph.sources.map((s) => [s]) } };
    graph.layers.forEach((edges, l) => {
        const order = options.shuffle ? shuffled(edges, options.shuffle) : edges;
        relations[`From${l}`] = { tuples: order.map((e) => [e.id, e.from]), cap: options.cap };
        relations[`To${l}`] = { tuples: order.map((e) => [e.id, e.to]), cap: options.cap };
    });
    return { relations };
}

function run(graph: Graph, options: { cap?: number; shuffle?: () => number } = {}): Evaluation {
    const c = compile(chain(graph.layers.length));
    if (!c.ok) throw new Error(JSON.stringify(c.refusals));
    return evaluate(c.program, inputOf(graph, options));
}

/** Exhaustive oracle: path counts per final node and the distinct-edge support (reach.test.ts's). */
function oracle(graph: Graph) {
    let paths = new Map<string, number>(graph.sources.map((s) => [s, 1]));
    let support = new Map<string, number>();
    for (const edges of graph.layers) {
        const next = new Map<string, number>();
        const nextSupport = new Map<string, number>();
        for (const e of edges) {
            const p = paths.get(e.from) ?? 0;
            if (p === 0) continue;
            next.set(e.to, (next.get(e.to) ?? 0) + p);
            nextSupport.set(e.to, (nextSupport.get(e.to) ?? 0) + 1);
        }
        paths = next;
        support = nextSupport;
    }
    return { reached: [...paths.keys()].sort(), support };
}

/** The engine's witness of F_L(y) as reach's: the source and one edge id per layer. */
function witnessPath(e: Evaluation, layers: number, y: string): { source: string; edges: string[] } {
    const edges: string[] = [];
    let node = y;
    let source = '';
    for (let l = layers; l >= 1; l--) {
        const a = answer(e, `F${l}`, [node]);
        if (a.value !== 'TRUE') throw new Error(`F${l}(${node}) does not hold`);
        const b = new Map(a.witness.binding);
        edges.unshift(b.get('e')!);
        node = b.get('x')!;
        source = node;
    }
    return { source, edges };
}

const memoryLayers = (graph: Graph): ReachLayer[] =>
    graph.layers.map((edges, l) => ({
        name: `L${l}`,
        read: (frontier, limit) => {
            const wanted = new Set(frontier);
            return edges.filter((e) => wanted.has(e.from)).sort((a, b) => (a.id < b.id ? -1 : 1)).slice(0, limit);
        },
    }));

describe("reach's contract over chain programs", () => {
    it('refuses an empty population with a named result and reads nothing', () => {
        const e = run({ sources: [], layers: [[]] });
        expect(answer(e, 'F1', ['x'])).toEqual({ value: 'EMPTY_POPULATION' });
        expect(e.heads.find((h) => h.name === 'F1')!.work).toBe(0);
    });

    it('with no sources but a populated layer it answers FALSE and reads nothing: where it differs from reach', () => {
        // reach refuses an empty source list whatever its layers hold (EMPTY_POPULATION, NO_SOURCES). The engine's
        // population is a DOMAIN: here the layer's edges populate the node domain, so the head is judged, and nothing
        // reaching anything is FALSE. It still reads no layer: an atom over an empty relation stops its rule at once.
        const graph = { sources: [], layers: [[{ id: 'e1', from: 'a', to: 'b' }], [{ id: 'f1', from: 'b', to: 'c' }]] };
        const e = run(graph);
        expect(answer(e, 'F1', ['b'])).toEqual({ value: 'FALSE' });
        expect(answer(e, 'F2', ['c'])).toEqual({ value: 'FALSE' });
        expect(e.heads.map((h) => [h.name, h.population, h.work])).toEqual([['F1', 'PRESENT', 0], ['F2', 'PRESENT', 0]]);
    });

    it('reaches nothing from a non-empty population — a different answer from refusal', () => {
        const e = run({ sources: ['a'], layers: [[{ id: 'e1', from: 'b', to: 'x' }]] });
        expect(answer(e, 'F1', ['x'])).toEqual({ value: 'FALSE' });
        expect(e.heads[0].tuples).toEqual([]);
    });

    it('detects a cut at cap + 1 edges, not at cap, and keeps the first `cap` in id order', () => {
        const layer = [
            { id: 'e1', from: 'a', to: 'x' },
            { id: 'e2', from: 'a', to: 'y' },
            { id: 'e3', from: 'a', to: 'z' },
        ];
        const atCap = run({ sources: ['a'], layers: [layer] }, { cap: 3 });
        const pastCap = run({ sources: ['a'], layers: [layer] }, { cap: 2 });
        expect(atCap.heads[0].absent).toEqual({ value: 'FALSE' });
        expect(pastCap.heads[0].absent).toEqual({ value: 'UNKNOWN', reasons: [{ code: 'TRUNCATED', relation: 'From0' }, { code: 'TRUNCATED', relation: 'To0' }] });
        expect(pastCap.heads[0].tuples.map((t) => t.keys[0])).toEqual(['x', 'y']);
    });

    it('honours a cut a layer reports from its own internal read', () => {
        const c = compile(chain(1));
        if (!c.ok) throw new Error('compiles');
        const e = evaluate(c.program, { relations: { Src: { tuples: [['a']] }, From0: { tuples: [['e', 'a']], truncated: true }, To0: { tuples: [['e', 'b']] } } });
        expect(answer(e, 'F1', ['z']).value).toBe('UNKNOWN');
    });

    it('ignores edges that do not leave the frontier', () => {
        const e = run({ sources: ['a'], layers: [[{ id: 'e1', from: 'a', to: 'x' }, { id: 'e2', from: 'b', to: 'y' }]] });
        expect(e.heads[0].tuples.map((t) => t.keys[0])).toEqual(['x']);
    });

    it('agrees with the exhaustive oracle on 1,500 seeded graphs: uncut is exact, cut is a subset that says so', async () => {
        let compared = 0;
        let cutCases = 0;
        let falseComplete = 0;
        let emptySources = 0;
        for (let seed = 1; seed <= 1500; seed++) {
            const graph = randomGraph(seed);
            const truth = oracle(graph);
            const L = graph.layers.length;
            const cap = 1 + (seed % 6);
            const e = run(graph, { cap, shuffle: rng(seed * 7919) });
            const head = e.heads.find((h) => h.name === `F${L}`)!;
            if (head.population === 'EMPTY') continue;
            compared++;
            const reached = head.tuples.map((t) => t.keys[0]);
            for (const n of reached) expect(truth.reached).toContain(n);
            const cut = head.absent.value === 'UNKNOWN';
            const wouldCut = graph.layers.some((edges) => edges.length > cap);
            if (!cut) {
                if (reached.length !== truth.reached.length) falseComplete++;
                expect(reached).toEqual(truth.reached);
                for (const t of head.tuples) expect(t.support!.count).toBe(truth.support.get(t.keys[0]));
            } else cutCases++;
            if (!wouldCut) expect(cut).toBe(false);
            // A tuple past the cut is never answered as absent.
            for (const n of truth.reached) expect(answer(e, `F${L}`, [n]).value === 'FALSE').toBe(false);

            // Against reach itself, both uncut: the same nodes, supports and witness paths.
            const r = await reach(graph.sources, memoryLayers(graph), 1000);
            if (graph.sources.length === 0) {
                // The one recorded difference: reach refuses an empty source list, the engine judges a populated domain.
                expect(r).toMatchObject({ status: 'EMPTY_POPULATION' });
                expect(run(graph).heads.every((h) => h.tuples.length === 0 && h.work === 0 && (h.population === 'EMPTY' || h.absent.value === 'FALSE'))).toBe(true);
                emptySources++;
                continue;
            }
            const whole = run(graph);
            if (r.status !== 'REACHED') throw new Error('unexpected');
            const wholeHead = whole.heads.find((h) => h.name === `F${L}`)!;
            expect(wholeHead.tuples.map((t) => t.keys[0])).toEqual([...r.reached.keys()].sort());
            for (const t of wholeHead.tuples) {
                const node = r.reached.get(t.keys[0])!;
                expect(t.support!.count).toBe(node.support);
                expect(witnessPath(whole, L, t.keys[0])).toEqual(node.witness);
            }
        }
        expect(falseComplete).toBe(0);
        expect(emptySources).toBeGreaterThan(5);
        expect(compared).toBeGreaterThan(1000);
        expect(cutCases).toBeGreaterThan(100);
    });

    it('names the same witness whatever order the edges are given in', () => {
        for (let seed = 1; seed <= 300; seed++) {
            const graph = randomGraph(seed);
            const a = run(graph);
            const b = run(graph, { shuffle: rng(seed) });
            expect(b.heads).toEqual(a.heads);
        }
    });

    it('does not read a layer whose frontier is empty', () => {
        const e = run({ sources: ['a'], layers: [[{ id: 'e1', from: 'b', to: 'x' }], [{ id: 'f1', from: 'x', to: 'c' }]] });
        expect(e.heads.find((h) => h.name === 'F1')!.tuples).toEqual([]);
        expect(e.heads.find((h) => h.name === 'F2')!.work).toBe(0);
        expect(e.heads.find((h) => h.name === 'F1')!.work).toBeGreaterThan(0);
    });

    it('rejects a cap that is not a positive integer', () => {
        expect(() => run({ sources: ['a'], layers: [[]] }, { cap: 0 })).toThrow(RangeError);
    });

    it('the closure built-in is reach repeated: CLOSURE(E, s, y) holds exactly when k ≥ 1 layers of E reach y', async () => {
        const program: Program = {
            version: 1,
            inputs: [
                { name: 'Src', columns: ['node'], kind: 'CLOSED' },
                { name: 'E', columns: ['node', 'node'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'Reach', args: ['s', 'y'] }, body: [atom('Src', 's'), { kind: 'CLOSURE', rel: 'E', from: 's', to: 'y' }] }],
        };
        const c = compile(program);
        if (!c.ok) throw new Error('compiles');
        for (let seed = 1; seed <= 200; seed++) {
            const next = rng(seed);
            const nodes = Array.from({ length: 1 + Math.floor(next() * 6) }, (_, i) => `n${i}`);
            const edges: ReachEdge[] = [];
            for (const a of nodes) for (const b of nodes) if (next() < 0.3) edges.push({ id: `${a}>${b}`, from: a, to: b });
            const sources = nodes.filter(() => next() < 0.5);
            if (sources.length === 0 || edges.length === 0) continue;
            const e = evaluate(c.program, { relations: { Src: { tuples: sources.map((s) => [s]) }, E: { tuples: edges.map((x) => [x.from, x.to]) } } });
            const expected = new Set<string>();
            for (const s of sources) {
                for (let k = 1; k <= nodes.length; k++) {
                    const layer: ReachLayer = { name: 'E', read: (frontier) => edges.filter((x) => frontier.includes(x.from)) };
                    const r = await reach([s], Array.from({ length: k }, () => layer), 1000);
                    if (r.status === 'REACHED') for (const y of r.reached.keys()) expected.add(`${s}|${y}`);
                }
            }
            expect(new Set(e.heads[0].tuples.map((t) => t.keys.join('|')))).toEqual(expected);
        }
    });
});
