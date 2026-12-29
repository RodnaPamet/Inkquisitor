/**
 * GATES (12.7): what a set of things needs, as a graph of two kinds of node. `ALL` holds when every child holds, `ANY` when
 * one does; so ALL with no child always holds, and ANY with none never does. Pure, and it knows nothing of a game.
 *
 *   hold         start with nothing, let every gate open whose children hold, repeat until nothing changes: one look at
 *                each child, whatever the depth.
 *   closedKnots  among what does not hold, the sets that keep THEMSELVES shut: each stays shut even if everything outside
 *                it held. A thing that waits for such a set, or that waits for something else too, is in none; so what is
 *                named is where the trouble is, not all that suffers from it.
 *   opensWith    what of such a set would open if one thing in it held after all: what is left is shut for another reason
 *                than that one.
 *   shortestRing from a thing round to where it began, inside one such set, or what is left of it.
 *
 * There is no NOT, so a gate only ever opens, and the first of these always ends.
 */
export const ANY = 0;
export const ALL = 1;

export interface Gates {
    kind: number[];
    children: number[][];
    /** Never holds and never will: named here so that no reading of "if everything else held" opens it. */
    never: boolean[];
}

export function newGates(): Gates {
    return { kind: [], children: [], never: [] };
}

export function addGate(gates: Gates, kind: number, children: number[] = [], never = false): number {
    gates.kind.push(kind);
    gates.children.push(children);
    gates.never.push(never);
    return gates.kind.length - 1;
}

/** Steps taken, against the most there may be. One step is one child looked at. */
export interface Work {
    steps: number;
    readonly max: number;
}
const spent = (work: Work): boolean => work.steps > work.max;

/** Which gates hold, once nothing more opens. `among` holds only those looked at; anything else a child names is taken as `outside` says. */
function settle(gates: Gates, among: readonly number[], within: (node: number) => boolean, outside: (node: number) => boolean, work: Work): Set<number> {
    const waiting = new Map<number, number>();
    const parents = new Map<number, number[]>();
    const held = new Set<number>();
    const queue: number[] = [];
    const open = (node: number) => {
        if (held.has(node)) return;
        held.add(node);
        queue.push(node);
    };
    for (const node of among) {
        const all = gates.kind[node] === ALL;
        let left = 0;
        let any = false;
        for (const child of gates.children[node]!) {
            work.steps += 1;
            if (within(child)) {
                left += 1;
                const list = parents.get(child);
                if (list) list.push(node);
                else parents.set(child, [node]);
            } else if (outside(child)) any = true;
            else left = all ? Infinity : left;
        }
        if (all ? left === 0 : any) open(node);
        else if (all) waiting.set(node, left);
    }
    for (let i = 0; i < queue.length; i += 1) {
        for (const parent of parents.get(queue[i]!) ?? []) {
            work.steps += 1;
            if (gates.kind[parent] === ANY) open(parent);
            else if (!held.has(parent)) {
                const left = waiting.get(parent)! - 1;
                waiting.set(parent, left);
                if (left === 0) open(parent);
            }
        }
    }
    return held;
}

const everyNode = (gates: Gates): number[] => gates.kind.map((_, i) => i);

export function hold(gates: Gates): Set<number> {
    return settle(gates, everyNode(gates), () => true, () => false, { steps: 0, max: Infinity });
}

/** The groups that each lead round to themselves (Tarjan), with no recursion, so a long chain is no deeper than a short one. */
function circles(gates: Gates, among: readonly number[], within: ReadonlySet<number>, work: Work): number[][] {
    const index = new Map<number, number>();
    const low = new Map<number, number>();
    const onStack = new Set<number>();
    const stack: number[] = [];
    const out: number[][] = [];
    for (const root of among) {
        if (index.has(root)) continue;
        const calls: Array<{ node: number; next: number }> = [];
        const enter = (node: number) => {
            index.set(node, index.size);
            low.set(node, index.get(node)!);
            stack.push(node);
            onStack.add(node);
            calls.push({ node, next: 0 });
        };
        enter(root);
        while (calls.length > 0) {
            const call = calls.at(-1)!;
            const child = gates.children[call.node]![call.next];
            if (child !== undefined) {
                call.next += 1;
                work.steps += 1;
                if (!within.has(child)) continue;
                if (!index.has(child)) enter(child);
                else if (onStack.has(child)) low.set(call.node, Math.min(low.get(call.node)!, index.get(child)!));
                continue;
            }
            calls.pop();
            const parent = calls.at(-1);
            if (parent) low.set(parent.node, Math.min(low.get(parent.node)!, low.get(call.node)!));
            if (low.get(call.node) !== index.get(call.node)) continue;
            const group: number[] = [];
            let node: number;
            do {
                node = stack.pop()!;
                onStack.delete(node);
                group.push(node);
            } while (node !== call.node);
            if (group.length > 1 || gates.children[call.node]!.includes(call.node)) out.push(group.sort((a, b) => a - b));
        }
    }
    return out;
}

