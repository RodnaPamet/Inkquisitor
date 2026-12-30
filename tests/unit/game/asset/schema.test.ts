/**
 * The asset file (14.1): the PUBLISHED JSON Schema takes and refuses what our Zod does, and what only the Zod can say is
 * said. The committed file's own bytes are `spec-schema.test.ts`'s.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import assetTemplate from '@/lib/bible/templates/game/asset.json';
import { BRIEF_FIELDS, versionSha256 } from '@/lib/game/asset/hash';
import { ASSET_KEY_MAX, assetKeyCandidate, assetKeyCandidates, isAssetKey } from '@/lib/game/asset/names';
import { ASSET_SCHEMA_ID, assetManifestSchema, type AssetManifest } from '@/lib/game/asset/schema';
import { assetManifestForStorage, storedManifest } from '@/lib/game/asset/storage';
import { ASSET_TYPES } from '@/lib/game/asset/vocabulary';
import { GAME_SCHEMAS_DIR } from '@/lib/game/schemas';
import { file, manifestOf, readyCheck, sourceCheck } from '../../../helpers/game-assets';
import { REPO_ROOT } from '../../../helpers/repo-files';

const json = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, GAME_SCHEMAS_DIR, 'asset.schema.json'), 'utf8')) as Record<string, unknown>;
/** The committed file as a validator of its own: what a reader in another language has. */
const published = z.fromJSONSchema(json as Parameters<typeof z.fromJSONSchema>[0]);
const both = (m: unknown): [boolean, boolean] => [assetManifestSchema.safeParse(m).success, published.safeParse(m).success];

const full = (): AssetManifest =>
    manifestOf({
        targetProfiles: ['unreal-desktop', 'unity-desktop-urp'],
        version: 3,
        parentVersion: 2,
        representations: [file('source'), file('master'), file('engine-unity'), file('engine-unreal'), { ...file('preview'), format: 'png', path: 'mill/preview.png' }, { ...file('engine-unreal'), format: 'fbx', path: 'mill/engine-unreal.fbx', sha256: 'a'.repeat(64) }, { ...file('engine-unreal'), format: 'png', path: 'mill/T_Mill_N.png', sha256: 'a'.repeat(64) }],
        meshes: [{ file: 'mill/engine-unity.glb', name: 'Мелница', triangles: 12_000, vertices: 9_000, placed: 1, size: { x: 6, y: 9, z: 5.5 } }],
        lods: [{ file: 'mill/engine-unity.glb', level: 0, triangles: 12_000, meshes: ['Мелница'] }],
        collision: [{ file: 'mill/engine-unreal.glb', name: 'UCX_mill', vertices: 32, closed: true, convex: true }],
        materials: [{ file: 'mill/master.glb', name: 'wood', textures: ['wood_colour'] }],
        textures: [{ file: 'mill/master.glb', name: 'wood_colour', use: 'BASE_COLOUR', colourSpace: 'SRGB', width: 1024, height: 1024, sha256: 'a'.repeat(64) }],
        dependsOn: [{ assetId: 'casset0000000000000000002', version: 1, sha256: 'b'.repeat(64) }],
        recipe: { tool: 'BLENDER', toolVersion: '5.2.6', commands: [{ id: 'scene.create', version: 1, argsSha256: 'c'.repeat(64) }], inputs: ['d'.repeat(64)], sha256: 'e'.repeat(64) },
        checkSetVersion: 1,
        results: [sourceCheck(), readyCheck('unreal-desktop', { verdict: 'FAIL', found: 12_000, allowed: 10_000, unit: 'triangles', about: 'Мелница' }), readyCheck('unity-desktop-urp', { verdict: 'NOT_ASSESSED', reason: 'NO_LIMIT_SET' })],
        prepared: {
            uvs: 'MADE',
            notMade: [{ level: 2, reason: 'TOO_SMALL' }],
            beside: [
                { is: 'MODEL', file: 'mill/engine-unreal.fbx', sha256: 'a'.repeat(64), glb: 'mill/engine-unreal.glb', triangles: 12, axes: 'UNCONFIRMED' },
                { is: 'PICTURE', file: 'mill/T_Mill_N.png', sha256: 'a'.repeat(64), glb: 'mill/engine-unreal.glb', map: 'NORMAL', colourSpace: 'LINEAR', green: 'DOWN' },
            ],
        },
        approval: { role: 'OWNER', at: '2026-12-29T10:00:00.000Z' },
    });

/** Every object of a value, with the way to it. */
function objects(value: unknown, at: Array<string | number> = []): Array<Array<string | number>> {
    if (Array.isArray(value)) return value.flatMap((v, i) => objects(v, [...at, i]));
    if (value === null || typeof value !== 'object') return [];
    return [at, ...Object.entries(value).flatMap(([k, v]) => objects(v, [...at, k]))];
}
const copyWith = (m: AssetManifest, at: Array<string | number>, change: (o: Record<string, unknown>) => void): unknown => {
    const copy = JSON.parse(JSON.stringify(m)) as Record<string, unknown>;
    change(at.reduce<never>((o, k) => (o as never)[k], copy as never));
    return copy;
};

