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
 *
 * WHOSE RING IT IS. In a knot where rooms lead back and forth, everything waits for everything, and only some of it is
 * wrong. So a way is asked about with the player standing before it, in the level it starts in: a key within reach from
 * there is not behind the way, whatever keeps the player from getting that far. And quests are asked about with every level
 * reached: what they still wait for then is each other, and no door.
 */
import { conditionList, isAtom, type Condition } from '@/lib/bible/condition';
import type { StructureEntry } from './game';
import { ALL, ANY, addGate, closedKnots, hold, knotOf, newGates, opensWith, shortestRing, type Gates, type Knot, type Work } from './gates';
import { neverHolds, type Lock, type Locked, type StructureGraph } from './graph';
import type { RingLink, StructureLinkType } from './vocabulary';

/** How several openers with no condition are read. */
type Reading = 'ANY' | 'ALL';

export interface LockModel {
    several: Reading;
    /** Every level is taken as reached (it is asked what quests keep shut among themselves, or only where things come from). */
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
    // One gate for the openers of an entry, shared by every way to it (graph.ts hands them one lock): the work stays in step
    // with the links, however many ways lead to a room that many things open.
    const opened = new Map<Lock, number | null>();
    const lock = (l: Lock): number | null => {
        if (l.by === 'CONDITION') return condition(l.needs);
        const held = opened.get(l);
        if (held !== undefined) return held;
        const openers = l.openers.map((id) => built.entry.get(id)!);
        const gate = openers.length <= 1 ? (openers[0] ?? null) : addGate(gates, model.several === 'ANY' ? ANY : ALL, openers);
        opened.set(l, gate);
        return gate;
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

/**
 * How many children the gates of one reading hold: what one pass of the loop looks at. It grows in step with the entries
 * and the links, never with ways times openers (a test holds it so).
 */
export function gateChildren(graph: StructureGraph): number {
    const { gates } = build(graph, { several: 'ANY', levelsReached: false, questsDone: false, onlyQuests: false, sourceless: true, impossible: false });
    return gates.children.reduce((sum, list) => sum + list.length, 0);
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
    // With every level reached no way waits for anything that matters: that reading is asked about the quests.
    const holders = model.levelsReached
        ? graph.quests.map((q) => ({ key: lockKey(q), node: built.entry.get(q.opened)!, asks: gates.children[built.entry.get(q.opened)!]!, before: null }))
        : graph.ways.flatMap((w) => {
              const asked = built.lock.get(lockKey(w));
              return asked === null || asked === undefined ? [] : [{ key: lockKey(w), node: built.way.get(w.way!.id)!, asks: [asked], before: { level: built.entry.get(w.way!.fromId)!, asked } }];
          });
    const inKnot = new Map<number, Knot>();
    for (const group of knots) {
        const knot = knotOf(gates, group, work);
        for (const node of group) inKnot.set(node, knot);
    }
    const nothing: ReadonlySet<number> = new Set();
    for (const holder of holders) {
        const knot = inKnot.get(holder.node);
        if (!knot) continue;
        const { before } = holder;
        // What of its knot opens with the player standing before the way. The way's own lock among it: nothing is behind it.
        const opened = before !== null && knot.members.has(before.level) ? opensWith(gates, knot, before.level, before.asked, work) : nothing;
        const shut = (node: number) => knot.members.has(node) && !opened.has(node);
        // What it needs, through the lists of its condition, in the author's order; never the level a way starts in.
        const needed: number[] = [];
        const look = (node: number) => {
            work.steps += 1;
            if (!shut(node)) return;
            if (!built.is.has(node)) gates.children[node]!.forEach(look);
            else if (!needed.includes(node)) needed.push(node);
        };
        holder.asks.forEach(look);
        for (const thing of needed) {
            const round = shortestRing(gates, shut, thing, holder.node, work);
            if (work.steps > work.max) return null;
            // It waits for something else that keeps itself shut, and not for this.
            if (round === null) continue;
            const nodes = [holder.node, ...round.slice(0, -1)].filter((n) => built.is.has(n));
            const parts = nodes.map((n, i): RingPart => {
                const is = built.is.get(n)!;
                return { entry: 'entry' in is ? is.entry : null, way: 'way' in is ? is.way : null, waits: waitsFor(graph, built, n, nodes[(i + 1) % nodes.length]!) };
            });
            const thingIs = built.is.get(thing)!;
            out.set(`${holder.key} ${'entry' in thingIs ? thingIs.entry : ''}`, { parts, entries: [...new Set(parts.flatMap((p) => (p.entry === null ? [] : [p.entry])))].sort() });
        }
        if (work.steps > work.max) return null;
    }
    return out;
}

export interface LockResult {
    /** The rings that go through a way: LOCKED_BEHIND_ITSELF. */
    ways: Ring[];
    /** The rings that go through quests and no way: QUEST_RING. */
    quests: Ring[];
    /** The work ran out: the rings are not known. */
    stopped: boolean;
}

/**
 * Every ring found in both readings, one for each set of entries. `askWays` false (no start is marked, or not every link
 * was read): only the quests are asked about. `onlyQuests`: everything but a quest counts as had.
 */
export function lockRings(graph: StructureGraph, { askWays, onlyQuests }: { askWays: boolean; onlyQuests: boolean }, maxSteps: number): LockResult {
    const work: Work = { steps: 0, max: maxSteps };
    const several = [...graph.ways, ...graph.quests].some((l) => l.lock.by === 'OPENERS' && l.lock.openers.length > 1);
    const inBoth = (levelsReached: boolean): Ring[] | null => {
        const model = (reading: Reading): LockModel => ({ several: reading, levelsReached, onlyQuests, questsDone: false, sourceless: true, impossible: false });
        const any = ringsOf(graph, model('ANY'), work);
        const all = several && any !== null ? ringsOf(graph, model('ALL'), work) : any;
        if (any === null || all === null) return null;
        const said = new Map<string, Ring>();
        for (const [key, ring] of any) if (all.has(key) && !said.has(ring.entries.join(' '))) said.set(ring.entries.join(' '), ring);
        return [...said.values()];
    };
    const quests = inBoth(true);
    const ways = quests !== null && askWays ? inBoth(false) : [];
    return quests === null || ways === null ? { ways: [], quests: [], stopped: true } : { ways, quests, stopped: false };
}

/**
 * The ways and quests that rest on something nothing says the source of: with every level reached and every quest done,
 * and only those things missing, the lock still does not hold. Each with the things it rests on.
 */
export interface NoSourceResult {
    rests: Array<{ locked: Locked; things: string[] }>;
    /** The work ran out: there may be more than `rests` names. Each one named is right. */
    stopped: boolean;
}

/**
 * Which things each one rests on is a walk from its lock through what does not hold, and a game may be written so that
 * each of ten thousand ways walks the same five thousand steps. So the steps are counted (one for each child looked at),
 * a lock that several ways share is walked once, and past `maxSteps` the walk stops and says so.
 */
export function restsOnNoSource(graph: StructureGraph, maxSteps: number): NoSourceResult {
    if (graph.sourceless.size === 0) return { rests: [], stopped: false };
    const built = build(graph, { several: 'ANY', levelsReached: true, questsDone: true, onlyQuests: false, sourceless: false, impossible: true });
    const held = hold(built.gates);
    const work: Work = { steps: 0, max: maxSteps };
    const walked = new Map<number, string[]>();
    const below = (asked: number): string[] | null => {
        const known = walked.get(asked);
        if (known) return known;
        const things: string[] = [];
        const seen = new Set([asked]);
        const queue = [asked];
        for (let i = 0; i < queue.length; i += 1) {
            const is = built.is.get(queue[i]!);
            if (is && 'entry' in is && graph.sourceless.has(is.entry)) things.push(is.entry);
            for (const child of built.gates.children[queue[i]!]!) {
                work.steps += 1;
                if (held.has(child) || seen.has(child)) continue;
                seen.add(child);
                queue.push(child);
            }
            if (work.steps > work.max) return null;
        }
        walked.set(asked, things);
        return things;
    };
    const rests: NoSourceResult['rests'] = [];
    for (const locked of [...graph.ways, ...graph.quests]) {
        const asked = built.lock.get(lockKey(locked));
        if (asked === null || asked === undefined || held.has(asked)) continue;
        const things = below(asked);
        if (things === null) return { rests, stopped: true };
        rests.push({ locked, things });
    }
    return { rests, stopped: false };
}
