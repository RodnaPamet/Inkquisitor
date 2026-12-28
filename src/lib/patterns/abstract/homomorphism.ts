/**
 * A BOUNDED HOMOMORPHISM SEARCH between two pattern queries (Phase 8.1, ABSTRACT). Outside the engine, as `query.ts`
 * says: it reads queries, evaluates nothing, and the engine imports none of it.
 *
 * A homomorphism h from `src` to `dst` maps each src variable to a dst variable of the same domain, constants fixed, so
 * that every src atom's image is a dst atom (a symmetric tie's ends in either order, since a work lists each end of one
 * in both `TieA` and `TieB`) and every src comparison's image is entailed in dst: the closed orders, DISTINCT (never
 * two variables mapped to one), and SPAN containment, which holds of every frame in itself. An INSIDE between frames is
 * read as the engine reads it (`query.ts`): its span containment and its frames DISTINCT, so two frames one is stated
 * inside the other never map to one frame.
 * When h exists, every binding that satisfies dst, composed with h, satisfies src: so dst ⊆ src over every work, and src
 * is at least as general as dst.
 *
 * THE SEARCH moves whole units (`query.ts`): a src step maps to a dst step of the same move whose filled slots include
 * the src step's; a tie to a tie of the same code that has an `at` when the src tie has one; a frame to a frame with a
 * listener when the src frame has one. Assigning a unit binds its anchor and its fillers at once; a filler already bound
 * elsewhere must agree, and every comparison whose two ends are bound is checked as soon as they are. Steps go first,
 * fewest candidates first (then by name), then ties, then frames, so a tie's `at` meets its step already bound.
 *
 *   Bound: each (unit, candidate) attempt is one node; at `nodesMax` (and when a shared `NodeBudget` runs out) the
 *   search answers UNDECIDED. The depth is at most the units (at most 16: each owns an atom), and each node does
 *   bounded work (a few fillers, each comparison of the variable bound looked up in a matrix).
 *   FOUND is a homomorphism: every atom belongs to a unit, and every variable is a unit's anchor or a filler.
 *   NONE is exhaustive: propagation only forces what any homomorphism must take, and every candidate is tried.
 *   Incomplete only towards caution: entailment is the closures alone, and an occurrence's one filler per slot is not
 *   chased, so a missed homomorphism keeps an atom in minimisation or reads UNRELATED or UNDECIDED in a comparison.
 *
 * Client-safe: pure functions over plain data.
 */
import { HOM_NODES_MAX } from './limits';
import type { Pair, PatternQuery, QueryFrame, QueryStep, QueryTie } from './query';

/** A count of nodes several searches share (the record replay's whole budget); each node spends one. */
export interface NodeBudget {
    remaining: number;
}

export interface SearchOptions {
    /** Nodes this search may spend; `HOM_NODES_MAX` by default. */
    readonly nodesMax?: number;
    /** A budget shared with other searches: past it this one answers UNDECIDED with `exhausted`. */
    readonly budget?: NodeBudget;
}

export type HomResult =
    | { readonly status: 'FOUND'; readonly map: readonly number[]; readonly nodes: number }
    | { readonly status: 'NONE'; readonly nodes: number }
    | { readonly status: 'UNDECIDED'; readonly nodes: number; readonly exhausted: boolean };

type CompKind = 0 | 1 | 2 | 3; // BEFORE, STORY, INSIDE, DISTINCT

