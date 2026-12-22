/**
 * A workspace's long model jobs in flight (audit A-67, second review): its sources being read, its research runs and
 * its stress tests, QUEUED or RUNNING and not stale, counted together. No authorization here: the dispatchers ask
 * permission first, then `assertLongJobRoom` (usecases/long-jobs.ts) takes the lock and asks the count.
 *
 * The count is NOT a Prisma `count` in the caller's transaction: there a collaborator sees only its granted books' rows
 * (the RESTRICTIVE `book_scope` on all three tables), so a co-author would be held to the bound by its own books alone.
 * The SECURITY DEFINER function `long_jobs_in_flight` (migration 20261223150000) counts the bound workspace's rows in
 * this same transaction (no second pooled connection while the workspace's lock is held), answers one integer, and
 * refuses any workspace but the bound one.
 */
import type { Prisma } from '@prisma/client';
import { STALE_RUN_MS } from '@/lib/research/vocabulary';
import { STALE_INGEST_MS } from '@/lib/sources/vocabulary';
import { STALE_STRESS_TEST_MS } from '@/lib/stress-test/vocabulary';

type Db = Prisma.TransactionClient;

/** Each kind's stale edge at `now`: a live row with no sign of life since its edge is lost (its own rule). */
export function longJobEdges(now: Date): { sourceSince: Date; researchSince: Date; stressSince: Date } {
    return {
        sourceSince: new Date(now.getTime() - STALE_INGEST_MS),
        researchSince: new Date(now.getTime() - STALE_RUN_MS),
        stressSince: new Date(now.getTime() - STALE_STRESS_TEST_MS),
    };
}

export const LongJobRepository = {
    /**
     * Serialises a workspace's long-job dispatches, every kind's, so two at once cannot both find room under
     * `LONG_JOBS_IN_FLIGHT_MAX`. Taken after the dispatched thing's own lock (a source's, a brief's, a book's stress
     * test lock) and before its row is written and audited; nothing taken after it but the row locks of its writes and
     * the audit lock, so no cycle can form through it.
     */
    async lockWorkspace(db: Db, workspaceId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'long-jobs:' + workspaceId}))`;
    },

    /** The workspace's long jobs in flight at `now`, every book's and every kind's, whoever dispatched them. */
    async countInFlight(db: Db, workspaceId: string, now: Date): Promise<number> {
        const { sourceSince, researchSince, stressSince } = longJobEdges(now);
        const [row] = await db.$queryRaw<Array<{ n: number }>>`
            SELECT long_jobs_in_flight(${workspaceId}, ${sourceSince}::timestamp, ${researchSince}::timestamp, ${stressSince}::timestamp) AS "n"`;
        return Number(row.n);
    },
};
