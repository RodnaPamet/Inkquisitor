/**
 * A RUN, FROM THE AUTHOR'S SIDE (Phase 13.2, D77): make one, read it, decide on what it would change, stop it, and close
 * a call whose outcome nobody knows. What the tool host does with it is `tool-call-steps.ts`.
 *
 * THE YES. `decideToolCall` names the command's hash and the project's state as the page showed them. The stored call is
 * hashed again here; if it holds others, 409 PLAN_CHANGED and nothing is recorded. The web server cannot see the
 * project: the host asks the tool once more before the yes is used. A yes lives `APPROVAL_LIFETIME_MS`, is used once, and
 * there is no "always". BUILD alone may be allowed for the rest of the run.
 *
 * ONE LIVE RUN A PROJECT (409 RUN_IN_PROGRESS), and no change starts on a project while an earlier one is INTENDED or
 * UNKNOWN (409 CALL_UNSETTLED). "I have looked" (`closeUnknownCall`) settles such a call without saying what it did: it
 * stays UNKNOWN.
 *
 * `game.run` throughout, reads included; a GAME's only; the 404 of a missing page while the tools are not offered.
 * THE JOB IS SENT AFTER THE COMMIT (`sendRun`), by ids: for a new run, and after each yes. One that cannot be sent stops
 * the run HOST_STOPPED, so that nothing waits for a host that was never told.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import {
    AgentRunRepository,
    AgentToolCallRepository,
    GameDocumentRepository,
    GameProjectLinkRepository,
    ProjectCheckpointRepository,
    ToolApprovalRepository,
    ToolLocks,
    type AgentRunRow,
    type AgentToolCallLine,
    type AgentToolCallRow,
    type ProjectCheckpointRow,
    type ToolApprovalRow,
} from '@/app-layer/repositories/tools.repository';
import { enqueue } from '@/app-layer/jobs/queue';
import type { GameRunPayload, ToolCallCheckPayload } from '@/app-layer/jobs/types';
import { AgentRunStartInput, ToolCallDecisionInput } from '@/app-layer/schemas/tools';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { NotFoundError, ValidationError } from '@/lib/errors/types';
import { COMMAND_CATALOGUE_VERSION } from '@/lib/tools/catalogue-version';
import type { Command, DryRun } from '@/lib/tools/contract';
import { batchSeenIn, rollbackNoteIn, type BatchSeen, type RollbackNote } from '@/lib/tools/checkpoint-view';
import type { RunAsked } from '@/lib/tools/run-asked';
import { APPROVAL_LIFETIME_MS, checkpointAtMost, CHECKPOINTS_LISTED_MAX, isDone, isLiveRun, mayHoldForRun, RUN_CALLS_MAX, RUN_DETAIL_BYTES_MAX, RUN_GOAL_MAX, RUN_MINUTES_MAX, RUNS_LISTED_MAX, type CallStatus, type CheckpointKind, type RollbackState, type RunStatus, type RunStopReason, type Verdict } from '@/lib/tools/run-vocabulary';
import { goalTooLong, sanitiseGoalForStorage } from '@/lib/tools/storage';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { isUniqueViolation, requireGame } from './bible-common';
import { requireWritableGame } from './book-writability';
import { assertNoOpenRollback, assertToolsOffered, callCommandSha256, callDetails, engineRefusal, mayNeedSettling, refusedEvent, rollbackLapsed, settleProject, stopRun, storedCommand, storedDryRun, writeTrail, type Trail } from './agent-run-common';
import { settleProjects } from './game-projects';

// ─── Views ─────────────────────────────────────────────────────────

export interface RunSummary {
    id: string;
    projectLinkId: string;
    status: RunStatus;
    stopReason: RunStopReason | null;
    createdAt: string;
    finishedAt: string | null;
}

export interface ToolCallView {
    id: string;
    position: number;
    commandId: string;
    commandVersion: number;
    effects: string[];
    status: CallStatus;
    errorCode: string | null;
    verdict: Verdict | null;
    /** The one meaning of "done": it was carried out, and read back as planned. */
    done: boolean;
    /** UNKNOWN, and nobody has looked yet. */
    needsLooking: boolean;
    /** Left out of this answer because the run holds more than one read does: `args`, `dryRun`, `result` and `commandSha256` are null. */
    detailLeftOut: boolean;
    args: Command['args'] | null;
    /** What the tool said it would change. Its words are untrusted: draw them as text. */
    dryRun: DryRun | null;
    /** What the tool answered and what was read back. Untrusted too. */
    result: unknown;
    /** What a decision names. */
    commandSha256: string | null;
    stateSha256: string | null;
    checkpointId: string | null;
    /** What the copy that has to be made first would hold, where one has to be. `atMost` is what a yes allows. */
    checkpoint: { files: number; bytes: number; atMost: number } | null;
    approval: { decision: string; decidedAt: string; expiresAt: string | null; used: boolean } | null;
    createdAt: string;
    settledAt: string | null;
}

