/**
 * THE EVIDENCE ROOM (Phase 17.1; D82): the one way into the tables that hold what an author recorded of a studied game.
 *
 * TWO LOCKS. Every `Evidence…` table carries `workspace_isolation` like any other, and beside it a RESTRICTIVE policy,
 * `evidence_room`, that passes only when the transaction setting `app.evidence_room` is `open`, OR the role is not
 * `app_user`. `runInEvidenceRoom` is THE ONLY SETTER: it wraps `runInWorkspaceContext` and opens the room first, so a
 * design-room query that names one of these tables by mistake, from an ordinary workspace transaction, reads zero rows
 * and can write none. (Without the second term a purge by the tables' owner would see no rows either.)
 *
 * WHAT THE LOCK DOES NOT BIND: a query through `runWithoutRls` or the plain client goes past it, as past every policy.
 * So the import guard counts those as reaching the room
 * (`tests/guards/evidence-room-stays-off-the-design-model-path.test.ts`): the guard is the main proof, the lock the
 * backstop, and neither ships alone.
 *
 * THE ROOM IS A LOGICAL WALL, and is said to be one: the same PostgreSQL, its own key a study (`seal.ts`), and no routine
 * backup. Nothing here calls it a separate store.
 *
 * LEFT OUT OF EVERY COPY: the local backup and the pre-migration dump (`EVIDENCE_DUMP_EXCLUDE`, below, for 11.6's
 * `BACKUP_EXCLUDED` to read; the hosted backup, `deploy/backup/backup.sh`, and the Mac Mini's pre-migration dump,
 * `deploy/vm-apply/remote.sh`, spell the same flag, held equal by `tests/unit/deploy/deploy-scripts.test.ts`), the
 * workspace export, the bible bundle, the project text folder, word search, the vector store and any sync. "Evidence
 * is never backed up or copied off this computer." (the About tab, owner 2026-12-30.) Going back to a dump loses
 * every study, and a restore must say so first.
 */
import { runInWorkspaceContext, type PrismaTx, type WorkspaceScope } from '@/lib/db/rls-middleware';

/** Every table of the room. Each name starts `Evidence`, which is what the dump's pattern matches. */
export const EVIDENCE_TABLES = ['EvidenceStudy', 'EvidenceDeclaration', 'EvidenceUnit', 'EvidenceItem', 'EvidenceClaim', 'EvidenceCitation', 'EvidenceRun', 'EvidenceKey', 'EvidenceSession', 'EvidenceAsk'] as const;
export type EvidenceTable = (typeof EVIDENCE_TABLES)[number];

/**
 * THE ONE pg_dump SPELLING THAT WORKS. `'Evidence*'` is folded to lower case, and `'"Evidence*"'` takes the star as a
 * letter: both match nothing, print no error and put the evidence in the dump. This one keeps the tables' structure
 * and leaves their rows out. `tests/integration/evidence-room.test.ts` takes a dump each way and looks for a planted
 * row. A backup's row counts leave the same tables out (`isEvidenceTable`). `EVIDENCE_DUMP_EXCLUDE` is ONE argument of an
 * argv array, as `spawn` takes it: through a shell, its quotes are taken away and its star is a file pattern.
 */
export const EVIDENCE_DUMP_PATTERN = '"Evidence"*';
export const EVIDENCE_DUMP_EXCLUDE = `--exclude-table-data=${EVIDENCE_DUMP_PATTERN}`;

/** Whether a table's rows are left out of every backup and its counts. */
export const isEvidenceTable = (table: string): boolean => table.startsWith('Evidence');

declare const inRoom: unique symbol;
/** A transaction with the room open. The evidence repository takes nothing else, so `tsc` refuses an ordinary one. */
export type EvidenceTx = PrismaTx & { readonly [inRoom]: true };

/**
 * Run `callback` in the workspace's context with the evidence room open. For the usecases of a study and for nothing
 * else: every caller is on the guard's census.
 */
export async function runInEvidenceRoom<T>(ctx: WorkspaceScope, callback: (db: EvidenceTx) => Promise<T>, options: { timeout?: number } = {}): Promise<T> {
    return runInWorkspaceContext(
        ctx,
        async (db) => {
            await db.$executeRaw`SELECT set_config('app.evidence_room', 'open', true)`;
            return callback(db as EvidenceTx);
        },
        options,
    );
}
