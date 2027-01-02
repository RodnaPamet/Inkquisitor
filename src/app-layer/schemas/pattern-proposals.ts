/**
 * The plan proposal API's request shapes (Phase 8.4; D55). Strict: an unknown member is a 400. An acceptance carries
 * what the author TYPED (a new beat's or element's name, a thread's title) and the choices code made as the author left
 * or changed them (act, beat function, kind, relation type, thread kind); each is checked against the kind's own rules
 * by the usecase, and by the bible's writers. Raw text is bounded before it is sanitised (`RAW_INPUT_FACTOR`).
 */
import { z } from 'zod';
import { RAW_INPUT_FACTOR } from '@/lib/bible/field-values';
import { ELEMENT_NAME_MAX } from '@/lib/bible/kinds';
import { THREAD_KINDS, THREAD_TITLE_MAX } from '@/lib/continuity/vocabulary';
import { ROLE_KINDS } from '@/lib/patterns/vocabulary';

const Id = z.string().min(1).max(64);
const Code = z.string().regex(/^[a-z0-9][a-z0-9_]{0,63}$/);

export const ProposalIdParam = Id;

export const AcceptPatternProposalInput = z
    .object({
        /** NEW_BEAT and NEW_ELEMENT: the name the author typed (never the pattern's label). */
        name: z.string().max(ELEMENT_NAME_MAX * RAW_INPUT_FACTOR).optional(),
        /** NEW_THREAD: the title the author typed. */
        title: z.string().max(THREAD_TITLE_MAX * RAW_INPUT_FACTOR).optional(),
        /** NEW_BEAT: the act and beat function, as the author left or chose them (null: no act). */
        act: Code.nullable().optional(),
        beatFunction: Code.optional(),
        /** NEW_BEAT: where it goes once its slot changed (D25): between two placed beats, or unplaced. */
        placement: z.union([z.object({ after: Id.nullable(), before: Id.nullable() }).strict(), z.object({ unplaced: z.literal(true) }).strict()]).optional(),
        /** NEW_ELEMENT: one of the role's kinds. */
        elementKind: z.enum(ROLE_KINDS).optional(),
        /** NEW_RELATION: a relation type the two kinds allow. */
        relationType: Code.optional(),
        /** NEW_THREAD: the thread kind. */
        threadKind: z.enum(THREAD_KINDS).optional(),
    })
    .strict();

export type AcceptPatternProposalInput = z.infer<typeof AcceptPatternProposalInput>;
