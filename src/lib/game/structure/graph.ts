/**
 * THE GRAPH OF A GAME (12.7), built from links read in full. Pure.
 *
 *   PLACES are the LEVELs, joined by `leads_to`; `flow_role` marks the starts and the endings.
 *   A LOCK is what a way, or a quest, asks for. A way with a condition has that condition and nothing else: `needs` alone
 *   decides it. With none, what opens the level it leads to is counted (`opens`, `opened_by`): nothing means open, one
 *   thing means that one is needed, several mean it is not decided how they combine. A quest is read the same way, over
 *   the links that open it.
 *   A SOURCE is where a thing comes from: a resource's start amount, or a link that gives it. A thing with none is
 *   SOURCELESS: what depends on it is never called locked, since its source may only be unwritten.
 */
import { openersOf, type Condition } from '@/lib/bible/condition';
import type { StructureEntry, StructureGame, StructureLink } from './game';
import type { StructureKind, StructureLinkType } from './vocabulary';

export interface PlaceGraph {
    /** The levels, in the order they were read; every index below is into it. */
    places: readonly string[];
    out: ReadonlyArray<readonly number[]>;
    in: ReadonlyArray<readonly number[]>;
    starts: readonly number[];
    endings: readonly number[];
}

/**
 * What a way or a quest asks for. `openers` are read only where there is no condition, and every way to one level that has
 * none holds the SAME lock (the same object): a reader may keep what it works out for it by the lock itself.
 */
export type Lock = { by: 'CONDITION'; needs: Condition } | { by: 'OPENERS'; openers: readonly string[] };

/** One thing with a lock: a way (its link, and the level it leads to), or a quest. */
export interface Locked {
    /** The entry that opens: the level a way leads to, or the quest. */
    opened: string;
    way: StructureLink | null;
    lock: Lock;
}

export interface StructureGraph {
    entries: ReadonlyMap<string, StructureEntry>;
    links: readonly StructureLink[];
    standing: ReadonlySet<string>;
    places: PlaceGraph;
    ways: readonly Locked[];
    quests: readonly Locked[];
    sourceless: ReadonlySet<string>;
    /** The links of a type that start at an entry, and that end at one. */
    from(id: string, type: StructureLinkType): readonly StructureLink[];
    into(id: string, type: StructureLinkType): readonly StructureLink[];
}

const NO_LINKS: readonly StructureLink[] = [];

function placeGraph(entries: readonly StructureEntry[], links: readonly StructureLink[]): PlaceGraph {
    const levels = entries.filter((e) => e.kind === 'LEVEL');
    const at = new Map(levels.map((e, i) => [e.id, i] as const));
    const out: number[][] = levels.map(() => []);
    const into: number[][] = levels.map(() => []);
    for (const l of links) {
        if (l.type !== 'leads_to') continue;
        const a = at.get(l.fromId);
        const b = at.get(l.toId);
        if (a === undefined || b === undefined) continue;
        out[a]!.push(b);
        into[b]!.push(a);
    }
    const marked = (role: string) => levels.flatMap((e, i) => (e.flowRole === role ? [i] : []));
    return { places: levels.map((e) => e.id), out, in: into, starts: marked('start'), endings: marked('ending') };
}

/** The links that give a thing of this kind, as (type, which end of the link the thing is). */
const GIVEN_BY: Partial<Record<StructureKind, ReadonlyArray<readonly [StructureLinkType, 'from' | 'to']>>> = {
    RESOURCE: [['produces', 'to'], ['pays_out', 'to'], ['earned_from', 'from'], ['converts_to', 'to']],
    ITEM: [['found_in', 'from'], ['earned_from', 'from'], ['pays_for', 'to']],
    ABILITY: [['granted_by', 'from'], ['pays_for', 'to']],
    ENCOUNTER: [['holds', 'to']],
    ENEMY: [['appears_in', 'from']],
};

/**
 * The things with no source at all. Two resources that only turn into each other have none either: each says it comes from
 * the other, and neither ever begins.
 */
