/**
 * The study routes' request shapes (Phase 17.1). Strict: an unknown member is a 400, and no free text unlocks anything.
 * Lengths are bounded before anything is sanitised; what a text may be is `src/lib/game/evidence/storage.ts`'s to say.
 */
import { z } from 'zod';
import { STUDY_BASES } from '@/lib/game/evidence/rights';
import { declarationDetailsInput, studyDetailsInput } from '@/lib/game/evidence/storage';
import { RIGHTS_HOLDERS, STUDY_COUNTRIES, STUDY_MODES, TARGET_ANSWERS, TERMS_ANSWERS } from '@/lib/game/evidence/vocabulary';

export const GameStudyInput = z.strictObject({
    ...studyDetailsInput.shape,
    basis: z.enum(STUDY_BASES),
    mode: z.enum(STUDY_MODES),
});

/**
 * What the author declares. A play study needs the first two and the country; a study of files needs every answer
 * (`DECLARATION_INCOMPLETE` otherwise), and may state the rest in `details`.
 */
export const GameStudyDeclarationInput = z.strictObject({
    lawfulCopy: z.boolean(),
    noDuty: z.boolean(),
    country: z.enum(STUDY_COUNTRIES),
    rightsHolder: z.enum(RIGHTS_HOLDERS).optional(),
    protection: z.enum(TARGET_ANSWERS).optional(),
    antiCheat: z.enum(TARGET_ANSWERS).optional(),
    online: z.enum(TARGET_ANSWERS).optional(),
    termsBarAnalysis: z.enum(TERMS_ANSWERS).optional(),
    details: declarationDetailsInput.optional(),
});
