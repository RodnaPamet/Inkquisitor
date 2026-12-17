/**
 * THE OPERATIONS PAGE'S WIRE TYPES (owner decisions, 2026-12-17). Client-safe: no server import, no env.
 *
 * The page switches the nightly Injection red-team workflow (`.github/workflows/injection-redteam.yml`) on and off
 * by setting the repository variable it reads, and lists its last runs. The server's GitHub module
 * (`./github-variables.ts`) produces these shapes; the usecase (`src/app-layer/usecases/operations.ts`) returns them.
 */

/**
 * Why the page could not read or change the switch, or list the runs; each is worded on the page
 * (`operations.redteam.failure`). The first four are GitHub's; SWITCH_BUSY (409) is another change of the switch
 * holding its lock past the wait, LOCK_UNAVAILABLE (503) the lock's store failing.
 */
export const OPERATIONS_FAILURES = [
    'TOKEN_NOT_CONFIGURED',
    'GITHUB_UNAUTHORIZED',
    'GITHUB_FORBIDDEN',
    'GITHUB_UNAVAILABLE',
    'SWITCH_BUSY',
    'LOCK_UNAVAILABLE',
] as const;
export type OperationsFailure = (typeof OPERATIONS_FAILURES)[number];

export function isOperationsFailure(v: unknown): v is OperationsFailure {
    return typeof v === 'string' && (OPERATIONS_FAILURES as readonly string[]).includes(v);
}

/** One run of the workflow, as GitHub states it (each string validated: lowercase words, or null). */
export interface WorkflowRunView {
    /** `schedule`, `workflow_dispatch`, … */
    event: string;
    /** `queued`, `in_progress`, `completed`, … */
    status: string | null;
    /** `success`, `failure`, `cancelled`, `skipped`, … (null until the run completes). */
    conclusion: string | null;
    /** ISO 8601. */
    createdAt: string;
    /** The run's page on github.com, only when it is this repository's; else null. */
    htmlUrl: string | null;
}

export interface InjectionRedteamView {
    /** The nightly runs only while the repository variable is exactly `true`. */
    enabled: boolean;
    /** The workflow's newest runs, newest first (at most five); empty when they could not be read (`runsFailure`). */
    runs: WorkflowRunView[];
    /** Why the runs could not be listed, or null. A runs failure never fails the switch's own answer. */
    runsFailure: OperationsFailure | null;
}

/** What a run's event is shown as. */
export type RunEventLabel = 'SCHEDULE' | 'DISPATCH' | 'OTHER';
/** What a run's state is shown as. */
export type RunOutcomeLabel = 'QUEUED' | 'IN_PROGRESS' | 'SUCCESS' | 'FAILURE' | 'CANCELLED' | 'SKIPPED' | 'OTHER';

export function runEventLabel(run: Pick<WorkflowRunView, 'event'>): RunEventLabel {
    if (run.event === 'schedule') return 'SCHEDULE';
    if (run.event === 'workflow_dispatch') return 'DISPATCH';
    return 'OTHER';
}

export function runOutcomeLabel(run: Pick<WorkflowRunView, 'status' | 'conclusion'>): RunOutcomeLabel {
    if (run.status !== 'completed') {
        if (run.status === 'queued' || run.status === 'waiting' || run.status === 'pending' || run.status === 'requested') return 'QUEUED';
        if (run.status === 'in_progress') return 'IN_PROGRESS';
        return 'OTHER';
    }
    switch (run.conclusion) {
        case 'success':
            return 'SUCCESS';
        case 'failure':
        case 'timed_out':
        case 'startup_failure':
            return 'FAILURE';
        case 'cancelled':
            return 'CANCELLED';
        case 'skipped':
            return 'SKIPPED';
        default:
            return 'OTHER';
    }
}
