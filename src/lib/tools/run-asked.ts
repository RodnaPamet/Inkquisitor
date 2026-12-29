/**
 * WHAT THE AUTHOR ASKED A RUN FOR (Phase 14.3), as it is stored with the run: ids, codes and a yes or no, and no word of
 * anybody's. A run without one is a trial, whose plan is code's own. Client-safe.
 */
import { z } from 'zod';
import { COMMANDS } from './catalogue';
import { inkIdSchema } from './ink-id';

export const runAskedSchema = z.strictObject({
    do: z.literal('GREYBOX'),
    levelId: inkIdSchema,
    ...COMMANDS['level.greybox'].args.shape,
});
export type RunAsked = z.infer<typeof runAskedSchema>;
