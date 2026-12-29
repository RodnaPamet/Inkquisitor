/** Prints the example's two files, for the test that builds them in another process, another time zone and another language. */
import { buildGameSpec, serialiseGameSpec } from '@/lib/game/spec/build';
import { gameSpecMarkdown } from '@/lib/game/spec/markdown';
import { everyKindGame, EXAMPLE_GAME } from '../../../helpers/game-spec';

for (const game of [EXAMPLE_GAME, everyKindGame()]) {
    const spec = buildGameSpec(game, { language: 'en', detail: 'WITH_DESIGN_TEXT' });
    process.stdout.write(serialiseGameSpec(spec) + gameSpecMarkdown(spec));
}
