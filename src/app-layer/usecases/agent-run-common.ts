/**
 * What the two halves of a run share (Phase 13.2, D77): the request side, where the author links a folder, reads a run
 * and decides (`game-projects.ts`, `agent-runs.ts`), and the host's side, which plans, sends and settles
 * (`tool-call-steps.ts`). Every function here runs inside a transaction its caller opened, under the project's lock.
 *
 * A RUN THAT CAN GO NOWHERE IS SETTLED BY WHOEVER COMES NEXT (`settleProject`): nobody is told when a computer is
 * switched off. A run whose worker went silent ends CLAIM_EXPIRED, and what that worker had sent is UNKNOWN, never
 * "failed": the tool may have done it. An approval nobody used in time is refused and its plan is offered again as a new
 * call, which needs a new yes.
 *
 * AUDIT LAST: these functions change rows and hand back what is to be recorded (`Trail`); the caller writes it at the
 * end of its transaction (`writeTrail`), because the audit lock is held to the commit.
 */
import { env } from '@/env';
import { logEvent, type AuditContext, type AuditEventPayload } from '@/app-layer/events/audit';
import { AgentRunRepository, AgentToolCallRepository, ProjectCheckpointRepository, ToolApprovalRepository, ToolLocks, type AgentRunRow, type AgentToolCallRow, type ProjectCheckpointRow } from '@/app-layer/repositories/tools.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError } from '@/lib/errors/types';
import { toolsOffered } from '@/lib/game/tools-offered';
import { refusedBy, rollbackNoteIn, type CheckpointRefused, type RollbackNote } from '@/lib/tools/checkpoint-view';
import { commandSha256, planText, sha256Of } from '@/lib/tools/command';
import { dryRunSchema, type Command, type DryRun, type ReadBack, type Sha256 } from '@/lib/tools/contract';
import { APPROVAL_LIFETIME_MS, isHeldRun, isLiveRun, LIVE_RUN_STATUSES, STALE_RUN_MS, type EngineRefusal, type RollbackState, type RunStatus, type RunStopReason } from '@/lib/tools/run-vocabulary';
import { toolJsonForStorage } from '@/lib/tools/storage';

export type Trail = AuditEventPayload[];

/**
 * What a change leaves behind beside its call, in the transaction that settles it, once it was read back (14.3: a level's
 * receipt). Under the locks of the project and the run. It hands back what is to be recorded.
 */
export type Landing = (db: PrismaTx, call: { workspaceId: string; bookId: string; projectLinkId: string; toolCallId: string; back: ReadBack }) => Promise<Trail>;

/** The same for a look that made something (14.4: an asset's new version), in the transaction that settles it. It throws where nothing may be kept, and then nothing is. */
export type LookLanding = (db: PrismaTx, call: { workspaceId: string; bookId: string; requestedById: string | null }) => Promise<Trail>;

export async function writeTrail(db: PrismaTx, ctx: AuditContext, trail: Trail, actorType?: 'SYSTEM'): Promise<void> {
    for (const event of trail) await logEvent(ctx, event, { db, ...(actorType ? { actorType } : {}) });
}

export const toolsAreOffered = (): boolean => toolsOffered(env.GAME);

/** While the tools are not offered here, every page and route of them is the 404 of a page that does not exist. */
export function assertToolsOffered(): void {
    if (!toolsAreOffered()) throw new NotFoundError('Not found.');
}

const REFUSAL_WORDS: Readonly<Record<EngineRefusal, string>> = {
    RUN_IN_PROGRESS: 'A run on this project is not over yet.',
    FOLDER_LINKED_ELSEWHERE: 'That folder is linked to another game.',
    FOLDER_MISSING: 'The linked folder could not be found.',
    PLAN_CHANGED: 'This is not the plan that was shown.',
    APPROVAL_EXPIRED: 'The approval lapsed before it was used.',
    CALL_UNSETTLED: 'Nobody knows yet what an earlier change on this project did.',
    ROLLBACK_PENDING: 'The project is being put back.',
    ROLLBACK_CONFLICT: 'Some files are not as the batch left them.',
    NOTHING_TO_ROLL_BACK: 'There is no copy to go back to.',
};
/** `checkpoint`'s own reason in a call's `result`, for the author to read. */
export const refusedForStorage = (refused: CheckpointRefused): string => toolJsonForStorage({ checkpoint: refused });
export const engineRefusal = (reason: EngineRefusal, details: Record<string, unknown> = {}): ConflictError => new ConflictError(REFUSAL_WORDS[reason], { ...details, reason });

// ─── A call as it is stored ────────────────────────────────────────

type StoredPlan = { args: unknown; plan: Command['plan'] };
export const storedArgs = (c: Command): string => toolJsonForStorage({ args: c.args, plan: c.plan } satisfies StoredPlan);

