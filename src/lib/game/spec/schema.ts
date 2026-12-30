/**
 * THE GAME SPEC'S SHAPE (12.4, D77; frozen at version 1 in 12.9): what `game-spec.json` holds, as a Zod schema, and the
 * JSON Schema a reader in another language is handed (`docs/game/schemas/game-spec.v1.schema.json`, written by
 * `npm run game:schemas`, never by hand).
 *
 * A bridge in Blender, Maya, Unity or Unreal reads this one file and nothing else of ours. The frame is written here; the
 * `fields` of each kind and of each link type are GENERATED from the bible's templates, so a template and the schema
 * cannot drift.
 *
 * TWO SHAPES, since the freeze:
 *
 *   `schema`  WHAT THIS VERSION WRITES. Every object strict, every kind, link type and left-out code one it knows.
 *             `refuseGameSpec` (`refuse.ts`) holds every built file to it.
 *   `open`    WHAT A READER MUST TAKE, and what the published file says. The same strict shapes for every kind and link
 *             type named here, and beside them ONE OPEN ROW AND ONE OPEN LINK: a row whose `kind`, and a link whose
 *             `type`, is none of those, with the frame's members and `fields` unjudged. A ref's `kind` and a `leftOut`
 *             code are any code. So a later release may add a kind (12.8) without a new version: a reader leaves out the
 *             rows of a kind it has no type for, and the links at them, and says how many (`read.ts`).
 *
 * VERSION 1 IS FROZEN (12.9). From now on a new member anywhere, a new value in a closed list (a status, a unit, an
 * option, what a condition asks) or a changed meaning is VERSION 2: `tests/unit/game/spec-freeze.test.ts` pins a hash of
 * the frame, one of each kind's own shape and one of each link type's (`specShapes`), so a new kind adds a hash and moves
 * none. A link type keeps the fields it was frozen with: a new kind that declares a frozen type with other fields is
 * version 2 as well. No reader for version 0 is kept: "export this again" is the answer.
 *
 * WHAT IT CANNOT SAY is `refuse.ts`'s: that an id exists, a condition's depth and number of atoms, that the design fields
 * are there exactly when `detail` says so, and that a link's type is one its own end declares.
 *
 * A figure's lowest and highest value are not in the shape. The bible holds them on every write, and a file that was right
 * when it was made must not become wrong because a template's bound moved. Pure: no clock, no database.
 */
import { z } from 'zod';
import { CONDITION_AT_LEAST_MAX, CONDITION_IS, CONDITION_LIST_MAX, type Condition } from '@/lib/bible/condition';
import { BIBLE_ELEMENT_STATUSES, isGameKind, SHIPPED_GAME_KINDS, SHIPPED_KINDS, type BibleKind, type ShippedKind } from '@/lib/bible/kinds';
import { getTemplate, type BibleTemplate, type FieldDef } from '@/lib/bible/templates';
import type { RelationFieldDef } from '@/lib/bible/template-schema';
import { NUMBER_UNITS, type NumberUnit } from '@/lib/bible/units';
import { SPEC_DETAILS, SPEC_LANGUAGE, SPEC_LANGUAGE_MAX, type SpecDetail } from './vocabulary';

export { SPEC_DETAILS, SPEC_LANGUAGE, SPEC_LANGUAGE_MAX, type SpecDetail };

export const GAME_SPEC_FORMAT = 'inkquisitor-game-spec';
/** Frozen (12.9). 0 was the draft, and no reader of it is kept. */
export const GAME_SPEC_FORMAT_VERSION = 1;
export const GAME_SPEC_SCHEMA_ID = `urn:inkquisitor:game-spec:${GAME_SPEC_FORMAT_VERSION}`;

/** What was left out, each with its count: the codes this version writes. A reader takes any code. */
export const SPEC_LEFT_OUT = ['CUSTOM_ENTRY', 'DESIGN_TEXT', 'NOT_KNOWN', 'RELATED_LINK', 'SUMMARY', 'UNLINKED_STORY_ENTRY', 'UNWRITABLE_TAG'] as const;
export type SpecLeftOut = (typeof SPEC_LEFT_OUT)[number];

export interface SpecSource {
    id: string;
    version: number;
}
export type SpecValue = null | string | number | string[] | { n: number; unit: NumberUnit } | { textId: string; text: string } | Condition;

