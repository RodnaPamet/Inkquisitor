/**
 * THE ROUNDS (12.7): what one round does and in what order, the figures drawn from the runs, the two readings of a player,
 * the counted work and the turns it gives the event loop, and that a seed says it all.
 *
 * The rounds are judged a second way over seeded games with no chance in them, by a slow interpreter written here that reads
 * the links one by one and shares no code with `simulate.ts`.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { economyFlows, type Economy } from '@/lib/game/economy/flows';
import { nextUint32 } from '@/lib/game/economy/random';
import { played, playedAtOnce, playRounds, type Played } from '@/lib/game/economy/simulate';
import { ECONOMY_RUNS, ECONOMY_STEPS, ECONOMY_WORK_MAX, ECONOMY_YIELD_EVERY } from '@/lib/game/economy/vocabulary';
import type { StructureGame } from '@/lib/game/structure/game';
import { structureGraph } from '@/lib/game/structure/graph';
import { economyOf, judge, mechanic, pointsOf, resource, ROUND } from '../../../helpers/economy-games';
import { gameOf, type EntrySpec, type LinkSpec } from '../../../helpers/structure-games';

const ROOT = path.join(__dirname, '../../../..');
const at = (r: ReturnType<typeof judge>, id: string, round: number) => pointsOf(r, id)!.find((p) => p.round === round);

describe('one round', () => {
    it('takes, then gives, then pays: what is made in a round is there for the next one', () => {
        const fire = mechanic('fire', { clay: 2 }, { pot: 1 });
        const dig = mechanic('dig', {}, { clay: 2 });
        const r = judge([ROUND, resource('clay'), resource('pot'), fire.entry, dig.entry], [...fire.links, ...dig.links], { rounds: 3 });
        expect(pointsOf(r, 'clay')!.map((p) => p.middle)).toEqual([0, 2, 2, 2]);
        expect(pointsOf(r, 'pot')!.map((p) => p.middle)).toEqual([0, 0, 1, 2]);
    });

    it('takes all of a cost or none of it, and the one linked first goes first', () => {
        const forge = mechanic('forge', { ore: 3, coal: 2 }, { blade: 1 });
        const mend = mechanic('mend', { ore: 2 }, { patch: 1 });
        const entries = [ROUND, resource('ore', { startAmount: 3 }), resource('coal', { startAmount: 1 }), resource('blade'), resource('patch'), forge.entry, mend.entry];
        const short = judge(entries, [...forge.links, ...mend.links], { rounds: 1 });
        // The forge has its ore and lacks a coal, so it takes no ore, and mending has it.
        expect([at(short, 'ore', 1), at(short, 'coal', 1), at(short, 'blade', 1), at(short, 'patch', 1)].map((p) => p!.middle)).toEqual([1, 1, 0, 1]);
        const rich = judge(entries.map((e): EntrySpec => (e[0] === 'coal' ? resource('coal', { startAmount: 2 }) : e)), [...forge.links, ...mend.links], { rounds: 1 });
        expect([at(rich, 'ore', 1), at(rich, 'coal', 1), at(rich, 'blade', 1), at(rich, 'patch', 1)].map((p) => p!.middle)).toEqual([0, 0, 1, 0]);
    });

    it('turns as much of the first as makes ONE of the second, once a round, and none when there is no room for it', () => {
        const r = judge([ROUND, resource('ore', { startAmount: 25 }), resource('bar', { cap: 2 })], [['ore', 'converts_to', 'bar', null, 10], ['round', 'pays_out', 'ore', null, 1]], { rounds: 4 });
        expect(pointsOf(r, 'bar')!.map((p) => p.middle)).toEqual([0, 1, 2, 2, 2]);
        expect(pointsOf(r, 'ore')!.map((p) => p.middle)).toEqual([25, 16, 7, 8, 9]);
    });

    it('begins at the start amount, holds no more than the cap, and begins with none where nothing is said', () => {
        const r = judge([ROUND, resource('air', { startAmount: 90, cap: 50 }), resource('dew')], [['round', 'pays_out', 'air', null, 7], ['round', 'pays_out', 'dew', null, 1]], { rounds: 1 });
        expect(pointsOf(r, 'air')!.map((p) => p.middle)).toEqual([50, 50]);
        expect(pointsOf(r, 'dew')![0]!.middle).toBe(0);
    });

    it('pays what is earned as many times a round as asked, and each time against its chance', () => {
        const entries: EntrySpec[] = [ROUND, ['rat', 'ENEMY'], resource('coin'), resource('bone')];
        const links: LinkSpec[] = [['coin', 'earned_from', 'rat', null, 5], ['bone', 'earned_from', 'rat', null, 1, 250]];
        expect(at(judge(entries, links, { rounds: 10 }), 'coin', 10)!.middle).toBe(50);
        const thrice = judge(entries, links, { rounds: 100, times: 3 });
        expect(at(thrice, 'coin', 100)!.middle).toBe(1500);
        // 300 throws at one in four: 75, with a spread of seven and a half.
        const bones = at(thrice, 'bone', 100)!;
        expect(Math.abs(bones.middle - 75)).toBeLessThan(4);
        expect(bones.low).toBeLessThan(bones.middle);
        expect(bones.high).toBeGreaterThan(bones.middle);
    });
});

describe('a player who buys and one who saves', () => {
    const coin = resource('coin');
    const links: LinkSpec[] = [['round', 'pays_out', 'coin', null, 10], ['coin', 'pays_for', 'pie', null, 10], ['coin', 'pays_for', 'crown', null, 100]];
    it('shows the figures of the one who buys, and calls nothing out of reach that the other can pay for', () => {
        const r = judge([ROUND, coin, ['pie', 'ITEM'], ['crown', 'ITEM']], links);
        expect(at(r, 'coin', ECONOMY_STEPS)!.high).toBe(0);
        expect(r.played!.paid).toEqual([true, true]);
        expect(r.played!.most).toEqual([10 * ECONOMY_STEPS]);
    });
    it('makes as many of a thing as the one who saves has ore for, and none of them twice', () => {
        // Seventy ore a round into a cart for fifty, and ten to a bar: five bars a round, and one for the player who is shown.
        const smelt: LinkSpec[] = [['round', 'pays_out', 'ore', null, 70], ['ore', 'converts_to', 'bar', null, 10]];
        const bars = (price: number, more: { cap?: number }) => judge([ROUND, resource('ore', more), resource('bar'), ['sword', 'ITEM']], [...smelt, ['bar', 'pays_for', 'sword', null, price]], { rounds: 20 });
        const cart = bars(100, { cap: 50 });
        expect([at(cart, 'bar', 20)!.high, cart.played!.most[1], cart.played!.paid]).toEqual([20, 100, [true]]);
        expect(bars(101, { cap: 50 }).findings.find((f) => f.finding === 'PRICE_NEVER_PAID')).toMatchObject({ entry: 'sword', figures: { price: 101, most: 100 } });
        // With no limit to the ore, all fourteen hundred of it, once.
        expect([140, 141].map((price) => bars(price, {}).played!.paid)).toEqual([[true], [false]]);
    });
});

/** The figures are runs that were played: their places in the sorted list, never a mean. */
it('gives the middle run and the fifth and ninety-fifth of a hundred', () => {
    // Rewards of many sizes, so that no two runs near a place in the list hold the same.
    const sizes = [3, 30, 303, 3_030, 30_303];
    const economy = economyOf(gameOf([ROUND, resource('bone'), ...sizes.map((n): EntrySpec => [`rat${n}`, 'ENEMY'])], sizes.map((n): LinkSpec => ['bone', 'earned_from', `rat${n}`, null, n, 500])));
    const one = (seed: number) => playedAtOnce(playRounds(economy, { runs: 1, firstSeed: seed, rounds: 40, measure: [0] })).points.get(0)!.at(-1)!.middle;
    const alone = Array.from({ length: ECONOMY_RUNS }, (_, i) => one(i + 1)).sort((a, b) => a - b);
    const together = playedAtOnce(playRounds(economy, { rounds: 40, measure: [0] })).points.get(0)!.at(-1)!;
    expect(together).toEqual({ round: 40, low: alone[9], middle: alone[99], high: alone[189] });
    expect(new Set([8, 9, 10, 98, 99, 100, 188, 189, 190].map((i) => alone[i])).size).toBe(9);
    expect(together.low % 3).toBe(0);
});

