/**
 * The program's JSON shape (Phase 8.0, SEMANTICS: "Rules are given as strict JSON (Zod), never as a text syntax").
 *
 * A PROGRAM declares its inputs (each relation's column domains and whether it is CLOSED or EXTRACTED), its rank
 * relations (an entity's integer position in one order), which rank relation each order reads (TELLING, STORY), the
 * frames (a start and an end rank over a frame domain, on one order), and its rules. Every object is strict: an
 * unknown member is a MALFORMED_PROGRAM refusal, never ignored. The bounds the spec names as refusals
 * (RULE_TOO_LARGE, PROGRAM_TOO_LARGE, ARITY_TOO_LARGE) are checked by `compile`, so the schema's own maxima are only
 * a ceiling on what is parsed at all.
 *
 * Body items:
 *   ATOM        R(t1, …) over an input or a derived head; a term is `{ var }` or `{ const }` (a stable key).
 *   BEFORE      a before b in an order (TELLING or STORY), by the rank relation the order names; AFTER the converse.
 *   DISTINCT    a and b are different ids; SAME the same id (one domain).
 *   INSIDE      item inside frame: a point (the order's rank) or a frame (its span) within the frame's span.
 *   CLOSURE     to reachable from from by one or more edges of a binary relation (breadth-first from a bound source).
 *   NOT         no binding of the inner items exists (compiled to an auxiliary head and one negated atom).
 *   NOT_BETWEEN no `between` lies strictly between start and end in an order with the inner items holding.
 */
import { z } from 'zod';
import { TL_KEY_MAX_CHARS } from './constants';

const NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const Name = z.string().regex(NAME);
const Key = z.string().min(1).max(TL_KEY_MAX_CHARS);

export const TermSchema = z.union([z.object({ var: Name }).strict(), z.object({ const: Key }).strict()]);
export const OrderSchema = z.enum(['TELLING', 'STORY']);

const AtomItem = z.object({ kind: z.literal('ATOM'), rel: Name, args: z.array(TermSchema).max(16) }).strict();
const OrderItem = z.object({ kind: z.enum(['BEFORE', 'AFTER']), a: Name, b: Name, order: OrderSchema }).strict();
const IdItem = z.object({ kind: z.enum(['DISTINCT', 'SAME']), a: Name, b: Name }).strict();
const InsideItem = z.object({ kind: z.literal('INSIDE'), item: Name, frame: Name }).strict();
const ClosureItem = z.object({ kind: z.literal('CLOSURE'), rel: Name, from: Name, to: Name }).strict();

/** What a NOT or NOT_BETWEEN may hold: positive atoms and comparisons (no nested negation, no closure). */
export const InnerItemSchema = z.union([AtomItem, OrderItem, IdItem, InsideItem]);
const NotItem = z.object({ kind: z.literal('NOT'), items: z.array(InnerItemSchema).min(1).max(64) }).strict();
const NotBetweenItem = z
    .object({
        kind: z.literal('NOT_BETWEEN'),
        start: Name,
        end: Name,
        order: OrderSchema,
        between: Name,
        items: z.array(InnerItemSchema).min(1).max(64),
    })
    .strict();

export const BodyItemSchema = z.union([AtomItem, OrderItem, IdItem, InsideItem, ClosureItem, NotItem, NotBetweenItem]);

export const RuleSchema = z
    .object({
        head: z
            .object({
                rel: Name,
                args: z.array(Name).max(16),
                /** A REAL head keeps its sum (the count of bindings) as its value; it may not be recursive. */
                real: z.boolean().optional(),
            })
            .strict(),
        body: z.array(BodyItemSchema).min(1).max(256),
    })
    .strict();

const StatusSchema = z.enum(['CLOSED', 'EXTRACTED']);
export const InputDeclSchema = z.object({ name: Name, columns: z.array(Name).min(1).max(8), kind: StatusSchema }).strict();
export const RankDeclSchema = z.object({ name: Name, domain: Name, kind: StatusSchema }).strict();

export const ProgramSchema = z
    .object({
        version: z.literal(1),
        inputs: z.array(InputDeclSchema).max(256),
        ranks: z.array(RankDeclSchema).max(64).optional(),
        orders: z.object({ TELLING: Name.optional(), STORY: Name.optional() }).strict().optional(),
        frames: z.object({ start: Name, end: Name, order: OrderSchema }).strict().optional(),
        rules: z.array(RuleSchema).min(1).max(1024),
    })
    .strict();

export type Term = z.infer<typeof TermSchema>;
export type OrderName = z.infer<typeof OrderSchema>;
export type InnerItem = z.infer<typeof InnerItemSchema>;
export type BodyItem = z.infer<typeof BodyItemSchema>;
export type Rule = z.infer<typeof RuleSchema>;
export type InputDecl = z.infer<typeof InputDeclSchema>;
export type RankDecl = z.infer<typeof RankDeclSchema>;
export type Program = z.infer<typeof ProgramSchema>;
export type RelationStatus = z.infer<typeof StatusSchema>;
