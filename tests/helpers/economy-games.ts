/** Small economies for the tests of 12.7's rounds: one core loop, and the rest written as `structure-games.ts` writes it. */
import { checkEconomy, type EconomyReport } from '@/lib/game/economy/checks';
import { economyFlows, type Economy } from '@/lib/game/economy/flows';
import { playedAtOnce, type PlayOptions } from '@/lib/game/economy/simulate';
import { economyView } from '@/lib/game/economy/view';
import { ECONOMY_TIMES_DEFAULT, type EconomyFindingId, type EconomyView } from '@/lib/game/economy/vocabulary';
import type { StructureEntry, StructureGame } from '@/lib/game/structure/game';
import { structureGraph } from '@/lib/game/structure/graph';
import { gameOf, type EntrySpec, type LinkSpec } from './structure-games';

export const ROUND: EntrySpec = ['round', 'CORE_LOOP'];
export const resource = (id: string, more: Partial<StructureEntry> = {}): EntrySpec => [id, 'RESOURCE', more];
/** A mechanic the round runs through, with what it takes and gives. */
export function mechanic(id: string, takes: Record<string, number>, gives: Record<string, number> = {}): { entry: EntrySpec; links: LinkSpec[] } {
    return {
        entry: [id, 'MECHANIC'],
        links: [
            ['round', 'runs_through', id],
            ...Object.entries(takes).map(([r, n]): LinkSpec => [id, 'consumes', r, null, n]),
            ...Object.entries(gives).map(([r, n]): LinkSpec => [id, 'produces', r, null, n]),
        ],
    };
}

export const economyOf = (game: StructureGame): Economy => economyFlows(structureGraph(game)).economy;
export const judge = (entries: readonly EntrySpec[], links: readonly LinkSpec[], options: Omit<PlayOptions, 'measure'> = {}, more: Partial<StructureGame> = {}): EconomyReport => {
    const game = gameOf(entries, links, more);
    return playedAtOnce(checkEconomy(game, structureGraph(game), options));
};
/** What the page is handed about a game's rounds. */
export const economyShown = (game: StructureGame, times = ECONOMY_TIMES_DEFAULT): EconomyView => economyView(playedAtOnce(checkEconomy(game, structureGraph(game), { times })), times);
export const money = (r: EconomyReport, finding: EconomyFindingId) => r.findings.filter((f) => f.finding === finding);
export const moneyCheck = (r: EconomyReport, id: EconomyFindingId) => r.checks.find((c) => c.id === id)!;
/** The figures of one resource, by its id. */
export const pointsOf = (r: EconomyReport, id: string) => r.played!.points.get(r.flows.economy.resources.findIndex((x) => x.id === id));