export interface RunView extends RunSummary {
    goal: string | null;
    /** BUILD is allowed for the rest of this run. */
    buildAllowed: boolean;
    calls: ToolCallView[];
    callsTruncated: boolean;
    /** The copies taken before its changes, and before a rollback of one, newest first. */
    checkpoints: CheckpointView[];
    checkpointsTruncated: boolean;
}

export interface CheckpointView {
    id: string;
    kind: CheckpointKind;
    state: string;
    why: string | null;
    files: number;
    bytes: number;
    /** The files that are not in it are as the last commit had them, and Git holds them for it. */
    inGit: boolean;
    createdAt: string;
    /** What changed in the project meanwhile; null: nobody could look, or it was before a rollback. */
    seen: BatchSeen | null;
    /** Whether there is a way back to it. */
    offered: boolean;
    rollback: (Omit<RollbackNote, 'undoId' | 'choices'> & { state: RollbackState }) | null;
}

export const summaryOf = (r: AgentRunRow): RunSummary => ({
    id: r.id,
    projectLinkId: r.projectLinkId,
    status: r.status as RunStatus,
    stopReason: r.stopReason as RunStopReason | null,
    createdAt: r.createdAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
});

function callView(c: AgentToolCallLine, detail: AgentToolCallRow | undefined, approval: ToolApprovalRow | undefined): ToolCallView {
    return {
        id: c.id,
        position: c.position,
        commandId: c.commandId,
        commandVersion: c.commandVersion,
        effects: c.effects,
        status: c.status as CallStatus,
        errorCode: c.errorCode,
        verdict: c.verdict as Verdict | null,
        done: isDone(c),
        needsLooking: c.status === 'UNKNOWN' && c.settledAt === null,
        detailLeftOut: !detail,
        args: detail ? storedCommand(detail).args : null,
        dryRun: detail ? storedDryRun(detail) : null,
        result: detail?.result ? JSON.parse(detail.result) : null,
        commandSha256: detail ? callCommandSha256(detail) : null,
        stateSha256: c.stateSha256,
        checkpointId: c.checkpointId,
        checkpoint: c.checkpointBytes === null ? null : { files: c.checkpointFiles ?? 0, bytes: Number(c.checkpointBytes), atMost: checkpointAtMost(Number(c.checkpointBytes)) },
        approval: approval ? { decision: approval.decision, decidedAt: approval.decidedAt.toISOString(), expiresAt: approval.expiresAt?.toISOString() ?? null, used: approval.usedAt !== null } : null,
        createdAt: c.createdAt.toISOString(),
        settledAt: c.settledAt?.toISOString() ?? null,
    };
}

/** A copy that stands, and something to go back from. What a batch that was cut off changed is not known, so that is one too. */
export function isWayBack(c: ProjectCheckpointRow): boolean {
    if (c.state !== 'READY' && c.state !== 'ROLLED_BACK') return false;
    const seen = batchSeenIn(c.manifest);
    // Where nothing was sent, what changed is the author's own: going back would only undo that.
    return c.kind === 'UNDO' || seen === null || (seen.sent !== false && seen.changed > 0);
}
function checkpointView(c: ProjectCheckpointRow): CheckpointView {
    const { shown, refused, did } = rollbackNoteIn(c.rollback);
    return {
        id: c.id,
        kind: c.kind as CheckpointKind,
        state: c.state,
        why: c.why,
        files: c.files,
        bytes: Number(c.bytes),
        inGit: c.vcsBase !== null,
        createdAt: c.createdAt.toISOString(),
        seen: batchSeenIn(c.manifest),
        offered: isWayBack(c),
        rollback: c.rollbackState ? { state: c.rollbackState as RollbackState, shown, refused, did } : null,
    };
}

