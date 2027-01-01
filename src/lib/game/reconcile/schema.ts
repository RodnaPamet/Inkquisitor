/**
 * THE GAME'S RECONCILE OUTPUT (12.5, D74). The book's (`src/lib/enrichment/schema.ts`) with two more shapes, read by the
 * same item-by-item reader (`parseReconcileOutput`, given these schemas) and held by the same rules (`validate.ts`, given
 * the game's lists):
 *
 *   a figure     an operation's value may be any finite number (a `number` field; 12.3's bounds apply after)
 *   a condition  FLAT, `{ join: "all" | "any", atoms: [{ is, elementId, atLeast }] }`: the structured-output feature
 *                takes no recursion, so a deeper condition is the author's to write by hand; one atom is stored as itself
 *
 * A new relation's fields may carry a figure or a condition too. A new element's kind is a shipped game kind or a story
 * kind, never CUSTOM: so a kind shipped later changes this schema, its prompt hash and the record (12.8 plans for that).
 *
 * Code, never built from author text (2.1), and within the structured-output limits 2.1 checks: every member required,
 * one union per value, no record, no recursion.
 */
import { z } from 'zod';
import { BOOK_KINDS, SHIPPED_GAME_KINDS } from '@/lib/bible/kinds';
import { CONDITION_AT_LEAST_MAX, CONDITION_IS, CONDITION_LIST_MAX } from '@/lib/bible/condition';
import {
    answerId,
    CITES_MAX,
    fieldKey,
    NEW_ELEMENTS_PER_CALL_MAX,
    NEW_NAME_RAW_MAX,
    NEW_RELATION_FIELDS_MAX,
    NEW_RELATION_NOTE_RAW_MAX,
    NEW_RELATIONS_PER_CALL_MAX,
    NEW_SUMMARY_RAW_MAX,
    OPERATIONS_PER_CALL_MAX,
    VALUE_ITEM_RAW_MAX,
    VALUE_ITEMS_MAX,
    VALUE_TEXT_RAW_MAX,
    type ReconcileOutputSchemas,
} from '@/lib/enrichment/schema';
import { RECONCILE_OPS } from '@/lib/enrichment/vocabulary';

/** The kinds the game's reconcile may propose as a new element: the shipped game kinds, then the story kinds, never CUSTOM. */
export const GAME_PROPOSABLE_KINDS = [...SHIPPED_GAME_KINDS, ...BOOK_KINDS.filter((k) => k !== 'CUSTOM')] as const;

const elementRef = z.string().min(1).max(64);

/** One atom: "has" an item, ability or resource (at least a count), "has done" a quest, "has reached" a level. */
export const FlatAtomSchema = z
    .object({
        is: z.enum(CONDITION_IS),
        elementId: elementRef,
        atLeast: z.number().int().min(1).max(CONDITION_AT_LEAST_MAX),
    })
    .strict();

/** A flat condition: its atoms, and how they join. */
export const FlatConditionSchema = z
    .object({
        join: z.enum(['all', 'any']),
        atoms: z.array(FlatAtomSchema).min(1).max(CONDITION_LIST_MAX),
    })
    .strict();

const operationValue = z.union([
    z.string().max(VALUE_TEXT_RAW_MAX),
    z.array(z.string().max(VALUE_ITEM_RAW_MAX)).max(VALUE_ITEMS_MAX),
    z.number(),
    FlatConditionSchema,
    z.null(),
]);

export const GameReconcileOperationSchema = z
    .object({
        elementId: elementRef,
        fieldKey,
        op: z.enum(RECONCILE_OPS),
        value: operationValue,
        cites: z.array(answerId).max(CITES_MAX),
    })
    .strict();

export const GameNewElementSchema = z
    .object({
        kind: z.enum(GAME_PROPOSABLE_KINDS),
        name: z.string().max(NEW_NAME_RAW_MAX),
        summary: z.string().max(NEW_SUMMARY_RAW_MAX).nullable(),
        fillsSlot: z.boolean(),
        cites: z.array(answerId).max(CITES_MAX),
    })
    .strict();

export const GameNewRelationSchema = z
    .object({
        fromElementId: elementRef,
        toElementId: elementRef,
        type: fieldKey,
        note: z.string().max(NEW_RELATION_NOTE_RAW_MAX).nullable(),
        fields: z.array(z.object({ key: fieldKey, value: z.union([z.string().max(VALUE_TEXT_RAW_MAX), z.number(), FlatConditionSchema]) }).strict()).max(NEW_RELATION_FIELDS_MAX),
        cites: z.array(answerId).max(CITES_MAX),
    })
    .strict();

export const GameReconcileOutputSchema = z
    .object({
        operations: z.array(GameReconcileOperationSchema).max(OPERATIONS_PER_CALL_MAX),
        newElements: z.array(GameNewElementSchema).max(NEW_ELEMENTS_PER_CALL_MAX),
        newRelations: z.array(GameNewRelationSchema).max(NEW_RELATIONS_PER_CALL_MAX),
    })
    .strict();
export type GameReconcileOutput = z.infer<typeof GameReconcileOutputSchema>;

/** The item schemas `parseReconcileOutput` reads the game's output with. */
export const GAME_OUTPUT_SCHEMAS: ReconcileOutputSchemas = {
    operation: GameReconcileOperationSchema,
    newElement: GameNewElementSchema,
    newRelation: GameNewRelationSchema,
};