export interface GameSpecRow {
    id: string;
    kind: ShippedKind;
    key: string;
    name: string;
    status: (typeof BIBLE_ELEMENT_STATUSES)[number];
    source: SpecSource;
    tags: string[];
    fields: Record<string, SpecValue>;
}
export interface GameSpecLink {
    id: string;
    type: string;
    from: string;
    to: string;
    source: SpecSource;
    fields: Record<string, SpecValue>;
}
export interface GameSpecRef {
    id: string;
    kind: ShippedKind;
    key: string;
    name: string;
}
export interface GameSpec {
    format: typeof GAME_SPEC_FORMAT;
    formatVersion: typeof GAME_SPEC_FORMAT_VERSION;
    bookId: string;
    language: string;
    detail: SpecDetail;
    rows: GameSpecRow[];
    links: GameSpecLink[];
    refs: GameSpecRef[];
    leftOut: Array<{ what: SpecLeftOut; count: number }>;
}

/** Where the templates come from: the registry, or a test's edited ones. */
export type TemplateOf = (kind: BibleKind) => BibleTemplate;

/** A template field, of an entry or of a link. */
export type SpecFieldDef = FieldDef | RelationFieldDef;

/** The words a player reads: written as `{ textId, text }`, whatever the detail. */
export function isPlayerText(def: SpecFieldDef): boolean {
    return 'playerText' in def && def.playerText === true;
}

/** DESIGN PROSE: every text, rich text and list field that is not the player's. In the file only when it is asked for. */
export function isDesignText(def: SpecFieldDef): boolean {
    return (def.type === 'text' || def.type === 'richtext' || def.type === 'list') && !isPlayerText(def);
}

/** The story kinds a game's own links may point at: what `refs` can hold. */
export function refKinds(templateOf: TemplateOf = getTemplate, kinds: readonly ShippedKind[] = SHIPPED_GAME_KINDS): ShippedKind[] {
    const targets = new Set(kinds.flatMap((k) => templateOf(k).relationTypes.flatMap((r) => r.targetKinds)));
    return SHIPPED_KINDS.filter((k) => !isGameKind(k) && targets.has(k));
}

/** A row of a kind, or a link of a type, that the reader has no shape for: the frame's members, its fields as they came. */
export interface OpenSpecRow extends Omit<GameSpecRow, 'kind' | 'fields'> {
    kind: string;
    fields: Record<string, unknown>;
}
export interface OpenSpecLink extends Omit<GameSpecLink, 'fields'> {
    fields: Record<string, unknown>;
}
/** A spec as any release of version 1 may have written it. */
export interface OpenGameSpec extends Omit<GameSpec, 'rows' | 'links' | 'refs' | 'leftOut'> {
    rows: OpenSpecRow[];
    links: OpenSpecLink[];
    refs: Array<{ id: string; kind: string; key: string; name: string }>;
    leftOut: Array<{ what: string; count: number }>;
}

export interface SpecSchema {
    /** What this version writes. */
    schema: z.ZodType<GameSpec>;
    /** What a reader of version 1 takes: the same, and the rows and links of kinds and types it does not know. */
    open: z.ZodType<OpenGameSpec>;
    /** The file `npm run game:schemas` writes, as an object: the open shape. */
    json: () => Record<string, unknown>;
}

/** A kind, or a code of what was left out: upper case, as every one of ours is. */
const CODE = '[A-Z][A-Z0-9_]*';
/** A link's type: lower case, as every one of ours is. */
const TYPE = '[a-z][a-z0-9_]*';

/** A pattern for `shape` that takes none of `known`: what the open row's kind and the open link's type must be. */
function noneOf(shape: string, known: readonly string[]): RegExp {
    return new RegExp(known.length === 0 ? `^${shape}$` : `^(?!(?:${known.join('|')})$)${shape}$`);
}

/**
 * The schema over these templates, for these game kinds (every shipped one; none gives the frame alone, which
 * `specShapes` pins).
 */
