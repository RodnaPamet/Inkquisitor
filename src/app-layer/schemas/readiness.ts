/**
 * Request shapes for the readiness API (Phase 6.1, D38). Every object is `.strict()`.
 */
import { z } from 'zod';
import { PUBLISHING_PATHS } from '@/lib/readiness/vocabulary';

/** The book's publishing path, replaced whole (`bible.edit`): a path, or null to show both final checklists. */
export const PublishingPathInput = z.object({ path: z.enum(PUBLISHING_PATHS).nullable() }).strict();