export async function runView(db: PrismaTx, workspaceId: string, run: AgentRunRow): Promise<RunView> {
    const calls = await AgentToolCallRepository.listForRun(db, workspaceId, run.id, RUN_CALLS_MAX + 1);
    const approvals = await ToolApprovalRepository.listForRun(db, workspaceId, run.id, RUN_CALLS_MAX + 1);
    let room = RUN_DETAIL_BYTES_MAX;
    const whole: string[] = [];
    for (const { id, bytes } of await AgentToolCallRepository.storedBytes(db, workspaceId, run.id, RUN_CALLS_MAX)) {
        room -= bytes;
        if (room < 0 && whole.length > 0) break;
        whole.push(id);
    }
    const details = new Map((await AgentToolCallRepository.readWhole(db, workspaceId, run.id, whole)).map((c) => [c.id, c]));
    const checkpoints = await ProjectCheckpointRepository.listForRun(db, workspaceId, run.id, CHECKPOINTS_LISTED_MAX + 1);
    const byCall = new Map(approvals.flatMap((a) => (a.toolCallId ? [[a.toolCallId, a] as const] : [])));
    return {
        ...summaryOf(run),
        goal: run.goal,
        buildAllowed: isLiveRun(run.status) && approvals.some((a) => a.scope === 'RUN'),
        calls: calls.slice(0, RUN_CALLS_MAX).map((c) => callView(c, details.get(c.id), byCall.get(c.id))),
        callsTruncated: calls.length > RUN_CALLS_MAX,
        checkpoints: checkpoints.slice(0, CHECKPOINTS_LISTED_MAX).map(checkpointView),
        checkpointsTruncated: checkpoints.length > CHECKPOINTS_LISTED_MAX,
    };
}

export async function requireRun(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, runId: string): Promise<AgentRunRow> {
    const run = await AgentRunRepository.findInBook(db, ctx.workspaceId, bookId, runId);
    if (!run) throw new NotFoundError('Run not found.');
    return run;
}

// ─── Reads ─────────────────────────────────────────────────────────

export async function listAgentRuns(ctx: WorkspaceRequestContext, bookId: string, projectLinkId: string | null): Promise<{ runs: RunSummary[]; truncated: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const waiting = await runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const now = await ToolLocks.now(db);
        return (await AgentRunRepository.liveOfBook(db, ctx.workspaceId, bookId, RUNS_LISTED_MAX)).filter((r) => mayNeedSettling(r, now)).map((r) => r.projectLinkId);
    });
    await settleProjects(ctx, waiting);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const rows = await AgentRunRepository.list(db, ctx.workspaceId, bookId, projectLinkId, RUNS_LISTED_MAX + 1);
        return { runs: rows.slice(0, RUNS_LISTED_MAX).map(summaryOf), truncated: rows.length > RUNS_LISTED_MAX };
    });
}

export async function getAgentRun(ctx: WorkspaceRequestContext, bookId: string, runId: string): Promise<RunView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const waiting = await runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const run = await requireRun(db, ctx, bookId, runId);
        const now = await ToolLocks.now(db);
        const rollback = await ProjectCheckpointRepository.openRollback(db, ctx.workspaceId, run.projectLinkId);
        return mayNeedSettling(run, now) || (rollback && rollbackLapsed(rollback, now)) ? [run.projectLinkId] : [];
    });
    await settleProjects(ctx, waiting);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        return runView(db, ctx.workspaceId, await requireRun(db, ctx, bookId, runId));
    });
}

// ─── Making one ────────────────────────────────────────────────────

export interface AgentRunInput {
    projectLinkId: string;
    /** The author's own words, if they wrote any. */
    goal?: string | null;
    specDocumentId?: string | null;
    /** Whether it is meant to change anything: a run that only looks may go on beside an unsettled call. */
    changes: boolean;
    /** What they asked for by pressing a button (14.3); a run without it is a trial. */
    asked?: RunAsked | null;
    maxCalls?: number;
    maxMinutes?: number;
}

