/**
 * What the page is handed of the economy (12.7): names in place of ids, every long list cut with what it left out counted,
 * and the exact chance of each reward. Pure.
 */
import type { StructureLink } from '../structure/game';
import type { EntryRef } from '../structure/vocabulary';
import type { EconomyReport } from './checks';
import { chanceWithin } from './odds';
import {
    ECONOMY_FINDINGS,
    ECONOMY_LIST_MAX,
    ECONOMY_RUNS,
    ECONOMY_SHOWN_MAX,
    ECONOMY_STEPS,
    ECONOMY_TRIES,
    type CutList,
    type EconomyFlowType,
    type EconomyResourceView,
    type EconomyView,
} from './vocabulary';

function cut<S, T>(items: readonly S[], max: number, view: (item: S) => T): CutList<T> {
    return { shown: items.slice(0, max).map(view), leftOut: Math.max(0, items.length - max) };
}

export function economyView({ graph, flows, played, reason, checks, findings, shown }: EconomyReport, times: number): EconomyView {
    const ref = (id: string): EntryRef => {
        const { kind, name } = graph.entries.get(id)!;
        return { id, kind, name };
    };
    const place = new Map(flows.economy.resources.map((r, i) => [r.id, i] as const));
    const resource = (id: string): EconomyResourceView => {
        const { startAmount, cap } = graph.entries.get(id)!;
        const state = flows.states.get(id)!;
        return {
            entry: ref(id),
            state: played === null ? 'NOT_ASSESSED' : state,
            reason: state !== 'NOT_ASSESSED' ? null : flows.numbered.has(id) ? 'NOT_IN_A_ROUND' : 'NO_NUMBERS',
            start: startAmount,
            cap,
            points: (played && place.has(id) && played.points.get(place.get(id)!)) || [],
        };
    };
    const byChance = (l: StructureLink) => l.type === 'earned_from' && l.chance !== null && l.chance < 1000;
    return {
        state: played === null ? 'NOT_ASSESSED' : reason === null ? 'RAN' : 'PARTLY',
        reason,
        times,
        runs: played?.runs ?? ECONOMY_RUNS,
        rounds: played?.rounds ?? 0,
        roundsAsked: played?.roundsAsked ?? ECONOMY_STEPS,
        checks,
        findings: ECONOMY_FINDINGS.flatMap((id) => findings.filter((f) => f.finding === id).slice(0, ECONOMY_SHOWN_MAX)).map((f) => ({
            finding: f.finding,
            entry: ref(f.entry),
            others: cut(f.others, ECONOMY_LIST_MAX, ref),
            figures: f.figures,
        })),
        resources: { shown: shown.map(resource), leftOut: flows.states.size - shown.length },
        drops: cut(graph.links.filter(byChance), ECONOMY_SHOWN_MAX, (l) => ({ thing: ref(l.fromId), from: ref(l.toId), chance: l.chance!, within: ECONOMY_TRIES.map((tries) => ({ tries, chance: chanceWithin(l.chance!, tries) })) })),
        // Over a cut read neither is known: the number, or the link from the loop, may be what was not read.
        noAmount: cut(reason === 'CUT' ? [] : flows.noAmount, ECONOMY_LIST_MAX, (l) => ({ type: l.type as EconomyFlowType, from: ref(l.fromId), to: ref(l.toId) })),
        notInARound: cut(reason === 'CUT' ? [] : flows.notInARound, ECONOMY_LIST_MAX, ref),
        chanceNotSaid: flows.chanceNotSaid,
        startNotSaid: played === null ? 0 : flows.economy.resources.filter((r) => graph.entries.get(r.id)!.startAmount === null).length,
    };
}
