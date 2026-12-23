/**
 * ONE WORKSPACE'S FAILURE IS THAT WORKSPACE'S (Phase 4.H-a).
 *
 * A job that serves every workspace (the minutely fact-layer dispatcher, the
 * nightly continuity dispatcher) runs each workspace's part in that
 * workspace's own context. Before 4.H-a a throw there — most plainly a
 * workspace whose data key cannot be unwrapped, which fails before its
 * transaction opens — ended the whole job, so one broken workspace stopped
 * extraction, embedding or the nightly check for every other.
 *
 * `servedWorkspace` runs one workspace's part and, when it throws, logs the
 * failure (ids and a code, never a message: a third party's message can quote
 * what it was given, and an AppError's is not needed), counts it in the
 * `job.workspace.skipped` metric, and returns `null` so the caller skips that
 * workspace and goes on. The job still fails for what is its own (discovery).
 *
 * Its sibling, below, is the per-workspace job's: a long or nightly job reached for a workspace deleted since it was
 * queued does nothing (`skippedDeletedWorkspace`, the audit's final review, jobs-1).
 */
import { WorkspaceKeyUnavailableError } from '@/lib/security/workspace-key-manager';
import { logger } from '@/lib/observability/logger';
import { recordJobWorkspaceSkipped } from '@/lib/observability/metrics';
import { safeErrorMeta } from '@/lib/observability/safe-error';

/** The code a skipped workspace is logged and counted under: never free text. */
export function workspaceFailureCode(err: unknown): string {
    if (err instanceof WorkspaceKeyUnavailableError) return err.code;
    const meta = safeErrorMeta(err);
    return meta.code ?? meta.name;
}

/**
 * Run one workspace's part of a multi-workspace job; on a throw, log it with
 * the ids given and a code, count it, and return null (the caller skips it).
 */
export async function servedWorkspace<T>(jobName: string, ids: { workspaceId: string } & Record<string, string>, part: () => Promise<T>): Promise<T | null> {
    try {
        return await part();
    } catch (err) {
        const code = workspaceFailureCode(err);
        logger.error('job.workspace_skipped', { component: 'jobs', job: jobName, ...ids, code });
        recordJobWorkspaceSkipped({ jobName, code });
        return null;
    }
}

/** What a job answers for a workspace deleted since it was queued (jobs-1): it ran nothing and wrote nothing. */
export const WORKSPACE_DELETED = 'WORKSPACE_DELETED' as const;

/** A per-workspace job's result when its workspace is deleted. */
export interface DeletedWorkspaceSkip {
    ran: false;
    outcome: null;
    skipped: typeof WORKSPACE_DELETED;
}

/**
 * A JOB NAMING A DELETED WORKSPACE DOES NOTHING (the audit's final review, jobs-1). Every long and nightly job
 * (`LONG_JOBS`, `NIGHTLY_JOBS`) asks `WorkspaceRepository.isLive` before anything else and, for a deleted workspace,
 * returns this: no read past that, no claim, no write (its row stays as it was queued, as when the deletion removed
 * the job), no model or embedding call. Logged with ids and the code alone. A deletion removes the workspace's queued
 * jobs, but not one on a queue it could not reach or did not know (a rollback past the release that added the long
 * and nightly queues: docs/deployment.md, "Releasing"), and those are reached later.
 */
export function skippedDeletedWorkspace(jobName: string, ids: { workspaceId: string } & Record<string, string>): DeletedWorkspaceSkip {
    logger.info('job.workspace_deleted', { component: 'jobs', job: jobName, ...ids, code: WORKSPACE_DELETED });
    return { ran: false, outcome: null, skipped: WORKSPACE_DELETED };
}