/** Make a run, QUEUED. Whoever calls this sends its job afterwards (`startAgentRun`). */
export async function createAgentRun(ctx: WorkspaceRequestContext, bookId: string, input: AgentRunInput): Promise<RunSummary> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    if ((input.goal?.length ?? 0) > RUN_GOAL_MAX * 4) throw new ValidationError('That is too long.', { reason: 'TOO_LONG', field: 'goal' });
    const goal = sanitiseGoalForStorage(input.goal);
    if (goalTooLong(goal)) throw new ValidationError('That is too long.', { reason: 'TOO_LONG', field: 'goal' });
    try {
        return await runInWorkspaceContext(ctx, async (db) => {
            await requireWritableGame(db, ctx, bookId);
            const link = await GameProjectLinkRepository.find(db, ctx.workspaceId, bookId, input.projectLinkId);
            if (!link || link.state === 'UNLINKED') throw new NotFoundError('Linked folder not found.');
            const trail: Trail = [];
            const live = await settleProject(db, ctx.workspaceId, link.id, await ToolLocks.now(db), trail);
            if (live) throw engineRefusal('RUN_IN_PROGRESS', { runId: live.id });
            // Asked again under the lock: another request may have let the folder go meanwhile.
            const standing = await GameProjectLinkRepository.find(db, ctx.workspaceId, bookId, link.id);
            if (!standing || standing.state === 'UNLINKED') throw new NotFoundError('Linked folder not found.');
            if (standing.state !== 'LINKED') throw engineRefusal('FOLDER_MISSING', { state: standing.state });
            await assertNoOpenRollback(db, ctx.workspaceId, link.id);
            const open = input.changes ? await AgentToolCallRepository.unsettledOf(db, ctx.workspaceId, link.id) : null;
            if (open) throw engineRefusal('CALL_UNSETTLED', { runId: open.runId, callId: open.id });
            if (input.specDocumentId && !(await GameDocumentRepository.findMeta(db, ctx.workspaceId, bookId, input.specDocumentId))) throw new NotFoundError('Document not found.');
            const run = await AgentRunRepository.create(db, ctx.workspaceId, {
                bookId,
                projectLinkId: link.id,
                specDocumentId: input.specDocumentId ?? null,
                goal,
                asked: input.asked ?? null,
                catalogueVersion: COMMAND_CATALOGUE_VERSION,
                maxCalls: Math.min(input.maxCalls ?? RUN_CALLS_MAX, RUN_CALLS_MAX),
                maxMinutes: Math.min(input.maxMinutes ?? RUN_MINUTES_MAX, RUN_MINUTES_MAX),
                requestedById: ctx.userId,
            });
            await writeTrail(db, ctx, trail, 'SYSTEM');
            return summaryOf(run);
        });
    } catch (err) {
        if (isUniqueViolation(err)) throw engineRefusal('RUN_IN_PROGRESS');
        throw err;
    }
}

export interface RunDeps {
    send?: (name: 'game-run' | 'tool-call-check', payload: GameRunPayload | ToolCallCheckPayload, jobId?: string) => Promise<unknown>;
}
const sendWith = (deps: RunDeps): NonNullable<RunDeps['send']> => deps.send ?? ((name, payload, jobId) => enqueue(name, payload as ToolCallCheckPayload, jobId ? { jobId } : {}));

/** Tell the tool host. The id holds one job for one start and one for each yes. */
async function sendRun(ctx: WorkspaceRequestContext, run: { id: string; bookId: string }, afterCall: string | null, deps: RunDeps): Promise<void> {
    try {
        await sendWith(deps)('game-run', { workspaceId: ctx.workspaceId, runId: run.id }, `game-run-${run.id}${afterCall ? `-${afterCall}` : ''}`);
    } catch (err) {
        const { name, code } = safeErrorMeta(err);
        logger.error('agent_run.not_sent', { component: 'agent-runs', runId: run.id, code: code ?? name });
        await runInWorkspaceContext(ctx, async (db) => {
            const trail: Trail = [];
            await ToolLocks.run(db, run.id);
            await stopRun(db, ctx.workspaceId, run, { reason: 'HOST_STOPPED', at: await ToolLocks.now(db), from: ['QUEUED'] }, trail);
            await writeTrail(db, ctx, trail, 'SYSTEM');
        });
        throw err;
    }
}

