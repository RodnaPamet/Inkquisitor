/**
 * THE GAME SPEC IS FROZEN AT VERSION 1 (12.9, D77). From here a new member anywhere, a new value in a closed list or a
 * changed meaning is version 2. Held three ways:
 *
 *   THE PINS    a hash of the frame, one of each kind's own shape and one of each link type's. A new kind adds a hash and
 *               moves none; any other move is a change of version 1, and this test fails until the version is 2 or the
 *               change is taken back. NEVER re-record a hash to make a change pass.
 *   THE READER  a file a LATER release of version 1 wrote, with a kind and a link type this one has no shape for, is
 *               accepted by the published schema and read: the unknown rows and links are left out, unjudged, and
 *               counted. A file of another version is refused.
 *   THE WRITER  stays strict: this release never writes a kind, a type or a left-out code it does not know.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { SHIPPED_GAME_KINDS, type BibleKind, type ShippedKind } from '@/lib/bible/kinds';
import { getTemplate, loadTemplates, RAW_TEMPLATES, type BibleTemplate } from '@/lib/bible/templates';
import { GAME_SCHEMAS, GAME_SCHEMAS_DIR } from '@/lib/game/schemas';
import { serialiseSorted } from '@/lib/game/spec/build';
import { readGameSpec } from '@/lib/game/spec/read';
import { refuseGameSpec } from '@/lib/game/spec/refuse';
import { GAME_SPEC_FORMAT_VERSION, GAME_SPEC_SCHEMA_ID, SPEC_LEFT_OUT, specSchemaFor, specShapes, type GameSpec } from '@/lib/game/spec/schema';

const ROOT = path.resolve(__dirname, '../../..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const SCHEMA_FILE = `${GAME_SCHEMAS_DIR}/game-spec.v1.schema.json`;
const example = (): GameSpec => JSON.parse(read(`${GAME_SCHEMAS_DIR}/game-spec.example.json`)) as GameSpec;
const published = z.fromJSONSchema(JSON.parse(read(SCHEMA_FILE)) as Parameters<typeof z.fromJSONSchema>[0]);

const sha = (shape: unknown) => createHash('sha256').update(serialiseSorted(shape as Record<string, unknown>)).digest('hex').slice(0, 16);
const hashes = (shapes: ReturnType<typeof specShapes>) => ({
    frame: sha(shapes.frame),
    kinds: Object.fromEntries(Object.entries(shapes.kinds).map(([k, v]) => [k, sha(v)])),
    links: Object.fromEntries(Object.entries(shapes.links).map(([k, v]) => [k, sha(v)])),
});

/** The shipped templates with one edited. */
function edited(kind: BibleKind, edit: (raw: { fields: Array<Record<string, unknown>>; relationTypes: Array<{ key: string; targetKinds: string[]; fields: Array<Record<string, unknown>> }> }) => void): (k: BibleKind) => BibleTemplate {
    const raw = JSON.parse(JSON.stringify(RAW_TEMPLATES)) as Record<string, never>;
    edit(raw[kind]!);
    const templates = loadTemplates(raw as unknown as typeof RAW_TEMPLATES) as Readonly<Record<string, BibleTemplate>>;
    return (k) => templates[k]!;
}

