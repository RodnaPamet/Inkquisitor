/** The economy's one request (12.7), strict: how many times a round a thing that is won, met or finished pays. */
import { z } from 'zod';
import { ECONOMY_TIMES_MAX } from '@/lib/game/economy/vocabulary';

export const EconomyInput = z.strictObject({ times: z.int().min(1).max(ECONOMY_TIMES_MAX) });
