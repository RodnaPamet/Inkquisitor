/**
 * Request shapes of a game's milestones (12.9). Strict: an unknown member is refused. The title is bounded RAW here (at
 * most `RAW_INPUT_FACTOR` times what is stored), before it is sanitised.
 */
import { z } from 'zod';
import { RAW_INPUT_FACTOR } from '@/lib/bible/field-values';
import { GAME_STAGES, MILESTONE_TITLE_MAX } from '@/lib/game/readiness/vocabulary';

export const MilestoneInput = z
    .object({
        stage: z.enum(GAME_STAGES),
        title: z.string().min(1).max(MILESTONE_TITLE_MAX * RAW_INPUT_FACTOR),
    })
    .strict();
