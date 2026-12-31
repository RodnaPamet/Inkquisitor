/**
 * THE DISSECTION'S STRUCTURED OUTPUT (Phase 8.1; D5, D67) and the item-by-item reader. CODE, never built from author
 * text: the API caches a compiled schema outside zero retention, so every enum is the vocabulary's own (move, slot, tie
 * and kind codes), never a name or a tag of a work.
 *
 * Within 2.1's structured-output limits: an object at the root, every object `.strict()` and every member REQUIRED
 * (an absent value is `''`), nothing nullable, no union, no record, no recursion, so the schema has no optional and
 * no union parameter at all. The move and tie codes are enums, which the API holds the model to; whether a slot belongs
 * to its move, and every tag, are the validator's to judge.
 *
 * Every list maximum is twice the code bound and every string bound about four times the stored one (`./bounds.ts`):
 * 2.1 validates the whole answer, so a bound only the schema held would refuse the whole answer for one item. The
 * answer is untrusted all the same: `parseDissectOutput` re-reads each item with its own schema, so one malformed item
 * costs only itself, and no more items are read from a list than its schema maximum.
 *
 * A domain's schema is built from its own moves (`MOVES_BY_DOMAIN`), once, so 8.7's expository domain gets a schema
 * of its own codes and moves only its own prompts' hashes.
 */
import { z } from 'zod';
import { MOVES_BY_DOMAIN, ROLE_KINDS, TIE_CODES, type MoveCode, type PatternDomain, type RoleKind, type TieCode } from '../vocabulary';
import {
    GLOSS_RAW_MAX,
    NAME_RAW_MAX,
    QUOTE_RAW_MAX,
    SCHEMA_ENTITIES_MAX,
    SCHEMA_FRAMES_MAX,
    SCHEMA_LISTENERS_MAX,
    SCHEMA_OCCURRENCES_MAX,
    SCHEMA_SLOTS_PER_OCCURRENCE_MAX,
    SCHEMA_STORY_ORDERS_MAX,
    SCHEMA_TIES_MAX,
    TAG_RAW_MAX,
    type DissectItemKind,
} from './bounds';

const tag = () => z.string().max(TAG_RAW_MAX);
const quote = () => z.string().max(QUOTE_RAW_MAX);

/** The slot keys a domain's moves use, sorted (an enum of codes). */
export function domainSlotKeys(domain: PatternDomain): readonly [string, ...string[]] {
    const keys = [...new Set(MOVES_BY_DOMAIN[domain].flatMap((m) => m.slots.map((s) => s.key)))].sort();
    if (keys.length === 0) throw new Error('DISSECT_DOMAIN_HAS_NO_SLOTS');
    return keys as unknown as readonly [string, ...string[]];
}

/** The move codes of a domain (an enum of codes). */
function domainMoveCodes(domain: PatternDomain): readonly [MoveCode, ...MoveCode[]] {
    const codes = MOVES_BY_DOMAIN[domain].map((m) => m.code);
    if (codes.length === 0) throw new Error('DISSECT_DOMAIN_HAS_NO_MOVES');
    return codes as unknown as readonly [MoveCode, ...MoveCode[]];
}

/** One domain's item schemas and the root over them. */
export interface DissectSchemas {
    readonly entity: z.ZodType<DissectEntityItem>;
    readonly occurrence: z.ZodType<DissectOccurrenceItem>;
    readonly tie: z.ZodType<DissectTieItem>;
    readonly frame: z.ZodType<DissectFrameItem>;
    readonly storyOrder: z.ZodType<DissectStoryOrderItem>;
    readonly root: z.ZodObject;
}

/** An entity the call declares new: its tag, its name as the passage writes it, its kind and a quote naming it. */
export interface DissectEntityItem {
    readonly tag: string;
    readonly name: string;
    readonly kind: RoleKind;
    readonly quote: string;
}

/** A move the passage shows: its tag, its code, each slot bound to an entity tag, its quote and its gloss. */
export interface DissectOccurrenceItem {
    readonly tag: string;
    readonly move: MoveCode;
    readonly slots: readonly { readonly slot: string; readonly entity: string }[];
    readonly quote: string;
    readonly gloss: string;
}

/** A tie the passage states: its code, its two ends' tags, the occurrence it is stated at (or `''`) and a quote. */
export interface DissectTieItem {
    readonly tie: TieCode;
    readonly a: string;
    readonly b: string;
    readonly at: string;
    readonly quote: string;
}

/** An embedded telling: its teller's and listeners' tags, and the quotes where it opens and closes (either `''`, not both). */
export interface DissectFrameItem {
    readonly teller: string;
    readonly listeners: readonly string[];
    readonly opensQuote: string;
    readonly closesQuote: string;
}

/** A story order the passage itself states: two occurrence tags and the quote that says so. */
export interface DissectStoryOrderItem {
    readonly before: string;
    readonly after: string;
    readonly quote: string;
}

