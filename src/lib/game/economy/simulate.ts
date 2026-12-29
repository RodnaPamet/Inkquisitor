/**
 * THE ROUNDS (12.7): two hundred runs of a game's economy, all stepping together, a round at a time. Pure, in whole
 * numbers, from the seeds it is given: the same game, seeds and times a round give the same runs on every machine.
 *
 * TWO READINGS OF ONE PLAYER. What a player buys is theirs to choose, and nothing in a bible says it. So each run is played
 * twice, over the same throws of chance:
 *   SPENDING   everything that can be turned into something is, and everything that can be paid for is bought, once a round
 *              each. These are the runs whose figures are shown, and only they say that a purse is full: it is full though
 *              nothing was left unbought.
 *   SAVING     nothing is ever bought, and what a thing is turned into is had without giving the first up. That is more than
 *              any player can keep, so what could not be paid even here cannot be paid.
 * What could be paid in either reading is never called out of reach. With nothing to buy and nothing to turn, the two are
 * the same and one is played.
 *
 * WORK is counted, never timed: a step is one amount looked at for one run, or one throw. How many rounds there is room for
 * is known before the first, so every run is played for the same number. A generator, so the caller gives the event loop
 * back at each `yield`.
 */
import type { Amount, Economy } from './flows';
import { comesUp } from './random';
import { ECONOMY_POINTS_MAX, ECONOMY_RUNS, ECONOMY_STEPS, ECONOMY_TIMES_DEFAULT, ECONOMY_WORK_MAX, ECONOMY_YIELD_EVERY, type EconomyPoint } from './vocabulary';

export interface PlayOptions {
    times?: number;
    runs?: number;
    firstSeed?: number;
    rounds?: number;
    workMax?: number;
    /** The resources whose figures are wanted, by their place in `economy.resources`. */
    measure?: readonly number[];
}

export interface Played {
    runs: number;
    rounds: number;
    roundsAsked: number;
    steps: number;
    /** By resource measured: its figures from round 0 on. */
    points: ReadonlyMap<number, EconomyPoint[]>;
    /** By resource: in how many runs, spending, something given was lost for want of room. */
    fullIn: readonly number[];
    /** By resource: whether any was given in any run. */
    came: readonly boolean[];
    /** By resource with a price: the most any run held when it might have bought. */
    most: readonly number[];
    /** By mechanic: whether it ran in any run; and for each thing it takes, whether there was ever enough of that alone. */
    ran: readonly boolean[];
    enough: ReadonlyArray<readonly boolean[]>;
    /** By price: whether any run could pay it. */
    paid: readonly boolean[];
}

/** The middle run and the ones a twentieth from either end: each a run that was played. */
function figures(values: Float64Array, round: number): EconomyPoint {
    const sorted = values.slice().sort();
    const at = (hundredths: number) => sorted[Math.max(0, Math.ceil((hundredths * sorted.length) / 100) - 1)]!;
    return { round, low: at(5), middle: at(50), high: at(95) };
}

