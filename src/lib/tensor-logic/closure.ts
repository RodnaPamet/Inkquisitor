/**
 * The closure built-in's canonical breadth-first walk (Phase 8.0: "Transitive closure is a built-in: breadth-first
 * from bound sources, as `reach.ts` walks layers"), shared by both evaluators so a closure's PATH is defined once.
 *
 * From a source s over a binary relation's edges: the first frontier is {s}; each layer expands the frontier in
 * ascending id order and each node's edges in ascending target order, and a node not yet reached is reached from the
 * first frontier node that has an edge to it (the least, since the frontier is walked in order). The source is not
 * counted as reached at the start, so CLOSURE(R, s, s) holds only through a cycle. A node's distance is its layer, and
 * its path walks parents back for exactly that many steps. The walk stops when a layer reaches nothing new. When
 * `layersMax` layers have been taken with a frontier left, that frontier is expanded once more as a PROBE: if it
 * reaches a node not yet reached the walk is `truncated` (the node is not added), and otherwise it was complete. So a
 * walk needing exactly `layersMax` layers is whole, as a fixpoint needing exactly its round cap is. A truncated walk's
 * reached nodes are reached (a lower bound), each with a true path. A walk never takes more layers than the domain
 * has nodes: a layer that reaches nothing new ends it.
 *
 * The walk is a generator (`walkSteps`) told what it reads: every adjacency probe and edge looked at, every node a
 * layer's sort or the final sort places, every node written into the next frontier, and every node written into the
 * result is one unit given to the meter's
 * `read`, which answers whether the event loop is to be given back now; and each node is announced to `reach` BEFORE
 * it is added, so an evaluator can hold (or refuse) its bytes first. `walk` drives it to the end with no meter, for the
 * reference evaluator.
 *
 * This module defines the walk; `evaluateReference` checks reachability against its own all-pairs closure.
 */
import { SORT_RUN, sortSteps } from './sort';

export interface Walk {
    /** Reached node ids, ascending. */
    readonly reached: Int32Array;
    readonly parent: Int32Array;
    readonly dist: Int32Array;
    /** Reason set of the path to each reached node (the union of its edges' reasons); 0 when every edge is true. */
    readonly reasons: Int32Array;
    readonly truncated: boolean;
    /** Edges read (one per adjacency probe and one per edge looked at), for the engine's work count. */
    readonly reads: number;
}

export interface Adjacency {
    /** Edges leaving `u`, as [start, end) into `to` / `edgeReasons`, targets ascending. */
    range(u: number): readonly [number, number];
    readonly to: Int32Array;
    /** Per edge: 0 when the edge is true. */
    readonly edgeReasons: Int32Array;
}

export interface WalkMeter {
    /** `n` units read (probes, edges, sorted and written nodes); true when the event loop is to be given back now. */
    read(n: number): boolean;
    /** A node is about to be reached: its bytes are held first (an evaluator may refuse by throwing). */
    reach(): void;
}

const FREE_METER: WalkMeter = { read: () => false, reach: () => undefined };

/** The walk's steps, as the header describes. */
export function* walkSteps(adj: Adjacency, source: number, layersMax: number, union: (a: number, b: number) => number, meter: WalkMeter): Generator<void, Walk> {
    const reachedAt = new Map<number, number>();
    const parent: number[] = [];
    const dist: number[] = [];
    const reasons: number[] = [];
    const nodes: number[] = [];
    let frontier: number[] = [source];
    let frontierReasons: number[] = [0];
    let layer = 0;
    let reads = 0;
    let truncated = false;
    const sortMeter = { tick: (n: number) => meter.read(n) };
    /** Indices 0..n−1 ordered by the node each names, through the one sort. */
    const byNode = function* (of: readonly number[]): Generator<void, readonly number[]> {
        const n = of.length;
        const idx = new Array<number>(n);
        const sorted = yield* sortSteps(idx, n, (x, y) => of[x] - of[y], n > SORT_RUN ? new Array<number>(n) : null, sortMeter, { identity: true });
        return sorted as number[];
    };
    while (frontier.length > 0) {
        if (layer === layersMax) {
            // The probe: does the frontier reach anything new? Its reads are counted; nothing it finds is added.
            probe: for (const u of frontier) {
                const [start, end] = adj.range(u);
                reads++;
                if (meter.read(1)) yield;
                for (let e = start; e < end; e++) {
                    reads++;
                    if (meter.read(1)) yield;
                    if (!reachedAt.has(adj.to[e])) {
                        truncated = true;
                        break probe;
                    }
                }
            }
            break;
        }
        layer++;
        const next: number[] = [];
        const nextReasons: number[] = [];
        for (let i = 0; i < frontier.length; i++) {
            const u = frontier[i];
            const [start, end] = adj.range(u);
            reads++;
            if (meter.read(1)) yield;
            for (let e = start; e < end; e++) {
                reads++;
                if (meter.read(1)) yield;
                const v = adj.to[e];
                if (reachedAt.has(v)) continue;
                meter.reach();
                const r = union(frontierReasons[i], adj.edgeReasons[e]);
                reachedAt.set(v, nodes.length);
                nodes.push(v);
                parent.push(u);
                dist.push(layer);
                reasons.push(r);
                next.push(v);
                nextReasons.push(r);
            }
        }
        // The next frontier in node order, a unit a node written.
        const order = yield* byNode(next);
        frontier = [];
        frontierReasons = [];
        for (let k = 0; k < order.length; k++) {
            frontier.push(next[order[k]]);
            frontierReasons.push(nextReasons[order[k]]);
            if (meter.read(1)) yield;
        }
    }
    const order = yield* byNode(nodes);
    const n = order.length;
    const out = { reached: new Int32Array(n), parent: new Int32Array(n), dist: new Int32Array(n), reasons: new Int32Array(n) };
    for (let k = 0; k < n; k++) {
        const i = order[k];
        out.reached[k] = nodes[i];
        out.parent[k] = parent[i];
        out.dist[k] = dist[i];
        out.reasons[k] = reasons[i];
        if (meter.read(1)) yield;
    }
    return { ...out, truncated, reads };
}

/** The walk driven to the end, with nothing counted (the reference evaluator's). */
export function walk(adj: Adjacency, source: number, layersMax: number, union: (a: number, b: number) => number): Walk {
    const gen = walkSteps(adj, source, layersMax, union, FREE_METER);
    for (;;) {
        const step = gen.next();
        if (step.done) return step.value;
    }
}

/** Index of `node` among a walk's reached nodes, or −1. */
export function reachedIndex(w: Walk, node: number): number {
    let lo = 0;
    let hi = w.reached.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const v = w.reached[mid];
        if (v === node) return mid;
        if (v < node) lo = mid + 1;
        else hi = mid - 1;
    }
    return -1;
}

/** The path source → … → node, by parents, exactly `dist` steps back. */
export function pathTo(w: Walk, source: number, node: number): number[] {
    const out: number[] = [node];
    let i = reachedIndex(w, node);
    let steps = w.dist[i];
    while (steps > 1) {
        const p = w.parent[i];
        out.push(p);
        i = reachedIndex(w, p);
        steps--;
    }
    out.push(source);
    return out.reverse();
}
