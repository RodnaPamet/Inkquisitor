/**
 * Request shapes for the Continuity API (Phase 4.2, D28). Every object is
 * `.strict()`. They bound the RAW input (at most `RAW_INPUT_FACTOR` times the
 * stored bound); the usecases sanitise every value before anything is stored.
 */
import { z } from 'zod';
import { ALL_THREAD_STATES, THREAD_DROP_REASON_MAX, THREAD_KINDS, THREAD_NOTE_MAX, THREAD_TITLE_MAX } from '@/lib/continuity/vocabulary';

const RAW = 4;
const id = z.string().min(1).max(64);
const baseVersion = z.number().int().min(1).max(2_147_483_647);

export const ContinuityThreadInput = z
    .object({
        kind: z.enum(THREAD_KINDS),
        title: z.string().min(1).max(THREAD_TITLE_MAX * RAW),
        note: z.string().max(THREAD_NOTE_MAX * RAW).nullable().optional(),
        state: z.enum(ALL_THREAD_STATES).optional(),
        /** Phase 6.1 (D38): why it is dropped on purpose — required with state DROPPED, refused with any other. */
        dropReason: z.string().max(THREAD_DROP_REASON_MAX * RAW).nullable().optional(),
        subjectElementId: id.nullable().optional(),
    })
    .strict();

export const ContinuityThreadUpdateInput = z
    .object({
        baseVersion,
        title: z.string().min(1).max(THREAD_TITLE_MAX * RAW).optional(),
        note: z.string().max(THREAD_NOTE_MAX * RAW).nullable().optional(),
        state: z.enum(ALL_THREAD_STATES).optional(),
        /** Phase 6.1 (D38): why it is dropped on purpose (a thread moved into DROPPED needs one); omitted keeps the stored one. */
        dropReason: z.string().max(THREAD_DROP_REASON_MAX * RAW).nullable().optional(),
        subjectElementId: id.nullable().optional(),
    })
    .strict();

export const ThreadProposalDecisionInput = z.object({ decision: z.enum(['ACCEPT', 'REJECT']) }).strict();

/** D35 addendum A: a book's continuity settings, replaced whole (`bible.edit`). */
export const ContinuitySettingsInput = z.object({ deepReadsDraft: z.boolean() }).strict();

/**
 * Reasoning roadmap I4.H: dismiss one subject's explanation ("Why these facts were checked together"). The subject is
 * its order key (`KIND:elementId`), the shape the explanation's rows hold (CHECK); the content key is the one the page
 * gave the explanation the author read, so a dismissal never reaches one a night has written since.
 */
export const ContinuityExplanationDismissInput = z
    .object({
        subjectKey: z
            .string()
            .max(120)
            .regex(/^[A-Z][A-Z_]*:[A-Za-z0-9_-]{1,64}$/),
        contentKey: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .strict();
