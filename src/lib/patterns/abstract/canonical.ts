/**
 * A PATTERN'S CANONICAL FORM (Phase 8.1, ABSTRACT): one hash for every pattern isomorphic to it, whatever its roles,
 * steps and frames are called and whatever order they are written in. The abstraction deduplicates candidates by it.
 * Outside the engine, as `query.ts` says.
 *
 * THE SEARCH is colour refinement with individualisation over the query's variables:
 *   1. Each variable starts coloured by its domain and its code (a step's move, a tie's code; none otherwise); the
 *      distinct keys are sorted and ranked.
 *   2. Refinement: a variable's signature is its colour and its sorted incidences (an atom's relation, the variable's
 *      position in it and the other argument's colour or constant; an order, INSIDE or DISTINCT with the other end's
 *      colour); the new colours rank the sorted signatures. It stops when the number of colours stops growing.
 *      A SYMMETRIC tie's two ends are one relation, `TieAB`, with no position, since a work lists each end of one in
 *      both `TieA` and `TieB`.
 *   3. A partition with every cell a single variable is a leaf: the variables are indexed by colour and the query
 *      encoded as canonical JSON. Otherwise the smallest colour whose cell holds two or more is split: for EVERY member
 *      in turn, it keeps the colour, the rest of the cell take the next, higher colours move up one, and the search
 *      refines and goes on.
 *   4. The form is the least leaf encoding; the hash is `sha256:` over it, with `PATTERN_CANONICAL_VERSION` inside.
 *
 *   Invariance: colours are computed from relations, positions, constants and earlier colours alone, never from a
 *   variable's name or index, and every member of the split cell is tried, so an isomorphism maps the search tree onto
 *   itself and the least leaf is the same.
 *   Faithfulness: the encoding determines the query up to a renaming, so equal encodings are isomorphic queries.
 *   Bound: each refinement is one node; at `CANON_NODES_MAX` (or a shared budget's end) the answer is NOT_CANONICALISED,
 *   which the abstraction keeps flagged rather than dropping.
 *
 * Client-safe: pure functions over plain data (the hash is the reviewed tables' own SHA-256).
 */
import { canonicalJson, sha256Hex } from '@/lib/patterns/relations';
import type { NodeBudget } from './homomorphism';
import { CANON_NODES_MAX, PATTERN_CANONICAL_VERSION } from './limits';
import type { PatternQuery } from './query';

export type CanonicalResult = { readonly status: 'CANONICAL'; readonly hash: string; readonly nodes: number } | { readonly status: 'NOT_CANONICALISED'; readonly nodes: number };

export interface CanonicalOptions {
    readonly nodesMax?: number;
    readonly budget?: NodeBudget;
}

