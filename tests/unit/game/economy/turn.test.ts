/**
 * ONE ECONOMY PLAYED AT A TIME (12.7): a play gives the event loop back as it goes, so two asked for together would be
 * played a slice of one and a slice of the other, each holding all its purses at once. They are played one after the other,
 * in the order they were asked for, and one that fails does not hold up the next.
 */
import { inPlayTurn, playEconomyInTurn } from '@/lib/game/economy-turn';
import { ECONOMY_STEPS, ECONOMY_YIELD_EVERY } from '@/lib/game/economy/vocabulary';
import type { StructureGame } from '@/lib/game/structure/game';
import { structureGraph } from '@/lib/game/structure/graph';
import { economyShown, resource, ROUND } from '../../../helpers/economy-games';
import { gameOf, type LinkSpec } from '../../../helpers/structure-games';

/** Twenty rewards by chance: enough steps that the play gives the event loop back many times. */
const wide = () => gameOf([ROUND, ['quest', 'QUEST'], ...Array.from({ length: 20 }, (_, i) => resource(`r${i}`))], Array.from({ length: 20 }, (_, i): LinkSpec => [`r${i}`, 'earned_from', 'quest', null, 1, 500]));

it('two plays asked for together are played one after the other, and each is what it is alone', async () => {
    const events: string[] = [];
    /** The game, saying when its play begins: a play asks whether the game was cut before it plays a round. */
    const told = (name: string): StructureGame =>
        new Proxy(wide(), {
            get(target, key, receiver) {
                if (key === 'cut' && !events.includes(`${name} begins`)) events.push(`${name} begins`);
                return Reflect.get(target, key, receiver) as unknown;
            },
        });
    // The graph is made of the same game unwatched, before the play, as the page makes it.
    const play = (name: string) =>
        playEconomyInTurn(told(name), structureGraph(wide()), 1).then((view) => {
            events.push(`${name} ends`);
            return view;
        });
    const [first, second] = await Promise.all([play('first'), play('second')]);
    expect(events).toEqual(['first begins', 'first ends', 'second begins', 'second ends']);
    // Many turns were given back within each, so nothing but the turn kept the second from beginning.
    expect(first.rounds).toBe(ECONOMY_STEPS);
    expect(20 * 2 * 200 * ECONOMY_STEPS).toBeGreaterThan(10 * ECONOMY_YIELD_EVERY);
    expect(second).toEqual(first);
    expect(first).toEqual(economyShown(wide()));
});

it('a play that fails is that play’s failure alone: the next one is played, and each gets its own answer', async () => {
    const order: string[] = [];
    const slow = async (name: string, fails = false) => {
        order.push(`${name} begins`);
        for (let i = 0; i < 5; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        order.push(`${name} ends`);
        if (fails) throw new Error(name);
        return name;
    };
    const all = await Promise.allSettled([inPlayTurn(() => slow('a')), inPlayTurn(() => slow('b', true)), inPlayTurn(() => slow('c'))]);
    expect(all.map((r) => (r.status === 'fulfilled' ? r.value : `failed: ${(r.reason as Error).message}`))).toEqual(['a', 'failed: b', 'c']);
    expect(order).toEqual(['a begins', 'a ends', 'b begins', 'b ends', 'c begins', 'c ends']);
});

it('a play that throws at once does not stop the turn either', async () => {
    await expect(
        inPlayTurn(() => {
            throw new Error('at once');
        }),
    ).rejects.toThrow('at once');
    await expect(inPlayTurn(async () => 7)).resolves.toBe(7);
});
