/**
 * THE LOCKS (12.7). Start with nothing; open every place whose lock holds, collect what is there, repeat until nothing
 * changes (`hold`, gates.ts). Pure.
 *
 *   A place is reached from a start, or by a way whose lock holds from a place reached. A quest is done when its lock holds
 *   and every quest it requires is done; where it happens is not judged. A resource is had from its start amount, a mechanic
 *   or a round that gives it, something met that rewards with it, or one that turns into it. An item is found, earned or
 *   bought; an ability is granted or bought; an encounter is met where a level holds it, an enemy where it appears.
 *
 * IT ASSUMES NOTHING IS USED UP, so what it finds open is only possible, and what it finds shut is possible too: every
 * result is worded so. A count is taken as reachable, unless it is above the resource's cap.
 *
 * WHAT IS NOT WRITTEN IS NEVER HELD AGAINST THE GAME. A thing with no source is taken as had. Where several things open
 * something and nothing says how they combine, the loop runs twice, once reading them as "any of" and once as "all of", and
 * only what is found both times is said.
 *
 * WHAT IS SAID: a ring, where what a way or a quest needs lies past that very way or quest (`closedKnots`). Something that
 * is shut for another reason (a condition that can never hold, a room nothing leads to, another ring) is not said here: the
 * finding that names the reason is.
 */
import { conditionList, isAtom, type Condition } from '@/lib/bible/condition';
import type { StructureEntry } from './game';
import { ALL, ANY, addGate, closedKnots, hold, newGates, shortestRing, type Gates, type Work } from './gates';
import { neverHolds, type Lock, type Locked, type StructureGraph } from './graph';
import type { RingLink, StructureLinkType } from './vocabulary';

/** How several openers with no condition are read. */
type Reading = 'ANY' | 'ALL';

export interface LockModel {
    several: Reading;
    /** Every level is taken as reached (no start is marked, or it is only asked where things come from). */
    levelsReached: boolean;
    /** Every quest is taken as done. */
    questsDone: boolean;
    /** Everything but a quest is taken as had (the links that give things were not all read). */
    onlyQuests: boolean;
    /** What nothing says the source of, and what can never hold, are taken this way. */
    sourceless: boolean;
    impossible: boolean;
}

interface Built {
    gates: Gates;
    entry: Map<string, number>;
    /** The gate of each way, by its link; and the gate of each lock, by the way's link or the quest. Null: nothing is asked. */
    way: Map<string, number>;
    lock: Map<string, number | null>;
    /** What each gate stands for, for those that stand for something. */
    is: Map<number, { entry: string } | { way: string; from: string }>;
}

const lockKey = (l: Locked): string => l.way?.id ?? l.opened;

const SOURCES: ReadonlyArray<readonly [StructureEntry['kind'], StructureLinkType, 'from' | 'to', RingLink]> = [
    ['RESOURCE', 'produces', 'to', 'MADE_FROM'],
    ['RESOURCE', 'pays_out', 'to', 'MADE_FROM'],
    ['RESOURCE', 'earned_from', 'from', 'EARNED_FROM'],
    ['RESOURCE', 'converts_to', 'to', 'MADE_FROM'],
    ['ITEM', 'found_in', 'from', 'FOUND_IN'],
    ['ITEM', 'earned_from', 'from', 'EARNED_FROM'],
    ['ITEM', 'pays_for', 'to', 'PAID_WITH'],
    ['ABILITY', 'granted_by', 'from', 'GRANTED_BY'],
    ['ABILITY', 'pays_for', 'to', 'PAID_WITH'],
    ['ENCOUNTER', 'holds', 'to', 'MET_IN'],
    ['ENEMY', 'appears_in', 'from', 'MET_IN'],
];

