/**
 * The ink goldens (12.9, D75): ten small games, each written by the product's own path and compared, file for file, with
 * the source committed under tests/fixtures/game-ink/goldens/. A change of the writer is seen as a diff of ink a person
 * can read; `npm run export:goldens -- --ink` rewrites them. Each golden is also compiled and played by the real compiler.
 */
import { checkInkSource } from '@/lib/game/ink/check-thread';
import { inkCheckInput } from '@/lib/game/ink/check';
import { INK_GOLDENS_DIR, inkFixtureIds, inkFixtureSource, readInkFixture, readInkGolden } from '../../../helpers/game-ink';
import * as fs from 'node:fs';

const ids = inkFixtureIds();

it('there are ten games, each with a golden and no golden without a game', () => {
    expect(ids).toHaveLength(10);
    expect(fs.readdirSync(INK_GOLDENS_DIR).sort()).toEqual(ids);
    for (const id of ids) expect(readInkFixture(id).id).toBe(id);
});

describe.each(ids)('%s', (id) => {
    const source = inkFixtureSource(id);

    it('is its golden, file for file', () => {
        expect([...readInkGolden(id).keys()]).toEqual([...source.files.keys()]);
        for (const [name, text] of source.files) expect([name, readInkGolden(id).get(name)]).toEqual([name, text]);
    });

    it('compiles, and every knot plays back as written', () => {
        expect(checkInkSource({ ...inkCheckInput(source), files: Object.fromEntries(readInkGolden(id)) })).toMatchObject({ ok: true, knots: source.knots.length });
    });
});