/** The command a call stands for, exactly as it was planned. */
export function storedCommand(call: Pick<AgentToolCallRow, 'commandId' | 'commandVersion' | 'args'>): Command {
    const { args, plan } = JSON.parse(call.args) as StoredPlan;
    return { id: call.commandId, version: call.commandVersion, args, plan } as unknown as Command;
}
/** What an approval names. Worked out from the stored call each time, never stored beside it. */
export const callCommandSha256 = (call: Pick<AgentToolCallRow, 'commandId' | 'commandVersion' | 'args'>): Sha256 => commandSha256(storedCommand(call));
/** Whether the stored arguments are still the ones that were hashed when the plan was made (`argsSha256` is fixed by trigger). */
export const argsAsPlanned = (call: AgentToolCallRow): boolean => sha256Of(planText(storedCommand(call))) === call.argsSha256;

/** Null too for one an earlier version stored and this one cannot read: its run still opens, and it is not a plan to act on. */
export function storedDryRun(call: Pick<AgentToolCallRow, 'dryRun'>): DryRun | null {
    if (call.dryRun === null) return null;
    const read = dryRunSchema.safeParse(JSON.parse(call.dryRun));
    return read.success ? read.data : null;
}

// ─── Ending a run ──────────────────────────────────────────────────

/** What the trail says of a call: the command, its effects, and codes. */
export const callDetails = (call: Pick<AgentToolCallRow, 'runId' | 'commandId' | 'effects'>, bookId: string) => ({ bookId, runId: call.runId, commandId: call.commandId, effects: [...call.effects] });

export function refusedEvent(call: Pick<AgentToolCallRow, 'id' | 'runId' | 'commandId' | 'effects'>, bookId: string, errorCode: string): AuditEventPayload {
    return { action: 'TOOL_CALL_REFUSED', entityType: 'AgentToolCall', entityId: call.id, details: { ...callDetails(call, bookId), errorCode } };
}

/**
 * Stop a run: every plan still open is refused (none was sent), and one that WAS sent becomes UNKNOWN. False when the run
 * was no longer in a state it may be stopped from (or no longer this worker's, or not silent after all): nothing changed.
 */
export async function stopRun(
    db: PrismaTx,
    workspaceId: string,
    run: Pick<AgentRunRow, 'id' | 'bookId'>,
    stop: { reason: RunStopReason; at: Date; from?: readonly RunStatus[]; claim?: Date; silentSince?: Date; /** Why nobody knows what became of a call that was sent. */ lostCode?: string },
    trail: Trail,
): Promise<boolean> {
    const ended = await AgentRunRepository.end(db, workspaceId, run.id, { from: stop.from ?? LIVE_RUN_STATUSES, status: 'STOPPED', stopReason: stop.reason, claim: stop.claim, silentSince: stop.silentSince, at: stop.at });
    if (!ended) return false;
    const lost = await AgentToolCallRepository.loseIntended(db, workspaceId, run.id, stop.lostCode ?? 'APP_RESTARTED');
    const refused = await AgentToolCallRepository.refuseOpen(db, workspaceId, run.id, stop.reason, stop.at);
    trail.push({ action: 'AGENT_RUN_STOPPED', entityType: 'AgentRun', entityId: run.id, details: { bookId: run.bookId, reason: stop.reason, callsRefused: refused, callsUnknown: lost.length } });
    return true;
}

/**
 * The same command once more, as a new call that waits for the author. Null when the run has no room for another call.
 * `plan`: what the tool says now, where that is why it is offered again; else what it said before (the host asks again
 * before anything is sent in any case).
 */
export async function offerAgain(db: PrismaTx, workspaceId: string, run: Pick<AgentRunRow, 'id' | 'maxCalls'>, call: AgentToolCallRow, plan?: { effects: readonly string[]; dryRun: DryRun }): Promise<AgentToolCallRow | null> {
    const position = (await AgentToolCallRepository.lastPosition(db, workspaceId, run.id)) + 1;
    if (position > run.maxCalls) return null;
    return AgentToolCallRepository.create(db, workspaceId, {
        bookId: call.bookId,
        runId: call.runId,
        stepId: call.stepId,
        position,
        commandId: call.commandId,
        commandVersion: call.commandVersion,
        effects: [...(plan?.effects ?? call.effects)],
        args: storedArgs(storedCommand(call)),
        argsSha256: call.argsSha256,
        dryRun: plan ? toolJsonForStorage(plan.dryRun) : call.dryRun,
        stateSha256: plan ? plan.dryRun.stateSha256 : call.stateSha256,
        status: 'PROPOSED',
        errorCode: null,
        settledAt: null,
        checkpoint: call.checkpointFiles !== null && call.checkpointBytes !== null ? { files: call.checkpointFiles, bytes: call.checkpointBytes } : null,
    });
}

