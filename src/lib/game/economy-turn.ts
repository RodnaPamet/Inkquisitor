/**
 * ONE ECONOMY PLAYED AT A TIME in this process (12.7).
 *
 * A play gives the event loop back as it goes (`played`), so two asked for together would run interleaved, each holding the
 * purse of every run for every resource at once: for a game at the read bounds some sixty megabytes of typed arrays,
 * outside the heap, where the web tier has little room (`docs/deployment.md`, "Memory"). A few members pressing the button
 * over large games would hold that many times over. One after the other they hold it once, and whatever else waits for the
 * event loop waits for one play's slice of fifty thousand steps, never for one slice of each.
 *
 * A play is short (its steps are bounded, `ECONOMY_WORK_MAX`), so the next one waits its turn and is never refused. The
 * turn is held on `globalThis`, as `process-shared-cache.ts` holds its maps: the page and the route may be compiled into
 * module graphs of their own, and a turn for each graph would be two plays at once.
 *
 * Not in `economy/`, which is pure: this is the one place that knows a process plays more than one game.
 */
import { checkEconomy } from './economy/checks';
import { played } from './economy/simulate';
import { economyView } from './economy/view';
import type { EconomyView } from './economy/vocabulary';
import type { StructureGame } from './structure/game';
import type { StructureGraph } from './structure/graph';

const TURN = Symbol.for('inkquisitor.economyPlayTurn');
type Holder = { [TURN]?: Promise<void> };

/** `play` once every play asked for before it has ended, whether it ended well or not. */
export function inPlayTurn<T>(play: () => Promise<T>): Promise<T> {
    const holder = globalThis as unknown as Holder;
    const mine = (holder[TURN] ?? Promise.resolve()).then(play);
    // The next one waits for this one to end, and is not told how it ended.
    holder[TURN] = mine.then(
        () => undefined,
        () => undefined,
    );
    return mine;
}

/** What the page is handed of a game's economy, for these times a round: played in its turn, with the event loop given back as it goes. */
export function playEconomyInTurn(game: StructureGame, graph: StructureGraph, times: number): Promise<EconomyView> {
    return inPlayTurn(async () => economyView(await played(checkEconomy(game, graph, { times })), times));
}