export function* playRounds(economy: Economy, options: PlayOptions = {}): Generator<void, Played, void> {
    const { times = ECONOMY_TIMES_DEFAULT, runs = ECONOMY_RUNS, firstSeed = 1, rounds: roundsAsked = ECONOMY_STEPS, workMax = ECONOMY_WORK_MAX, measure = [] } = options;
    const { resources, mechanics, loops, earnings, trades, prices } = economy;
    const readings = trades.length + prices.length > 0 ? 2 : 1;

    // ─── How many rounds there is room for ───────────────────────────────────────────────────────────────────────
    const inLoops = loops.reduce((n, l) => n + l.pays.length + l.runs.reduce((k, m) => k + mechanics[m]!.takes.length + mechanics[m]!.gives.length, 0), 0);
    const throws = earnings.reduce((n, e) => n + (e.chance < 1000 ? times : 1), 0);
    // One round of one run: never more than the steps between two yields where a round fits at all (`workMax / runs`).
    const runCost = Math.max(1, throws + readings * (inLoops + earnings.length + trades.length + prices.length));
    const measureCost = measure.length * (ECONOMY_POINTS_MAX + 1) * runs;
    const rounds = Math.max(0, Math.min(roundsAsked, Math.floor((workMax - measureCost) / (runCost * runs))));
    const every = Math.max(1, Math.ceil(rounds / ECONOMY_POINTS_MAX));

    // ─── Every run's state ───────────────────────────────────────────────────────────────────────────────────────
    const seeds = Uint32Array.from({ length: runs }, (_, i) => firstSeed + i);
    const held = Array.from({ length: readings }, () => resources.map((r) => new Float64Array(runs).fill(r.start)));
    const lost = resources.map(() => new Uint8Array(runs));
    const came = resources.map(() => false);
    const most = resources.map((r) => r.start);
    const ran = mechanics.map(() => false);
    const enough = mechanics.map((m) => m.takes.map(() => false));
    const paid = prices.map((p) => resources[p.r]!.start >= p.n);
    const earned = earnings.map((e): Amount => ({ r: e.r, n: 0 }));
    const pays = mechanics.map(() => false);

    const give = (purse: readonly Float64Array[], reading: number, { r, n }: Amount, run: number) => {
        const sum = purse[r]![run]! + n;
        const { cap } = resources[r]!;
        came[r] = true;
        if (sum > cap && reading === 0) lost[r]![run] = 1;
        purse[r]![run] = sum > cap ? cap : sum;
    };
    /** One round of one run, both readings over the same throws. */
    const playRun = (run: number) => {
        for (let e = 0; e < earnings.length; e += 1) {
            const { n, chance } = earnings[e]!;
            let won = 0;
            if (chance >= 1000) won = times;
            else for (let k = 0; k < times; k += 1) if (comesUp(seeds, run, chance)) won += 1;
            earned[e]!.n = won * n;
        }
        for (let reading = 0; reading < readings; reading += 1) {
            const purse = held[reading]!;
            for (const loop of loops) {
                for (const m of loop.runs) {
                    const { takes } = mechanics[m]!;
                    let can = true;
                    for (let k = 0; k < takes.length; k += 1) {
                        if (purse[takes[k]!.r]![run]! >= takes[k]!.n) enough[m]![k] = true;
                        else can = false;
                    }
                    pays[m] = can;
                    if (!can) continue;
                    ran[m] = true;
                    for (const t of takes) purse[t.r]![run]! -= t.n;
                }
                for (const m of loop.runs) if (pays[m]) for (const g of mechanics[m]!.gives) give(purse, reading, g, run);
                for (const p of loop.pays) give(purse, reading, p, run);
            }
            for (const e of earned) if (e.n > 0) give(purse, reading, e, run);
            for (const t of trades) {
                // Nothing is given up for what there is no room for.
                if (purse[t.from]![run]! < t.n || purse[t.to]![run]! >= resources[t.to]!.cap) continue;
                if (reading === 0) purse[t.from]![run]! -= t.n;
                give(purse, reading, { r: t.to, n: 1 }, run);
            }
            for (let p = 0; p < prices.length; p += 1) {
                const { r, n } = prices[p]!;
                const has = purse[r]![run]!;
                if (has > most[r]!) most[r] = has;
                if (has < n) continue;
                paid[p] = true;
                if (reading === 0) purse[r]![run] = has - n;
            }
        }
    };

    const points = new Map(measure.map((r): [number, EconomyPoint[]] => [r, [figures(held[0]![r]!, 0)]]));
    let steps = measure.length * runs;
    let given = 0;
    for (let round = 1; round <= rounds; round += 1) {
        for (let run = 0; run < runs; run += 1) {
            if (steps + runCost > given + ECONOMY_YIELD_EVERY) {
                yield;
                given = steps;
            }
            playRun(run);
            steps += runCost;
        }
        if (round % every !== 0 && round !== rounds) continue;
        for (const r of measure) points.get(r)!.push(figures(held[0]![r]!, round));
        steps += measure.length * runs;
    }
    return { runs, rounds, roundsAsked, steps, points, fullIn: lost.map((l) => l.reduce((n, v) => n + v, 0)), came, most, ran, enough, paid };
}

/** To the end, giving the event loop back each time it asks. */
export async function played<T>(rounds: Generator<void, T, void>): Promise<T> {
    for (;;) {
        const step = rounds.next();
        if (step.done) return step.value;
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
}

/** To the end at once: the tests' and the set's. A page never does. */
export function playedAtOnce<T>(rounds: Generator<void, T, void>): T {
    for (;;) {
        const step = rounds.next();
        if (step.done) return step.value;
    }
}
