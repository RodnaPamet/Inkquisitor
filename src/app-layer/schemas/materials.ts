/**
 * Request shapes for the materials API (Phase 6.3, D40). Every object is `.strict()`. Text bounds here are
 * generous ceilings on what is READ; the stored value is bounded after sanitising (`src/lib/materials/storage.ts`).
 */
import { z } from 'zod';
import { MATERIAL_ANSWER_MAX_CHARS, MATERIAL_ITEM_MAX_CHARS, QUERY_AGENT_NAME_MAX_CHARS, QUERY_PERSONAL_LINE_MAX_CHARS } from '@/lib/materials/vocabulary';
// A version number that reaches an Int column is bounded to PostgreSQL's integer, or an out-of-range one is a P2020 500
// rather than a 400 (A-74): the bible's own bounds.
import { BaseVersionInput, VersionNumberParam } from './bible';

const QUESTION_KEY = /^[a-z][a-z_]{0,39}$/;

/** Answers to a material's (or the bio's) questions, saved together; an empty text clears an answer. */
export const MaterialAnswersInput = z
    .object({
        answers: z
            .array(z.object({ key: z.string().regex(QUESTION_KEY), text: z.string().max(MATERIAL_ANSWER_MAX_CHARS * 2) }).strict())
            .min(1)
            .max(10),
    })
    .strict();

/** A draft, at most for the "at most" the page showed (4.3's confirmation). */
export const MaterialDraftInput = z.object({ confirmWorstCaseMicroUsd: z.number().int().min(0).max(1_000_000_000).optional() }).strict();

/** The author's edit of a version (`baseVersion`), its items as they now stand (`src/lib/materials/edit.ts`). */
export const MaterialEditInput = z
    .object({
        baseVersion: BaseVersionInput,
        items: z
            .array(
                z
                    .object({
                        id: z.string().regex(/^s[1-9][0-9]{0,5}$/).optional(),
                        text: z.string().max(MATERIAL_ITEM_MAX_CHARS * 2),
                        para: z.boolean().optional(),
                    })
                    .strict(),
            )
            .max(60),
    })
    .strict();

/** A versions page: `?before=<versionNumber>`. */
export const MaterialVersionsQuery = z.object({ before: VersionNumberParam.optional() }).strict();

export const QueryVariantCreateInput = z
    .object({ agentName: z.string().max(QUERY_AGENT_NAME_MAX_CHARS * 2), personalLine: z.string().max(QUERY_PERSONAL_LINE_MAX_CHARS * 2) })
    .strict();

export const QueryVariantUpdateInput = z
    .object({
        expectedVersion: BaseVersionInput,
        agentName: z.string().max(QUERY_AGENT_NAME_MAX_CHARS * 2),
        personalLine: z.string().max(QUERY_PERSONAL_LINE_MAX_CHARS * 2),
        /** Move the variant onto the query letter's newest version. */
        rebase: z.boolean().optional(),
    })
    .strict();
