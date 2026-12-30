/**
 * THE ECONOMY'S CHECKS (12.7): what the links say, and what the rounds showed. Pure: a function of the game, the times a
 * round and the seeds.
 *
 * WHAT IS PARTLY KNOWN IS NOT JUDGED. A coin with one price not written yet may be spent there, so a run in which its purse
 * is full shows nothing; the check says it was not made over everything, and the page lists the links to fill in. What a
 * run DID show stands all the same: a mechanic that ran runs, a price that was paid can be paid.
 *
 * STOPPED EARLY, the runs still show what happened in the rounds they had, and nothing of what never would: NEVER_RUNS and
 * PRICE_NEVER_PAID are then not made. Over a cut read nothing is: the link not read may be the source.
 */
import type { StructureGame } from '../structure/game';
import type { StructureGraph } from '../structure/graph';
import { economyFlows, type EconomyFlows } from './flows';
import { playRounds, type Played, type PlayOptions } from './simulate';
import { ECONOMY_FINDINGS, ECONOMY_SHOWN_MAX, type EconomyCheckView, type EconomyFindingId, type EconomyFindingView, type EconomyReason } from './vocabulary';

export interface EconomyFinding {
    finding: EconomyFindingId;
    entry: string;
    others: string[];
    figures: EconomyFindingView['figures'];
}

export interface EconomyReport {
    graph: StructureGraph;
    flows: EconomyFlows;
    /** Null when no round was played at all. */
    played: Played | null;
    /** Why no round was played, or that they stopped early. */
    reason: EconomyReason | null;
    checks: EconomyCheckView[];
    findings: EconomyFinding[];
    /** The resources whose figures are shown, by name, and how many more there are. */
    shown: readonly string[];
}