/** Start a run on a linked folder: a trial, whose plan is code's (`trial-plan.ts`), until a model's turn comes (13.5). */
export async function startAgentRun(ctx: WorkspaceRequestContext, bookId: string, input: unknown, deps: RunDeps = {}): Promise<RunSummary> {
    assertToolsOffered();
    const { projectLinkId } = AgentRunStartInput.parse(input);
    return startRun(ctx, bookId, { projectLinkId, changes: true }, deps);
}
/** Make it, and tell the host. */
export async function startRun(ctx: WorkspaceRequestContext, bookId: string, input: AgentRunInput, deps: RunDeps): Promise<RunSummary> {
    const run = await createAgentRun(ctx, bookId, input);
    await sendRun(ctx, { id: run.id, bookId }, null, deps);
    return run;
}

// ─── The decision ──────────────────────────────────────────────────

/** The author's yes or no to one call. A yes puts the run back in the queue and tells the host. */
export async function decideToolCall(ctx: WorkspaceRequestContext, bookId: string, runId: string, callId: string, input: unknown, deps: RunDeps = {}): Promise<RunView> {
    const view = await decide(ctx, bookId, runId, callId, input);
    if (view.status === 'QUEUED') await sendRun(ctx, { id: runId, bookId }, callId, deps);
    return view;
}

async function decide(ctx: WorkspaceRequestContext, bookId: string, runId: string, callId: string, input: unknown): Promise<RunView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const said = ToolCallDecisionInput.parse(input);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableGame(db, ctx, bookId);
        const { projectLinkId } = await requireRun(db, ctx, bookId, runId);
        await ToolLocks.project(db, projectLinkId);
        await ToolLocks.run(db, runId);
        await ToolLocks.call(db, ctx.workspaceId, callId);
        const run = await requireRun(db, ctx, bookId, runId);
        const call = await AgentToolCallRepository.find(db, ctx.workspaceId, runId, callId);
        if (!call) throw new NotFoundError('Call not found.');
        if (call.status === 'REFUSED' && call.errorCode === 'APPROVAL_EXPIRED') throw engineRefusal('APPROVAL_EXPIRED');
        if (run.status !== 'WAITING_APPROVAL' || call.status !== 'PROPOSED' || said.commandSha256 !== callCommandSha256(call) || said.stateSha256 !== call.stateSha256 || (said.checkpointBytes ?? null) !== (call.checkpointBytes === null ? null : Number(call.checkpointBytes))) throw engineRefusal('PLAN_CHANGED');
        // A plan this version cannot read was not shown, so there is nothing to say yes to.
        if (said.decision === 'APPROVED' && !storedDryRun(call)) throw engineRefusal('PLAN_CHANGED');
        const at = await ToolLocks.now(db);
        const decided = { bookId, runId, decidedById: ctx.userId, decidedAt: at };
        const shown = { toolCallId: call.id, commandSha256: said.commandSha256, stateSha256: said.stateSha256, effects: call.effects };
        const trail: Trail = [];
        if (said.decision === 'REFUSED') {
            await ToolApprovalRepository.createForCall(db, ctx.workspaceId, { ...decided, ...shown, decision: 'REFUSED', expiresAt: null });
            await AgentToolCallRepository.refuse(db, ctx.workspaceId, call.id, 'APPROVAL_REFUSED', at);
            trail.push(refusedEvent(call, bookId, 'APPROVAL_REFUSED'));
            await stopRun(db, ctx.workspaceId, run, { reason: 'APPROVAL_REFUSED', at }, trail);
        } else {
            if (said.forRun && !mayHoldForRun(call.effects)) throw new ValidationError('Only a build may be allowed for a whole run.', { reason: 'NOT_FOR_A_RUN' });
            const open = await AgentToolCallRepository.unsettledOf(db, ctx.workspaceId, projectLinkId);
            if (open) throw engineRefusal('CALL_UNSETTLED', { runId: open.runId, callId: open.id });
            // Said once for a run, it stands: a build offered again (its project changed) takes the same yes again.
            if (said.forRun) {
                if (!(await ToolApprovalRepository.forRun(db, ctx.workspaceId, runId))) await ToolApprovalRepository.createForRun(db, ctx.workspaceId, decided);
            }
            else await ToolApprovalRepository.createForCall(db, ctx.workspaceId, { ...decided, ...shown, decision: 'APPROVED', expiresAt: new Date(at.getTime() + APPROVAL_LIFETIME_MS) });
            await AgentToolCallRepository.approve(db, ctx.workspaceId, call.id);
            await AgentRunRepository.move(db, ctx.workspaceId, run.id, { from: ['WAITING_APPROVAL'], to: 'QUEUED', at });
            trail.push({ action: 'TOOL_CALL_APPROVED', entityType: 'AgentToolCall', entityId: call.id, details: { ...callDetails(call, bookId), scope: said.forRun ? 'RUN' : 'CALL' } });
        }
        const view = await runView(db, ctx.workspaceId, await requireRun(db, ctx, bookId, runId));
        await writeTrail(db, ctx, trail);
        return view;
    });
}