function build(graph: StructureGraph, model: LockModel): Built {
    const gates = newGates();
    const built: Built = { gates, entry: new Map(), way: new Map(), lock: new Map(), is: new Map() };
    const always = addGate(gates, ALL);
    const never = addGate(gates, ANY, [], true);
    const taken = (e: StructureEntry): boolean | null => {
        if (e.kind === 'QUEST') return model.questsDone ? true : null;
        if (model.onlyQuests || e.kind === 'MECHANIC' || e.kind === 'CORE_LOOP') return true;
        if (e.kind === 'LEVEL') return model.levelsReached || e.flowRole === 'start' ? true : null;
        if (graph.sourceless.has(e.id)) return model.sourceless;
        return e.kind === 'RESOURCE' && (e.startAmount ?? 0) > 0 ? true : null;
    };
    // Every entry first, so that a child may name one that comes later.
    for (const e of graph.entries.values()) {
        const as = taken(e);
        const node = addGate(gates, as === null ? (e.kind === 'QUEST' ? ALL : ANY) : as ? ALL : ANY);
        built.entry.set(e.id, node);
        built.is.set(node, { entry: e.id });
    }

    const atom = (a: { id: string; atLeast: number }): number => (neverHolds(graph, a) ? (model.impossible ? always : never) : (built.entry.get(a.id) ?? always));
    const condition = (c: Condition): number => {
        if (isAtom(c)) return atom(c);
        const { join, items } = conditionList(c);
        const children = items.map(condition);
        const shut = (n: number) => gates.never[n]!;
        return addGate(gates, join === 'all' ? ALL : ANY, children, join === 'all' ? children.some(shut) : children.every(shut));
    };
    const lock = (l: Lock): number | null => {
        if (l.by === 'CONDITION') return condition(l.needs);
        const openers = l.openers.map((id) => built.entry.get(id)!);
        if (openers.length <= 1) return openers[0] ?? null;
        return addGate(gates, model.several === 'ANY' ? ANY : ALL, openers);
    };

    for (const w of graph.ways) {
        const asked = lock(w.lock);
        built.lock.set(lockKey(w), asked);
        const node = addGate(gates, ALL, [built.entry.get(w.way!.fromId)!, ...(asked === null ? [] : [asked])]);
        built.way.set(w.way!.id, node);
        built.is.set(node, { way: w.way!.id, from: w.way!.fromId });
    }
    for (const q of graph.quests) {
        const asked = lock(q.lock);
        built.lock.set(lockKey(q), asked);
        if (model.questsDone) continue;
        gates.children[built.entry.get(q.opened)!] = [...(asked === null ? [] : [asked]), ...graph.from(q.opened, 'requires').map((l) => built.entry.get(l.toId)!)];
    }
    for (const e of graph.entries.values()) {
        if (taken(e) !== null || e.kind === 'QUEST') continue;
        const node = built.entry.get(e.id)!;
        if (e.kind === 'LEVEL') gates.children[node] = graph.into(e.id, 'leads_to').map((l) => built.way.get(l.id)!);
        else
            gates.children[node] = SOURCES.filter(([kind]) => kind === e.kind).flatMap(([, type, end]) =>
                end === 'from' ? graph.from(e.id, type).map((l) => built.entry.get(l.toId)!) : graph.into(e.id, type).map((l) => built.entry.get(l.fromId)!),
            );
    }
    return built;
}

/** One thing on a ring, and how it waits for the next one round. */
export interface RingPart {
    entry: string | null;
    way: string | null;
    waits: RingLink;
}
export interface Ring {
    parts: RingPart[];
    /** Every entry on it, sorted: two rings over the same entries are one finding. */
    entries: string[];
    /** It goes through a way: LOCKED_BEHIND_ITSELF. One that does not goes through a quest: QUEST_RING. */
    throughWay: boolean;
}

function waitsFor(graph: StructureGraph, built: Built, at: number, next: number): RingLink {
    const here = built.is.get(at)!;
    const there = built.is.get(next)!;
    if ('way' in here) return 'entry' in there && there.entry === here.from ? 'STARTS_IN' : 'NEEDS';
    if ('way' in there) return 'REACHED_BY';
    const kind = graph.entries.get(here.entry)!.kind;
    if (kind === 'QUEST') return graph.from(here.entry, 'requires').some((l) => l.toId === there.entry) ? 'REQUIRES' : 'NEEDS';
    for (const [of, type, end, link] of SOURCES) {
        if (of !== kind) continue;
        if ((end === 'from' ? graph.from(here.entry, type) : graph.into(here.entry, type)).some((l) => (end === 'from' ? l.toId : l.fromId) === there.entry)) return link;
    }
    return 'NEEDS';
}