describe('the published schema and ours', () => {
    it('take the same file', () => {
        expect([json.$id, both(full()), both(manifestOf())]).toEqual([ASSET_SCHEMA_ID, [true, true], [true, true]]);
    });

    it('refuse an unknown member of every object, and a missing one', () => {
        const every = objects(full());
        expect(every.length).toBeGreaterThan(15); // one of each kind of row, and the file itself
        for (const at of every) {
            expect([at, both(copyWith(full(), at, (o) => (o.surprise = 1)))]).toEqual([at, [false, false]]);
            for (const member of Object.keys(at.reduce<object>((o, k) => (o as never)[k], full()))) {
                expect([at, member, both(copyWith(full(), at, (o) => delete o[member]))]).toEqual([at, member, [false, false]]);
            }
        }
    });

    it.each<[string, Partial<Record<keyof AssetManifest, unknown>>]>([
        ['another format', { format: 'inkquisitor-game-spec' }],
        ['another version', { formatVersion: 2 }],
        ['another frame', { frame: 'Z_UP' }],
        ['a unit of a centimetre', { metresPerUnit: 0.01 }],
        ['no file', { representations: [] }],
        ['an address with a password in it', { sourceUrl: 'https://ana:secret@models.example/mill' }],
        ['an address that is not https', { sourceUrl: 'javascript:alert(1)' }],
        ['a person’s name where the role goes', { approval: { role: 'Ana', at: '2026-12-29T10:00:00.000Z' } }],
        ['a name with a capital for a key', { key: 'Old_Mill' }],
        ['an unknown profile', { targetProfiles: ['web'] }],
    ])('refuse %s', (_what, over) => {
        expect(both({ ...full(), ...over })).toEqual([false, false]);
    });
});

describe('what only ours can say', () => {
    it.each<[string, Partial<AssetManifest>]>([
        ['two profiles of one engine', { targetProfiles: ['unreal-desktop', 'unreal-desktop-nanite'] }],
        ['one profile twice', { targetProfiles: ['unity-desktop-urp', 'unity-desktop-urp'] }],
        ['a path out of the folder', { representations: [{ ...file('master'), path: '../mill.glb' }] }],
        ['a path that is a device on Windows', { representations: [{ ...file('master'), path: 'mill/nul.glb' }] }],
        ['two files that are one file on Windows', { representations: [{ ...file('master'), path: 'mill/A.glb' }, { ...file('source'), path: 'mill/a.glb' }] }],
        ['an edited version of nothing', { origin: 'EDITED', parentVersion: null }],
        ['a parent that came after it', { version: 2, parentVersion: 2 }],
        ['results of no set of checks', { checkSetVersion: null, results: [sourceCheck()] }],
        ['a check nobody made and nobody says why', { checkSetVersion: 1, results: [sourceCheck({ verdict: 'NOT_ASSESSED' })] }],
        ['a check for an engine that names none', { checkSetVersion: 1, results: [sourceCheck({ stage: 'READY' })] }],
        ['a device for a key', { key: 'nul' }],
        ['a measurement of a file it does not hold', { checkSetVersion: 1, meshes: [{ ...full().meshes[0], file: 'mill/other.glb' }] }],
        ['a check of a file it does not hold', { checkSetVersion: 1, results: [sourceCheck({ file: 'mill/other.glb' })] }],
        ['a check for one engine that looked at the other’s file', { checkSetVersion: 1, representations: [file('engine-unity'), file('engine-unreal')], results: [readyCheck('unity-desktop-urp', { file: 'mill/engine-unreal.glb' })] }],
    ])('%s is refused', (_what, over) => {
        expect(assetManifestSchema.safeParse({ ...manifestOf(), ...over }).success).toBe(false);
    });

    describe('a file beside a GLB', () => {
        const model = full().prepared!.beside[0]!;
        const withBeside = (beside: object[]) => assetManifestSchema.safeParse({ ...full(), prepared: { ...full().prepared!, beside } }).success;
        it('is taken as it was made', () => expect(withBeside([model])).toBe(true));
        it.each<[string, object[]]>([
            ['a file beside a GLB that is not there', [{ ...model, file: 'mill/other.fbx' }]],
            ['a file beside a GLB it does not hold', [{ ...model, glb: 'mill/other.glb' }]],
            ['a file beside a GLB with the bytes of another', [{ ...model, sha256: 'b'.repeat(64) }]],
            ['a picture beside a GLB that is called a model', [{ ...model, file: 'mill/T_Mill_N.png' }]],
            ['one file beside a GLB twice', [model, model]],
            ['a file beside the GLB of another engine', [{ ...model, glb: 'mill/engine-unity.glb' }]],
            ['a file whose axes somebody says he knows', [{ ...model, axes: 'CONFIRMED' }]],
        ])('%s is refused', (_what, beside) => expect(withBeside(beside)).toBe(false));
    });
});

