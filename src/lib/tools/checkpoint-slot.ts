/**
 * THE SLOT FOR CHECKPOINTS (Phase 13.2; filled by 13.3, D78). What the broker needs from a checkpoint store, and nothing
 * of how one works: a copy that stands before the first change, named by an id the call then carries.
 *
 * UNTIL A STORE IS PUT HERE (`null`), A WRITE THAT NEEDS ONE IS REFUSED `CHECKPOINT_REQUIRED` when it is planned: the
 * author is not asked to approve what could not go on. The database holds the same rule for whoever writes
 * (`AgentToolCall_change_has_checkpoint`).
 */
import type { ProjectPath } from './contract';

export interface CheckpointRequest {
    workspaceId: string;
    bookId: string;
    projectLinkId: string;
    runId: string;
    toolCallId: string;
    /** The project's folder, as the host opened it. */
    projectRoot: string;
    /** Every file the plan says it would write. */
    writes: readonly ProjectPath[];
}

export type CheckpointTaken = { ok: true; checkpointId: string } | { ok: false; /** A code, never a path. */ reason: string };

export interface CheckpointStore {
    /** Take one and prove it. A refusal blocks the batch: the run stops CHECKPOINT_FAILED and nothing was changed. */
    take(request: CheckpointRequest, signal: AbortSignal): Promise<CheckpointTaken>;
}