/** A labelled edge between two variables, or a constant on one. */
interface Edge {
    readonly label: string;
    readonly from: number;
    readonly to: number;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const pad = (n: number) => String(n).padStart(4, '0');

/** The relation an atom is read as: a symmetric tie's two ends are one relation with no position. */
function relationOf(q: PatternQuery, rel: string, head: number): string {
    if (rel !== 'TieA' && rel !== 'TieB') return rel;
    return q.ties.some((t) => t.anchor === head && t.symmetric) ? 'TieAB' : rel;
}

interface Structure {
    readonly n: number;
    readonly initial: Int32Array;
    readonly edges: readonly Edge[];
    /** Per variable, the static part of its signature: the constants its atoms name. */
    readonly constants: readonly string[];
}

function structureOf(q: PatternQuery): Structure {
    const n = q.vars.length;
    const code = new Array<string>(n).fill('');
    for (const s of q.steps) code[s.anchor] = s.move;
    for (const t of q.ties) code[t.anchor] = t.code;
    const keys = q.vars.map((v, i) => `${v.domain}|${code[i]}`);
    const ranked = [...new Set(keys)].sort(cmp);
    const initial = Int32Array.from(keys.map((k) => ranked.indexOf(k)));
    const edges: Edge[] = [];
    const constants: string[][] = Array.from({ length: n }, () => []);
    for (const a of q.atoms) {
        const [x, y] = a.args;
        if (x === undefined || !('v' in x)) continue;
        if (y === undefined) continue;
        if ('c' in y) constants[x.v].push(`${a.rel}:0:c:${y.c}`);
        else edges.push({ label: relationOf(q, a.rel, x.v), from: x.v, to: y.v });
    }
    for (const [a, b] of q.before) edges.push({ label: 'B', from: a, to: b });
    for (const [a, b] of q.story) edges.push({ label: 'S', from: a, to: b });
    for (const [a, b] of q.inside) edges.push({ label: 'I', from: a, to: b });
    for (const [a, b] of q.distinct) {
        edges.push({ label: 'D', from: a, to: b });
        edges.push({ label: 'D', from: b, to: a });
    }
    return { n, initial, edges, constants: constants.map((c) => c.sort(cmp).join(';')) };
}

/** Refines an ordered partition until its colour count stops growing; the old order is kept. */
function refine(s: Structure, start: Int32Array): Int32Array {
    let colours = start;
    let count = new Set(colours).size;
    for (;;) {
        const incidences: string[][] = Array.from({ length: s.n }, () => []);
        for (const e of s.edges) {
            // TieAB has no position: both ends read it the same way, as a distinct pair reads D.
            const symmetric = e.label === 'TieAB' || e.label === 'D';
            incidences[e.from].push(`${e.label}:${symmetric ? '' : '0'}:${pad(colours[e.to])}`);
            if (e.label !== 'D') incidences[e.to].push(`${e.label}:${symmetric ? '' : '1'}:${pad(colours[e.from])}`);
        }
        const signatures = incidences.map((list, v) => `${pad(colours[v])}|${s.constants[v]}|${list.sort(cmp).join(',')}`);
        const ranked = [...new Set(signatures)].sort(cmp);
        const rank = new Map(ranked.map((sig, i) => [sig, i] as const));
        const next = Int32Array.from(signatures.map((sig) => rank.get(sig)!));
        if (ranked.length === count) return next;
        colours = next;
        count = ranked.length;
    }
}

/** The encoding of a query under a discrete colouring (colour = new index). */
function encode(q: PatternQuery, colours: Int32Array): string {
    const order = Array.from({ length: q.vars.length }, (_, i) => i).sort((a, b) => colours[a] - colours[b]);
    const atoms = q.atoms
        .map((a) => {
            const head = 'v' in a.args[0] ? a.args[0].v : -1;
            return [relationOf(q, a.rel, head), ...a.args.map((t) => ('v' in t ? colours[t.v] : `c:${t.c}`))];
        })
        .sort((x, y) => cmp(JSON.stringify(x), JSON.stringify(y)));
    const unique = atoms.filter((a, i) => i === 0 || JSON.stringify(atoms[i - 1]) !== JSON.stringify(a));
    const pairs = (list: readonly (readonly [number, number])[], unordered = false) =>
        list
            .map(([a, b]) => {
                const x = colours[a];
                const y = colours[b];
                return unordered && y < x ? [y, x] : [x, y];
            })
            .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    return canonicalJson({
        v: PATTERN_CANONICAL_VERSION,
        vars: order.map((i) => q.vars[i].domain),
        atoms: unique,
        before: pairs(q.before),
        story: pairs(q.story),
        inside: pairs(q.inside),
        distinct: pairs(q.distinct, true),
    });
}

/** The canonical hash of a query, or NOT_CANONICALISED at the node bound. */
export function canonicalForm(q: PatternQuery, opts: CanonicalOptions = {}): CanonicalResult {
    const nodesMax = opts.nodesMax ?? CANON_NODES_MAX;
    const budget = opts.budget;
    const s = structureOf(q);
    let nodes = 0;
    let stopped = false;
    let best: string | null = null;

    const search = (start: Int32Array): void => {
        if (stopped) return;
        if (nodes >= nodesMax || (budget !== undefined && budget.remaining <= 0)) {
            stopped = true;
            return;
        }
        nodes++;
        if (budget !== undefined) budget.remaining--;
        const colours = refine(s, start);
        const count = new Set(colours).size;
        if (count === s.n) {
            const leaf = encode(q, colours);
            if (best === null || leaf < best) best = leaf;
            return;
        }
        // The smallest colour whose cell holds two or more.
        const size = new Int32Array(count);
        for (const c of colours) size[c]++;
        let cell = 0;
        while (size[cell] < 2) cell++;
        const members = Array.from({ length: s.n }, (_, v) => v).filter((v) => colours[v] === cell);
        for (const v of members) {
            const split = Int32Array.from(colours, (c, u) => (c > cell ? c + 1 : c === cell && u !== v ? cell + 1 : c));
            search(split);
            if (stopped) return;
        }
    };

    search(s.initial);
    if (stopped || best === null) return { status: 'NOT_CANONICALISED', nodes };
    return { status: 'CANONICAL', hash: `sha256:${sha256Hex(best)}`, nodes };
}