/** An approved call nobody sent in time: refused, and offered again. The run waits for the author, or stops when it has no room. */
export async function lapse(db: PrismaTx, workspaceId: string, run: AgentRunRow, call: AgentToolCallRow, at: Date, trail: Trail): Promise<void> {
    if (!(await AgentToolCallRepository.refuse(db, workspaceId, call.id, 'APPROVAL_EXPIRED', at))) return;
    trail.push(refusedEvent(call, run.bookId, 'APPROVAL_EXPIRED'));
    if (await offerAgain(db, workspaceId, run, call)) await AgentRunRepository.move(db, workspaceId, run.id, { from: ['QUEUED', 'RUNNING'], to: 'WAITING_APPROVAL', at });
    else await stopRun(db, workspaceId, run, { reason: 'APPROVAL_EXPIRED', at }, trail);
}

/** Whether `settleProject` may have something to do for this run: asked by a read, so that it opens no lock for nothing. */
export const mayNeedSettling = (run: Pick<AgentRunRow, 'status' | 'heartbeatAt'>, now: Date): boolean => run.status === 'QUEUED' || (isHeldRun(run.status) && now.getTime() - run.heartbeatAt.getTime() > STALE_RUN_MS);

/**
 * Under the project's lock (taken here): its live run as it stands, once a silent worker's run and a lapsed approval
 * (of a call, or of a rollback) are settled; null when it has none.
 */
export async function settleProject(db: PrismaTx, workspaceId: string, projectLinkId: string, at: Date, trail: Trail): Promise<AgentRunRow | null> {
    await ToolLocks.project(db, projectLinkId);
    await settleRollback(db, workspaceId, projectLinkId, at, trail);
    const run = await AgentRunRepository.liveOf(db, workspaceId, projectLinkId);
    if (!run) return null;
    await ToolLocks.run(db, run.id);
    if (isHeldRun(run.status)) {
        const silentSince = new Date(at.getTime() - STALE_RUN_MS);
        if (run.heartbeatAt.getTime() > silentSince.getTime()) return run;
        await stopRun(db, workspaceId, run, { reason: 'CLAIM_EXPIRED', at, from: ['RUNNING', 'WAITING_TOOL'], silentSince }, trail);
    } else if (run.status === 'QUEUED') {
        const call = await AgentToolCallRepository.newestIn(db, workspaceId, run.id, ['APPROVED']);
        const approval = call ? await ToolApprovalRepository.forCall(db, workspaceId, call.id) : null;
        if (!call || !approval?.expiresAt || approval.expiresAt.getTime() > at.getTime()) return run;
        await lapse(db, workspaceId, run, call, at, trail);
    } else return run;
    const after = await AgentRunRepository.find(db, workspaceId, run.id);
    return after && isLiveRun(after.status) ? after : null;
}

// ─── A rollback that nobody took up (13.3) ─────────────────────────

/** Cut to fit by its makers (`namedFiles`), so it is always storable; one that is not is a mistake, and throws. */
export const rollbackNoteText = (note: RollbackNote): string => toolJsonForStorage(note);

/** Nothing was put back, and this is why. Nothing when the row is not waiting for that any more. */
export async function rollbackRefused(db: PrismaTx, workspaceId: string, row: ProjectCheckpointRow, note: RollbackNote, refused: CheckpointRefused, at: Date, trail: Trail, from: readonly RollbackState[] = ['ASKED', 'APPROVED', 'RUNNING', 'UNFINISHED']): Promise<void> {
    if (!(await ProjectCheckpointRepository.rollback(db, workspaceId, row.id, { from, to: 'REFUSED', rollback: rollbackNoteText({ ...note, refused }), at }))) return;
    trail.push({ action: 'PROJECT_ROLLBACK_REFUSED', entityType: 'ProjectCheckpoint', entityId: row.id, details: { bookId: row.bookId, runId: row.runId, code: refused.code, ...(refused.why ? { why: refused.why } : {}) } });
}

/** A yes to go back that no host used in time is over, so that it holds the project no longer. Under the project's lock. */
async function settleRollback(db: PrismaTx, workspaceId: string, projectLinkId: string, at: Date, trail: Trail): Promise<void> {
    const open = await ProjectCheckpointRepository.openRollback(db, workspaceId, projectLinkId);
    if (open && rollbackLapsed(open, at)) await rollbackRefused(db, workspaceId, open, rollbackNoteIn(open.rollback), refusedBy('APPROVAL_EXPIRED'), at, trail);
}
export const rollbackLapsed = (c: Pick<ProjectCheckpointRow, 'rollbackState' | 'rollbackAt'>, now: Date): boolean => c.rollbackState === 'APPROVED' && now.getTime() - (c.rollbackAt?.getTime() ?? 0) > APPROVAL_LIFETIME_MS;

/** While a project is being put back, or a yes to it stands, nothing else begins on it. */
export async function assertNoOpenRollback(db: PrismaTx, workspaceId: string, projectLinkId: string): Promise<void> {
    const open = await ProjectCheckpointRepository.openRollback(db, workspaceId, projectLinkId);
    if (open) throw engineRefusal('ROLLBACK_PENDING', { runId: open.runId, checkpointId: open.id });
}
