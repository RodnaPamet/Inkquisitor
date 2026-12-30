/**
 * The play interview's request shapes (Phase 17.2). Strict: an unknown member is a 400. Lengths are bounded before
 * anything is sanitised; what a text may be is `src/lib/game/evidence/storage.ts`'s to say, and what a mark, a number
 * or an address must hold the usecase's, so each is refused with its own reason.
 */
import { z } from 'zod';
import { GAME_MOVE_CODES, GAME_ROLE_KINDS } from '@/lib/game/dissection/vocabulary';
import { ASK_TEXT_MAX, ROLE_NAME_MAX } from '@/lib/game/evidence/storage';
import { EVIDENCE_TEXT_MAX, EXPERIMENT_TRIES, MARKED_SPANS_MAX, PICTURE_POINTER_MAX, SESSION_LENGTH_MODES, UNIT_NAME_MAX, UNIT_STATES } from '@/lib/game/evidence/vocabulary';

const RAW = 4;
const day = z.iso.date();
const text = (max: number) => z.string().max(max * RAW);

export const AddUnitInput = z.strictObject({ name: text(UNIT_NAME_MAX) });
export const SetUnitInput = z.strictObject({ state: z.enum(UNIT_STATES) });

export const StartSessionInput = z.strictObject({
    unitId: z.string().max(64).nullable().default(null),
    lengthMode: z.enum(SESSION_LENGTH_MODES),
    /** With QUESTIONS: how many, 5..30. */
    questions: z.int().optional(),
    /** The day of the play. */
    captured: day,
});

/** The words of a note the author marked, each as the words themselves: the server finds them in the note it keeps. */
const marks = z.strictObject({ gameWords: z.array(text(600)).max(MARKED_SPANS_MAX).default([]), othersWords: z.array(text(600)).max(MARKED_SPANS_MAX).default([]) });
const picture = z.strictObject({ at: text(PICTURE_POINTER_MAX).default(''), file: text(PICTURE_POINTER_MAX).default('') });

export const AnswerInput = z.strictObject({ text: text(EVIDENCE_TEXT_MAX), marks: marks.optional(), picture: picture.optional() });
export const CorrectionInput = AnswerInput;

export const MarkInput = z.strictObject({
    itemId: z.string().max(64),
    /** The exact words of the note the mark rests on. */
    quote: text(600),
    move: z.enum(GAME_MOVE_CODES as unknown as [string, ...string[]]),
    slots: z.record(z.string().max(16), z.strictObject({ name: text(ROLE_NAME_MAX), kind: z.enum(GAME_ROLE_KINDS) })).default({}),
    /** A figure: its unit and how many times it was seen are asked, and refused by name when missing. */
    number: z.strictObject({ value: z.number(), unit: text(40).optional(), samples: z.int().optional(), platform: text(80).optional() }).optional(),
    ownReading: z.boolean().default(false),
});

export const DecideInput = z.strictObject({ decision: z.enum(['KEPT', 'REJECTED']) });

export const ExperimentInput = z.strictObject({
    question: text(400),
    steps: z.array(text(400)).min(1).max(20),
    /** What followed, each time: three notes. */
    tries: z.array(text(EVIDENCE_TEXT_MAX)).length(EXPERIMENT_TRIES),
    /** The day the tries were made, as the author's own clock has it; today in UTC when not given. */
    on: day.optional(),
});

export const WebNoteInput = z.strictObject({
    address: z.string().max(2000),
    readOn: day,
    words: text(EVIDENCE_TEXT_MAX),
    quote: text(400).optional(),
});

export { ASK_TEXT_MAX };
