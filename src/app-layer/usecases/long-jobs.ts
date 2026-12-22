/**
 * THE WORKSPACE'S LONG-JOB BOUND (audit A-67, second review). A source ingestion, a research run and a stress test
 * each run as one long job on the long-job queue (`LONG_JOB_QUEUE_NAME`, `LONG_JOB_CONCURRENCY` slots). Each of the
 * three dispatchers (`dispatchIngestion`, `dispatchResearchRun`, `startStressTest`) asks `assertLongJobRoom` in its
 * writing transaction, after its own checks and before it writes or audits: the workspace's long-job lock, then the
 * count of its long jobs in flight, every kind and every book together, outside the requester's book scope; at
 * `LONG_JOBS_IN_FLIGHT_MAX` the dispatch is 409 `LONG_JOBS_IN_FLIGHT` (`max` in the details) and nothing is written.
 * The bound is below the slots, so no one workspace can hold every long slot, whoever in it dispatches.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { LONG_JOBS_IN_FLIGHT_MAX } from '@/app-layer/jobs/types';
import { LongJobRepository } from '@/app-layer/repositories/long-job.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError } from '@/lib/errors/types';

/** Refuse a long-job dispatch while the workspace holds `LONG_JOBS_IN_FLIGHT_MAX` of them (the header). */
export async function assertLongJobRoom(db: PrismaTx, ctx: WorkspaceRequestContext, now: Date = new Date()): Promise<void> {
    await LongJobRepository.lockWorkspace(db, ctx.workspaceId);
    const live = await LongJobRepository.countInFlight(db, ctx.workspaceId, now);
    if (live >= LONG_JOBS_IN_FLIGHT_MAX) {
        throw new ConflictError('This workspace has as many long tasks under way as it can run at once; wait for one to finish.', {
            reason: 'LONG_JOBS_IN_FLIGHT',
            max: LONG_JOBS_IN_FLIGHT_MAX,
        });
    }
}
