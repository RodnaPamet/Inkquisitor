/**
 * The layout's request shapes (Phase 14.3). Strict: an unknown member is a 400. An author sends what is theirs, the rows, the
 * rules, the pins and the seed; where code puts things, the hashes and what a tool proposed are never taken from a request.
 */
import { z } from 'zod';
import { layoutMarkerSchema, layoutPieceSchema, layoutRuleSchema } from '@/lib/game/layout/schema';
import { LAYOUT_MARKERS_MAX, LAYOUT_PIECES_MAX, LAYOUT_RULES_MAX } from '@/lib/game/layout/limits';
import { COMMANDS } from '@/lib/tools/catalogue';
import { inkIdSchema } from '@/lib/tools/ink-id';

/** The number the page read; 0 for a level with no layout yet. */
const baseNumber = z.int().min(0).max(2_147_483_647);
const code = { solved: true, proposedPin: true } as const;

export const LayoutSaveInput = z.strictObject({
    baseNumber,
    seed: z.int().min(0).max(2_147_483_647),
    pieces: z.array(layoutPieceSchema.omit(code)).max(LAYOUT_PIECES_MAX),
    markers: z.array(layoutMarkerSchema.omit(code)).max(LAYOUT_MARKERS_MAX),
    rules: z.array(layoutRuleSchema).max(LAYOUT_RULES_MAX),
});

export const LayoutStartInput = z.strictObject({
    baseNumber,
    /** For this layout alone, when the entry holds no size a room can be made of. Never written to the bible. */
    size: z.strictObject({ width: z.number(), length: z.number(), height: z.number() }).optional(),
});

export const LayoutPinInput = z.strictObject({ baseNumber, id: inkIdSchema, decision: z.enum(['ACCEPT', 'REJECT']) });

/** Build this very layout, in the linked folder of this project (14.3). The answers are for what somebody moved by hand. */
export const LevelBuildInput = z.strictObject({ projectLinkId: z.string().min(1).max(64), ...COMMANDS['level.greybox'].args.shape });
