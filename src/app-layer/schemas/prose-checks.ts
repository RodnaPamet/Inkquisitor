/**
 * Request shapes for the prose-check API (Phase 5.2, D34). Every object is
 * `.strict()` and bounded; a rule id must be one of the rules.
 */
import { z } from 'zod';
import { PARTS_PER_MANUSCRIPT_MAX } from '@/lib/manuscript/vocabulary';
import { OPT_IN_RULE_IDS, PROSE_RULE_IDS, TOGGLEABLE_RULE_IDS } from '@/lib/prose-checks/vocabulary';

const id = z.string().min(1).max(64);

export const ProseFindingIdParam = id;

/** Dismiss one note (it stays dismissed while its sentence is unchanged). */
export const DismissProseFindingInput = z.object({ findingId: id }).strict();

/**
 * The book's settings, replaced whole: the inclusive-language switch, the rules turned off and the opt-in rules turned
 * on (5.H-b review). `rulesOn` names opt-in rules only; an opt-in rule in `rulesOff` is ignored (it is off unless on).
 */
export const ProseCheckSettingsInput = z
    .object({
        alexEnabled: z.boolean(),
        rulesOff: z
            .array(z.enum(PROSE_RULE_IDS))
            .max(PROSE_RULE_IDS.length)
            .refine((ids) => ids.every((r) => TOGGLEABLE_RULE_IDS.includes(r)), { message: 'the inclusive-language check has its own switch' }),
        rulesOn: z
            .array(z.enum(PROSE_RULE_IDS))
            .max(PROSE_RULE_IDS.length)
            .refine((ids) => ids.every((r) => OPT_IN_RULE_IDS.includes(r)), { message: 'only an opt-in rule is turned on' }),
    })
    .strict();

/** The parts a part-scoped style sheet covers, replaced whole (the D37 addendum A): ids, bounded by the parts a manuscript holds. */
export const StyleSheetPartsInput = z
    .object({ partIds: z.array(id).max(PARTS_PER_MANUSCRIPT_MAX) })
    .strict();