function buildSchemas(domain: PatternDomain): DissectSchemas {
    const entity = z.object({ tag: tag(), name: z.string().max(NAME_RAW_MAX), kind: z.enum(ROLE_KINDS), quote: quote() }).strict();
    const slot = z.object({ slot: z.enum(domainSlotKeys(domain)), entity: tag() }).strict();
    const occurrence = z
        .object({ tag: tag(), move: z.enum(domainMoveCodes(domain)), slots: z.array(slot).max(SCHEMA_SLOTS_PER_OCCURRENCE_MAX), quote: quote(), gloss: z.string().max(GLOSS_RAW_MAX) })
        .strict();
    const tie = z.object({ tie: z.enum(TIE_CODES as unknown as readonly [TieCode, ...TieCode[]]), a: tag(), b: tag(), at: tag(), quote: quote() }).strict();
    const frame = z.object({ teller: tag(), listeners: z.array(tag()).max(SCHEMA_LISTENERS_MAX), opensQuote: quote(), closesQuote: quote() }).strict();
    const storyOrder = z.object({ before: tag(), after: tag(), quote: quote() }).strict();
    const root = z
        .object({
            entities: z.array(entity).max(SCHEMA_ENTITIES_MAX),
            occurrences: z.array(occurrence).max(SCHEMA_OCCURRENCES_MAX),
            ties: z.array(tie).max(SCHEMA_TIES_MAX),
            frames: z.array(frame).max(SCHEMA_FRAMES_MAX),
            storyOrder: z.array(storyOrder).max(SCHEMA_STORY_ORDERS_MAX),
        })
        .strict();
    return Object.freeze({ entity, occurrence, tie, frame, storyOrder, root });
}

const CACHE = new Map<PatternDomain, DissectSchemas>();

/** A domain's schemas, built once. */
export function dissectSchemasFor(domain: PatternDomain): DissectSchemas {
    let s = CACHE.get(domain);
    if (s === undefined) {
        s = buildSchemas(domain);
        CACHE.set(domain, s);
    }
    return s;
}

/** The output schema a domain's dissection call sends (2.1's `callStructured` validates the whole answer against it). */
export function dissectOutputSchemaFor(domain: PatternDomain): z.ZodObject {
    return dissectSchemasFor(domain).root;
}

export const DissectNarrativeOutputSchema = dissectOutputSchemaFor('NARRATIVE');

/** What the reader makes of one kind's list: the items that read, and how many did not (or lay past the list's maximum). */
export interface ParsedItems<T> {
    readonly items: readonly T[];
    readonly malformed: number;
}

/** An answer read item by item: each kind's items, and whether the whole answer passes the output schema. */
export type ParsedDissectOutput = {
    readonly entities: ParsedItems<DissectEntityItem>;
    readonly occurrences: ParsedItems<DissectOccurrenceItem>;
    readonly ties: ParsedItems<DissectTieItem>;
    readonly frames: ParsedItems<DissectFrameItem>;
    readonly storyOrder: ParsedItems<DissectStoryOrderItem>;
} & { readonly wellFormed: boolean };

const LIST_MAX: { readonly [K in DissectItemKind]: number } = {
    entities: SCHEMA_ENTITIES_MAX,
    occurrences: SCHEMA_OCCURRENCES_MAX,
    ties: SCHEMA_TIES_MAX,
    frames: SCHEMA_FRAMES_MAX,
    storyOrder: SCHEMA_STORY_ORDERS_MAX,
};

function readList<T>(raw: unknown, kind: DissectItemKind, schema: z.ZodType<T>): ParsedItems<T> {
    const list = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>)[kind] : undefined;
    if (!Array.isArray(list)) return Object.freeze({ items: Object.freeze([]), malformed: 0 });
    const items: T[] = [];
    let malformed = 0;
    const read = Math.min(list.length, LIST_MAX[kind]);
    for (let i = 0; i < read; i++) {
        const r = schema.safeParse(list[i]);
        if (r.success) items.push(r.data);
        else malformed += 1;
    }
    malformed += list.length - read;
    return Object.freeze({ items: Object.freeze(items), malformed });
}

/**
 * Read an answer item by item, with the domain's item schemas: one malformed item costs only itself, and a list that is
 * missing reads as empty. The answer is `wellFormed` exactly when the whole of it passes the output schema, which is
 * what 2.1 holds a live answer to; a stored record's answer may not, and is graded on what reads.
 */
export function parseDissectOutput(raw: unknown, domain: PatternDomain = 'NARRATIVE'): ParsedDissectOutput {
    const s = dissectSchemasFor(domain);
    return Object.freeze({
        entities: readList(raw, 'entities', s.entity),
        occurrences: readList(raw, 'occurrences', s.occurrence),
        ties: readList(raw, 'ties', s.tie),
        frames: readList(raw, 'frames', s.frame),
        storyOrder: readList(raw, 'storyOrder', s.storyOrder),
        wellFormed: s.root.safeParse(raw).success,
    });
}