describe('as it is stored', () => {
    it('comes back as it went, canonical, with its maker’s name as plain text', () => {
        const text = assetManifestForStorage({ ...full(), author: '<b>Ana</b> <script>x()</script>Petrova' });
        const back = storedManifest(text)!;
        expect(back.author).toBe('Ana Petrova');
        expect(assetManifestForStorage(back)).toBe(text);
        expect(storedManifest(assetManifestForStorage({ ...full(), author: '<img src=x>' }))!.author).toBeNull();
    });

    it('a file of before there was a word for solid or prepared is read, and is the version it was: an approval names its hash', () => {
        const { solid: _s, prepared: _p, ...before } = manifestOf();
        const read = storedManifest(JSON.stringify(before))!;
        expect([read.solid, read.prepared]).toEqual([false, null]);
        // As 14.1 worked it out.
        expect(versionSha256(read)).toBe('2cd9fbcf553ab9065412c835cdcb05efa1e13b17d9212fd407526e27b51abff0');
        // What the author says of it since changes no byte; whose map it is belongs to how it was made.
        expect(versionSha256({ ...read, solid: true })).toBe(versionSha256(read));
        expect(versionSha256({ ...read, prepared: { uvs: 'MADE', notMade: [], beside: [] } })).not.toBe(versionSha256(read));
    });

    it('a version of before there was a file beside a GLB is read, and is the version it was', () => {
        const before = manifestOf({ prepared: { uvs: 'MADE', notMade: [], beside: [] } });
        const read = storedManifest(JSON.stringify({ ...before, prepared: { uvs: 'MADE', notMade: [] } }))!;
        expect(read.prepared).toEqual(before.prepared);
        // As the first part of 14.4 worked it out.
        expect(versionSha256(read)).toBe('e36ff3e68f179493bffb72d369b81832ef30b3674311124d5947223c3c0cfda8');
        expect(versionSha256({ ...full(), prepared: { ...full().prepared!, beside: [] } })).not.toBe(versionSha256(full()));
    });

    it('a file that does not hold to the schema is never stored, and the error says where and never what', () => {
        const wrong = { ...full(), sourceUrl: 'http://secret.example', key: 'BAD' } as AssetManifest;
        expect(() => assetManifestForStorage(wrong)).toThrow(/^not an asset file: key, sourceUrl$/);
        expect([storedManifest('{"format":"later"}'), storedManifest('not json')]).toEqual([null, null]);
    });
});

describe('the words it shares with the bible', () => {
    const field = (key: string) => assetTemplate.fields.find((f) => f.key === key)!;

    it('types are the template’s, word for word', () => {
        expect((field('asset_type').options as Array<{ value: string }>).map((o) => o.value)).toEqual([...ASSET_TYPES]);
    });

    it('the brief is figures and choices of the template, and never its prose or its tags', () => {
        for (const key of BRIEF_FIELDS) expect([key, ['number', 'choice'].includes(field(key).type)]).toEqual([key, true]);
        // And it is all of them: a new figure or choice of an ASSET is something a check could judge by.
        expect(assetTemplate.fields.filter((f) => ['number', 'choice'].includes(f.type)).map((f) => f.key).sort()).toEqual([...BRIEF_FIELDS].sort());
    });
});

describe('a key', () => {
    it('is made of a name, within its bound, and the next one is another', () => {
        expect(['Old mill', 'Éloïse’s door!', '3 crates', 'Стара мелница', 'nul', ''].map((n) => assetKeyCandidate(n, 1))).toEqual(['old_mill', 'eloise_s_door', 'asset_3_crates', 'asset', 'asset_nul', 'asset']);
        const long = 'the very long name of a thing that '.repeat(5);
        for (const name of ['Old mill', long, 'con', 'com1']) {
            const keys = assetKeyCandidates(name, 60);
            expect(new Set(keys).size).toBe(60);
            for (const key of keys) expect([key, isAssetKey(key)]).toEqual([key, true]);
        }
        expect(assetKeyCandidate(long, 1).length).toBeLessThanOrEqual(ASSET_KEY_MAX);
    });

    it.each(['Mill', 'old-mill', '_mill', 'mill_', 'old__mill', 'mill.glb', '1mill', 'nul', 'com1', '', 'm'.repeat(ASSET_KEY_MAX + 1)])('%p is none', (text) => {
        expect(isAssetKey(text)).toBe(false);
    });
});
