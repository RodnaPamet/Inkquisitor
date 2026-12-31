/**
 * WHAT ONE ROUND DOES (12.7), out of the links of a game read in full. Pure.
 *
 *   The core loop runs through its mechanics: first each takes what it `consumes`, all of it or nothing, then those that
 *   could pay give what they `produce`, then the loop gives what it `pays_out`. Where two want the same and there is not
 *   enough for both, the one linked first goes first. A thing with an `earned_from` pays, a number of times the reader may
 *   change, whenever its chance comes up; a chance that is not written is taken as every time, and counted. Then what can
 *   be turned into something else is, once, unless there is no room for it; and then each priced thing is bought, once.
 *
 * WHAT IS NOT WRITTEN IS NEVER FILLED IN. A link with no amount is left out of the rounds, and so is a mechanic with a cost
 * that is not written, and one no core loop runs through. What such a gap touches is only PARTLY known, and so is all that
 * hangs on it: no finding of the runs is made of it (`checks.ts`).
 */
import type { StructureGraph } from '../structure/graph';
import type { StructureLink } from '../structure/game';
import { ECONOMY_FLOW_TYPES, type EconomyFlowType, type ResourceState } from './vocabulary';

/** An amount of the resource at this place in `resources`. */
export interface Amount {
    r: number;
    n: number;
}
export interface Mechanic {
    id: string;
    takes: readonly Amount[];
    gives: readonly Amount[];
}
export interface Loop {
    id: string;
    /** Into `mechanics`. */
    runs: readonly number[];
    pays: readonly Amount[];
}
/** What a round plays. */
export interface Economy {
    resources: ReadonlyArray<{ id: string; start: number; cap: number }>;
    mechanics: readonly Mechanic[];
    loops: readonly Loop[];
    /** `chance` in tenths of a percent. */
    earnings: ReadonlyArray<Amount & { chance: number }>;
    /** `n` of the first makes one of the second. */
    trades: ReadonlyArray<{ from: number; to: number; n: number }>;
    prices: ReadonlyArray<Amount & { link: StructureLink }>;
}

export interface EconomyFlows {
    economy: Economy;
    /** Every resource a flow gives or takes, whether or not a round plays it. */
    states: ReadonlyMap<string, ResourceState>;
    /** The resources with an amount written on at least one of their flows. */
    numbered: ReadonlySet<string>;
    /** By resource, the entries that give it and those that take it. A reward with a chance of nought gives nothing. */
    givers: ReadonlyMap<string, readonly string[]>;
    takers: ReadonlyMap<string, readonly string[]>;
    /**
     * The resources a round can go on giving: by the loop, by a reward, or made of nothing but others of these. What is made
     * only of a store that nothing fills ends when the store does, however long that takes.
     */
    endless: ReadonlySet<string>;
    links: ReadonlyArray<StructureLink & { type: EconomyFlowType }>;
    noAmount: readonly StructureLink[];
    /** The mechanics that give or take something and are part of no core loop. */
    notInARound: readonly string[];
    chanceNotSaid: number;
    hasLoop: boolean;
}

const FLOWS: ReadonlySet<string> = new Set(ECONOMY_FLOW_TYPES);
const isFlow = (l: StructureLink): l is StructureLink & { type: EconomyFlowType } => FLOWS.has(l.type);