// ─── The second judge ────────────────────────────────────────────────────────────────────────────────────────────────

function dice(seed: number) {
    const state = Uint32Array.of(seed);
    return (n: number) => nextUint32(state, 0) % n;
}

/** A game of two loops, some mechanics, resources, rewards, trades and prices, with every amount written and every reward sure. */
function randomGame(seed: number): StructureGame {
    const pick = dice(seed);
    const res = Array.from({ length: 2 + pick(4) }, (_, i) => resource(`r${i}`, { startAmount: pick(3) === 0 ? null : pick(12), cap: pick(2) === 0 ? null : 3 + pick(30) }));
    const any = () => res[pick(res.length)]![0];
    const links = new Map<string, LinkSpec>();
    const link = (from: string, type: LinkSpec[1], to: string, n?: number) => from !== to && links.set(`${from} ${type} ${to}`, n === undefined ? [from, type, to] : [from, type, to, null, n]);
    const mechs = Array.from({ length: 1 + pick(5) }, (_, i): EntrySpec => [`m${i}`, 'MECHANIC']);
    for (const [m] of mechs) {
        link(pick(4) === 0 ? 'night' : 'round', 'runs_through', m);
        if (pick(5) === 0) link('night', 'runs_through', m);
        for (let i = pick(3); i > 0; i -= 1) link(m, 'consumes', any(), 1 + pick(6));
        for (let i = pick(3); i > 0; i -= 1) link(m, 'produces', any(), 1 + pick(6));
    }
    if (pick(2) === 0) link('round', 'pays_out', any(), 1 + pick(5));
    if (pick(2) === 0) link(any(), 'earned_from', 'quest', 1 + pick(4));
    for (let i = pick(3); i > 0; i -= 1) link(any(), 'converts_to', any(), 1 + pick(5));
    for (let i = pick(3); i > 0; i -= 1) link(any(), 'pays_for', `item${i}`, 1 + pick(40));
    return gameOf([ROUND, ['night', 'CORE_LOOP'], ['quest', 'QUEST'], ['item1', 'ITEM'], ['item2', 'ITEM'], ...res, ...mechs], [...links.values()]);
}