/** VERSION 1, AS FROZEN. A kind that ships later adds its line (and the lines of the link types it brings); no line moves. */
const FROZEN: { frame: string; kinds: Record<string, string>; links: Record<string, string> } = {
    frame: '57c8d1416aa8dced',
    kinds: {
        ability: '2dfb75bae5eaf4ad',
        asset: '59f4bfa7e93749c3',
        core_loop: '3ea466a9a837e6c6',
        encounter: '31821adf94b21666',
        enemy: 'cb88360c7661a43f',
        item: 'ec078839b923fda5',
        level: '1ad0de6f10b1ee78',
        mechanic: 'fe28f4eb959d8b36',
        quest: 'b9cb271375f6112c',
        resource: '2f8365e24f8cf646',
        system: 'a3b9c5c7e432211e',
    },
    links: {
        appears_in: 'ac97b4c9206d388c',
        consumes: 'cfe6fe9e33ae4499',
        contains: 'faf2d7f9e7c4b356',
        converts_to: 'bb9db0db91fcfa84',
        depends_on: '6b150d5ca95889aa',
        depicts: '2305fb0a3863dfb6',
        earned_from: '3b3b03b30d846fc3',
        expresses: '217fef0ef6d0b972',
        found_in: 'd6ca5714fef3485f',
        governs: 'b5b2ffdc211c2aa0',
        granted_by: 'ea21258826218c7a',
        holds: 'da3d5ad3ad75a349',
        involves: '57bc2ae8e234aad9',
        is_in_the_world: 'fe00d6ab12344d68',
        leads_to: '589007727d11603c',
        obeys: '49918b86416d85a1',
        opened_by: '7f83e1a4e5b5fd9d',
        opens: 'b4d0e6ba7f78df72',
        pays_for: '37a72bf0518ae994',
        pays_out: '1a9d2c45084d52fa',
        plays: 'c66f2e0ad2e734e4',
        produces: 'b7888effeda185bc',
        requires: 'ca1106df325f312b',
        runs_through: 'c17a432482dd1f68',
        serves: '837a9e0d533b4197',
        set_in: '35fcca80cf71cf6f',
        shown_by: 'fc921bddd4c42887',
        takes_place_in: '26c168bab975a403',
        uses: 'ccb41dfb9d2a99dc',
    },
};

describe('the pins', () => {
    const now = hashes(specShapes());

    it('the version is 1, in the file’s name, its id and every file written', () => {
        expect(GAME_SPEC_FORMAT_VERSION).toBe(1);
        expect(GAME_SPEC_SCHEMA_ID).toBe('urn:inkquisitor:game-spec:1');
        expect(Object.keys(GAME_SCHEMAS)).toContain('game-spec.v1.schema.json');
        expect((JSON.parse(read(SCHEMA_FILE)) as { $id: string }).$id).toBe(GAME_SPEC_SCHEMA_ID);
        expect(example().formatVersion).toBe(1);
        expect([...SPEC_LEFT_OUT]).toEqual(['CUSTOM_ENTRY', 'DESIGN_TEXT', 'NOT_KNOWN', 'RELATED_LINK', 'SUMMARY', 'UNLINKED_STORY_ENTRY', 'UNWRITABLE_TAG']);
    });

    it('the frame is as frozen', () => {
        expect(now.frame).toBe(FROZEN.frame);
    });

    it('every frozen kind and link type is as frozen; one that shipped since adds a line here and moves none', () => {
        for (const [kind, hash] of Object.entries(FROZEN.kinds)) expect([kind, now.kinds[kind]]).toEqual([kind, hash]);
        for (const [type, hash] of Object.entries(FROZEN.links)) expect([type, now.links[type]]).toEqual([type, hash]);
        expect(Object.keys(now.kinds).sort()).toEqual(Object.keys(FROZEN.kinds).sort());
        expect(Object.keys(now.links).sort()).toEqual(Object.keys(FROZEN.links).sort());
        expect(Object.keys(now.kinds).sort()).toEqual(SHIPPED_GAME_KINDS.map((k) => k.toLowerCase()).sort());
    });

    it('adding a member to the spec without a new version fails here: a field, an option, a unit, a link’s field', () => {
        const changes: Array<[string, (k: BibleKind) => BibleTemplate, { kinds: string[]; links: string[] }]> = [
            ['a field of a kind', edited('LEVEL', (t) => t.fields.push({ key: 'doors', label: 'Doors', help: 'How many.', type: 'number', unit: 'count', min: 0, max: 9, decimals: 0, required: false, order: t.fields.length + 1, dependsOn: [] })), { kinds: ['level'], links: [] }],
            ['an option of a choice', edited('ITEM', (t) => (t.fields.find((f) => f.key === 'rarity')!.options as unknown[]).push({ value: 'cursed', label: 'Cursed' })), { kinds: ['item'], links: [] }],
            ['a unit', edited('ITEM', (t) => (t.fields.find((f) => f.key === 'weight_kg')!.unit = 'metre')), { kinds: ['item'], links: [] }],
            ['whose words a field is', edited('LEVEL', (t) => delete t.fields.find((f) => f.key === 'shown_name')!.playerText), { kinds: ['level'], links: [] }],
            ['a field of a link', edited('LEVEL', (t) => t.relationTypes.find((r) => r.key === 'holds')!.fields.push({ key: 'amount', label: 'How many', help: 'How many.', type: 'number', unit: 'count', min: 1, max: 9, decimals: 0, required: false, order: 2, dependsOn: [] })), { kinds: [], links: ['holds'] }],
        ];
        for (const [what, templateOf, moved] of changes) {
            const then = hashes(specShapes(templateOf));
            expect([what, 'frame', then.frame]).toEqual([what, 'frame', now.frame]);
            expect([what, Object.keys(now.kinds).filter((k) => then.kinds[k] !== now.kinds[k])]).toEqual([what, moved.kinds]);
            expect([what, Object.keys(now.links).filter((k) => then.links[k] !== now.links[k])]).toEqual([what, moved.links]);
        }
    });

    it('a frozen link type keeps its fields: a kind that declares it with others moves its hash', () => {
        const then = hashes(specShapes(edited('ITEM', (t) => t.relationTypes.find((r) => r.key === 'opens')!.fields.push({ key: 'amount', label: 'How many', help: 'How many.', type: 'number', unit: 'count', min: 1, max: 9, decimals: 0, required: false, order: 2, dependsOn: [] }))));
        expect(then.links.opens).not.toBe(now.links.opens);
    });

    it('a kind that ships later adds a shape and moves no other, the frame’s included', () => {
        const later = SHIPPED_GAME_KINDS.slice(0, -1) as readonly ShippedKind[];
        const before = hashes(specShapes(getTemplate, later));
        expect(before.frame).toBe(now.frame);
        for (const [kind, hash] of Object.entries(before.kinds)) expect([kind, now.kinds[kind]]).toEqual([kind, hash]);
        for (const [type, hash] of Object.entries(before.links)) expect([type, now.links[type]]).toEqual([type, hash]);
        expect(Object.keys(now.kinds).length).toBe(Object.keys(before.kinds).length + 1);
    });
});

