/**
 * WHAT THE AUTHOR ASKED A RUN FOR (Phase 14.3), as it is stored with the run: ids, codes, figures and a yes or no, and no
 * word of anybody's. A run without one is a trial, whose plan is code's own. Client-safe.
 */
import { z } from 'zod';
import { COMMANDS } from './catalogue';
import { inkIdSchema } from './ink-id';

export const runAskedSchema = z.discriminatedUnion('do', [
    /** The grey shape of a level, from one layout. */
    z.strictObject({ do: z.literal('GREYBOX'), levelId: inkIdSchema, ...COMMANDS['level.greybox'].args.shape }),
    /** One version of an asset made ready for the engines it is for (14.4). */
    z.strictObject({ do: z.literal('PREPARE'), assetId: inkIdSchema, ...COMMANDS['asset.prepare'].args.shape }),
]);
export type RunAsked = z.infer<typeof runAskedSchema>;
export type AskedFor<D extends RunAsked['do']> = Extract<RunAsked, { do: D }>;