/** One player, read off the links as the page's guide tells it. `saves`: buys nothing, makes all they can one at a time, and gives nothing up; but no ore is in two bars. */
function slowly(game: StructureGame, rounds: number, saves: boolean) {
    const cap = new Map(game.entries.map((e) => [e.id, e.cap ?? Infinity]));
    const purse = new Map(game.entries.filter((e) => e.kind === 'RESOURCE').map((e) => [e.id, Math.min(e.startAmount ?? 0, e.cap ?? Infinity)]));
    const of = (type: string, from?: string) => game.links.filter((l) => l.type === type && (from === undefined || l.fromId === from));
    const lost = new Set<string>();
    const everHad = new Map(purse);
    const inBars = new Map<string, number>();
    const ran = new Set<string>();
    const paid = new Set(of('pays_for').filter((l) => purse.get(l.fromId)! >= l.amount!).map((l) => l.id));
    const line = [new Map(purse)];
    const add = (id: string, n: number) => {
        const sum = purse.get(id)! + n;
        if (sum > cap.get(id)!) lost.add(id);
        everHad.set(id, everHad.get(id)! + Math.min(n, cap.get(id)!));
        purse.set(id, Math.min(sum, cap.get(id)!));
    };
    for (let round = 0; round < rounds; round += 1) {
        for (const loop of game.entries.filter((e) => e.kind === 'CORE_LOOP')) {
            const able = of('runs_through', loop.id).filter((run) => {
                const cost = of('consumes', run.toId);
                if (cost.some((c) => purse.get(c.toId)! < c.amount!)) return false;
                for (const c of cost) purse.set(c.toId, purse.get(c.toId)! - c.amount!);
                ran.add(run.toId);
                return true;
            });
            for (const run of able) for (const g of of('produces', run.toId)) add(g.toId, g.amount!);
            for (const p of of('pays_out', loop.id)) add(p.toId, p.amount!);
        }
        for (const e of of('earned_from')) add(e.fromId, e.amount!);
        for (const t of of('converts_to')) {
            if (!saves) {
                if (purse.get(t.fromId)! < t.amount! || purse.get(t.toId)! === cap.get(t.toId)) continue;
                purse.set(t.fromId, purse.get(t.fromId)! - t.amount!);
                add(t.toId, 1);
                continue;
            }
            for (let inHand = purse.get(t.fromId)!; inHand >= t.amount! && purse.get(t.toId)! < cap.get(t.toId)!; inHand -= t.amount!) {
                const used = inBars.get(t.id) ?? 0;
                if (everHad.get(t.fromId)! - used < t.amount!) break;
                inBars.set(t.id, used + t.amount!);
                add(t.toId, 1);
            }
        }
        for (const p of of('pays_for')) {
            if (purse.get(p.fromId)! < p.amount!) continue;
            paid.add(p.id);
            if (!saves) purse.set(p.fromId, purse.get(p.fromId)! - p.amount!);
        }
        line.push(new Map(purse));
    }
    return { line, lost, ran, paid };
}