// ─── Stopping, and closing what nobody knows ───────────────────────

/**
 * Stop a run. At once, whatever it is doing: a worker finds out at its next sign of life. A change already sent becomes
 * UNKNOWN, since nobody can say that it did not happen; the host may still read it back (`settleUnknownCall`).
 */
export async function stopAgentRun(ctx: WorkspaceRequestContext, bookId: string, runId: string): Promise<RunView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const { projectLinkId } = await requireRun(db, ctx, bookId, runId);
        await ToolLocks.project(db, projectLinkId);
        await ToolLocks.run(db, runId);
        const trail: Trail = [];
        // A run that is over already stays as it ended.
        await stopRun(db, ctx.workspaceId, await requireRun(db, ctx, bookId, runId), { reason: 'AUTHOR_STOPPED', at: await ToolLocks.now(db), lostCode: 'STOPPED_WHILE_RUNNING' }, trail);
        const view = await runView(db, ctx.workspaceId, await requireRun(db, ctx, bookId, runId));
        await writeTrail(db, ctx, trail);
        return view;
    });
}

/** "Check what happened": ask the host to read a change back. It changes nothing; what it finds is on the call afterwards. */
export async function checkUnknownCall(ctx: WorkspaceRequestContext, bookId: string, runId: string, callId: string, deps: RunDeps = {}): Promise<void> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const open = await runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        await requireRun(db, ctx, bookId, runId);
        const call = await AgentToolCallRepository.find(db, ctx.workspaceId, runId, callId);
        if (!call) throw new NotFoundError('Call not found.');
        return call.status === 'UNKNOWN' && call.settledAt === null;
    });
    // Settled meanwhile, there is nothing to ask.
    if (open) await sendWith(deps)('tool-call-check', { workspaceId: ctx.workspaceId, runId, callId });
}

/** "I have looked": the author closes a call nobody can account for. It stays UNKNOWN, and the project is free again. */
export async function closeUnknownCall(ctx: WorkspaceRequestContext, bookId: string, runId: string, callId: string): Promise<RunView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const { projectLinkId } = await requireRun(db, ctx, bookId, runId);
        await ToolLocks.project(db, projectLinkId);
        await ToolLocks.run(db, runId);
        const call = await AgentToolCallRepository.find(db, ctx.workspaceId, runId, callId);
        if (!call) throw new NotFoundError('Call not found.');
        const closed = await AgentToolCallRepository.close(db, ctx.workspaceId, call.id, await ToolLocks.now(db));
        const view = await runView(db, ctx.workspaceId, await requireRun(db, ctx, bookId, runId));
        if (closed) await writeTrail(db, ctx, [{ action: 'TOOL_CALL_SETTLED', entityType: 'AgentToolCall', entityId: call.id, details: { ...callDetails(call, bookId), status: 'UNKNOWN', closedBy: 'AUTHOR' } }]);
        return view;
    });
}
