/**
 * THE ABSTRACTION'S STRUCTURED OUTPUT (Phase 8.1, ABSTRACT; D5, D67) and its item-by-item reader.
 *
 * Code, never built from anything a work holds (D5: the API caches a schema outside zero retention), within 2.1's
 * structured-output limits: every member required, nothing nullable, no record and no union. An absent value is the
 * empty string (a tie's `at`, a frame's teller or listener) or the order NONE. Codes are enums (moves of the narrative
 * domain, slot keys, tie codes, role kinds), so constrained decoding keeps the model inside the vocabulary, and every
 * enum is inside the prompt's content hash (D67).
 *
 * The bounds here are RAW: about twice (lists) or four times (text) what is kept, so an over-long item is malformed or
 * refused by name in screening, never cut. The answer is untrusted: each rule is re-read on its own, so one malformed
 * rule costs only itself, in a run as in a record's replay. That holds because the CALL is given
 * `PatternAbstractCallSchema`, whose rules each fall back to a marker when they fail their own schema: 2.1 validates the
 * whole answer (and repairs or refuses it), so with the strict schema one over-long label or a thirteenth rule would
 * fail every rule of the window after a paid repair. Its JSON schema, what constrained decoding is given, is the strict
 * one's but for the list's own bound, which `parsePatternAbstractOutput` counts instead.
 *
 * Client-safe: Zod and the vocabulary.
 */
import { z } from 'zod';
import { SLOT_KEYS } from '@/lib/patterns/input-shape';
import { MOVES_BY_DOMAIN, ROLE_KINDS, TIE_CODES, type MoveCode, type TieCode } from '@/lib/patterns/vocabulary';
import { ABSTRACT_RULES_PER_CALL_MAX } from './limits';

/** The narrative domain's move codes: the only moves the abstraction prompt is shown. */
export const ABSTRACT_MOVE_CODES = MOVES_BY_DOMAIN.NARRATIVE.map((m) => m.code) as unknown as readonly [MoveCode, ...MoveCode[]];
/** The constraint kinds a candidate may state: the positive ones (NOT and NOT_BETWEEN are a findings query's alone). */
export const ABSTRACT_CONSTRAINT_KINDS = ['BEFORE', 'AFTER', 'DISTINCT', 'SAME', 'INSIDE'] as const;
export type AbstractConstraintKind = (typeof ABSTRACT_CONSTRAINT_KINDS)[number];
/** An order constraint's scale (D64); NONE for a constraint that reads no order. */
export const ABSTRACT_CONSTRAINT_ORDERS = ['TELLING', 'STORY', 'NONE'] as const;

const Key = z.string().max(64);

export const CandidateRoleSchema = z.object({ key: Key, kinds: z.array(z.enum(ROLE_KINDS)).max(6) }).strict();

export const CandidateStepSchema = z
    .object({
        key: Key,
        move: z.enum(ABSTRACT_MOVE_CODES),
        slots: z.array(z.object({ slot: z.enum(SLOT_KEYS as unknown as readonly [string, ...string[]]), role: Key }).strict()).max(8),
        restsOn: z.array(z.string().max(16)).max(16),
    })
    .strict();

export const CandidateTieSchema = z.object({ tie: z.enum(TIE_CODES as unknown as readonly [TieCode, ...TieCode[]]), a: Key, b: Key, at: Key }).strict();

export const CandidateFrameSchema = z.object({ key: Key, teller: Key, listener: Key }).strict();

export const CandidateConstraintSchema = z.object({ kind: z.enum(ABSTRACT_CONSTRAINT_KINDS), a: Key, b: Key, order: z.enum(ABSTRACT_CONSTRAINT_ORDERS) }).strict();

export const CandidateRuleSchema = z
    .object({
        label: z.string().max(240),
        definition: z.string().max(800),
        roles: z.array(CandidateRoleSchema).max(8),
        steps: z.array(CandidateStepSchema).max(12),
        ties: z.array(CandidateTieSchema).max(8),
        frames: z.array(CandidateFrameSchema).max(4),
        constraints: z.array(CandidateConstraintSchema).max(24),
    })
    .strict();

export const PatternAbstractOutputSchema = z.object({ rules: z.array(CandidateRuleSchema).max(ABSTRACT_RULES_PER_CALL_MAX * 2) }).strict();

export type CandidateRuleOutput = z.infer<typeof CandidateRuleSchema>;

/**
 * The schema the model call is given (`model-seam.ts`): the strict schema with each rule that fails its own schema read
 * as `undefined` (a fixed catch value, so the JSON schema states no default), and the list unbounded (its bound is the
 * reader's), so no single rule fails the answer. A call's value is therefore read only through
 * `parsePatternAbstractOutput`, which counts such an element (stored in a record as `null`) as one malformed item. Its
 * JSON schema is the strict one's but for the list's bound (a test holds it).
 */
export const PatternAbstractCallSchema = z.object({ rules: z.array(CandidateRuleSchema.catch(() => undefined as never)) }).strict();

/** Items read past this many are counted malformed without being read. */
const ITEMS_READ_MAX = ABSTRACT_RULES_PER_CALL_MAX * 4;

/**
 * Each rule read on its own: the well-formed ones, in the answer's order, and how many were not. The list is read up to
 * `ITEMS_READ_MAX` items; the rest count as malformed, so a flood of items costs a count, never a parse each. An answer
 * that holds no list of rules at all is one malformed item, never an answer that found nothing.
 */
export function parsePatternAbstractOutput(raw: unknown): { items: CandidateRuleOutput[]; malformed: number } {
    if (raw === null || typeof raw !== 'object' || !Array.isArray((raw as { rules?: unknown }).rules)) return { items: [], malformed: 1 };
    const list = (raw as { rules: unknown[] }).rules;
    const items: CandidateRuleOutput[] = [];
    let malformed = 0;
    for (const item of list.slice(0, ITEMS_READ_MAX)) {
        const parsed = CandidateRuleSchema.safeParse(item);
        if (parsed.success) items.push(parsed.data);
        else malformed++;
    }
    return { items, malformed: malformed + Math.max(0, list.length - ITEMS_READ_MAX) };
}