export function specSchemaFor(templateOf: TemplateOf = getTemplate, kinds: readonly ShippedKind[] = SHIPPED_GAME_KINDS): SpecSchema {
    // A registry of its own: the names of the JSON Schema's `$defs`, never Zod's global one, which takes a name once.
    const names = z.registry<{ id?: string; uniqueItems?: boolean }>();
    const named = <T extends z.ZodType>(id: string, schema: T): T => {
        names.add(schema, { id });
        return schema;
    };

    const id = named('id', z.string().regex(/^[a-z0-9]{8,40}$/));
    const slug = named('slug', z.string().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/));
    const source = named('source', z.strictObject({ id, version: z.int().min(0) }));
    const text = named('text', z.strictObject({ textId: z.string().regex(/^[a-z0-9]{8,40}\.[a-z][a-z0-9]*(_[a-z0-9]+)*$/), text: z.string() }));
    const numbers = new Map(NUMBER_UNITS.map((unit) => [unit, z.strictObject({ n: z.number(), unit: z.literal(unit) })] as const));
    const conditions = named('conditions', z.array(z.lazy((): z.ZodType<Condition> => condition)).min(1).max(CONDITION_LIST_MAX));
    const condition: z.ZodType<Condition> = named(
        'condition',
        z.union([z.strictObject({ all: conditions }), z.strictObject({ any: conditions }), z.strictObject({ is: z.enum(CONDITION_IS), id, atLeast: z.int().min(1).max(CONDITION_AT_LEAST_MAX) })]),
    );

    const valueOf = (def: SpecFieldDef): z.ZodType => {
        switch (def.type) {
            case 'text':
            case 'richtext':
                return isPlayerText(def) ? text : z.string();
            case 'list':
                return z.array(z.string());
            case 'choice':
                return z.enum(def.options.map((o) => o.value) as [string, ...string[]]);
            case 'scale':
                return z.int().min(1).max(5);
            case 'number': {
                const number = numbers.get(def.unit)!;
                return names.has(number) ? number : named(`number_${def.unit}`, number);
            }
            case 'condition':
                return condition;
        }
    };
    /** Every field of the template. Design prose may be absent (`refuse.ts` holds it to the detail); every other is there, empty as null. */
    const fieldsOf = (defs: readonly SpecFieldDef[]) =>
        z.strictObject(Object.fromEntries(defs.map((def) => [def.key, isDesignText(def) ? valueOf(def).nullable().optional() : valueOf(def).nullable()] as const)));

    const tag = z.string().regex(/^(ink|own)(\.[a-z0-9_]+)+$/);
    const tags = z.array(tag).refine((t) => new Set(t).size === t.length, { message: 'a tag twice' });
    names.add(tags, { uniqueItems: true });

    const row = (kind: ShippedKind) =>
        named(
            `row_${kind.toLowerCase()}`,
            z.strictObject({
                id,
                kind: z.literal(kind),
                key: slug,
                name: z.string(),
                status: z.enum(BIBLE_ELEMENT_STATUSES),
                source,
                tags,
                fields: named(`fields_${kind.toLowerCase()}`, fieldsOf(templateOf(kind).fields)),
            }),
        );

    // Several kinds declare a link of one name (`opens`). Where they all give it the same fields it is one shape; where
    // they do not, the shape is any of theirs, and `refuse.ts` holds each link to the kind it starts from.
    const linkFields = new Map<string, Map<string, readonly RelationFieldDef[]>>();
    for (const kind of kinds) {
        for (const type of templateOf(kind).relationTypes) {
            const shapes = linkFields.get(type.key) ?? new Map<string, readonly RelationFieldDef[]>();
            shapes.set(JSON.stringify(type.fields.map((f) => [f.key, f.type, 'unit' in f ? f.unit : null, isPlayerText(f)]).sort()), type.fields);
            linkFields.set(type.key, shapes);
        }
    }
    const link = (type: string) => {
        const shapes = [...linkFields.get(type)!.values()].map(fieldsOf);
        const fields = shapes.length === 1 ? shapes[0]! : z.union(shapes as unknown as [z.ZodType, ...z.ZodType[]]);
        return named(`link_${type}`, z.strictObject({ id, type: z.literal(type), from: id, to: id, source, fields }));
    };

    const types = [...linkFields.keys()].sort();
    const frame = {
        format: z.literal(GAME_SPEC_FORMAT),
        formatVersion: z.literal(GAME_SPEC_FORMAT_VERSION),
        bookId: id,
        language: z.string().max(SPEC_LANGUAGE_MAX).regex(SPEC_LANGUAGE),
        detail: z.enum(SPEC_DETAILS),
    };
    const count = z.int().min(0);
    const rows = kinds.map(row);
    const links = types.map(link);

    // What this version writes. With no kind there is nothing to write, and the frame is the open shape's alone.
    const schema =
        rows.length === 0 || links.length === 0
            ? z.never()
            : z.strictObject({
                  ...frame,
                  rows: z.array(z.discriminatedUnion('kind', rows as unknown as [ReturnType<typeof row>, ...ReturnType<typeof row>[]])),
                  links: z.array(z.discriminatedUnion('type', links as unknown as [ReturnType<typeof link>, ...ReturnType<typeof link>[]])),
                  refs: z.array(z.strictObject({ id, kind: z.enum(refKinds(templateOf, kinds) as [ShippedKind, ...ShippedKind[]]), key: slug, name: z.string() })),
                  leftOut: z.array(z.strictObject({ what: z.enum(SPEC_LEFT_OUT), count })),
              });

    // What a reader takes. A kind or a type named above is held to its own shape: the open ones take every OTHER name.
    const anyFields = z.record(z.string(), z.unknown());
    const rowOther = named(
        'open_row',
        z.strictObject({ id, kind: z.string().regex(noneOf(CODE, kinds)), key: slug, name: z.string(), status: z.enum(BIBLE_ELEMENT_STATUSES), source, tags, fields: anyFields }),
    );
    const linkOther = named('open_link', z.strictObject({ id, type: z.string().regex(noneOf(TYPE, types)), from: id, to: id, source, fields: anyFields }));
    const code = z.string().regex(new RegExp(`^${CODE}$`));
    const open = z.strictObject({
        ...frame,
        rows: z.array(z.union([...rows, rowOther] as unknown as [z.ZodType, ...z.ZodType[]])),
        links: z.array(z.union([...links, linkOther] as unknown as [z.ZodType, ...z.ZodType[]])),
        refs: z.array(z.strictObject({ id, kind: code, key: slug, name: z.string() })),
        leftOut: z.array(z.strictObject({ what: code, count })),
    });

    return {
        schema: schema as unknown as z.ZodType<GameSpec>,
        open: open as unknown as z.ZodType<OpenGameSpec>,
        json: () => {
            const { $schema, ...rest } = z.toJSONSchema(open, { metadata: names }) as Record<string, unknown>;
            return { $schema, $id: GAME_SPEC_SCHEMA_ID, title: 'Inkquisitor game spec', ...rest };
        },
    };
}

