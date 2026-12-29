/**
 * The shape of a bible field template (`src/lib/bible/templates/<kind>.json`),
 * as a Zod schema the registry parses every template with at load
 * (`src/lib/bible/templates.ts`). A template that breaks it stops the module
 * from loading, so a bad edit fails every test and the build, never a request.
 *
 * The format is the content format the templates were written to (Inkquisitor
 * content formats v1, section 2): per field a key, label, help line, type
 * (`text`, `richtext`, `list`, `choice`, `scale`; `number` and `condition` since 12.3), the options, scale
 * anchors or unit and bounds the type needs, whether it is a core field, its order and the keys
 * it depends on; per relation type a key, a label read from the element, an
 * inverse label read from the target, and the kinds it may point at.
 *
 * Beyond each object's shape the schema holds the rules that span a template:
 * keys and labels unique, orders contiguous from 1, `dependsOn` naming only
 * keys of an EARLIER order (so the dependency graph has no cycle), relation
 * keys unique and never the built-in `related_to`, and a relation declared
 * only towards the template's own kind or a later one (a relation between
 * two kinds is declared once, on the earlier kind's template; a custom
 * element relates only to custom elements).
 *
 * RELATION FIELDS (Phase 3.3, decision D24). Each relation type declares a
 * small set of fields beside it (`fields`: what the link itself holds, such as
 * its history or what each side wants of the other), held to the same rules
 * as an element's fields (unique keys and labels, orders 1..n, `dependsOn`
 * only on an earlier one) and to two more: one to `RELATION_FIELDS_MAX`
 * fields, and prose (`text` or `richtext`): a relation's facts are
 * sentences about two elements, and 4.3 deepens them (D23). A game's link may
 * also hold a figure or a condition (`number`, `condition`; 12.3, D74).
 *
 * PLAYER TEXT (12.3). `playerText: true`, on a text field only, marks words the player reads. No story template holds the
 * flag or either new type (`tests/unit/bible/story-templates-hold-no-game-types.test.ts`).
 *
 * TAG KEYS (12.4). `tagKey`, on a choice only, names the tag its option becomes in a game's exported spec
 * (`src/lib/game/spec`): `ink.<tagKey>.<option>`. No story template holds one either.
 */
import { z } from 'zod';
import { NUMBER_BOUND_MAX, NUMBER_DECIMALS_MAX } from './number-field';
import { NUMBER_UNITS } from './units';
import { STORED_KINDS, IDENTIFIER_MAX, IDENTIFIER_PATTERN, kindRank, type BibleKind } from './kinds';