it('plays 600 seeded games as the slow judge does: every purse after every round, what ran, what was full and what was paid', () => {
    let full = 0;
    let idle = 0;
    let dear = 0;
    for (let seed = 1; seed <= 600; seed += 1) {
        const game = randomGame(seed);
        const { economy } = economyFlows(structureGraph(game));
        const fast = playedAtOnce(playRounds(economy, { runs: 1, rounds: 24, measure: economy.resources.map((_, i) => i) }));
        const spends = slowly(game, 24, false);
        const saves = slowly(game, 24, true);
        economy.resources.forEach(({ id }, i) => {
            expect([seed, id, fast.points.get(i)!.map((p) => p.middle)]).toEqual([seed, id, spends.line.map((purse) => purse.get(id)!)]);
            expect([seed, id, fast.fullIn[i]! > 0]).toEqual([seed, id, spends.lost.has(id)]);
            full += fast.fullIn[i]!;
        });
        economy.mechanics.forEach((m, i) => {
            expect([seed, m.id, fast.ran[i]]).toEqual([seed, m.id, spends.ran.has(m.id) || saves.ran.has(m.id)]);
            if (!fast.ran[i]) idle += 1;
        });
        economy.prices.forEach((p, i) => {
            expect([seed, p.link.id, fast.paid[i]]).toEqual([seed, p.link.id, spends.paid.has(p.link.id) || saves.paid.has(p.link.id)]);
            if (!fast.paid[i]) dear += 1;
        });
    }
    // Not vacuous: there was enough of each to differ over.
    expect(Math.min(full, idle, dear)).toBeGreaterThan(50);
});

// ─── The work, counted ───────────────────────────────────────────────────────────────────────────────────────────────

/** `n` rewards by chance: `n` throws and `n` amounts a round for each run. */
const wide = (n: number) => economyOf(gameOf([ROUND, ['quest', 'QUEST'], ...Array.from({ length: n }, (_, i) => resource(`r${i}`))], Array.from({ length: n }, (_, i): LinkSpec => [`r${i}`, 'earned_from', 'quest', null, 1, 500])));

/** A tenth of the steps a page may take, so a test need not take them all. */
const TENTH = ECONOMY_WORK_MAX / 10;

it('plays every run for the same, fewer rounds where there is no room for them all, and never passes the steps it has', () => {
    // A hundred and sixty amounts a round fit in every round of every run.
    expect(Math.floor(ECONOMY_WORK_MAX / (ECONOMY_RUNS * ECONOMY_STEPS))).toBe(166);
    expect(playedAtOnce(playRounds(wide(8), { workMax: TENTH }))).toMatchObject({ rounds: ECONOMY_STEPS, steps: 8 * 2 * ECONOMY_RUNS * ECONOMY_STEPS });
    const tight = playedAtOnce(playRounds(wide(80), { workMax: TENTH }));
    expect(tight.rounds).toBe(Math.floor(TENTH / (80 * 2 * ECONOMY_RUNS)));
    expect(tight.steps).toBeLessThanOrEqual(TENTH);
    // Ten times the throws, and fewer rounds again; and where not even one fits, none is played.
    expect(playedAtOnce(playRounds(wide(80), { times: 10, workMax: TENTH })).rounds).toBe(5);
    expect(playedAtOnce(playRounds(wide(10_000), { times: 20 }))).toMatchObject({ rounds: 0, steps: 0 });
});

