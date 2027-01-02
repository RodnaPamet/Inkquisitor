/**
 * THE ROLE-FIELDS TABLE, READ ALONE (Phase 8.4b; D59, D62): the template fields a story plan needs filled on the element
 * bound to a role of each kind, which the PATTERNS question generator asks when they are empty (rule 5). The same file
 * `relations.ts` loads and checks; read here with the codes alone, because the interview's path must not reach the
 * vocabulary's words (`tests/guards/catalogue-text-off-author-path.test.ts`), which `relations.ts` holds.
 * `tests/unit/patterns/role-fields.test.ts` holds this reading equal to `TABLES['role-fields']` and its review state to
 * `tableReview('role-fields')`.
 *
 * Pure and client-safe. Production asks no question from it while the owner has not reviewed it (D62).
 */
import { z } from 'zod';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import roleFieldsRaw from './relations/role-fields.json';
import { tableContentHash } from './table-hash';
import { ROLE_KINDS, type RoleKind } from './vocabulary';

const file = z
    .object({
        table: z.literal('role-fields'),
        version: z.literal(1),
        provenance: z.string(),
        reviewedAt: z.string().nullable(),
        reviewedBy: z.string().nullable(),
        reviewedHash: z.string().nullable(),
        rows: z.array(z.object({ kind: z.enum(ROLE_KINDS), fields: z.array(z.string()).min(1), reason: z.string() }).strict()).min(1),
    })
    .passthrough();

const parsed = file.parse(roleFieldsRaw);

/** The fields a role of each kind needs of its element. */
const FIELDS: ReadonlyMap<RoleKind, readonly string[]> = new Map(parsed.rows.map((r) => [r.kind, Object.freeze([...r.fields])] as const));

/** The template fields a role of `kind` needs of the element bound to it (none for a kind the table does not list). */
export function roleFieldsOf(kind: string): readonly string[] {
    return FIELDS.get(kind as RoleKind) ?? [];
}

/** Whether the owner reviewed exactly this table as it stands (every review field set, the hash the content's own). */
export function roleFieldsReviewed(owner: string | null = LAUNCH_RECORD_OWNER): boolean {
    const recorded = parsed.reviewedAt !== null && parsed.reviewedBy !== null && parsed.reviewedHash !== null && parsed.reviewedBy === owner;
    return recorded && parsed.reviewedHash === tableContentHash(parsed);
}
