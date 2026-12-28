/**
 * A PATTERN REDUCED TO ITS CORE (Phase 8.1, ABSTRACT): the smallest pattern equivalent to it over every work, and the
 * core written back as a pattern. Outside the engine, as `query.ts` says.
 *
 * MINIMISATION removes whole units while the result stays equivalent:
 *
 *   repeat: for each unit, frames first, then ties, then steps, each kind by anchor name descending:
 *     q' = q without the unit; if q maps into q' (a homomorphism), q = q' and start again
 *   until a pass removes nothing
 *
 *   Each step is an equivalence: q' holds wherever q does (q' is q with atoms dropped and its closed comparisons
 *   restricted), and the homomorphism q → q' gives that q holds wherever q' does.
 *   Bound: at most U + 1 passes of at most U searches (U ≤ 16 units), each within its node bound; the units fall by one
 *   at each restart, so it terminates. An UNDECIDED search keeps its unit (counted in `undecided`).
 *   Unit granularity loses nothing: a homomorphism that maps one atom of a step away maps the step to another step of
 *   its move, and with it all of the step's atoms, so the core is always the shape of a pattern.
 *
 * Client-safe: pure functions over plain data.
 */
import { roleVar, type PatternConstraint, type PatternDef, type PatternFrame, type PatternStep, type PatternTie } from '@/lib/patterns/input-shape';
import { findHomomorphism, type SearchOptions } from './homomorphism';
import { frameSpansOf, frameSpansWritable, removeUnit, type Pair, type PatternQuery } from './query';

export interface CoreResult {
    readonly query: PatternQuery;
    readonly removed: number;
    readonly undecided: number;
    /** Nodes the searches spent, all of them. */
    readonly nodes: number;
    /** A shared budget ran out: the result is equivalent, but may not be the core. */
    readonly exhausted: boolean;
}

const KIND_ORDER = { FRAME: 0, TIE: 1, STEP: 2 } as const;

/** The units of q in minimisation's order: frames, ties, then steps, each by anchor name descending. */
function removalOrder(q: PatternQuery): number[] {
    return q.units
        .map((u, i) => ({ i, kind: KIND_ORDER[u.kind], name: q.vars[u.anchor].name }))
        .sort((x, y) => x.kind - y.kind || (x.name < y.name ? 1 : x.name > y.name ? -1 : 0))
        .map((u) => u.i);
}

/** The core of q: the units no homomorphism can map away, within the searches' bounds. */
export function minimiseToCore(q: PatternQuery, opts: SearchOptions = {}): CoreResult {
    let current = q;
    let removed = 0;
    let undecided = 0;
    let nodes = 0;
    let exhausted = false;
    outer: for (;;) {
        for (const unit of removalOrder(current)) {
            const next = removeUnit(current, unit);
            const r = findHomomorphism(current, next, opts);
            nodes += r.nodes;
            if (r.status === 'FOUND') {
                current = next;
                removed++;
                continue outer;
            }
            if (r.status === 'UNDECIDED') {
                undecided++;
                if (r.exhausted) {
                    exhausted = true;
                    break outer;
                }
            }
        }
        break;
    }
    return { query: current, removed, undecided, nodes, exhausted };
}

// ─── The core as a pattern ──────────────────────────────────────────────────────────────────────────────────────────

const ROLE = /^r_(.+)$/;
const STEP = /^s_(.+)$/;
const FRAME = /^f_(.+)$/;
const TIE = /^t_(\d+)$/;

const pairKey = ([a, b]: Pair): string => `${a},${b}`;

/** Whether `reduced` closes back to exactly `closed` (reflexive pairs aside). */
function closesTo(reduced: readonly Pair[], closed: ReadonlySet<string>): boolean {
    const nodes = [...new Set(reduced.flat())];
    const at = new Map(nodes.map((v, i) => [v, i] as const));
    const n = nodes.length;
    const m = new Uint8Array(n * n);
    for (const [a, b] of reduced) m[at.get(a)! * n + at.get(b)!] = 1;
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (m[i * n + k] === 1) for (let j = 0; j < n; j++) if (m[k * n + j] === 1) m[i * n + j] = 1;
    let count = 0;
    for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
            if (i === j || m[i * n + j] === 0) continue;
            if (!closed.has(pairKey([nodes[i], nodes[j]]))) return false;
            count++;
        }
    return count === closed.size;
}

/**
 * The transitive reduction of a closed relation: each pair no third element connects. An acyclic relation's reduction
 * is unique and closes back to it; where frames of one span make a cycle it may not, and the closed relation is kept.
 */
function reduction(pairs: readonly Pair[]): Pair[] {
    const closed = new Set(pairs.map(pairKey));
    const nodes = [...new Set(pairs.flat())];
    const reduced = pairs.filter(([a, b]) => !nodes.some((c) => c !== a && c !== b && closed.has(pairKey([a, c])) && closed.has(pairKey([c, b]))));
    return closesTo(reduced, closed) ? reduced : [...pairs];
}

/**
 * The INSIDE constraints that state a query's span containments, as the engine reads INSIDE (`query.ts`):
 *   between frames, every containment whose two frames are DISTINCT, each one written (an INSIDE between frames states
 *   both, and a DISTINCT between frames has no other way to be written); the containments the closure derives from them
 *   follow, and a query whose containments between frames do not all follow is a programming error (`removeUnit` and
 *   `queryOfRule` never make one);
 *   from an occurrence, a reduction over the frames' order: an occurrence's frame is left out when another of its frames
 *   lies inside it, the frames of one span kept by index, so reading them back closes to exactly what the query holds.
 */
