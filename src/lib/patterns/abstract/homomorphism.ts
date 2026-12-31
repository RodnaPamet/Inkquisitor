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
 * THE REQUIRED SLOTS ARE CHASED. The input shape refuses an occurrence that leaves a required slot of its move empty
 * (`SLOT_REQUIRED`), so over every work a dst step that leaves a required slot unbound holds exactly where the same step
 * with that slot bound to an entity nobody else names holds. The search reads dst so (`chasedQuery`): every required slot
 * a dst step leaves unbound is filled by a fresh entity variable of its own, one a step and slot, with no atom and no
 * comparison beside its slot. A src step may then bind that slot to a role it uses nowhere else; a role it also uses in
 * another slot, a tie, a frame or a DISTINCT must map to the fresh variable there too, which nothing in dst entails, so
 * the map fails as it should. Two patterns that differ only by such a binding are therefore equivalent, both ways.
 * An OPTIONAL slot is never chased: an occurrence may leave one empty, so binding one is a real constraint.
 *
 * THE SEARCH moves whole units (`query.ts`): a src step maps to a dst step of the same move whose filled slots (after
 * the chase) include the src step's; a tie to a tie of the same code that has an `at` when the src tie has one; a frame
 * to a frame with a listener when the src frame has one. Assigning a unit binds its anchor and its fillers at once; a
 * filler already bound elsewhere must agree, and every comparison whose two ends are bound is checked as soon as they
 * are. Steps go first, fewest candidates first (then by name), then ties, then frames, so a tie's `at` meets its step
 * already bound.
 *
 *   Bound: each (unit, candidate) attempt is one node; at `nodesMax` (and when a shared `NodeBudget` runs out) the
 *   search answers UNDECIDED. The depth is at most the units (at most 16: each owns an atom), and each node does
 *   bounded work (a few fillers, each comparison of the variable bound looked up in a matrix).
 *   FOUND is a homomorphism: every atom belongs to a unit, and every variable is a unit's anchor or a filler.
 *   NONE is exhaustive: propagation only forces what any homomorphism must take, and every candidate is tried.
 *   Incomplete only towards caution: entailment is the closures alone, and of the input shape's rules only the required
 *   slots are chased (an occurrence's one filler per slot, for one, is not), so a missed homomorphism keeps an atom in
 *   minimisation or reads one of two equivalent patterns as more specific or more general than the other, or UNRELATED,
 *   or UNDECIDED, in a comparison.
 *
 * Client-safe: pure functions over plain data.
 */
import { isMoveCode, moveByCode } from '@/lib/patterns/vocabulary';
import { HOM_NODES_MAX } from './limits';
import { assemble, namedOf, type Pair, type PatternQuery, type QueryAtom, type QueryFrame, type QueryStep, type QueryTie } from './query';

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
const chaseCache = new WeakMap<PatternQuery, PatternQuery>();

/**
 * The query with every required slot its steps leave unbound filled by a fresh entity variable (the header): the fresh
 * variables come after the query's own, so every index and comparison of the query stands; each has its one `Arg_<slot>`
 * atom and nothing else. A query whose steps fill every required slot is returned as it is. Over every work the input
 * shape builds, the chased query holds exactly where the query does.
 */
export function chasedQuery(q: PatternQuery): PatternQuery {
    const cached = chaseCache.get(q);
    if (cached !== undefined) return cached;
    const vars = [...q.vars];
    const atoms: QueryAtom[] = [...q.atoms];
    let added = 0;
    const steps: QueryStep[] = q.steps.map((s) => {
        if (!isMoveCode(s.move)) return s;
        const filled = new Set(s.slots.map(([slot]) => slot));
        const extra: [string, number][] = [];
        for (const def of moveByCode(s.move).slots) {
            if (!def.required || filled.has(def.key)) continue;
            const v = vars.length;
            vars.push({ name: `~chase.${q.vars[s.anchor].name}.${def.key}`, domain: 'entity' });
            atoms.push({ rel: `Arg_${def.key}`, args: [{ v: s.anchor }, { v }] });
            extra.push([def.key, v]);
            added++;
        }
        if (extra.length === 0) return s;
        return { ...s, slots: [...s.slots, ...extra].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)) };
    });
    const out = added === 0 ? q : { ...q, vars, atoms, steps };
    chaseCache.set(q, out);
    return out;
}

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

/**
 * The query with every IDLE required binding read away: each `Arg_<slot>` atom of a required slot whose filler is an
 * entity that no other atom and no comparison names (a role the pattern binds there and nowhere else). It is the other
 * side of the chase: over every work it holds exactly where the query does, and the chase of either is the same
 * pattern, so two patterns that differ only by such a binding read away to one query. The abstraction names a core by
 * the canonical form of this (`validate.ts`), so they are one candidate. A query with no idle binding is returned as it is.
 */
export function unchasedQuery(q: PatternQuery): PatternQuery {
    const uses = new Array<number>(q.vars.length).fill(0);
    for (const a of q.atoms) for (const t of a.args) if ('v' in t) uses[t.v]++;
    for (const list of [q.before, q.story, q.inside, q.distinct]) {
        for (const [a, b] of list) {
            uses[a]++;
            uses[b]++;
        }
    }
    const moveOf = new Map(q.steps.map((s) => [s.anchor, s.move] as const));
    const idle = (a: QueryAtom): boolean => {
        if (!a.rel.startsWith('Arg_')) return false;
        const [head, filler] = a.args;
        if (!('v' in head) || filler === undefined || !('v' in filler)) return false;
        const move = moveOf.get(head.v);
        if (move === undefined || !isMoveCode(move)) return false;
        const slot = moveByCode(move).slots.find((d) => d.key === a.rel.slice(4));
        return slot !== undefined && slot.required && q.vars[filler.v].domain === 'entity' && uses[filler.v] === 1;
    };
    if (!q.atoms.some(idle)) return q;
    const named = namedOf(q);
    return assemble({ ...named, atoms: named.atoms.filter((_, i) => !idle(q.atoms[i])) });
}

/**
 * A homomorphism from `src` to `target` (read chased, `chasedQuery`), its absence, or UNDECIDED at the node bound. A FOUND
 * map gives each src variable a variable of the chased target: one of the target's own, or a fresh one past them.
 */
export function findHomomorphism(src: PatternQuery, target: PatternQuery, opts: SearchOptions = {}): HomResult {
    const dst = chasedQuery(target);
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