export const FIELD_TYPES = ['text', 'richtext', 'list', 'choice', 'scale', 'number', 'condition'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Keys an element carries as COLUMNS, never as template fields. */
export const RESERVED_FIELD_KEYS: readonly string[] = ['name', 'slug', 'status', 'summary', 'kind', 'label'];

/** The relation every two elements may hold without a template declaring it. */
export const BUILT_IN_RELATION_KEY = 'related_to';

const identifier = z.string().max(IDENTIFIER_MAX).regex(IDENTIFIER_PATTERN);
/** Any stored kind (12.2): a template may name a kind that ships after it. */
const kind = z.enum(STORED_KINDS);
const label = z.string().min(1).max(40);
const help = z.string().min(1).max(200);

const optionSchema = z.object({ value: identifier, label }).strict();
/** 12.4: a choice whose option also leaves a game's spec as the tag `ink.<tagKey>.<option>`. `kind` is the spec's own (`ink.kind.<kind>`). */
const tagKey = identifier.refine((k) => k !== 'kind', { message: 'ink.kind is the entry’s own kind' });

const fieldBase = {
    key: identifier.refine((k) => !RESERVED_FIELD_KEYS.includes(k), { message: 'a reserved column name' }),
    label,
    help,
    required: z.boolean(),
    order: z.number().int().min(1),
    dependsOn: z.array(identifier),
};

/** One line of text; `playerText` marks words the player reads. Absent on every story template, so none of them parses to anything new. */
const textField = z.object({ ...fieldBase, type: z.literal('text'), playerText: z.literal(true).optional() }).strict();

const bound = z.number().min(-NUMBER_BOUND_MAX).max(NUMBER_BOUND_MAX);
const numberField = z
    .object({ ...fieldBase, type: z.literal('number'), unit: z.enum(NUMBER_UNITS), min: bound, max: bound, decimals: z.number().int().min(0).max(NUMBER_DECIMALS_MAX) })
    .strict()
    .refine((f) => f.min < f.max, { message: 'a number needs min below max' });

const conditionField = z.object({ ...fieldBase, type: z.literal('condition') }).strict();

const fieldSchema = z.discriminatedUnion('type', [
    textField,
    z.object({ ...fieldBase, type: z.literal('richtext') }).strict(),
    z.object({ ...fieldBase, type: z.literal('list') }).strict(),
    z
        .object({
            ...fieldBase,
            type: z.literal('choice'),
            options: z.array(optionSchema).min(2).max(8),
            tagKey: tagKey.optional(),
        })
        .strict(),
    z
        .object({
            ...fieldBase,
            type: z.literal('scale'),
            scaleLabels: z.object({ low: label, high: label }).strict(),
        })
        .strict(),
    numberField,
    conditionField,
]);

/** A relation type's fields, at most (decision D24: a small set per type). */
export const RELATION_FIELDS_MAX = 4;

/** The field types a relation field may take: prose (D24), and since 12.3 a figure or a condition. */
export const RELATION_FIELD_TYPES = ['text', 'richtext', 'number', 'condition'] as const;

const relationFieldSchema = z.discriminatedUnion('type', [textField, z.object({ ...fieldBase, type: z.literal('richtext') }).strict(), numberField, conditionField]);

/** The rules that span one list of fields (an element's template, or a relation type's): keys and labels unique, orders 1..n, prerequisites earlier. */
function fieldListIssues(fields: ReadonlyArray<{ key: string; label: string; order: number; dependsOn: readonly string[] }>, issue: (message: string, path: (string | number)[]) => void, at: (string | number)[]): void {
    const keys = fields.map((f) => f.key);
    const orderOf = new Map(fields.map((f) => [f.key, f.order] as const));
    duplicates(keys).forEach((k) => issue(`duplicate field key ${k}`, at));
    duplicates(fields.map((f) => f.label)).forEach((l) => issue(`duplicate field label ${l}`, at));
    const orders = fields.map((f) => f.order).sort((a, b) => a - b);
    if (orders.some((o, i) => o !== i + 1)) issue('field orders must run 1..n without gaps or repeats', at);
    fields.forEach((f, i) => {
        duplicates([...f.dependsOn]).forEach((d) => issue(`${f.key} lists ${d} twice`, [...at, i, 'dependsOn']));
        for (const dep of f.dependsOn) {
            const depOrder = orderOf.get(dep);
            if (depOrder === undefined) issue(`${f.key} depends on unknown field ${dep}`, [...at, i, 'dependsOn']);
            else if (depOrder >= f.order) issue(`${f.key} depends on ${dep}, which does not come before it`, [...at, i, 'dependsOn']);
        }
    });
}

/** A relation type's fields (D24), with the list's own rules; the built-in `related_to` is checked by the same schema. */
export const relationFieldsSchema = z
    .array(relationFieldSchema)
    .min(1)
    .max(RELATION_FIELDS_MAX)
    .superRefine((fields, ctx) => fieldListIssues(fields, (message, path) => ctx.addIssue({ code: 'custom', message, path }), []));

const relationTypeSchema = z
    .object({
        key: identifier.refine((k) => k !== BUILT_IN_RELATION_KEY, { message: 'related_to is built in' }),
        label: z.string().min(1).max(32),
        inverseLabel: z.string().min(1).max(32),
        targetKinds: z.array(kind).min(1),
        fields: relationFieldsSchema,
    })
    .strict();

export const templateSchema = z
    .object({
        kind,
        label: z.string().min(1).max(40),
        description: z.string().min(1).max(300),
        fields: z.array(fieldSchema).min(1),
        relationTypes: z.array(relationTypeSchema),
    })
    .strict()
    .superRefine((t, ctx) => {
        const issue = (message: string, path: (string | number)[]) => ctx.addIssue({ code: 'custom', message, path });
        fieldListIssues(t.fields, issue, ['fields']);

        duplicates(t.fields.flatMap((f) => (f.type === 'choice' && f.tagKey ? [f.tagKey] : []))).forEach((k) => issue(`two choices share the tag key ${k}`, ['fields']));

        t.fields.forEach((f, i) => {
            if (f.type === 'choice') {
                duplicates(f.options.map((o) => o.value)).forEach((v) => issue(`${f.key} repeats option ${v}`, ['fields', i, 'options']));
            }
        });

        duplicates(t.relationTypes.map((r) => r.key)).forEach((k) => issue(`duplicate relation key ${k}`, ['relationTypes']));
        t.relationTypes.forEach((r, i) => {
            duplicates(r.targetKinds).forEach((k) => issue(`${r.key} lists ${k} twice`, ['relationTypes', i, 'targetKinds']));
            for (const target of r.targetKinds) {
                if (kindRank(target) < kindRank(t.kind)) {
                    issue(`${r.key} targets ${target}, an earlier kind: declare it on that kind's template`, ['relationTypes', i, 'targetKinds']);
                }
                if (t.kind === 'CUSTOM' && target !== 'CUSTOM') issue(`${r.key}: a custom element relates only to custom elements`, ['relationTypes', i]);
            }
        });
    });

export type BibleTemplate = z.infer<typeof templateSchema> & { kind: BibleKind };
export type FieldDef = BibleTemplate['fields'][number];
export type RelationTypeDef = BibleTemplate['relationTypes'][number];
/** One field of a relation type (D24): prose, a figure or a condition. */
export type RelationFieldDef = RelationTypeDef['fields'][number];

function duplicates<T>(values: readonly T[]): T[] {
    return [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];
}