/** The example, with what a later release of version 1 might add: a row of a new kind, a link of a new type, a ref of a new kind, a new left-out code. */
function fromLater(): Record<string, unknown> {
    const spec = example() as unknown as { rows: Array<Record<string, unknown>>; links: Array<Record<string, unknown>>; refs: Array<Record<string, unknown>>; leftOut: Array<Record<string, unknown>> };
    const known = spec.rows[0]!.id as string;
    spec.rows.push({ id: 'ckscreen00000000000000001', kind: 'UI_SCREEN', key: 'title-screen', name: 'Title Screen', status: 'DRAFT', source: { id: 'ckscreen00000000000000001', version: 2 }, tags: [], fields: { shown_title: { textId: 'x', text: 'Begin' }, anything: [1, { deep: true }] } });
    spec.links.push({ id: 'ckrel90000000000000000001', type: 'shows_on', from: known, to: 'ckscreen00000000000000001', source: { id: 'ckrel90000000000000000001', version: 1 }, fields: { where: 'top' } });
    // A link of a type this release knows, to the row it does not.
    spec.links.push({ id: 'ckrel90000000000000000002', type: 'opens', from: known, to: 'ckscreen00000000000000001', source: { id: 'ckrel90000000000000000002', version: 1 }, fields: {} });
    spec.refs.push({ id: 'ckprem00000000000000000001', kind: 'FUTURE_STORY_KIND', key: 'the-premise', name: 'The Premise' });
    spec.leftOut.push({ what: 'SOMETHING_NEW', count: 3 });
    return spec as unknown as Record<string, unknown>;
}