/** The sets that keep themselves shut (the header). Null when the work ran out before they were all told apart. */
export function closedKnots(gates: Gates, held: ReadonlySet<number>, work: Work): number[][] | null {
    const shut = everyNode(gates).filter((n) => !held.has(n));
    const queue = [shut];
    const out: number[][] = [];
    for (let i = 0; i < queue.length; i += 1) {
        for (const group of circles(gates, queue[i]!, new Set(queue[i]!), work)) {
            if (spent(work)) return null;
            const inside = new Set(group);
            const opened = settle(gates, group, (n) => inside.has(n), (n) => !gates.never[n], work);
            // Shut as a whole: a set that keeps itself shut. Part of it opened: what is left is looked at again by itself.
            if (opened.size === 0) out.push(group);
            else if (opened.size < group.length) queue.push(group.filter((n) => !opened.has(n)));
        }
        if (spent(work)) return null;
    }
    return out;
}

/** One such set, ready to be asked what one thing in it would open. */
export interface Knot {
    members: ReadonlySet<number>;
    /** Who in the set waits for each, and how many of the set each `ALL` waits for (never, where it waits for what never holds). */
    parents: ReadonlyMap<number, readonly number[]>;
    waiting: ReadonlyMap<number, number>;
}

export function knotOf(gates: Gates, group: readonly number[], work: Work): Knot {
    const members = new Set(group);
    const parents = new Map<number, number[]>();
    const waiting = new Map<number, number>();
    for (const node of group) {
        let left = 0;
        for (const child of gates.children[node]!) {
            work.steps += 1;
            if (gates.never[child]) left = Infinity;
            if (!members.has(child)) continue;
            left += 1;
            const list = parents.get(child);
            if (list) list.push(node);
            else parents.set(child, [node]);
        }
        waiting.set(node, left);
    }
    return { members, parents, waiting };
}

/** What of the set would open if `node`, one of it, held, with everything outside the set open too; `node` among them. It stops as soon as `until` opens. */
export function opensWith(gates: Gates, knot: Knot, node: number, until: number, work: Work): Set<number> {
    const opened = new Set([node]);
    const left = new Map<number, number>();
    const queue = [node];
    for (let i = 0; i < queue.length && !opened.has(until); i += 1) {
        for (const parent of knot.parents.get(queue[i]!) ?? []) {
            work.steps += 1;
            if (opened.has(parent)) continue;
            if (gates.kind[parent] === ALL) {
                const now = (left.get(parent) ?? knot.waiting.get(parent)!) - 1;
                left.set(parent, now);
                if (now > 0) continue;
            }
            opened.add(parent);
            queue.push(parent);
        }
    }
    return opened;
}

/** The shortest way from `start` round to `end` along children that are `within`, both included; null when there is none, or the work ran out. */
export function shortestRing(gates: Gates, within: (node: number) => boolean, start: number, end: number, work: Work): number[] | null {
    const cameFrom = new Map<number, number>([[start, start]]);
    const queue = [start];
    for (let i = 0; i < queue.length && !cameFrom.has(end); i += 1) {
        for (const child of gates.children[queue[i]!]!) {
            work.steps += 1;
            if (!within(child) || cameFrom.has(child)) continue;
            cameFrom.set(child, queue[i]!);
            queue.push(child);
        }
        if (spent(work)) return null;
    }
    if (!cameFrom.has(end)) return null;
    const ring = [end];
    while (ring.at(-1) !== start) ring.push(cameFrom.get(ring.at(-1)!)!);
    return ring.reverse();
}