const CURRENT = specSchemaFor();

/** What a spec file of ours must be. `refuseGameSpec` (`refuse.ts`) asks this first, then what it cannot say. */
export const gameSpecSchema: z.ZodType<GameSpec> = CURRENT.schema;

/** What a reader of version 1 takes (`read.ts`): our own shapes, and the rows and links of kinds it does not know. */
export const openGameSpecSchema: z.ZodType<OpenGameSpec> = CURRENT.open;

/** The published JSON Schema, as an object. */
export function gameSpecJsonSchema(): Record<string, unknown> {
    return CURRENT.json();
}

/**
 * THE FROZEN SHAPES, apart (12.9): the frame, each kind's row and each link type's link, each as the part of the published
 * schema that says it, with every definition it leans on. `spec-freeze.test.ts` pins a hash of each. The frame is the
 * schema over no kind at all, so a new kind adds a shape and changes no other.
 */
export function specShapes(templateOf: TemplateOf = getTemplate, kinds: readonly ShippedKind[] = SHIPPED_GAME_KINDS): { frame: unknown; kinds: Record<string, unknown>; links: Record<string, unknown> } {
    const defs = (specSchemaFor(templateOf, kinds).json().$defs ?? {}) as Record<string, unknown>;
    const DEFS = '#/$defs/';
    const withAllItNames = (name: string): Record<string, unknown> => {
        const held: Record<string, unknown> = {};
        const walk = (node: unknown): void => {
            if (Array.isArray(node)) return node.forEach(walk);
            if (typeof node !== 'object' || node === null) return;
            for (const [key, value] of Object.entries(node)) {
                const named = key === '$ref' && typeof value === 'string' && value.startsWith(DEFS) ? value.slice(DEFS.length) : null;
                if (named !== null && !(named in held)) {
                    held[named] = defs[named];
                    walk(defs[named]);
                } else walk(value);
            }
        };
        held[name] = defs[name];
        walk(defs[name]);
        return held;
    };
    const named = (prefix: string) =>
        Object.fromEntries(
            Object.keys(defs)
                .filter((d) => d.startsWith(prefix))
                .sort()
                .map((d) => [d.slice(prefix.length), withAllItNames(d)] as const),
        );
    return { frame: specSchemaFor(templateOf, []).json(), kinds: named('row_'), links: named('link_') };
}