describe('a reader of version 1', () => {
    it('takes a file with a kind, a link type and a left-out code it does not know: the published schema accepts it', () => {
        expect(published.safeParse(fromLater()).success).toBe(true);
        expect(specSchemaFor().open.safeParse(fromLater()).success).toBe(true);
    });

    it('leaves out the rows of a kind it has no type for, without judging their fields, and says how many', () => {
        const result = readGameSpec(fromLater());
        if (!result.ok) throw new Error(JSON.stringify(result.faults));
        const { spec, notRead } = result.reading;
        expect(notRead).toEqual({ rows: 1, links: 2, refs: 1, kinds: ['FUTURE_STORY_KIND', 'UI_SCREEN'], types: ['shows_on'], ids: ['ckprem00000000000000000001', 'ckscreen00000000000000001'] });
        // What it has a shape for is all there, as the example has it.
        expect(spec.rows).toEqual(example().rows);
        expect(spec.links).toEqual(example().links);
        expect(spec.refs).toEqual(example().refs);
        // The writer's counts are kept as written, the code it does not know too.
        expect(spec.leftOut).toEqual([...example().leftOut, { what: 'SOMETHING_NEW', count: 3 }]);
    });

    it('reads a file of this release whole, with nothing left out', () => {
        const result = readGameSpec(example());
        expect(result).toMatchObject({ ok: true, reading: { notRead: { rows: 0, links: 0, refs: 0, kinds: [], types: [], ids: [] } } });
        if (result.ok) expect(result.reading.spec).toEqual(example());
    });

    it('still holds a kind and a type it knows to their own shape: the open row is no way round', () => {
        const wrongField = fromLater() as { rows: Array<{ kind: string; fields: Record<string, unknown> }>; links: Array<{ type: string; fields: Record<string, unknown> }> };
        wrongField.rows.find((r) => r.kind === 'ITEM')!.fields.extra = 1;
        expect([published.safeParse(wrongField).success, readGameSpec(wrongField).ok]).toEqual([false, false]);
        const wrongLink = fromLater() as typeof wrongField;
        wrongLink.links.find((l) => l.type === 'opens')!.fields.extra = 1;
        expect([published.safeParse(wrongLink).success, readGameSpec(wrongLink).ok]).toEqual([false, false]);
    });

    it('refuses what is not the frame: a member it does not know, a kind or a code that is no code, another version', () => {
        const broken: Array<[string, (s: Record<string, never>) => void]> = [
            ['a member of the file', (s) => Object.assign(s, { generatedAt: 'now' })],
            ['a member of an unknown row', (s) => Object.assign((s.rows as object[]).at(-1)!, { extra: 1 })],
            ['an unknown row with no fields', (s) => delete ((s.rows as Array<Record<string, unknown>>).at(-1)!).fields],
            ['an unknown row with no source', (s) => delete ((s.rows as Array<Record<string, unknown>>).at(-1)!).source],
            ['a kind in lower case', (s) => ((s.rows as Array<Record<string, unknown>>).at(-1)!.kind = 'ui_screen')],
            ['a status that is none', (s) => ((s.rows as Array<Record<string, unknown>>).at(-1)!.status = 'DONE')],
            ['a link type in upper case', (s) => ((s.links as Array<Record<string, unknown>>).at(-2)!.type = 'SHOWS_ON')],
            ['a left-out code that is a sentence', (s) => ((s.leftOut as Array<Record<string, unknown>>).at(-1)!.what = 'three things')],
            ['a count below zero', (s) => ((s.leftOut as Array<Record<string, unknown>>).at(-1)!.count = -1)],
        ];
        for (const [what, change] of broken) {
            const spec = fromLater() as Record<string, never>;
            change(spec);
            expect([what, published.safeParse(spec).success, readGameSpec(spec).ok]).toEqual([what, false, false]);
        }
        for (const formatVersion of [0, 2, '1']) {
            const result = readGameSpec({ ...example(), formatVersion });
            expect(result).toEqual({ ok: false, faults: [{ code: 'NOT_THE_SHAPE', at: 'formatVersion' }] });
        }
    });
});

describe('the writer', () => {
    it('never writes what it does not know: its own check refuses the later file', () => {
        expect(refuseGameSpec(fromLater()).map((f) => f.code)).toContain('NOT_THE_SHAPE');
        expect(refuseGameSpec(example())).toEqual([]);
    });
});
