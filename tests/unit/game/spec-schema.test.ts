/**
 * The game spec's published shape (12.4, D77; version 1 since 12.9): the committed JSON Schema is exactly what the templates
 * generate, so an edit of a template fails here until `npm run game:schemas` is run; the worked example is exactly what the
 * builder makes of the game it describes, is accepted by the PUBLISHED file (not only by our Zod), and holds everything §9
 * of the research report says; and an unknown member or an unknown version is refused at every level. What the freeze
 * holds, and what a reader does with a kind it does not know, is `spec-freeze.test.ts`'s.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { BOOK_KINDS, SHIPPED_GAME_KINDS, type BibleKind } from '@/lib/bible/kinds';
import { getTemplate, loadTemplates, RAW_TEMPLATES, type BibleTemplate } from '@/lib/bible/templates';
import { GAME_SCHEMAS, GAME_SCHEMAS_DIR, gameSchemaText } from '@/lib/game/schemas';
import { buildGameSpec, serialiseGameSpec, serialiseSorted } from '@/lib/game/spec/build';
import { refuseGameSpec } from '@/lib/game/spec/refuse';
import { GAME_SPEC_FORMAT_VERSION, gameSpecSchema, refKinds, specSchemaFor, type GameSpec } from '@/lib/game/spec/schema';
import { everyKindGame, EXAMPLE_GAME } from '../../helpers/game-spec';

const ROOT = path.resolve(__dirname, '../../..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const SCHEMA_FILE = `${GAME_SCHEMAS_DIR}/game-spec.v1.schema.json`;
const EXAMPLE_FILE = `${GAME_SCHEMAS_DIR}/game-spec.example.json`;
const example = (): GameSpec => JSON.parse(read(EXAMPLE_FILE)) as GameSpec;
/** The committed file as a validator of its own: what a reader in another language has. */
const published = z.fromJSONSchema(JSON.parse(read(SCHEMA_FILE)) as Parameters<typeof z.fromJSONSchema>[0]);

/** The shipped templates with one edited. */
function edited(kind: BibleKind, edit: (raw: { fields: Array<Record<string, unknown>>; relationTypes: Array<{ key: string; fields: Array<Record<string, unknown>> }> }) => void): (k: BibleKind) => BibleTemplate {
    const raw = JSON.parse(JSON.stringify(RAW_TEMPLATES)) as Record<string, never>;
    edit(raw[kind]!);
    const templates = loadTemplates(raw as unknown as typeof RAW_TEMPLATES) as Readonly<Record<string, BibleTemplate>>;
    return (k) => templates[k]!;
}

