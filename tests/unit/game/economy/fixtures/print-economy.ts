/** Plays one economy with chance in it and prints its figures: run by `simulate.test.ts` in processes of its own. */
import { playedAtOnce, playRounds } from '@/lib/game/economy/simulate';
import { economyOf, mechanic, resource, ROUND } from '../../../../helpers/economy-games';
import { gameOf } from '../../../../helpers/structure-games';

export function print(): string {
    const smelt = mechanic('smelt', { ore: 3 }, { bar: 1 });
    const game = gameOf(
        [ROUND, ['rat', 'ENEMY'], ['blade', 'ITEM'], resource('ore', { cap: 40 }), resource('bar'), smelt.entry],
        [...smelt.links, ['ore', 'earned_from', 'rat', null, 4, 333], ['bar', 'pays_for', 'blade', null, 7]],
    );
    const { points } = playedAtOnce(playRounds(economyOf(game), { measure: [0, 1] }));
    return JSON.stringify([...points.values()]);
}

if (require.main === module) console.log(print());