function withoutSource(entries: readonly StructureEntry[], from: StructureGraph['from'], into: StructureGraph['into']): Set<string> {
    const out = new Set<string>();
    const givers = (id: string, kind: StructureKind) => (GIVEN_BY[kind] ?? []).flatMap(([type, end]) => (end === 'from' ? from(id, type) : into(id, type)));
    const onlyTurned = new Set<string>();
    for (const e of entries) {
        if (!GIVEN_BY[e.kind] || (e.kind === 'RESOURCE' && (e.startAmount ?? 0) > 0)) continue;
        const given = givers(e.id, e.kind);
        if (given.length === 0) out.add(e.id);
        else if (given.every((l) => l.type === 'converts_to')) onlyTurned.add(e.id);
    }
    // A resource turned out of one that begins somewhere (or whose source is only unwritten) comes from there: taken off,
    // and so is what is turned out of it. What is left lies on a circle or past one.
    const queue = entries.filter((e) => e.kind === 'RESOURCE' && !onlyTurned.has(e.id)).map((e) => e.id);
    for (let i = 0; i < queue.length; i += 1) for (const l of from(queue[i]!, 'converts_to')) if (onlyTurned.delete(l.toId)) queue.push(l.toId);
    // Past a circle and on none: what it is turned out of is said. Taken off from the ends that turn into nothing left.
    const onward = new Map([...onlyTurned].map((id) => [id, from(id, 'converts_to').filter((l) => onlyTurned.has(l.toId)).length] as const));
    const ends = [...onlyTurned].filter((id) => onward.get(id) === 0);
    for (let i = 0; i < ends.length; i += 1) {
        onlyTurned.delete(ends[i]!);
        for (const l of into(ends[i]!, 'converts_to')) {
            if (!onlyTurned.has(l.fromId)) continue;
            const left = onward.get(l.fromId)! - 1;
            onward.set(l.fromId, left);
            if (left === 0) ends.push(l.fromId);
        }
    }
    for (const id of onlyTurned) out.add(id);
    return out;
}

export function structureGraph(game: StructureGame): StructureGraph {
    const entries = new Map(game.entries.map((e) => [e.id, e] as const));
    // A link to an entry that was not read (past a bound, or of a kind this version does not know) goes with that entry.
    const links = game.links.filter((l) => entries.has(l.fromId) && entries.has(l.toId));
    const byFrom = new Map<string, StructureLink[]>();
    const byTo = new Map<string, StructureLink[]>();
    const push = (map: Map<string, StructureLink[]>, key: string, l: StructureLink) => {
        const held = map.get(key);
        if (held) held.push(l);
        else map.set(key, [l]);
    };
    for (const l of links) {
        push(byFrom, `${l.type} ${l.fromId}`, l);
        push(byTo, `${l.type} ${l.toId}`, l);
    }
    const from: StructureGraph['from'] = (id, type) => byFrom.get(`${type} ${id}`) ?? NO_LINKS;
    const into: StructureGraph['into'] = (id, type) => byTo.get(`${type} ${id}`) ?? NO_LINKS;

    // What opens an entry is worked out once for the entry, and every way to it that has no condition shares that one lock:
    // two thousand ways into a room that eight thousand things open are two thousand looks, not sixteen million.
    const opening = new Map<string, Lock>();
    const openersLock = (opened: string): Lock => {
        let lock = opening.get(opened);
        if (!lock) {
            lock = { by: 'OPENERS', openers: [...new Set([...into(opened, 'opens').map((l) => l.fromId), ...from(opened, 'opened_by').map((l) => l.toId)])] };
            opening.set(opened, lock);
        }
        return lock;
    };
    const lockOf = (opened: string, needs: Condition | null): Lock => (needs !== null ? { by: 'CONDITION', needs } : openersLock(opened));
    return {
        entries,
        links,
        standing: game.standing,
        places: placeGraph(game.entries, links),
        ways: links.filter((l) => l.type === 'leads_to').map((way) => ({ opened: way.toId, way, lock: lockOf(way.toId, way.needs) })),
        quests: game.entries.filter((e) => e.kind === 'QUEST').map((q) => ({ opened: q.id, way: null, lock: lockOf(q.id, q.needs) })),
        sourceless: withoutSource(game.entries, from, into),
        from,
        into,
    };
}

/** The links that say what opens an entry, as `openersOf` (condition.ts) reads them: the element page's own rule. */
export function openersFor(graph: StructureGraph, opened: string): Set<string> {
    const near = [...graph.into(opened, 'opens'), ...graph.from(opened, 'opened_by'), ...graph.from(opened, 'requires')];
    return openersOf(opened, near.map((l) => ({ type: l.type, fromElementId: l.fromId, toElementId: l.toId })));
}

/** An atom that can never hold: its entry was deleted, or it asks for more of a resource than the player can hold. */
export function neverHolds(graph: StructureGraph, atom: { id: string; atLeast: number }): boolean {
    const entry = graph.entries.get(atom.id);
    if (!entry) return !graph.standing.has(atom.id);
    return entry.kind === 'RESOURCE' && entry.cap !== null && atom.atLeast > entry.cap;
}