describe('the published schema', () => {
    it.each(Object.keys(GAME_SCHEMAS).map((f) => [f]))('%s is what npm run game:schemas writes', (file) => {
        expect(read(`${GAME_SCHEMAS_DIR}/${file}`)).toBe(gameSchemaText(file));
    });

    it('is the only schema in the folder without a generator, and none is written by hand', () => {
        expect(fs.readdirSync(path.join(ROOT, GAME_SCHEMAS_DIR)).filter((f) => f.endsWith('.schema.json')).sort()).toEqual(Object.keys(GAME_SCHEMAS).sort());
    });

    it('an edit of a template changes it, whatever the edit', () => {
        const committed = read(SCHEMA_FILE);
        const text = (templateOf: (k: BibleKind) => BibleTemplate) => serialiseSorted(specSchemaFor(templateOf).json());
        expect(text(getTemplate)).toBe(committed);
        const edits = {
            'a unit': edited('ITEM', (t) => (t.fields.find((f) => f.key === 'weight_kg')!.unit = 'metre')),
            'an option': edited('ITEM', (t) => (t.fields.find((f) => f.key === 'rarity')!.options as unknown[]).push({ value: 'cursed', label: 'Cursed' })),
            'a field': edited('LEVEL', (t) => t.fields.push({ key: 'doors', label: 'Doors', help: 'How many.', type: 'number', unit: 'count', min: 0, max: 9, decimals: 0, required: false, order: t.fields.length + 1, dependsOn: [] })),
            'whose words they are': edited('LEVEL', (t) => delete t.fields.find((f) => f.key === 'shown_name')!.playerText),
            'a link’s field': edited('LEVEL', (t) => (t.relationTypes.find((r) => r.key === 'leads_to')!.fields.find((f) => f.key === 'needs')!.key = 'asks')),
        };
        for (const [what, templateOf] of Object.entries(edits)) expect([what, text(templateOf) === committed]).toEqual([what, false]);
    });

    it('takes either shape of a link type two kinds declare with different fields', () => {
        const templateOf = edited('ITEM', (t) => t.relationTypes.find((r) => r.key === 'opens')!.fields.push({ key: 'amount', label: 'How many', help: 'How many.', type: 'number', unit: 'count', min: 1, max: 9, decimals: 0, required: false, order: 2, dependsOn: [] }));
        const { schema } = specSchemaFor(templateOf);
        const spec = example();
        const opens = spec.links.find((l) => l.type === 'opens')!;
        expect(schema.safeParse(spec).success).toBe(true);
        opens.fields = { amount: { n: 2, unit: 'count' } };
        expect(schema.safeParse(spec).success).toBe(true);
        opens.fields = { amount: 2 };
        expect(schema.safeParse(spec).success).toBe(false);
    });

    it('has a strict shape for every game kind and every link type, and a name for each', () => {
        const defs = Object.keys((JSON.parse(read(SCHEMA_FILE)) as { $defs: Record<string, unknown> }).$defs);
        const types = new Set(SHIPPED_GAME_KINDS.flatMap((k) => getTemplate(k).relationTypes.map((r) => r.key)));
        expect(defs.filter((d) => d.startsWith('row_')).sort()).toEqual(SHIPPED_GAME_KINDS.map((k) => `row_${k.toLowerCase()}`).sort());
        expect(defs.filter((d) => d.startsWith('link_')).sort()).toEqual([...types].map((t) => `link_${t}`).sort());
        // Every object in it is closed, but the two that are open by the freeze's own rule: the fields of a row of a kind,
        // and of a link of a type, that the reader has no shape for.
        const open: string[] = [];
        const walk = (node: unknown, at: string) => {
            if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}.${i}`));
            if (typeof node !== 'object' || node === null) return;
            const o = node as Record<string, unknown>;
            if (o.type === 'object' && o.additionalProperties !== false) open.push(at);
            for (const [k, v] of Object.entries(o)) walk(v, `${at}.${k}`);
        };
        walk(JSON.parse(read(SCHEMA_FILE)), '');
        expect(open).toEqual(['.$defs.open_link.properties.fields', '.$defs.open_row.properties.fields']);
    });

    it('a story entry may be pointed at only where a game link reaches its kind', () => {
        expect(refKinds()).toEqual(['PLOT_BEAT', 'CHARACTER', 'SETTING', 'THEME', 'WORLD_RULE', 'FACTION', 'OBJECT']);
        expect(refKinds().every((k) => (BOOK_KINDS as readonly string[]).includes(k))).toBe(true);
    });
});

describe('the worked example', () => {
    it('is what the builder makes of the game it describes, to the byte', () => {
        expect(read(EXAMPLE_FILE)).toBe(serialiseGameSpec(buildGameSpec(EXAMPLE_GAME, { language: 'en', detail: 'DATA_ONLY' })));
    });

    it('is accepted by the published file, by our schema and by the check in code', () => {
        expect(published.safeParse(example()).success).toBe(true);
        expect(gameSpecSchema.safeParse(example()).success).toBe(true);
        expect(refuseGameSpec(example())).toEqual([]);
        for (const detail of ['DATA_ONLY', 'WITH_DESIGN_TEXT'] as const) {
            const spec = JSON.parse(serialiseGameSpec(buildGameSpec(everyKindGame(), { language: 'pt-BR', detail }))) as unknown;
            expect(published.safeParse(spec).success).toBe(true);
            expect(refuseGameSpec(spec)).toEqual([]);
        }
    });

    it('holds everything §9 of the research report shows, at the version this release writes', () => {
        const doc = read('docs/game/research/game-spec-and-bridge-contract.md');
        const block = doc.split('<!-- example:spec -->')[1]!.split('```json')[1]!.split('```')[0]!;
        const shown = { ...(JSON.parse(block) as GameSpec), formatVersion: GAME_SPEC_FORMAT_VERSION };
        const spec = example();
        for (const key of ['format', 'formatVersion', 'bookId', 'language', 'detail'] as const) expect(spec[key]).toBe(shown[key]);
        for (const row of shown.rows) expect(spec.rows.find((r) => r.id === row.id)).toMatchObject(row as unknown as Record<string, unknown>);
        for (const link of shown.links) expect(spec.links.find((l) => l.id === link.id)).toEqual(link);
        expect(spec.leftOut).toEqual(expect.arrayContaining(shown.leftOut));
    });

    it('is refused with one unknown member, wherever it stands, and with an unknown version', () => {
        const places: Array<[string, (s: Record<string, never>) => object]> = [
            ['the file', (s) => s],
            ['a row', (s) => (s.rows as object[])[0]!],
            ['a row’s fields', (s) => (s.rows as Array<{ fields: object }>)[0]!.fields],
            ['a source', (s) => (s.rows as Array<{ source: object }>)[0]!.source],
            ['a link', (s) => (s.links as object[])[0]!],
            ['a link’s fields', (s) => (s.links as Array<{ fields: object }>)[0]!.fields],
            ['a condition', (s) => (s.links as Array<{ fields: { needs: { any: object[] } } }>)[0]!.fields.needs.any[0]!],
            ['a ref', (s) => (s.refs as object[])[0]!],
        ];
        for (const [what, find] of places) {
            const spec = example() as unknown as Record<string, never>;
            Object.assign(find(spec), { extra: 1 });
            expect([what, published.safeParse(spec).success, refuseGameSpec(spec)[0]?.code]).toEqual([what, false, 'NOT_THE_SHAPE']);
        }
        expect(example().formatVersion).toBe(1);
        for (const formatVersion of [0, 2, '1', null]) {
            const spec = { ...example(), formatVersion };
            expect(published.safeParse(spec).success).toBe(false);
            expect(refuseGameSpec(spec)[0]).toEqual({ code: 'NOT_THE_SHAPE', at: 'formatVersion' });
        }
    });

    it('is refused with a field left out, and with another kind’s field or option', () => {
        const change = (edit: (item: { fields: Record<string, unknown> }) => void) => {
            const spec = example();
            edit(spec.rows.find((r) => r.kind === 'ITEM')!);
            return [published.safeParse(spec).success, refuseGameSpec(spec)[0]?.code];
        };
        expect(change(() => undefined)).toEqual([true, undefined]);
        expect(change((i) => delete i.fields.power)).toEqual([false, 'NOT_THE_SHAPE']);
        expect(change((i) => (i.fields.play_minutes = null))).toEqual([false, 'NOT_THE_SHAPE']);
        expect(change((i) => (i.fields.rarity = 'golden'))).toEqual([false, 'NOT_THE_SHAPE']);
        expect(change((i) => (i.fields.weight_kg = { n: 2, unit: 'metre' }))).toEqual([false, 'NOT_THE_SHAPE']);
        expect(change((i) => (i.fields.weight_kg = 2.5))).toEqual([false, 'NOT_THE_SHAPE']);
        expect(change((i) => (i.fields.shown_text = 'A hook'))).toEqual([false, 'NOT_THE_SHAPE']);
    });
});