it('counts the figures it takes among its steps, and keeps room for them', () => {
    const measure = [0, 1, 2, 3, 4, 5, 6, 7];
    const r = playedAtOnce(playRounds(wide(8), { measure, workMax: TENTH }));
    expect(r.rounds).toBeLessThan(ECONOMY_STEPS);
    expect(r.steps).toBeGreaterThan(8 * 2 * ECONOMY_RUNS * r.rounds);
    expect(r.steps).toBeLessThanOrEqual(TENTH);
    for (const line of r.points.values()) expect([line[0]!.round, line.at(-1)!.round, line.length <= 31]).toEqual([0, r.rounds, true]);
});

it.each([1, 7, 90, 2_000])('gives the event loop back for every fifty thousand steps, with %i rewards', (n) => {
    const rounds = playRounds(wide(n), { measure: Array.from({ length: Math.min(n, 50) }, (_, i) => i) });
    let turns = 0;
    let step = rounds.next();
    while (!step.done) {
        turns += 1;
        step = rounds.next();
    }
    expect(turns).toBeGreaterThanOrEqual(Math.floor(step.value.steps / ECONOMY_YIELD_EVERY));
});

it('lets what else is waiting have its turn while it plays', async () => {
    let others = 0;
    let going = true;
    const other = () => {
        if (!going) return;
        others += 1;
        setImmediate(other);
    };
    setImmediate(other);
    const { steps } = await played(playRounds(wide(20)));
    going = false;
    // The other one's first and last turn may fall outside the play.
    expect(others).toBeGreaterThanOrEqual(Math.floor(steps / ECONOMY_YIELD_EVERY) - 2);
});

/** The economy with every list of it watched: how many times a round's code read an entry of one. */
function watched(economy: Economy): { economy: Economy; reads: () => number } {
    let reads = 0;
    const watch = <T>(list: readonly T[]): T[] =>
        new Proxy([...list], {
            get(target, key, receiver) {
                if (typeof key === 'string' && key !== '' && key.trim() !== '' && Number.isInteger(Number(key))) reads += 1;
                return Reflect.get(target, key, receiver) as unknown;
            },
        });
    return {
        economy: {
            resources: economy.resources,
            mechanics: watch(economy.mechanics.map((m) => ({ ...m, takes: watch(m.takes), gives: watch(m.gives) }))),
            loops: watch(economy.loops.map((l) => ({ ...l, runs: watch(l.runs), pays: watch(l.pays) }))),
            earnings: watch(economy.earnings),
            trades: watch(economy.trades),
            prices: watch(economy.prices),
        },
        reads: () => reads,
    };
}

