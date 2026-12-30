/**
 * THE TWO WALKS (12.7), over the ways alone, every lock ignored: forward from the starts, backward from the endings. Pure,
 * and one pass each: a way is looked at once, whatever the shape or the depth, so a line of a hundred thousand rooms costs
 * a hundred thousand steps.
 *
 * What a walk does not reach is CERTAIN: no lock could open a way that is not there. What it reaches is only POSSIBLE to
 * reach, since the locks were not asked.
 */
import type { PlaceGraph } from './graph';

const NONE = -1;

export interface Walks {
    /** For each place: the one it was first reached from, itself for a start, -1 for one never reached. */
    reachedFrom: Int32Array;
    /** For each place: 1 when an ending can be reached from it. */
    canEnd: Uint8Array;
    /** The ways looked at. */
    steps: number;
}

export function walk(graph: PlaceGraph): Walks {
    const n = graph.places.length;
    const reachedFrom = new Int32Array(n).fill(NONE);
    const queue = new Int32Array(n);
    let steps = 0;
    let tail = 0;
    const reach = (place: number, from: number) => {
        if (reachedFrom[place] !== NONE) return;
        reachedFrom[place] = from;
        queue[tail++] = place;
    };
    for (const s of graph.starts) reach(s, s);
    for (let head = 0; head < tail; head += 1) {
        const at = queue[head]!;
        for (const to of graph.out[at]!) {
            steps += 1;
            reach(to, at);
        }
    }

    const canEnd = new Uint8Array(n);
    tail = 0;
    const end = (place: number) => {
        if (canEnd[place] === 1) return;
        canEnd[place] = 1;
        queue[tail++] = place;
    };
    for (const e of graph.endings) end(e);
    for (let head = 0; head < tail; head += 1) {
        for (const before of graph.in[queue[head]!]!) {
            steps += 1;
            end(before);
        }
    }
    return { reachedFrom, canEnd, steps };
}

export interface WalkFindings {
    unreachable: number[];
    deadEnds: number[];
    /** A dead end is said once, as a dead end. */
    traps: number[];
}

export function walkFindings(graph: PlaceGraph, walks: Walks): WalkFindings {
    const ending = new Set(graph.endings);
    const found: WalkFindings = { unreachable: [], deadEnds: [], traps: [] };
    for (let i = 0; i < graph.places.length; i += 1) {
        if (walks.reachedFrom[i] === NONE) found.unreachable.push(i);
        else if (graph.out[i]!.length === 0 && !ending.has(i)) found.deadEnds.push(i);
        else if (walks.canEnd[i] === 0) found.traps.push(i);
    }
    return found;
}

/** The places from a start to this one, by the steps the walk kept; empty for one it never reached. */
export function pathTo(walks: Walks, place: number): number[] {
    if (walks.reachedFrom[place] === NONE) return [];
    const path = [place];
    for (let at = place; walks.reachedFrom[at] !== at; at = walks.reachedFrom[at]!) path.push(walks.reachedFrom[at]!);
    return path.reverse();
}
