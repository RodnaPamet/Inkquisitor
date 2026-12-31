/**
 * The layout file (14.3): the PUBLISHED JSON Schema takes and refuses what our Zod does. The committed file's own bytes are
 * `spec-schema.test.ts`'s; what only the code can say of a layout is `check.test.ts`'s.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { LAYOUT_SCHEMA_ID, levelLayoutSchema, newLayoutId, placeOf, ROOM_PARTS, roomPartOf, type LevelLayout } from '@/lib/game/layout/schema';
import { layoutText, readLayout } from '@/lib/game/layout/storage';
import { GAME_SCHEMAS_DIR } from '@/lib/game/schemas';
import { inkIdSchema } from '@/lib/tools/ink-id';
import { fullLayout } from '../../../helpers/level-layouts';
import { placed, roomId } from '../../../helpers/random-layouts';
import { REPO_ROOT } from '../../../helpers/repo-files';

const json = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, GAME_SCHEMAS_DIR, 'level-layout.schema.json'), 'utf8')) as Record<string, unknown>;
const published = z.fromJSONSchema(json as Parameters<typeof z.fromJSONSchema>[0]);
const both = (l: unknown): [boolean, boolean] => [levelLayoutSchema.safeParse(l).success, published.safeParse(l).success];
const full = fullLayout();

function objects(value: unknown, at: Array<string | number> = []): Array<Array<string | number>> {
    if (Array.isArray(value)) return value.flatMap((v, i) => objects(v, [...at, i]));
    if (value === null || typeof value !== 'object') return [];
    return [at, ...Object.entries(value).flatMap(([k, v]) => objects(v, [...at, k]))];
}
/** The layout with one member of one object changed. */
function having(at: Array<string | number>, change: (o: Record<string, unknown>) => void): unknown {
    const copy = JSON.parse(JSON.stringify(full)) as Record<string, unknown>;
    change(at.reduce<never>((o, k) => (o as never)[k], copy as never));
    return copy;
}

it('the published schema and ours take the same file', () => {
    expect([json.$id, both(full)]).toEqual([LAYOUT_SCHEMA_ID, [true, true]]);
});

it('both refuse an unknown member of every object, and a missing one', () => {
    const every = objects(full);
    // A piece of each kind, a marker, a rule, a pin, a place code gave and one that was proposed.
    expect(every.length).toBeGreaterThan(20);
    for (const at of every) {
        expect([at, both(having(at, (o) => (o.surprise = 1)))]).toEqual([at, [false, false]]);
        for (const member of Object.keys(at.reduce<object>((o, k) => (o as never)[k], full))) {
            expect([at, member, both(having(at, (o) => delete o[member]))]).toEqual([at, member, [false, false]]);
        }
    }
});

it.each<[string, Array<string | number>, Record<string, unknown>]>([
    ['another format', [], { format: 'inkquisitor-asset' }],
    ['another version', [], { formatVersion: 2 }],
    ['another frame', [], { frame: 'Z_UP' }],
    ['a layout number of 0', [], { layoutNumber: 0 }],
    ['a hash that is none', [], { specSha256: 'A'.repeat(64) }],
    ['an id with a capital', ['pieces', 5], { id: 'OilJar001' }],
    ['a shape nobody builds', ['pieces', 5], { what: { shape: 'SPHERE' } }],
    ['a thing that is a shape and an asset', ['pieces', 5], { what: { shape: 'BOX', assetId: 'ckasst0000000000000000001' } }],
    ['a size of nothing', ['pieces', 5], { size: [0, 1, 1] }],
    ['two sizes', ['pieces', 5], { size: [1, 1] }],
    ['a scale that mirrors', ['pieces', 6, 'pin'], { scale: [-1, 1, 1] }],
    ['a turn past one', ['pieces', 6, 'pin'], { rotation: [0, 2, 0, 1] }],
    ['a radius below nothing', ['markers', 0], { radius: -1 }],
    ['a marker nobody knows', ['markers', 0], { type: 'BOSS' }],
    ['a rule nobody knows', ['rules', 0], { rule: 'BEHIND' }],
    ['a state nobody knows', ['solver'], { state: 'DONE' }],
])('both refuse %s', (_what, at, over) => {
    expect(both(having(at, (o) => Object.assign(o, over)))).toEqual([false, false]);
});

it('is stored as the bytes a tool is handed, and comes back as it went; what cannot be read is nothing, never half', () => {
    const text = layoutText(full);
    expect(readLayout(text)).toEqual(full);
    expect(layoutText(readLayout(text)!)).toBe(text);
    const later = { ...full, formatVersion: 2 };
    const broken = { ...full, rules: [{ ...full.rules[0]!, a: 'nobody0001' }] } satisfies LevelLayout;
    expect(['{', '[]', JSON.stringify(later), JSON.stringify(broken)].map(readLayout)).toEqual([null, null, null, null]);
});

it('a pin is where a thing stands, whatever code worked out', () => {
    expect(placeOf({ pin: placed(1, 0, 1), solved: placed(2, 0, 2) })).toEqual(placed(1, 0, 1));
    expect([placeOf({ pin: null, solved: placed(2, 0, 2) }), placeOf({ pin: null, solved: null })]).toEqual([placed(2, 0, 2), null]);
});

it('a row the author adds has an id of ours, and never the floor’s or a wall’s', () => {
    const fill = (n: number) => (b: Uint8Array) => b.fill(n);
    for (let n = 0; n < 256; n++) {
        const id = newLayoutId(fill(n));
        expect([inkIdSchema.safeParse(id).success, roomPartOf(id)]).toEqual([true, null]);
    }
    expect(newLayoutId(fill(1))).not.toBe(newLayoutId(fill(2)));
    expect(ROOM_PARTS.map((p) => roomPartOf(roomId(p)))).toEqual([...ROOM_PARTS]);
});