describe('nothing a round does is left out of the count', () => {
    const coin = resource('coin');
    const reward: LinkSpec = ['coin', 'earned_from', 'quest', null, 1, 500];
    /** What a round reads of the game, for each step it counts: a few, whatever the game holds. */
    const readsAStep = (economy: Economy, options: { runs: number; rounds: number }) => {
        const seen = watched(economy);
        const { steps, rounds } = playedAtOnce(playRounds(seen.economy, options));
        expect(rounds).toBe(options.rounds);
        return seen.reads() / steps;
    };

    it('loops that move nothing, and mechanics whose gifts have no amount, are no part of a round', () => {
        const idle = Array.from({ length: 300 }, (_, i): EntrySpec => [`loop${i}`, 'CORE_LOOP']);
        const dry = Array.from({ length: 300 }, (_, i): EntrySpec => [`m${i}`, 'MECHANIC']);
        const economy = economyOf(gameOf([ROUND, ...idle, ...dry, ['quest', 'QUEST'], coin, resource('dust')], [reward, ...dry.flatMap(([m]): LinkSpec[] => [['round', 'runs_through', m], [m, 'produces', 'dust']])]));
        expect([economy.loops, economy.mechanics]).toEqual([[], []]);
        expect(readsAStep(economy, { runs: 20, rounds: 30 })).toBeLessThanOrEqual(4);
    });

    it('a round handed loops and mechanics that move nothing counts a step for each, so its turns still follow its work', () => {
        // Not what `flows.ts` makes: the rounds must not lean on that.
        const nothing = { id: 'm', takes: [], gives: [] };
        const economy: Economy = { ...economyOf(gameOf([ROUND, ['quest', 'QUEST'], coin], [reward])), mechanics: [nothing], loops: Array.from({ length: 300 }, (_, i) => ({ id: `loop${i}`, runs: [0, 0, 0], pays: [] })) };
        expect(readsAStep(economy, { runs: 20, rounds: 30 })).toBeLessThanOrEqual(4);
        const { steps } = playedAtOnce(playRounds(economy, { runs: 20, rounds: 30 }));
        expect(steps).toBeGreaterThanOrEqual(20 * 30 * 300 * 4);
    });

    it('many loops through one mechanic: each stop is counted, and there is room for fewer rounds', () => {
        const loops = Array.from({ length: 400 }, (_, i): EntrySpec => [`loop${i}`, 'CORE_LOOP']);
        const economy = economyOf(gameOf([...loops, ['m', 'MECHANIC'], resource('a', { startAmount: 5 }), resource('b')], [...loops.map(([l]): LinkSpec => [l, 'runs_through', 'm']), ['m', 'consumes', 'a', null, 1], ['m', 'produces', 'b', null, 1]]));
        expect(readsAStep(economy, { runs: 20, rounds: 30 })).toBeLessThanOrEqual(4);
        // Four hundred stops a round for each of two hundred runs: not all three hundred rounds fit.
        expect(playedAtOnce(playRounds(economy, { workMax: TENTH })).rounds).toBe(Math.floor(TENTH / (400 * 4 * ECONOMY_RUNS)));
    });

    it('holds for the seeded games too', () => {
        for (let seed = 1; seed <= 60; seed += 1) {
            const { economy } = economyFlows(structureGraph(randomGame(seed)));
            expect([seed, readsAStep(economy, { runs: 3, rounds: 12 }) <= 4]).toEqual([seed, true]);
        }
    });
});

// ─── A seed says it all ──────────────────────────────────────────────────────────────────────────────────────────────

const short = (p: Played) => JSON.stringify({ ...p, points: [...p.points] });

it('throws what mulberry32 throws, so that the figures of a game are the same in the next version', () => {
    const state = Uint32Array.of(1);
    // Its published first numbers from the seed 1: 0.62707394…, 0.00273572…, 0.52744703…
    expect([1, 2, 3].map(() => nextUint32(state, 0))).toEqual([2693262067, 11749833, 2265367787]);
});

it('the same seed plays the same rounds, and another seed plays others', () => {
    const play = (firstSeed: number) => short(playedAtOnce(playRounds(wide(3), { firstSeed, rounds: 30, measure: [0, 1, 2], runs: 1 })));
    expect(play(1)).toBe(play(1));
    expect(new Set([1, 2, 3, 4, 5].map(play)).size).toBe(5);
});

it('two other processes, in other time zones and languages, play the same economy as this one', () => {
    const run = (extra: Record<string, string>) => {
        const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), path.join(__dirname, 'fixtures/print-economy.ts')], {
            cwd: ROOT,
            encoding: 'utf8',
            env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'test', ...extra } as unknown as NodeJS.ProcessEnv,
        });
        if (r.status !== 0) throw new Error(`the fixture failed: ${r.stderr}`);
        return r.stdout.trim();
    };
    const a = run({ TZ: 'UTC', LANG: 'C', LC_ALL: 'C' });
    expect(run({ TZ: 'Pacific/Chatham', LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8' })).toBe(a);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { print } = require('./fixtures/print-economy') as typeof import('./fixtures/print-economy');
    expect(print()).toBe(a);
    // Its middle and its two ends differ, so chance had a part in it.
    expect(a).toMatch(/"low":\d+/);
    const last = (JSON.parse(a) as { low: number; high: number }[][])[0]!.at(-1)!;
    expect(last.low).toBeLessThan(last.high);
});

it('no module of the economy reads a clock, a machine or a random source of the machine', () => {
    const dir = path.join(ROOT, 'src/lib/game/economy');
    const files = readdirSync(dir);
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect([f, readFileSync(path.join(dir, f), 'utf8').match(/\bDate\b|Math\.random|performance\.|\bprocess\.|from 'node:|Math\.(pow|exp|log|sin|cos)|toLocale/)]).toEqual([f, null]);
});