export function economyFlows(graph: StructureGraph): EconomyFlows {
    const isResource = (id: string) => graph.entries.get(id)!.kind === 'RESOURCE';
    // An item may be earned too: that is a reward with a chance, and no flow of a resource.
    const links = graph.links.filter(isFlow).filter((l) => (l.type === 'earned_from' ? isResource(l.fromId) : true));
    const ofResource = (l: StructureLink & { type: EconomyFlowType }): string[] =>
        l.type === 'converts_to' ? [l.fromId, l.toId] : [l.type === 'pays_for' || l.type === 'earned_from' ? l.fromId : l.toId];
    const never = (l: StructureLink) => l.type === 'earned_from' && l.chance === 0;

    const givers = new Map<string, string[]>();
    const takers = new Map<string, string[]>();
    const numbered = new Set<string>();
    const involved = new Set<string>();
    const push = (map: Map<string, string[]>, key: string, value: string) => {
        const held = map.get(key);
        if (held) held.push(value);
        else map.set(key, [value]);
    };
    for (const l of links) {
        for (const r of ofResource(l)) {
            involved.add(r);
            if (l.amount !== null) numbered.add(r);
        }
        if (l.type === 'produces' || l.type === 'pays_out') push(givers, l.toId, l.fromId);
        else if (l.type === 'consumes') push(takers, l.toId, l.fromId);
        else if (l.type === 'pays_for') push(takers, l.fromId, l.toId);
        else if (l.type === 'converts_to') {
            push(takers, l.fromId, l.toId);
            push(givers, l.toId, l.fromId);
        } else if (!never(l)) push(givers, l.fromId, l.toId);
    }

    // ─── What a round plays ──────────────────────────────────────────────────────────────────────────────────────
    const at = new Map<string, number>();
    const resources: Array<Economy['resources'][number]> = [];
    const index = (id: string): number => {
        const held = at.get(id);
        if (held !== undefined) return held;
        const { startAmount, cap } = graph.entries.get(id)!;
        const most = cap ?? Infinity;
        at.set(id, resources.length);
        resources.push({ id, start: Math.min(startAmount ?? 0, most), cap: most });
        return resources.length - 1;
    };
    const amounts = (from: readonly StructureLink[], end: 'fromId' | 'toId'): Amount[] => from.flatMap((l) => (l.amount === null ? [] : [{ r: index(l[end]), n: l.amount }]));

    const loopEntries = [...graph.entries.values()].filter((e) => e.kind === 'CORE_LOOP');
    const inARound = new Set(loopEntries.flatMap((e) => graph.from(e.id, 'runs_through').map((l) => l.toId)));
    const unknown = new Set<string>();
    const notInARound: string[] = [];
    const mechanics: Mechanic[] = [];
    const place = new Map<string, number>();
    for (const m of graph.entries.values()) {
        if (m.kind !== 'MECHANIC') continue;
        const takes = graph.from(m.id, 'consumes');
        const gives = graph.from(m.id, 'produces');
        if (takes.length + gives.length === 0) continue;
        if (!inARound.has(m.id)) notInARound.push(m.id);
        if (!inARound.has(m.id) || takes.some((l) => l.amount === null)) {
            for (const l of [...takes, ...gives]) unknown.add(l.toId);
            continue;
        }
        for (const l of gives) if (l.amount === null) unknown.add(l.toId);
        // One that takes nothing and whose every gift has no amount moves nothing: a round does not stop at it.
        if (takes.length === 0 && gives.every((l) => l.amount === null)) continue;
        place.set(m.id, mechanics.length);
        mechanics.push({ id: m.id, takes: amounts(takes, 'toId'), gives: amounts(gives, 'toId') });
    }
    // Nor at a loop that runs through nothing that moves anything and pays nothing: the round is there (`hasLoop`), and it is empty.
    const loops = loopEntries
        .map((e): Loop => ({ id: e.id, runs: graph.from(e.id, 'runs_through').flatMap((l) => place.get(l.toId) ?? []), pays: amounts(graph.from(e.id, 'pays_out'), 'toId') }))
        .filter((l) => l.runs.length + l.pays.length > 0);
    const written = links.filter((l) => l.amount !== null && !never(l));
    const earnings = written.filter((l) => l.type === 'earned_from').map((l) => ({ r: index(l.fromId), n: l.amount!, chance: l.chance ?? 1000 }));
    const trades = written.filter((l) => l.type === 'converts_to').map((l) => ({ from: index(l.fromId), to: index(l.toId), n: l.amount! }));
    const prices = written.filter((l) => l.type === 'pays_for').map((l) => ({ r: index(l.fromId), n: l.amount!, link: l as StructureLink }));

    // ─── What does not run out ───────────────────────────────────────────────────────────────────────────────────
    const makers = [
        ...loops.flatMap((l) => [{ of: [] as readonly Amount[], gives: l.pays }, ...l.runs.map((m) => ({ of: mechanics[m]!.takes, gives: mechanics[m]!.gives }))]),
        ...earnings.map((e) => ({ of: [] as readonly Amount[], gives: [e] })),
        ...trades.map((t) => ({ of: [{ r: t.from, n: t.n }], gives: [{ r: t.to, n: 1 }] })),
    ];
    const left = resources.map(() => 0);
    const madeOf: number[][] = resources.map(() => []);
    makers.forEach((m, i) => {
        for (const g of m.gives) left[g.r]! += 1;
        for (const a of m.of) madeOf[a.r]!.push(i);
    });
    const endless = new Set(resources.map((r) => r.id));
    const over = new Set<number>();
    const ended = resources.flatMap((_, r) => (left[r] === 0 ? [r] : []));
    for (let i = 0; i < ended.length; i += 1) {
        endless.delete(resources[ended[i]!]!.id);
        for (const m of madeOf[ended[i]!]!) {
            if (over.has(m)) continue;
            over.add(m);
            for (const g of makers[m]!.gives) if ((left[g.r]! -= 1) === 0) ended.push(g.r);
        }
    }

    // ─── What hangs on a gap ─────────────────────────────────────────────────────────────────────────────────────
    const noAmount = links.filter((l) => l.amount === null && !never(l));
    for (const l of noAmount) if (l.type !== 'produces' && l.type !== 'consumes') for (const r of ofResource(l)) unknown.add(r);
    // Whether a mechanic runs hangs on each thing it takes, and what it takes and gives hangs on whether it runs. A trade
    // hangs on what is given for it and on the room for what it makes.
    const touches = new Map<string, string[][]>();
    for (const m of mechanics) {
        const all = [...m.takes, ...m.gives].map((a) => resources[a.r]!.id);
        for (const a of m.takes) {
            const held = touches.get(resources[a.r]!.id) ?? [];
            touches.set(resources[a.r]!.id, held);
            held.push(all);
        }
    }
    for (const t of trades) {
        const both = [resources[t.from]!.id, resources[t.to]!.id];
        for (const id of both) {
            const held = touches.get(id) ?? [];
            touches.set(id, held);
            held.push(both);
        }
    }
    const queue = [...unknown];
    for (let i = 0; i < queue.length; i += 1) {
        for (const list of touches.get(queue[i]!) ?? []) {
            for (const id of list) {
                if (unknown.has(id)) continue;
                unknown.add(id);
                queue.push(id);
            }
            // Said once of a mechanic is said of all it touches.
            list.length = 0;
        }
    }
    const states = new Map([...involved].map((id): [string, ResourceState] => [id, !at.has(id) ? 'NOT_ASSESSED' : unknown.has(id) ? 'PARTLY' : 'COUNTED']));
    return {
        economy: { resources, mechanics, loops, earnings, trades, prices },
        states,
        numbered,
        givers,
        takers,
        endless,
        links,
        noAmount,
        notInARound,
        chanceNotSaid: written.filter((l) => l.type === 'earned_from' && l.chance === null).length,
        hasLoop: loopEntries.length > 0,
    };
}