function insideConstraints(q: PatternQuery): Pair[] {
    if (!frameSpansWritable(q)) throw new Error('patternDefOfQuery: a span containment between frames no INSIDE can state');
    const { stated } = frameSpansOf(q);
    const isFrame = (i: number) => q.vars[i].domain === 'frame';
    const frameIn = new Set(q.inside.filter(([a]) => isFrame(a)).map(pairKey));
    const framesOf = new Map<number, number[]>();
    for (const [x, f] of q.inside) if (!isFrame(x)) (framesOf.get(x) ?? framesOf.set(x, []).get(x)!).push(f);
    const fromOccurrences: Pair[] = [];
    for (const [x, frames] of framesOf) {
        for (const f of frames) {
            // Another frame g of x lies inside f (strictly, or with f's span and a lower index): (x, f) follows from (x, g).
            const covered = frames.some((g) => g !== f && frameIn.has(pairKey([g, f])) && (!frameIn.has(pairKey([f, g])) || g < f));
            if (!covered) fromOccurrences.push([x, f]);
        }
    }
    return [...stated, ...fromOccurrences].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

/**
 * The query written back as a pattern named `name`. Its roles are the surviving role variables in the original's order
 * (a role merged into another by SAME is its representative's key); its steps, ties and frames are read off its units;
 * its constraints are the transitive reductions of the TELLING and STORY orders, the INSIDE pairs that state its span
 * containments (`insideConstraints`), and the DISTINCT pairs between roles a surviving tie does not already give
 * (`queryOfRule` reads a tie's ends as DISTINCT whatever the rule says, and the frames of an INSIDE between frames). So
 * `queryOfRule(patternRule(patternDefOfQuery(q, …)))` is q up to the names of its tie variables.
 */
export function patternDefOfQuery(q: PatternQuery, original: PatternDef, name: string): PatternDef {
    const nameOf = (i: number) => q.vars[i].name;
    const roleOf = (i: number): string => {
        const m = ROLE.exec(nameOf(i));
        if (m === null) throw new Error('patternDefOfQuery: a slot or a tie end that is no role');
        return m[1];
    };
    const optionalRole = (i: number): string | undefined => ROLE.exec(nameOf(i))?.[1];
    const stepOf = (i: number): string => {
        const m = STEP.exec(nameOf(i));
        if (m === null) throw new Error('patternDefOfQuery: an order over something that is no step');
        return m[1];
    };
    const itemOf = (i: number): string => {
        const m = STEP.exec(nameOf(i)) ?? FRAME.exec(nameOf(i));
        if (m === null) throw new Error('patternDefOfQuery: an INSIDE over something that is no step or frame');
        return m[1];
    };
    const frameOf = (i: number): string => {
        const m = FRAME.exec(nameOf(i));
        if (m === null) throw new Error('patternDefOfQuery: an INSIDE whose frame is no frame');
        return m[1];
    };
    const names = new Set(q.vars.map((v) => v.name));

    const roles = original.roles.filter((r) => names.has(roleVar(r)));
    const stepOrder = new Map(original.steps.map((s, i) => [s.key, i] as const));
    const steps: PatternStep[] = q.steps
        .map((s) => ({ key: stepOf(s.anchor), move: s.move, slots: Object.fromEntries(s.slots.map(([slot, filler]) => [slot, roleOf(filler)])) }))
        .sort((x, y) => (stepOrder.get(x.key) ?? 0) - (stepOrder.get(y.key) ?? 0));
    const tieIndex = (i: number) => Number(TIE.exec(nameOf(i))?.[1] ?? 0);
    const ties: PatternTie[] = [...q.ties]
        .sort((x, y) => tieIndex(x.anchor) - tieIndex(y.anchor))
        .map((t) => ({ tie: t.code, a: roleOf(t.a), b: roleOf(t.b), ...(t.at !== null ? { at: stepOf(t.at) } : {}) }));
    const frameOrder = new Map((original.frames ?? []).map((f, i) => [f.key, i] as const));
    const frames: PatternFrame[] = q.frames
        .map((f) => {
            const teller = optionalRole(f.teller);
            const listener = f.listener !== null ? optionalRole(f.listener) : undefined;
            return { key: frameOf(f.anchor), ...(teller !== undefined ? { teller } : {}), ...(listener !== undefined ? { listener } : {}) };
        })
        .sort((x, y) => (frameOrder.get(x.key) ?? 0) - (frameOrder.get(y.key) ?? 0));

    const tieEnds = new Set(q.ties.map((t) => `${Math.min(t.a, t.b)},${Math.max(t.a, t.b)}`));
    const constraints: PatternConstraint[] = [
        ...reduction(q.before).map(([a, b]) => ({ kind: 'BEFORE' as const, a: stepOf(a), b: stepOf(b), order: 'TELLING' as const })),
        ...reduction(q.story).map(([a, b]) => ({ kind: 'BEFORE' as const, a: stepOf(a), b: stepOf(b), order: 'STORY' as const })),
        ...insideConstraints(q).map(([a, b]) => ({ kind: 'INSIDE' as const, item: itemOf(a), frame: frameOf(b) })),
        ...q.distinct
            .filter(([a, b]) => !tieEnds.has(`${a},${b}`) && q.vars[a].domain === 'entity' && q.vars[b].domain === 'entity')
            .map(([a, b]) => ({ kind: 'DISTINCT' as const, a: roleOf(a), b: roleOf(b) })),
    ];
    return { name, roles, steps, ...(ties.length > 0 ? { ties } : {}), ...(frames.length > 0 ? { frames } : {}), ...(constraints.length > 0 ? { constraints } : {}) };
}
