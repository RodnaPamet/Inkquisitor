/**
 * THE SLOT FOR CHECKPOINTS (Phase 13.2; filled by 13.3, D78): what a run asks of whoever keeps the copies, and nothing of
 * how one is kept. The tool host puts the store of `checkpoint/` here (`src/app-layer/tool-host/checkpoints.ts`), a test
 * its own.
 *
 *   measure     when a change is planned: what a copy would hold. The author is shown it and says yes to it
 *   take        once they said yes: the copy, checked, before anything is sent
 *   stillHeld   right before the tool is asked: are the files of the plan still the ones that were copied?
 *   finish      right after it, whatever came of it: what changed meanwhile, and whether anything was sent at all
 *   resume      before anything at all is done to a project: a rollback that was cut off is ended first
 *
 * WITHOUT ONE (`null`), or when `measure` or `take` refuses, A WRITE THAT NEEDS A COPY IS NOT MADE. The database holds the
 * same rule for whoever writes (`AgentToolCall_change_has_checkpoint`), and since 13.3 that the copy named is a row.
 */
import type { BatchSeen, CheckpointRefused } from './checkpoint-view';
import type { OpenEditor } from './checkpoint/store';
import type { ProjectPath, Tool } from './contract';

/** One linked project, where its folder really is, and where its copies go. */
export interface CheckpointPlace {
    workspaceId: string;
    bookId: string;
    projectLinkId: string;
    tool: Tool;
    /** The project's folder, as the host opened it. */
    projectRoot: string;
    /** The folder the author chose for the copies; null: the app's own data. */
    checkpointRoot: string | null;
    /** The author trusts the project's files: what Git is sure to hold may stay in it, under a mark of ours. */
    filesTrusted: boolean;
}

export interface CheckpointRequest extends CheckpointPlace {
    runId: string;
    toolCallId: string;
    /** Every file the plan says it would write. */
    writes: readonly ProjectPath[];
    /** The most it may hold: what the author said yes to. */
    confirmedBytes: number;
    /** The open editor, asked for unsaved work first. */
    editor: OpenEditor | null;
}

/** A refusal names files and numbers for the author. Its codes may be logged; the rest never is. */
export type OrRefused<T> = ({ ok: true } & T) | { ok: false; refused: CheckpointRefused };
export type CheckpointMeasured = OrRefused<{ files: number; bytes: number }>;
export type CheckpointTaken = OrRefused<{ checkpointId: string }>;

export interface CheckpointStore {
    measure(at: CheckpointPlace, signal: AbortSignal): Promise<CheckpointMeasured>;
    /** A refusal blocks the batch: the run stops CHECKPOINT_FAILED and nothing was changed. */
    take(request: CheckpointRequest, signal: AbortSignal): Promise<CheckpointTaken>;
    stillHeld(at: CheckpointPlace, checkpointId: string): Promise<OrRefused<{ moved: string[] }>>;
    finish(at: CheckpointPlace, checkpointId: string, sent: boolean): Promise<OrRefused<{ seen: BatchSeen }>>;
    /** False: it could not be ended, and nothing may be done to the project. */
    resume(at: CheckpointPlace): Promise<boolean>;
}