/** A query's comparisons as matrices over its variables: entailment by one lookup. */
interface Entailment {
    readonly n: number;
    readonly m: readonly [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
}

const entailmentCache = new WeakMap<PatternQuery, Entailment>();

function entailmentOf(q: PatternQuery): Entailment {
    const cached = entailmentCache.get(q);
    if (cached !== undefined) return cached;
    const n = q.vars.length;
    const mk = (pairs: readonly Pair[], symmetric: boolean) => {
        const m = new Uint8Array(n * n);
        for (const [a, b] of pairs) {
            m[a * n + b] = 1;
            if (symmetric) m[b * n + a] = 1;
        }
        return m;
    };
    const inside = mk(q.inside, false);
    q.vars.forEach((v, i) => {
        // A frame's SPAN is inside itself. An INSIDE between two frames also asks them DISTINCT, a pair of its own.
        if (v.domain === 'frame') inside[i * n + i] = 1;
    });
    const e: Entailment = { n, m: [mk(q.before, false), mk(q.story, false), inside, mk(q.distinct, true)] };
    entailmentCache.set(q, e);
    return e;
}

/** One way to map a src unit: the (src variable, dst variable) pairs it binds, anchor first. */
type Option = readonly number[];

function stepOptions(s: QueryStep, dst: PatternQuery, dstSlots: readonly ReadonlyMap<string, number>[]): Option[] {
    const out: Option[] = [];
    dst.steps.forEach((w, i) => {
        if (w.move !== s.move) return;
        const slots = dstSlots[i];
        const pairs = [s.anchor, w.anchor];
        for (const [slot, filler] of s.slots) {
            const target = slots.get(slot);
            if (target === undefined) return;
            pairs.push(filler, target);
        }
        out.push(pairs);
    });
    return out;
}

function tieOptions(t: QueryTie, dst: PatternQuery): Option[] {
    const out: Option[] = [];
    for (const u of dst.ties) {
        if (u.code !== t.code || (t.at !== null && u.at === null)) continue;
        const head = t.at !== null && u.at !== null ? [t.anchor, u.anchor, t.at, u.at] : [t.anchor, u.anchor];
        // A symmetric tie lists each end in both TieA and TieB, so either src end may land on either dst end.
        const ends: [number, number][] = t.symmetric
            ? [
                  [u.a, u.b],
                  [u.b, u.a],
                  [u.a, u.a],
                  [u.b, u.b],
              ]
            : [[u.a, u.b]];
        for (const [ea, eb] of ends) out.push([...head, t.a, ea, t.b, eb]);
    }
    return out;
}

function frameOptions(f: QueryFrame, dst: PatternQuery): Option[] {
    const out: Option[] = [];
    for (const g of dst.frames) {
        if (f.listener !== null && g.listener === null) continue;
        const pairs = [f.anchor, g.anchor, f.teller, g.teller];
        if (f.listener !== null && g.listener !== null) pairs.push(f.listener, g.listener);
        out.push(pairs);
    }
    return out;
}

/** A homomorphism from `src` to `dst`, its absence, or UNDECIDED at the node bound. */
export function findHomomorphism(src: PatternQuery, dst: PatternQuery, opts: SearchOptions = {}): HomResult {
    const nodesMax = opts.nodesMax ?? HOM_NODES_MAX;
    const budget = opts.budget;
    const dstSlots = dst.steps.map((w) => new Map(w.slots));
    const anchors: { options: Option[]; name: string; rank: number }[] = [
        ...src.steps.map((s) => ({ options: stepOptions(s, dst, dstSlots), name: src.vars[s.anchor].name, rank: 0 })),
        ...src.ties.map((t) => ({ options: tieOptions(t, dst), name: src.vars[t.anchor].name, rank: 1 })),
        ...src.frames.map((f) => ({ options: frameOptions(f, dst), name: src.vars[f.anchor].name, rank: 2 })),
    ].sort((x, y) => x.rank - y.rank || x.options.length - y.options.length || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
    if (anchors.some((a) => a.options.length === 0)) return { status: 'NONE', nodes: 0 };

    const e = entailmentOf(dst);
    const n = src.vars.length;
    // Each src variable's comparisons: [kind, x, y].
    const comps: [CompKind, number, number][][] = Array.from({ length: n }, () => []);
    const note = (kind: CompKind, pairs: readonly Pair[]) => {
        for (const [x, y] of pairs) {
            comps[x].push([kind, x, y]);
            if (y !== x) comps[y].push([kind, x, y]);
        }
    };
    note(0, src.before);
    note(1, src.story);
    note(2, src.inside);
    note(3, src.distinct);

    const map = new Int32Array(n).fill(-1);
    const trail: number[] = [];
    const holds = (kind: CompKind, x: number, y: number): boolean => {
        const a = map[x];
        const b = map[y];
        if (kind === 3 && a === b) return false;
        return e.m[kind][a * e.n + b] === 1;
    };
    const bind = (x: number, y: number): boolean => {
        if (map[x] !== -1) return map[x] === y;
        map[x] = y;
        trail.push(x);
        for (const [kind, p, r] of comps[x]) if (map[p] !== -1 && map[r] !== -1 && !holds(kind, p, r)) return false;
        return true;
    };
    const undo = (to: number) => {
        while (trail.length > to) map[trail.pop()!] = -1;
    };

    let nodes = 0;
    let undecided = false;
    let exhausted = false;
    const search = (level: number): boolean => {
        if (level === anchors.length) return true;
        for (const option of anchors[level].options) {
            if (nodes >= nodesMax || (budget !== undefined && budget.remaining <= 0)) {
                undecided = true;
                exhausted = budget !== undefined && budget.remaining <= 0;
                return false;
            }
            nodes++;
            if (budget !== undefined) budget.remaining--;
            const mark = trail.length;
            let ok = true;
            for (let i = 0; i < option.length && ok; i += 2) ok = bind(option[i], option[i + 1]);
            if (ok && search(level + 1)) return true;
            undo(mark);
            if (undecided) return false;
        }
        return false;
    };

    if (search(0)) {
        if (map.some((v) => v === -1)) throw new Error('findHomomorphism: a variable no unit binds');
        return { status: 'FOUND', map: Array.from(map), nodes };
    }
    if (undecided) return { status: 'UNDECIDED', nodes, exhausted };
    return { status: 'NONE', nodes };
}