/** The rings of one reading, by what waits and what it waits for (`way or quest`, `needed thing`); null when the work ran out. */
function ringsOf(graph: StructureGraph, model: LockModel, work: Work): Map<string, Ring> | null {
    const built = build(graph, model);
    const { gates } = built;
    const knots = closedKnots(gates, hold(gates), work);
    if (knots === null) return null;
    const out = new Map<string, Ring>();
    const holders = [...graph.ways.map((w) => ({ key: lockKey(w), node: built.way.get(w.way!.id)! })), ...graph.quests.map((q) => ({ key: lockKey(q), node: built.entry.get(q.opened)! }))];
    const knotOf = new Map<number, ReadonlySet<number>>();
    for (const knot of knots) {
        const set = new Set(knot);
        for (const node of knot) knotOf.set(node, set);
    }
    for (const holder of holders) {
        const knot = knotOf.get(holder.node);
        if (!knot) continue;
        // What it needs, through the lists of its condition, in the author's order; never the level a way starts in.
        const needed: number[] = [];
        const look = (node: number) => {
            for (const child of gates.children[node]!) {
                work.steps += 1;
                if (!knot.has(child) || needed.includes(child)) continue;
                if (built.is.has(child)) needed.push(child);
                else look(child);
            }
        };
        const asked = built.lock.get(holder.key);
        if (built.way.get(holder.key) === undefined) look(holder.node);
        else if (asked !== null && asked !== undefined && knot.has(asked)) {
            if (built.is.has(asked)) needed.push(asked);
            else look(asked);
        }
        for (const thing of needed) {
            const round = shortestRing(gates, knot, thing, holder.node, work);
            if (work.steps > work.max) return null;
            if (round === null) continue;
            const nodes = [holder.node, ...round.slice(0, -1)].filter((n) => built.is.has(n));
            const parts = nodes.map((n, i): RingPart => {
                const is = built.is.get(n)!;
                return { entry: 'entry' in is ? is.entry : null, way: 'way' in is ? is.way : null, waits: waitsFor(graph, built, n, nodes[(i + 1) % nodes.length]!) };
            });
            const thingIs = built.is.get(thing)!;
            out.set(`${holder.key} ${'entry' in thingIs ? thingIs.entry : ''}`, {
                parts,
                entries: [...new Set(parts.flatMap((p) => (p.entry === null ? [] : [p.entry])))].sort(),
                throughWay: parts.some((p) => p.way !== null),
            });
        }
    }
    return out;
}

export interface LockResult {
    rings: Ring[];
    /** The work ran out: the rings are not known. */
    stopped: boolean;
}

/** Every ring found in both readings, one for each set of entries. */
export function lockRings(graph: StructureGraph, assume: { levelsReached: boolean; onlyQuests: boolean }, maxSteps: number): LockResult {
    const work: Work = { steps: 0, max: maxSteps };
    const model = (several: Reading): LockModel => ({ several, ...assume, questsDone: false, sourceless: true, impossible: false });
    const any = ringsOf(graph, model('ANY'), work);
    if (any === null) return { rings: [], stopped: true };
    const several = [...graph.ways, ...graph.quests].some((l) => l.lock.by === 'OPENERS' && l.lock.openers.length > 1);
    const all = several ? ringsOf(graph, model('ALL'), work) : any;
    if (all === null) return { rings: [], stopped: true };
    const said = new Map<string, Ring>();
    for (const [key, ring] of any) if (all.has(key) && !said.has(ring.entries.join(' '))) said.set(ring.entries.join(' '), ring);
    return { rings: [...said.values()], stopped: false };
}

/**
 * The ways and quests that rest on something nothing says the source of: with every level reached and every quest done,
 * and only those things missing, the lock still does not hold. Each with the things it rests on.
 */
export function restsOnNoSource(graph: StructureGraph): Array<{ locked: Locked; things: string[] }> {
    if (graph.sourceless.size === 0) return [];
    const built = build(graph, { several: 'ANY', levelsReached: true, questsDone: true, onlyQuests: false, sourceless: false, impossible: true });
    const held = hold(built.gates);
    return [...graph.ways, ...graph.quests].flatMap((locked) => {
        const asked = built.lock.get(lockKey(locked));
        if (asked === null || asked === undefined || held.has(asked)) return [];
        const things: string[] = [];
        const seen = new Set([asked]);
        const queue = [asked];
        for (let i = 0; i < queue.length; i += 1) {
            const is = built.is.get(queue[i]!);
            if (is && 'entry' in is && graph.sourceless.has(is.entry)) things.push(is.entry);
            for (const child of built.gates.children[queue[i]!]!) {
                if (held.has(child) || seen.has(child)) continue;
                seen.add(child);
                queue.push(child);
            }
        }
        return [{ locked, things }];
    });
}