export function* checkEconomy(game: StructureGame, graph: StructureGraph, options: Omit<PlayOptions, 'measure'> = {}): Generator<void, EconomyReport, void> {
    const flows = economyFlows(graph);
    const { economy } = flows;
    const nameOf = (id: string) => graph.entries.get(id)!.name;
    const byName = (a: string, b: string) => compare(nameOf(a), nameOf(b)) || compare(a, b);
    const at = new Map(economy.resources.map((r, i) => [r.id, i] as const));
    const shown = [...flows.states.keys()].sort(byName).slice(0, ECONOMY_SHOWN_MAX);

    const whyNot: EconomyReason | null = game.cut ? 'CUT' : flows.links.length === 0 ? 'NO_FLOWS' : flows.numbered.size === 0 ? 'NO_NUMBERS' : !flows.hasLoop ? 'NO_LOOP' : null;
    const all = whyNot === null ? yield* playRounds(economy, { ...options, measure: shown.flatMap((id) => at.get(id) ?? []) }) : null;
    // Not one round fits in what one look may take: nothing was played.
    const played = all && all.rounds > 0 ? all : null;
    const reason = whyNot ?? (played === null || played.rounds < played.roundsAsked ? 'STOPPED' : null);
    const stopped = reason === 'STOPPED';

    const found = new Map<EconomyFindingId, EconomyFinding[]>(ECONOMY_FINDINGS.map((id) => [id, []] as const));
    const checks = ECONOMY_FINDINGS.map((id): EconomyCheckView => ({ id, state: 'NOT_ASSESSED', reason: whyNot ?? 'STOPPED', over: 0, found: 0 }));
    /** One check over what it is about: `judge` answers null for what cannot be judged, true for a finding. */
    const check = <T>(id: EconomyFindingId, about: readonly T[], judge: (one: T) => boolean | null, say: (one: T) => Omit<EconomyFinding, 'finding'>) => {
        let over = 0;
        for (const one of about) {
            const verdict = judge(one);
            if (verdict === null) continue;
            over += 1;
            if (verdict) found.get(id)!.push({ finding: id, ...say(one) });
        }
        const missing = over < about.length;
        // What the runs were too short to show is said of the checks they were made for.
        const short = stopped && id !== 'NO_SOURCE';
        const view = checks[ECONOMY_FINDINGS.indexOf(id)]!;
        view.over = over;
        view.found = found.get(id)!.length;
        view.state = over === 0 ? 'NOT_ASSESSED' : missing || short ? 'PARTLY' : 'RAN';
        view.reason = about.length === 0 ? 'NOTHING' : missing ? 'NUMBERS_MISSING' : short ? 'STOPPED' : null;
    };

    if (whyNot === null) {
        const resources = [...flows.states.keys()];
        const gives = (r: string) => flows.givers.get(r) ?? [];
        const takes = (r: string) => flows.takers.get(r) ?? [];
        const counted = (r: string) => flows.states.get(r) === 'COUNTED';
        const figure = (r: string) => graph.entries.get(r)!;
        check(
            'NO_SOURCE',
            resources.filter((r) => takes(r).length > 0),
            // Two that only turn into each other are given by each other, and neither ever begins (the graph's own rule).
            (r) => (flows.numbered.has(r) ? gives(r).length === 0 || graph.sourceless.has(r) : null),
            // A start amount nobody wrote is said as that, never as nought.
            (r) => ({ entry: r, others: unique(takes(r)), figures: { start: figure(r).startAmount } }),
        );
        if (played) {
            // Given to the end, and not out of a store that runs out: a few that came once do not pile up.
            const keepsComing = (r: string) => flows.endless.has(r) && played.came[at.get(r)!]! * 2 > played.rounds;
            check(
                'NO_DRAIN',
                resources.filter((r) => gives(r).length > 0),
                (r) => {
                    if (!keepsComing(r) && !counted(r)) return null;
                    const { cap, lostOnFailure } = figure(r);
                    return keepsComing(r) && takes(r).length === 0 && cap === null && lostOnFailure !== 'some' && lostOnFailure !== 'all';
                },
                (r) => ({ entry: r, others: unique(gives(r)), figures: null }),
            );
            if (!stopped) {
                const place = new Map(economy.mechanics.map((m, i) => [m.id, i] as const));
                check(
                    'NEVER_RUNS',
                    [...graph.entries.values()].filter((e) => e.kind === 'MECHANIC' && graph.from(e.id, 'consumes').length > 0).map((e) => e.id),
                    (id) => {
                        const m = place.get(id);
                        if (m === undefined) return null;
                        return played.ran[m] ? false : economy.mechanics[m]!.takes.every((t) => counted(economy.resources[t.r]!.id)) ? true : null;
                    },
                    (id) => {
                        const m = place.get(id)!;
                        const short = economy.mechanics[m]!.takes.filter((_, k) => !played.enough[m]![k]);
                        // Enough of each at some time, and never of all of them at once: all of them are named.
                        return { entry: id, others: (short.length > 0 ? short : economy.mechanics[m]!.takes).map((t) => economy.resources[t.r]!.id), figures: null };
                    },
                );
                const priced = new Map(economy.prices.map((p, i) => [p.link.id, i] as const));
                check(
                    'PRICE_NEVER_PAID',
                    flows.links.filter((l) => l.type === 'pays_for'),
                    (l) => {
                        const p = priced.get(l.id);
                        if (p === undefined) return null;
                        return played.paid[p] ? false : counted(l.fromId) ? true : null;
                    },
                    (l) => {
                        const { cap } = figure(l.fromId);
                        return { entry: l.toId, others: [l.fromId], figures: { price: l.amount!, most: played.most[at.get(l.fromId)!]!, ...(cap !== null && cap < l.amount! ? { cap } : {}) } };
                    },
                );
            }
            check(
                'HITS_CAP',
                resources.filter((r) => gives(r).length > 0 && figure(r).cap !== null),
                (r) => (counted(r) ? played.fullIn[at.get(r)!]! * 2 > played.runs : null),
                (r) => ({ entry: r, others: [], figures: { cap: figure(r).cap!, runs: played.fullIn[at.get(r)!]! } }),
            );
        }
    }
    const findings = ECONOMY_FINDINGS.flatMap((id) => found.get(id)!.sort((a, b) => byName(a.entry, b.entry) || compare(a.others.join(), b.others.join())));
    return { graph, flows, played, reason, checks, findings, shown };
}

const unique = (ids: readonly string[]) => [...new Set(ids)];

function compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}
