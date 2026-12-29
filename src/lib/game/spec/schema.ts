/**
 * THE GAME SPEC'S SHAPE (12.4, D77): what `game-spec.json` holds, as a Zod schema, and the JSON Schema a reader in another
 * language is handed (`docs/game/schemas/game-spec.schema.json`, written by `npm run game:schemas`, never by hand).
 *
 * A bridge in Blender, Maya, Unity or Unreal reads this one file and nothing else of ours, so every object is STRICT: an
 * unknown member, an unknown kind and an unknown `formatVersion` are refused. The frame is written here; the `fields` of
 * each kind and of each link type are GENERATED from the bible's templates, so a template and the schema cannot drift.
 *
 * WHAT IT CANNOT SAY is `refuse.ts`'s: that an id exists, a condition's depth and number of atoms, that the design fields
 * are there exactly when `detail` says so, and that a link's type is one its own end declares.
 *
 * A figure's lowest and highest value are not in the shape. The bible holds them on every write, and a file that was right
 * when it was made must not become wrong because a template's bound moved.
 *
 * VERSION 0 IS A DRAFT. It may change without a new number until 12.9 freezes version 1. Pure: no clock, no database.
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
/** 0 is the draft; 12.9 makes it 1 and freezes it. */
export const GAME_SPEC_FORMAT_VERSION = 0;
export const GAME_SPEC_SCHEMA_ID = `urn:inkquisitor:game-spec:${GAME_SPEC_FORMAT_VERSION}`;

/** What was left out, each with its count. */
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
export function refKinds(templateOf: TemplateOf = getTemplate): ShippedKind[] {
    const targets = new Set(SHIPPED_GAME_KINDS.flatMap((k) => templateOf(k).relationTypes.flatMap((r) => r.targetKinds)));
    return SHIPPED_KINDS.filter((k) => !isGameKind(k) && targets.has(k));
}

export interface SpecSchema {
    schema: z.ZodType<GameSpec>;
    /** The file `npm run game:schemas` writes, as an object. */
    json: () => Record<string, unknown>;
}

/** The schema over these templates. */
export function specSchemaFor(templateOf: TemplateOf = getTemplate): SpecSchema {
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
    for (const kind of SHIPPED_GAME_KINDS) {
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

    const schema = z.strictObject({
        format: z.literal(GAME_SPEC_FORMAT),
        formatVersion: z.literal(GAME_SPEC_FORMAT_VERSION),
        bookId: id,
        language: z.string().max(SPEC_LANGUAGE_MAX).regex(SPEC_LANGUAGE),
        detail: z.enum(SPEC_DETAILS),
        rows: z.array(z.discriminatedUnion('kind', SHIPPED_GAME_KINDS.map(row) as unknown as [ReturnType<typeof row>, ...ReturnType<typeof row>[]])),
        links: z.array(z.discriminatedUnion('type', [...linkFields.keys()].sort().map(link) as unknown as [ReturnType<typeof link>, ...ReturnType<typeof link>[]])),
        refs: z.array(z.strictObject({ id, kind: z.enum(refKinds(templateOf) as [ShippedKind, ...ShippedKind[]]), key: slug, name: z.string() })),
        leftOut: z.array(z.strictObject({ what: z.enum(SPEC_LEFT_OUT), count: z.int().min(0) })),
    }) as unknown as z.ZodType<GameSpec>;

    return {
        schema,
        json: () => {
            const { $schema, ...rest } = z.toJSONSchema(schema, { metadata: names }) as Record<string, unknown>;
            return { $schema, $id: GAME_SPEC_SCHEMA_ID, title: 'Inkquisitor game spec', ...rest };
        },
    };
}

const CURRENT = specSchemaFor();

/** What a spec file must be. `refuseGameSpec` (`refuse.ts`) asks this first, then what it cannot say. */
export const gameSpecSchema: z.ZodType<GameSpec> = CURRENT.schema;

/** The published JSON Schema, as an object. */
export function gameSpecJsonSchema(): Record<string, unknown> {
    return CURRENT.json();
}
