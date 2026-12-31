/**
 * A CALL, FROM THE TOOL HOST'S SIDE (Phase 13.2, D77): each step of it that touches the database, one transaction a
 * step. The host (the second part of 13.2) calls these in order and talks to the tool BETWEEN them: no transaction is
 * open while a tool runs. No route, and no other worker, reaches this module.
 *
 *   claimAgentRun        take a QUEUED run. The claim is `startedAt`: every later step names it, and one whose run was
 *                        stopped or taken for lost meanwhile changes nothing (`CLAIM_LOST`)
 *   proposeToolCall      store the plan: PROPOSED, with the state's hash and the effects. A READ goes on; a change waits
 *                        for the author and the job ends
 *   recheckApprovedCall  before the checkpoint: the member, the book, the connection and the yes again, against a dry
 *                        run made just now. Another state, or more effects, and the call is refused STATE_CHANGED and
 *                        offered again as a new plan
 *   intendToolCall       after the checkpoint: the same questions, then IN ONE COMMIT the yes is used and the call is
 *                        INTENDED. Only then may the host make a capability and send
 *   settleToolCall       what the tool said and what was read back. Only EXECUTED with MATCHED lets the run go on
 *   settleReadCall       what a look brought back
 *   takeFolderErrand     a linked folder with no run on it: may we look, and write our own files there?
 *   takeLookErrand       the programs of this computer (13.4): may we look, and what is known? Then `recordToolsFound`
 *   settleUnknownCall    "Check what happened": only a read-back settles UNKNOWN (`settleUnknown`)
 *   endAgentRun          done, or stopped by the host
 *
 * EVERYTHING A TOOL SAYS IS UNTRUSTED. It is stored encrypted, with the ids of the injection rules it set off beside it,
 * and never in a code column, a log line or the audit trail. Audit rows are ids, codes, counts and effects, written
 * last, as SYSTEM.
 *
 * LOCKS: the project, the run, the call's row, then the audit trail's.
 */
import type { AuditContext } from '@/app-layer/events/audit';
import { memberContext } from '@/app-layer/member-context';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { MembershipRepository } from '@/app-layer/repositories/membership.repository';
import {
    AgentRunRepository,
    AgentStepRepository,
    AgentToolCallRepository,
    GameProjectLinkRepository,
    ToolApprovalRepository,
    ToolConnectionRepository,
    ToolLocks,
    ToolLookRepository,
    TOOL_CONNECTIONS_READ_MAX,
    type AgentRunRow,
    type AgentToolCallRow,
    type GameProjectLinkRow,
    type ToolApprovalRow,
    type ToolConnectionRow,
} from '@/app-layer/repositories/tools.repository';
import { WorkspaceRepository } from '@/app-layer/repositories/workspace.repository';
import { scanInjection } from '@/lib/ai/guard';
import type { BibleBundle } from '@/lib/bible/bundle-format';
import { mediumOf } from '@/lib/bible/kinds';
import { scopeReachesBook } from '@/lib/db/book-scope';
import { jobScope, runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { COMMANDS, type CommandCatalogue } from '@/lib/tools/catalogue';
import { checkCommand, planText, sha256Of } from '@/lib/tools/command';
import { settleUnknown, TOOLS, type AdapterError, type AdapterErrorCode, type ApplyOutcome, type Command, type DryRun, type ProjectPath, type ReadBack, type Sha256, type Tool } from '@/lib/tools/contract';
import type { CheckpointMeasured, CheckpointTaken } from '@/lib/tools/checkpoint-slot';
import { refusedBy, type CheckpointRefused } from '@/lib/tools/checkpoint-view';
import type { KnownProgram, LookedAt } from '@/lib/tools/discovery';
import { isExactlyRead, isSwitchedOff, mergeEffects, needsCheckpoint, type Effect } from '@/lib/tools/effects';
import { engineChecked, type EngineFacts } from '@/lib/tools/engine-check';
import { FAKE_CATALOGUE } from '@/lib/tools/fake/commands';
import { UNKNOWN_VERSION, type FoundBy } from '@/lib/tools/found-vocabulary';
import type { RecordFacts } from '@/lib/tools/records';
import { runAskedSchema, type RunAsked } from '@/lib/tools/run-asked';
import { APPROVAL_LIFETIME_MS, CALLS_SPENT, ENGINE_NOT_CHECKED, isHeldRun, mayHoldForRun, RUN_CALLS_MAX, STALE_RUN_MS, type ConnectionState, type LinkState, type RunStopReason, type Verdict } from '@/lib/tools/run-vocabulary';
import { toolJsonForStorage, ToolJsonTooLargeError, toolPathForStorage } from '@/lib/tools/storage';
import type { ReadOnlyReason } from '@/lib/tools/vcs/perforce';
import type { VersionControlSummary } from '@/lib/tools/vcs/summary';
import { readBibleBundle } from './bible-export';
import { memberMayStillAct } from './entitlements';
import { bookIsWritable } from './book-writability';
import { argsAsPlanned, callCommandSha256, callDetails, lapse, offerAgain, refusedEvent, refusedForStorage, settleProject, stopRun, storedArgs, storedCommand, storedDryRun, writeTrail, type Landing, type LookLanding, type Trail } from './agent-run-common';

/** A test's clock; in service every time is the database's. */
export interface StepClock {
    now?: () => Date;
}
const clockOf = async (db: PrismaTx, clock: StepClock): Promise<Date> => clock.now?.() ?? ToolLocks.now(db);

/** A run this worker holds. */
export interface HeldRun {
    readonly workspaceId: string;
    readonly runId: string;
    readonly bookId: string;
    readonly projectLinkId: string;
    readonly tool: Tool;
    /** The folder, as the author typed it. Where it really leads is `findProjectFolder`'s to say. */
    readonly rootPath: string;
    /** The folder the author chose for the copies; null: the app's own data. It cannot change while a run is not over. */
    readonly checkpointRoot: string | null;
    /** The author trusts its files (13.6). It cannot change while a run is not over either. */
    readonly filesTrusted: boolean;
    /** What the author asked it for (14.3); null for a trial. */
    readonly asked: RunAsked | null;
    readonly claim: Date;
}

/**
 * Every step runs in the job's own scope, never the member's: a member who was let go while a tool worked could read no
 * row of the run, and the run could then neither be stopped nor say why. What the member may do is asked (`standingOf`).
 */
export async function inHostScope<T>(workspaceId: string, step: (db: PrismaTx, scope: AuditContext) => Promise<T>): Promise<T> {
    const scope = jobScope(workspaceId);
    return runInWorkspaceContext(scope, (db) => step(db, scope));
}

// ─── Who may, now ──────────────────────────────────────────────────

/** No request made this context: it answers what a member may do, and binds nothing. */
const HOST_REQUEST_ID = 'tool-host';

/** A person as they stand now, on this game; or why the engine may not work for them. */
export async function memberNow(db: PrismaTx, workspaceId: string, bookId: string, userId: string | null): Promise<{ ctx: WorkspaceRequestContext } | { no: Extract<RunStopReason, 'NOT_PERMITTED' | 'BOOK_READ_ONLY'> }> {
    const no = { no: 'NOT_PERMITTED' } as const;
    const book = await BookRepository.find(db, workspaceId, bookId);
    if (!book || mediumOf(book.medium) !== 'GAME' || !userId || !(await WorkspaceRepository.isLive(db, workspaceId))) return no;
    const slug = await WorkspaceRepository.findSlug(db, workspaceId);
    const membership = await MembershipRepository.findForUser(db, workspaceId, userId);
    if (!slug || !membership) return no;
    const ctx = memberContext({ requestId: HOST_REQUEST_ID, userId, workspaceId, workspaceSlug: slug }, membership);
    if (!ctx.permissions.game.run || !scopeReachesBook(ctx.bookScope, bookId) || !(await memberMayStillAct(db, ctx))) return no;
    return (await bookIsWritable(db, workspaceId, bookId)) ? { ctx } : { no: 'BOOK_READ_ONLY' };
}
/** Whether this person may use the tools of the workspace now: a look belongs to no book. */
async function mayUseTools(db: PrismaTx, workspaceId: string, userId: string): Promise<boolean> {
    const slug = await WorkspaceRepository.findSlug(db, workspaceId);
    const membership = slug ? await MembershipRepository.findForUser(db, workspaceId, userId) : null;
    if (!slug || !membership) return false;
    const ctx = memberContext({ requestId: HOST_REQUEST_ID, userId, workspaceId, workspaceSlug: slug }, membership);
    return ctx.permissions.game.run && memberMayStillAct(db, ctx);
}
/** Why a run may not go on for this person, as they stand now; null when it may. */
export async function standingOf(db: PrismaTx, workspaceId: string, bookId: string, userId: string | null): Promise<Extract<RunStopReason, 'NOT_PERMITTED' | 'BOOK_READ_ONLY'> | null> {
    const now = await memberNow(db, workspaceId, bookId, userId);
    return 'no' in now ? now.no : null;
}

/** Why a change may not be sent over this connection: the author has to look at it first. */
function connectionProblem(connection: { state: string; toolListSha256: string | null } | null, toolListSha256: Sha256): AdapterErrorCode | null {
    if (!connection) return 'NOT_CONNECTED';
    if (connection.state === 'UNSUPPORTED') return 'VERSION_UNSUPPORTED';
    if (connection.state === 'NEEDS_REVIEW' || (connection.state === 'READY' && connection.toolListSha256 !== toolListSha256)) return 'TOOL_LIST_CHANGED';
    return connection.state === 'READY' ? null : 'NOT_CONNECTED';
}
/** Why a change may not be sent to this folder: it is not where it was, or another one stands there. */
const folderProblem = (link: GameProjectLinkRow | null): 'FOLDER_MISSING' | null => (link?.state === 'LINKED' ? null : 'FOLDER_MISSING');
async function connectionOf(db: PrismaTx, held: HeldRun, link: GameProjectLinkRow | null) {
    return link?.connectionId ? ToolConnectionRepository.find(db, held.workspaceId, link.connectionId) : null;
}

/** The run, under its locks, while it is still this worker's; null once it is not. */
async function holdRun(db: PrismaTx, held: HeldRun): Promise<AgentRunRow | null> {
    await ToolLocks.project(db, held.projectLinkId);
    await ToolLocks.run(db, held.runId);
    const run = await AgentRunRepository.find(db, held.workspaceId, held.runId);
    return run && isHeldRun(run.status) && run.startedAt?.getTime() === held.claim.getTime() ? run : null;
}
const CLAIM_LOST = { ok: false, code: 'CLAIM_LOST' } as const;

// ─── Taking a run ──────────────────────────────────────────────────

export type ClaimResult =
    | { claimed: true; held: HeldRun; /** The call the author approved, to be carried out now; null: the run has yet to be planned. */ approved: AgentToolCallRow | null }
    | { claimed: false; why: 'WORKSPACE_DELETED' | 'NOT_QUEUED' | RunStopReason };

export async function claimAgentRun(payload: { workspaceId: string; runId: string }, clock: StepClock = {}): Promise<ClaimResult> {
    const { workspaceId, runId } = payload;
    return inHostScope(workspaceId, async (db, scope) => {
        if (!(await WorkspaceRepository.isLive(db, workspaceId))) return { claimed: false, why: 'WORKSPACE_DELETED' } as const;
        const known = await AgentRunRepository.find(db, workspaceId, runId);
        if (!known) return { claimed: false, why: 'NOT_QUEUED' } as const;
        const at = await clockOf(db, clock);
        const trail: Trail = [];
        const run = await settleProject(db, workspaceId, known.projectLinkId, at, trail);
        const refuse = async (why: Extract<ClaimResult, { claimed: false }>['why']) => {
            await writeTrail(db, scope, trail, 'SYSTEM');
            return { claimed: false, why } as const;
        };
        if (!run || run.id !== runId || run.status !== 'QUEUED') return refuse('NOT_QUEUED');
        const standing = await standingOf(db, workspaceId, run.bookId, run.requestedById);
        if (standing) {
            await stopRun(db, workspaceId, run, { reason: standing, at }, trail);
            return refuse(standing);
        }
        const wish = await AgentRunRepository.askedOf(db, workspaceId, runId);
        const asked = wish === null ? null : runAskedSchema.safeParse(wish);
        if (asked?.success === false) {
            await stopRun(db, workspaceId, run, { reason: 'CALL_FAILED', at }, trail);
            return refuse('CALL_FAILED');
        }
        const link = await GameProjectLinkRepository.find(db, workspaceId, run.bookId, run.projectLinkId);
        if (!link || !(await AgentRunRepository.claim(db, workspaceId, runId, at))) return refuse('NOT_QUEUED');
        const approved = await AgentToolCallRepository.newestIn(db, workspaceId, runId, ['APPROVED']);
        await writeTrail(db, scope, trail, 'SYSTEM');
        const held: HeldRun = { workspaceId, runId, bookId: run.bookId, projectLinkId: link.id, tool: link.tool as Tool, rootPath: link.rootPath, checkpointRoot: link.checkpointRoot, filesTrusted: link.filesTrusted, asked: asked?.data ?? null, claim: at };
        return { claimed: true, held, approved } as const;
    });
}

/** The sign of life. False: stop what you are doing, the run is no longer yours. */
export async function beatAgentRun(held: HeldRun, clock: StepClock = {}): Promise<boolean> {
    return inHostScope(held.workspaceId, async (db) => AgentRunRepository.heartbeat(db, held.workspaceId, held.runId, held.claim, await clockOf(db, clock)));
}

/** End every run of a workspace whose worker went silent (a host that starts asks this first). How many it ended. */
export async function settleLostRuns(workspaceId: string, clock: StepClock = {}): Promise<number> {
    const lost = await inHostScope(workspaceId, async (db) => AgentRunRepository.listLost(db, workspaceId, new Date((await clockOf(db, clock)).getTime() - STALE_RUN_MS), LOST_RUNS_A_SWEEP));
    let ended = 0;
    for (const run of lost) {
        ended += await inHostScope(workspaceId, async (db, scope) => {
            const trail: Trail = [];
            await settleProject(db, workspaceId, run.projectLinkId, await clockOf(db, clock), trail);
            await writeTrail(db, scope, trail, 'SYSTEM');
            return trail.some((e) => e.action === 'AGENT_RUN_STOPPED') ? 1 : 0;
        });
    }
    return ended;
}
const LOST_RUNS_A_SWEEP = 100;

// ─── What the host found ───────────────────────────────────────────

/**
 * A tool the host found or connected to. A tool whose side offers another list than before needs a new look by the
 * author before it may change anything. `trusted` is for the fake alone, whose list is ours.
 */
export async function recordToolConnection(
    workspaceId: string,
    seen: { tool: Tool; toolVersion: string; executable: string; adapterVersion: string | null; toolListSha256: Sha256 | null; supported: boolean; trusted: boolean },
    clock: StepClock = {},
): Promise<{ id: string; state: string }> {
    const executable = toolPathForStorage(seen.executable);
    return inHostScope(workspaceId, async (db) => {
        await ToolLocks.connections(db, workspaceId);
        const at = await clockOf(db, clock);
        const known = (await ToolConnectionRepository.listForTool(db, workspaceId, seen.tool)).find((c) => c.executable === executable) ?? null;
        // Turned off by the author, it stays off whatever is found.
        const state = known?.state === 'OFF' ? 'OFF'
            : !seen.supported ? 'UNSUPPORTED'
            : seen.trusted && seen.toolListSha256 ? 'READY'
            : !known ? 'FOUND'
            : known.state === 'READY' && known.toolListSha256 !== seen.toolListSha256 ? 'NEEDS_REVIEW'
            : known.state === 'UNSUPPORTED' || known.state === 'NOT_FOUND' ? 'FOUND'
            : (known.state as 'FOUND' | 'READY' | 'NEEDS_REVIEW');
        const now = { toolVersion: seen.toolVersion, adapterVersion: seen.adapterVersion, toolListSha256: seen.toolListSha256, state, lastSeenAt: at } as const;
        if (!known) return ToolConnectionRepository.create(db, workspaceId, { tool: seen.tool, executable, ...now });
        await ToolConnectionRepository.seen(db, workspaceId, known.id, now);
        return { id: known.id, state };
    });
}

// ─── The look for the programs of this computer (13.4) ─────────────

export type LookErrand = { ok: true; /** Which asking this look answers: a later one stays open. */ askedAt: Date | null; known: KnownProgram[]; /** Every linked project's folder: no program in one is ever started. */ apart: string[] } | { ok: false; why: 'WORKSPACE_DELETED' | 'NOT_PERMITTED' };

const lookErrand = async (db: PrismaTx, workspaceId: string, tools: readonly Tool[], askedAt: Date | null): Promise<Extract<LookErrand, { ok: true }>> => {
    const known: KnownProgram[] = [];
    for (const tool of tools) {
        // One nobody looked for is an adapter's own (the fake's), and no look can say that it is gone.
        for (const c of await ToolConnectionRepository.listForTool(db, workspaceId, tool)) if (c.foundBy) known.push({ id: c.id, tool, executable: c.executable, foundBy: c.foundBy as FoundBy, chosenByAuthor: c.chosenByAuthor });
    }
    return { ok: true, askedAt, known, apart: (await GameProjectLinkRepository.listLiveInWorkspace(db, workspaceId, LINKS_COMPARED_MAX)).map((l) => l.rootPath) };
};
/** May the host look round this computer for this person now? The look is under way from here on. */
export async function takeLookErrand(of: { workspaceId: string; userId: string }): Promise<LookErrand> {
    return inHostScope(of.workspaceId, async (db) => {
        if (!(await WorkspaceRepository.isLive(db, of.workspaceId))) return { ok: false, why: 'WORKSPACE_DELETED' } as const;
        const askedAt = (await ToolLookRepository.find(db, of.workspaceId))?.askedAt ?? null;
        const may = await mayUseTools(db, of.workspaceId, of.userId);
        if (askedAt) await ToolLookRepository.turn(db, of.workspaceId, askedAt, may ? 'RUNNING' : 'FAILED');
        return may ? lookErrand(db, of.workspaceId, TOOLS, askedAt) : ({ ok: false, why: 'NOT_PERMITTED' } as const);
    });
}
/** The same, for a run that needs this tool. Who may run was asked when the run was taken. */
export const lookErrandOfRun = (workspaceId: string, tool: Tool): Promise<Extract<LookErrand, { ok: true }>> => inHostScope(workspaceId, (db) => lookErrand(db, workspaceId, [tool], null));

/**
 * The version of a program that is there. A look that learned nothing, or only the beginning of it (a folder's "2027" where
 * the add-on had said "2027.3"), does not take back what was known.
 */
const versionOfFound = (known: ToolConnectionRow | undefined, said: string): string => (known && (said === UNKNOWN_VERSION || known.toolVersion.startsWith(`${said}.`)) ? known.toolVersion : said);
/** What became of it, from what was known. A new version of one the author allowed needs a new look by them. */
function stateOfFound(known: ToolConnectionRow | undefined, toolVersion: string): ConnectionState {
    if (!known || known.state === 'NOT_FOUND') return 'FOUND';
    const other = known.toolVersion !== toolVersion;
    if (known.state === 'UNSUPPORTED' && other) return 'FOUND';
    if (known.state === 'READY' && other) return 'NEEDS_REVIEW';
    return known.state as ConnectionState;
}

/**
 * Write down what a look found: `recordToolConnection` for many at once, by a look and not by an adapter, so nothing of
 * what an add-on said is touched. A program that is gone keeps its row (NOT_FOUND). The state of every one, by its path.
 */
export async function recordToolsFound(workspaceId: string, looked: LookedAt, o: { /** The look this ends; null: a run's, which nobody waits for on the page. */ askedAt: Date | null }, clock: StepClock = {}): Promise<Map<string, ConnectionState>> {
    return inHostScope(workspaceId, async (db) => {
        await ToolLocks.connections(db, workspaceId);
        const at = await clockOf(db, clock);
        const states = new Map<string, ConnectionState>();
        for (const tool of TOOLS) {
            const rows = await ToolConnectionRepository.listForTool(db, workspaceId, tool);
            for (const f of looked.found.filter((x) => x.tool === tool)) {
                const path = toolPathForStorage(f.executable);
                const known = rows.filter((r) => f.known.includes(r.id) || (r.foundBy !== null && r.executable === path));
                // One the author typed and that turns out to be here already is the row there was.
                const row = known.find((r) => r.lastSeenAt !== null) ?? known[0];
                // Read again: the author may have chosen one, or turned one off, while the look went on.
                const chosenByAuthor = f.chosenByAuthor || known.some((r) => r.chosenByAuthor);
                const toolVersion = versionOfFound(row, f.toolVersion);
                const state = stateOfFound(row, toolVersion);
                const how = { foundBy: chosenByAuthor ? 'AUTHOR' : f.foundBy, publisherChecked: f.publisherChecked, chosenByAuthor, problem: f.problem } as const;
                if (row) await ToolConnectionRepository.found(db, workspaceId, row.id, { executable: path, toolVersion, state, lastSeenAt: at, ...how });
                else if (rows.length < TOOL_CONNECTIONS_READ_MAX) rows.push(await ToolConnectionRepository.create(db, workspaceId, { tool, executable: path, toolVersion, adapterVersion: null, toolListSha256: null, state, lastSeenAt: at, ...how }));
                states.set(f.executable, state);
                for (const twin of known) {
                    if (twin.id !== row?.id && !(await ToolConnectionRepository.forgetUnseen(db, workspaceId, twin.id))) await ToolConnectionRepository.gone(db, workspaceId, twin.id, 'SAME_FILE');
                }
            }
        }
        for (const { id, problem } of looked.gone) await ToolConnectionRepository.gone(db, workspaceId, id, problem);
        if (o.askedAt) await ToolLookRepository.done(db, workspaceId, o.askedAt, at, looked.notes);
        return states;
    });
}
/** The look broke off. What was known stays as it was. */
export const failLook = (workspaceId: string, askedAt: Date | null): Promise<void> => inHostScope(workspaceId, async (db) => (askedAt ? ToolLookRepository.turn(db, workspaceId, askedAt, 'FAILED') : undefined));

/** What the host found where the author said the project is. False: the run is no longer this worker's, and nothing was written. */
export async function recordProjectFound(held: HeldRun, found: { state: Exclude<LinkState, 'UNLINKED'>; connectionId: string | null; engineVersion: string | null; projectFileId: string | null }): Promise<boolean> {
    return inHostScope(held.workspaceId, async (db) => (await holdRun(db, held)) !== null && GameProjectLinkRepository.found(db, held.workspaceId, held.projectLinkId, found));
}

/** The folders one is held apart from: more live links than this, and the ones linked last are not compared. */
const LINKS_COMPARED_MAX = 500;

export interface LinkToLookAt {
    link: GameProjectLinkRow;
    /** The folders of every other live link of the workspace, as they were typed. */
    others: string[];
}
export const linkToLookAt = async (db: PrismaTx, workspaceId: string, projectLinkId: string): Promise<LinkToLookAt | null> => {
    const all = await GameProjectLinkRepository.listLiveInWorkspace(db, workspaceId, LINKS_COMPARED_MAX);
    const link = all.find((l) => l.id === projectLinkId) ?? (await GameProjectLinkRepository.findLive(db, workspaceId, projectLinkId));
    return link ? { link, others: all.filter((l) => l.id !== link.id).map((l) => l.rootPath) } : null;
};
/** What a run needs to find its folder. Null: it was let go. */
export const linkOfRun = (held: HeldRun): Promise<LinkToLookAt | null> => inHostScope(held.workspaceId, (db) => linkToLookAt(db, held.workspaceId, held.projectLinkId));

/** What was done in the run so far, in order: what a planner may know of it. */
export async function callsSoFar(held: HeldRun): Promise<Array<{ commandId: string; status: string; verdict: string | null }>> {
    const lines = await inHostScope(held.workspaceId, (db) => AgentToolCallRepository.listForRun(db, held.workspaceId, held.runId, RUN_CALLS_MAX));
    return lines.map(({ commandId, status, verdict }) => ({ commandId, status, verdict }));
}

// ─── The folder, with no run ───────────────────────────────────────

export type FolderErrand = ({ ok: true } & LinkToLookAt) | { ok: false; why: 'WORKSPACE_DELETED' | 'NOT_LINKED' | 'RUN_IN_PROGRESS' | 'NOT_PERMITTED' | 'BOOK_READ_ONLY' };

/** May the host look into this folder, and write our own files there, for this person now? Never beside a run: its plan would no longer fit. */
export async function takeFolderErrand(of: { workspaceId: string; projectLinkId: string; userId: string }): Promise<FolderErrand> {
    const { workspaceId } = of;
    return inHostScope(workspaceId, async (db) => {
        if (!(await WorkspaceRepository.isLive(db, workspaceId))) return { ok: false, why: 'WORKSPACE_DELETED' } as const;
        const found = await linkToLookAt(db, workspaceId, of.projectLinkId);
        if (!found) return { ok: false, why: 'NOT_LINKED' } as const;
        const standing = await standingOf(db, workspaceId, found.link.bookId, of.userId);
        if (standing) return { ok: false, why: standing } as const;
        const live = await AgentRunRepository.liveOf(db, workspaceId, of.projectLinkId);
        return live ? ({ ok: false, why: 'RUN_IN_PROGRESS' } as const) : { ok: true, ...found };
    });
}

/** What stands where the author said the project is. The tool it was last seen with stays as it was. */
export const recordFolderFound = (workspaceId: string, projectLinkId: string, found: { state: Exclude<LinkState, 'UNLINKED'>; projectFileId: string | null }): Promise<boolean> =>
    inHostScope(workspaceId, (db) => GameProjectLinkRepository.located(db, workspaceId, projectLinkId, found));

/** What the host read of the folder's version control. False: the link is gone, or the author's answer is another by now. */
export const recordVersionControl = (workspaceId: string, projectLinkId: string, read: { filesTrusted: boolean; summary: VersionControlSummary }): Promise<boolean> =>
    inHostScope(workspaceId, async (db) => GameProjectLinkRepository.versionControlRead(db, workspaceId, projectLinkId, { filesTrusted: read.filesTrusted, versionControl: toolJsonForStorage(read.summary), at: await ToolLocks.now(db) }));

/** The bible as the bundle holds it, without the author's bio, read for this person; null when they may not have it now. */
export async function bibleForFolder(of: { workspaceId: string; bookId: string; userId: string }): Promise<BibleBundle | null> {
    return inHostScope(of.workspaceId, async (db) => {
        const now = await memberNow(db, of.workspaceId, of.bookId, of.userId);
        return 'no' in now ? null : readBibleBundle(db, now.ctx, of.bookId, { authorBio: false });
    });
}

export async function recordBibleWritten(workspaceId: string, projectLinkId: string): Promise<void> {
    await inHostScope(workspaceId, async (db) => GameProjectLinkRepository.bibleWritten(db, workspaceId, projectLinkId, await ToolLocks.now(db)));
}

// ─── The plan ──────────────────────────────────────────────────────

export interface Proposal {
    command: Command;
    /** What the tool said it would change. Null for a READ alone. */
    dryRun: DryRun | null;
    /** Why the tool could not say what it would change: its plan is kept as refused, so that the author can read why. */
    failed?: AdapterError | null;
    engine: EngineFacts;
    /** The connected tool's list, as this session has it. */
    toolListSha256: Sha256;
    /** Whether the adapter has to start the engine on the project for it, which is a BUILD too. */
    starting: boolean;
    /** What a copy of the project would hold, measured just now, or why there can be none. Null: nobody asked, so a change that needs one is refused. */
    checkpoint: CheckpointMeasured | null;
    /** A file it would write is read-only (13.6). */
    readOnly?: ReadOnlyReason | null;
    /** The model's turn that asked for it (13.5). */
    stepId?: string | null;
    /** Tests: the engine records to ask. */
    records?: RecordFacts;
}

export type ProposalResult =
    | { ok: true; call: AgentToolCallRow; next: 'READ'; /** False: "not checked on this version", said beside what it brings back. */ checked: boolean }
    | { ok: true; call: AgentToolCallRow; next: 'WAIT' | 'GO' }
    | { ok: false; code: string };

export const catalogueOf = (engine: EngineFacts): CommandCatalogue => (engine.fake ? FAKE_CATALOGUE : COMMANDS);

/** The codes of a call that has no copy to go back to. Why there is none is in its `result`. */
const NO_COPY: readonly string[] = ['CHECKPOINT_REQUIRED', 'CHECKPOINT_NO_SPACE'];
const codeOfRefused = (refused: CheckpointRefused | null): string => (refused?.code === 'CHECKPOINT_NO_SPACE' ? 'CHECKPOINT_NO_SPACE' : 'CHECKPOINT_REQUIRED');

/** Why a run stops when its plan is refused before the author sees it. */
const stopOfRefusal = (code: string): RunStopReason => (code === 'CHECKPOINT_REQUIRED' || code === 'CHECKPOINT_NO_SPACE' ? 'CHECKPOINT_FAILED' : code === 'CALL_UNSETTLED' ? 'CALL_UNKNOWN' : 'CALL_FAILED');

export async function proposeToolCall(held: HeldRun, plan: Proposal, clock: StepClock = {}): Promise<ProposalResult> {
    const { workspaceId } = held;
    const checked = checkCommand(catalogueOf(plan.engine), held.tool, plan.command, plan.starting);
    // A command we do not know has no effects to record, so no call is: the run stops, and the caller has the code.
    if (!checked.ok) {
        await endAgentRun(held, { reason: 'CALL_FAILED' }, clock);
        return { ok: false, code: checked.error.code };
    }
    const effects = [...mergeEffects(checked.value.effects, plan.dryRun?.effects ?? [])];
    const reads = isExactlyRead(effects);
    return inHostScope(held.workspaceId, async (db, scope): Promise<ProposalResult> => {
        const run = await holdRun(db, held);
        if (!run) return CLAIM_LOST;
        const at = await clockOf(db, clock);
        const trail: Trail = [];
        const position = (await AgentToolCallRepository.lastPosition(db, workspaceId, run.id)) + 1;
        if (position > run.maxCalls) {
            await stopRun(db, workspaceId, run, { reason: 'CALL_FAILED', at, claim: held.claim }, trail);
            await writeTrail(db, scope, trail, 'SYSTEM');
            return { ok: false, code: CALLS_SPENT };
        }
        const write = (more: { dryRun: string | null; stateSha256: string | null; status: 'PROPOSED' | 'APPROVED' | 'REFUSED'; errorCode?: string; result?: string | null }) =>
            AgentToolCallRepository.create(db, workspaceId, {
                bookId: run.bookId,
                runId: run.id,
                stepId: plan.stepId ?? null,
                position,
                commandId: plan.command.id,
                commandVersion: plan.command.version,
                effects,
                args: storedArgs(plan.command),
                argsSha256: sha256Of(planText(plan.command)),
                dryRun: more.dryRun,
                stateSha256: more.stateSha256,
                status: more.status,
                errorCode: more.errorCode ?? null,
                settledAt: more.status === 'REFUSED' ? at : null,
                checkpoint: more.status !== 'REFUSED' && needsCheckpoint(effects) && plan.checkpoint?.ok ? { files: plan.checkpoint.files, bytes: BigInt(plan.checkpoint.bytes) } : null,
                result: more.result ?? null,
            });
        if (reads) return { ok: true, call: await write({ dryRun: null, stateSha256: plan.dryRun?.stateSha256 ?? null, status: 'PROPOSED' }), next: 'READ', checked: engineChecked(plan.engine, plan.command.id, plan.records) };

        const { text: dryRun, tooLarge } = jsonOr(plan.dryRun);
        const code = await planRefusal();
        if (code) {
            const why = NO_COPY.includes(code) && plan.checkpoint?.ok === false ? refusedForStorage(plan.checkpoint.refused) : plan.failed ? resultForStorage({ refused: { code, detail: plan.failed.detail ?? null } }, rulesIn(plan.failed)) : null;
            const call = await write({ dryRun: tooLarge ? null : dryRun, stateSha256: plan.dryRun?.stateSha256 ?? null, status: 'REFUSED', errorCode: code, result: why });
            trail.push(refusedEvent(call, run.bookId, code));
            await stopRun(db, workspaceId, run, { reason: stopOfRefusal(code), at, claim: held.claim }, trail);
            await writeTrail(db, scope, trail, 'SYSTEM');
            return { ok: false, code };
        }
        const allowed = mayHoldForRun(effects) && (await ToolApprovalRepository.forRun(db, workspaceId, run.id)) !== null;
        const call = await write({ dryRun, stateSha256: (plan.dryRun as DryRun).stateSha256, status: allowed ? 'APPROVED' : 'PROPOSED' });
        if (allowed) return { ok: true, call, next: 'GO' };
        await AgentRunRepository.move(db, workspaceId, run.id, { from: ['RUNNING'], to: 'WAITING_APPROVAL', claim: held.claim, at });
        return { ok: true, call, next: 'WAIT' };

        /** Why the author is not even asked. */
        async function planRefusal(): Promise<string | null> {
            if (isSwitchedOff(effects)) return 'CAPABILITY_REFUSED';
            if (!plan.dryRun) return plan.failed?.code ?? 'INVALID_ARGS';
            // A tool that could not show all it holds cannot say what a change would touch (13.1, rule 5).
            if (plan.dryRun.truncated || tooLarge) return 'TOO_LARGE';
            if (!engineChecked(plan.engine, plan.command.id, plan.records)) return ENGINE_NOT_CHECKED;
            const link = await GameProjectLinkRepository.find(db, workspaceId, held.bookId, held.projectLinkId);
            const connection = folderProblem(link) ?? connectionProblem(await connectionOf(db, held, link), plan.toolListSha256);
            if (connection) return connection;
            if (await AgentToolCallRepository.unsettledOf(db, workspaceId, held.projectLinkId)) return 'CALL_UNSETTLED';
            if (plan.readOnly) return plan.readOnly;
            // The tool would refuse it whatever the author says yes to. The plan is kept: it names what somebody changed.
            if (plan.dryRun.changes.some((c) => c.editedByHand)) return 'EDITED_BY_HAND';
            if (needsCheckpoint(effects) && !plan.checkpoint?.ok) return codeOfRefused(plan.checkpoint?.refused ?? null);
            return null;
        }
    });
}

/** JSON fit to store, or a word that it is too large. */
function jsonOr(value: unknown): { text: string | null; tooLarge: boolean } {
    if (value === null || value === undefined) return { text: null, tooLarge: false };
    try {
        return { text: toolJsonForStorage(value), tooLarge: false };
    } catch (err) {
        if (err instanceof ToolJsonTooLargeError) return { text: null, tooLarge: true };
        throw err;
    }
}

// ─── The yes, asked again ──────────────────────────────────────────

/** What the host saw just now, in this session, on this project. */
export interface SeenNow {
    dryRun: DryRun;
    toolListSha256: Sha256;
    /** A file it would write is read-only now. */
    readOnly?: ReadOnlyReason | null;
}

export type ApprovedCheck = { ok: true; call: AgentToolCallRow } | { ok: false; code: string; /** The same change as a new plan, waiting for a new yes. */ offered?: string | null };

type Judged = { yes: { call: AgentToolCallRow; run: AgentRunRow; approval: ToolApprovalRow } } | { no: Extract<ApprovedCheck, { ok: false }> };

/** Every question between a yes and its use. A no has already changed the rows it had to. */
async function judge(db: PrismaTx, held: HeldRun, callId: string, now: SeenNow, at: Date, trail: Trail): Promise<Judged> {
    const { workspaceId } = held;
    const run = await holdRun(db, held);
    if (!run) return { no: CLAIM_LOST };
    await ToolLocks.call(db, workspaceId, callId);
    const call = await AgentToolCallRepository.find(db, workspaceId, run.id, callId);
    const approval = call ? ((await ToolApprovalRepository.forCall(db, workspaceId, callId)) ?? (mayHoldForRun(call.effects) ? await ToolApprovalRepository.forRun(db, workspaceId, run.id) : null)) : null;
    if (!call || !approval || approval.decision !== 'APPROVED') return { no: { ok: false, code: 'NOT_APPROVED' } };
    // One yes, one use: a call that went on already, or whose yes was used, is not sent again.
    if (call.status !== 'APPROVED' || approval.usedAt) return { no: { ok: false, code: 'APPROVAL_USED' } };

    const stop = async (code: string, reason: RunStopReason): Promise<Judged> => {
        await AgentToolCallRepository.refuse(db, workspaceId, call.id, code, at);
        trail.push(refusedEvent(call, run.bookId, code));
        await stopRun(db, workspaceId, run, { reason, at, claim: held.claim }, trail);
        return { no: { ok: false, code } };
    };
    // Whoever asked for the run, and whoever said yes: either may have been let go since.
    const standing = (await standingOf(db, workspaceId, run.bookId, run.requestedById)) ?? (approval.decidedById === run.requestedById ? null : await standingOf(db, workspaceId, run.bookId, approval.decidedById));
    if (standing) return stop(standing, standing);
    const link = await GameProjectLinkRepository.find(db, workspaceId, run.bookId, run.projectLinkId);
    const connection = folderProblem(link) ?? connectionProblem(await connectionOf(db, held, link), now.toolListSha256);
    if (connection) return stop(connection, 'CALL_FAILED');
    if (now.readOnly) return stop(now.readOnly, 'CALL_FAILED');
    // The yes was for exactly this: this command with these arguments, against this state.
    if (!argsAsPlanned(call) || (approval.scope === 'CALL' && (approval.commandSha256 !== callCommandSha256(call) || approval.stateSha256 !== call.stateSha256))) return stop('PLAN_CHANGED', 'CALL_FAILED');
    if (approval.expiresAt && approval.expiresAt.getTime() <= at.getTime()) {
        await lapse(db, workspaceId, run, call, at, trail);
        const again = await AgentToolCallRepository.newestIn(db, workspaceId, run.id, ['PROPOSED']);
        return { no: { ok: false, code: 'APPROVAL_EXPIRED', offered: again?.id ?? null } };
    }
    if (isAsPlanned(call, now.dryRun)) return { yes: { call, run, approval } };
    // Another project than the one the author said yes to. Offered again as the tool sees it now, while that is a plan at all.
    await AgentToolCallRepository.refuse(db, workspaceId, call.id, 'STATE_CHANGED', at);
    trail.push(refusedEvent(call, run.bookId, 'STATE_CHANGED'));
    const effects = mergeEffects(storedEffects(call), now.dryRun.effects);
    const plan = now.dryRun.truncated || isSwitchedOff(effects) || jsonOr(now.dryRun).tooLarge || (needsCheckpoint(effects) && call.checkpointBytes === null) ? null : { effects, dryRun: now.dryRun };
    const again = plan ? await offerAgain(db, workspaceId, run, call, plan) : null;
    if (again) await AgentRunRepository.move(db, workspaceId, run.id, { from: ['RUNNING'], to: 'WAITING_APPROVAL', claim: held.claim, at });
    else await stopRun(db, workspaceId, run, { reason: 'STATE_CHANGED', at, claim: held.claim }, trail);
    return { no: { ok: false, code: 'STATE_CHANGED', offered: again?.id ?? null } };
}

const storedEffects = (call: AgentToolCallRow): Effect[] => call.effects as Effect[];

/** The same state, and nothing more than was shown: no other effect, no other file. */
function isAsPlanned(call: AgentToolCallRow, now: DryRun): boolean {
    const shown = storedDryRun(call);
    if (!shown || now.truncated || now.stateSha256 !== call.stateSha256) return false;
    const files = new Set<string>(shown.writes);
    return now.effects.every((e) => call.effects.includes(e)) && now.writes.every((p) => files.has(p));
}

/** Before the checkpoint is taken: nothing is copied for a plan that no longer stands. */
export async function recheckApprovedCall(held: HeldRun, callId: string, now: SeenNow, clock: StepClock = {}): Promise<ApprovedCheck> {
    return inHostScope(held.workspaceId, async (db, scope) => {
        const trail: Trail = [];
        const judged = await judge(db, held, callId, now, await clockOf(db, clock), trail);
        await writeTrail(db, scope, trail, 'SYSTEM');
        return 'yes' in judged ? { ok: true, call: judged.yes.call } : judged.no;
    });
}

/** What a capability is made of (13.1's `Capability`, less what only the host knows). */
export interface IntendedCall {
    ok: true;
    call: AgentToolCallRow;
    command: Command;
    commandSha256: Sha256;
    stateSha256: Sha256;
    checkpointId: string | null;
    effects: readonly Effect[];
    writes: readonly ProjectPath[];
    expiresAt: Date;
}

/** Use the yes and write the intention down, in one commit. After it, and only after it, the tool may be asked. */
export async function intendToolCall(held: HeldRun, callId: string, now: SeenNow, checkpoint: CheckpointTaken | null, clock: StepClock = {}): Promise<IntendedCall | Extract<ApprovedCheck, { ok: false }>> {
    const { workspaceId } = held;
    return inHostScope(held.workspaceId, async (db, scope) => {
        const trail: Trail = [];
        const at = await clockOf(db, clock);
        const judged = await judge(db, held, callId, now, at, trail);
        const refuse = async (no: Extract<ApprovedCheck, { ok: false }>) => {
            await writeTrail(db, scope, trail, 'SYSTEM');
            return no;
        };
        if ('no' in judged) return refuse(judged.no);
        const { call, run, approval } = judged.yes;
        if (checkpoint?.ok === false || (needsCheckpoint(storedEffects(call)) && !checkpoint)) {
            const refused = checkpoint?.ok === false ? checkpoint.refused : refusedBy('CHECKPOINT_REQUIRED');
            const code = codeOfRefused(refused);
            await AgentToolCallRepository.refuseWithoutCopy(db, workspaceId, call.id, code, at, refusedForStorage(refused));
            trail.push(refusedEvent(call, run.bookId, code));
            await stopRun(db, workspaceId, run, { reason: 'CHECKPOINT_FAILED', at, claim: held.claim }, trail);
            return refuse({ ok: false, code });
        }
        const checkpointId = checkpoint?.ok ? checkpoint.checkpointId : null;
        // A RUN approval is not used up; it ends with its run.
        const used = approval.scope === 'RUN' || (await ToolApprovalRepository.use(db, workspaceId, approval.id, at));
        if (!used || !(await AgentToolCallRepository.intend(db, workspaceId, call.id, { checkpointId, at }))) return refuse({ ok: false, code: 'APPROVAL_USED' });
        await AgentRunRepository.move(db, workspaceId, run.id, { from: ['RUNNING'], to: 'WAITING_TOOL', claim: held.claim, at });
        const command = storedCommand(call);
        return {
            ok: true,
            call,
            command,
            commandSha256: callCommandSha256(call),
            stateSha256: call.stateSha256 as Sha256,
            checkpointId,
            effects: storedEffects(call),
            writes: (storedDryRun(call) as DryRun).writes,
            expiresAt: approval.expiresAt ?? new Date(at.getTime() + APPROVAL_LIFETIME_MS),
        } as const;
    });
}

// ─── What became of it ─────────────────────────────────────────────

/** The injection rules a tool's answer sets off; none for one too large to be stored. */
function rulesIn(answer: unknown): string[] {
    const { text } = jsonOr(answer);
    return text === null ? [] : scanInjection(text).ruleIds;
}
/**
 * A tool's answer as it is stored: whole or not at all, with the injection rules it set off. It never throws for size: the
 * tool has acted by now, and a call that could not be settled would be lost.
 */
function resultForStorage(answer: Record<string, unknown>, injectionRules: readonly string[] = rulesIn(answer)): string {
    return jsonOr({ ...answer, injectionRules: [...injectionRules] }).text ?? toolJsonForStorage({ tooLarge: true, injectionRules: [...injectionRules] });
}

export type Settled = { settled: true; goesOn: boolean; stopped: RunStopReason | null } | { settled: false };

const settledEvent = (call: AgentToolCallRow, bookId: string, as: { status: string; errorCode: string | null; verdict: Verdict | null }): Trail[number] => ({
    action: 'TOOL_CALL_SETTLED',
    entityType: 'AgentToolCall',
    entityId: call.id,
    details: { ...callDetails(call, bookId), status: as.status, ...(as.errorCode ? { errorCode: as.errorCode } : {}), ...(as.verdict ? { verdict: as.verdict } : {}) },
});

/** What the project looked like around a batch (13.3): only for one that was sent under a copy. */
export interface AroundBatch {
    /** The files of the plan were not the ones in the copy any more, so nothing was sent. */
    moved: boolean;
    /** How many things changed that the plan did not name; null: the project could not be looked at afterwards. */
    undeclared: number | null;
}
/** Why the run stops here, or null: it goes on. What the plan did not name outweighs what the tool says of itself. */
function stopAfter(said: ApplyOutcome, verdict: Verdict | null, around: AroundBatch | null): RunStopReason | null {
    if (said.outcome === 'UNKNOWN') return 'CALL_UNKNOWN';
    if (around?.moved) return 'STATE_CHANGED';
    if (around?.undeclared) return 'UNDECLARED_WRITE';
    if (said.outcome !== 'EXECUTED') return 'CALL_FAILED';
    return verdict === 'MATCHED' && around?.undeclared !== null ? null : 'READ_BACK_FAILED';
}

/**
 * What the tool said, and what was read back afterwards (null: it could not be). `settled: false`: the run is no longer
 * this worker's, and the call has become UNKNOWN; only `settleUnknownCall` may say more.
 */
export async function settleToolCall(held: HeldRun, callId: string, said: ApplyOutcome, readBack: ReadBack | null, around: AroundBatch | null = null, clock: StepClock = {}, landing: Landing | null = null): Promise<Settled> {
    const { workspaceId } = held;
    const verdict: Verdict | null = said.outcome === 'EXECUTED' ? (readBack?.verdict ?? 'NOT_ASSESSED') : (readBack?.verdict ?? null);
    const errorCode = said.outcome === 'UNKNOWN' ? said.reason : said.outcome === 'EXECUTED' ? null : said.error.code;
    const reason = stopAfter(said, verdict, around);
    const result = resultForStorage({ said, readBack });
    return inHostScope(held.workspaceId, async (db, scope): Promise<Settled> => {
        const run = await holdRun(db, held);
        const call = run ? await AgentToolCallRepository.find(db, workspaceId, held.runId, callId) : null;
        if (!run || !call) return { settled: false };
        const at = await clockOf(db, clock);
        const as = { status: said.outcome, errorCode, verdict } as const;
        if (!(await AgentToolCallRepository.settle(db, workspaceId, call.id, { from: ['INTENDED'], ...as, result, settledAt: said.outcome === 'UNKNOWN' ? null : at }))) return { settled: false };
        const landed = landing && readBack ? await landing(db, { workspaceId, bookId: run.bookId, projectLinkId: run.projectLinkId, toolCallId: call.id, back: readBack }) : [];
        const trail: Trail = [settledEvent(call, run.bookId, as), ...landed];
        if (reason) await stopRun(db, workspaceId, run, { reason, at, claim: held.claim }, trail);
        else await AgentRunRepository.move(db, workspaceId, run.id, { from: ['WAITING_TOOL'], to: 'RUNNING', claim: held.claim, at });
        await writeTrail(db, scope, trail, 'SYSTEM');
        return { settled: true, goesOn: reason === null, stopped: reason };
    });
}

/**
 * What a look brought back. It changed nothing in the project, so the trail holds no line for it; the call's own row does.
 * What it made in its own folder is kept with it, or neither is (`landing`).
 */
export async function settleReadCall(held: HeldRun, callId: string, looked: { ok: true; value: unknown } | { ok: false; error: AdapterError }, clock: StepClock = {}, landing: LookLanding | null = null): Promise<Settled> {
    const { workspaceId } = held;
    const result = resultForStorage({ looked });
    return inHostScope(held.workspaceId, async (db, scope): Promise<Settled> => {
        const run = await holdRun(db, held);
        const call = run ? await AgentToolCallRepository.find(db, workspaceId, held.runId, callId) : null;
        if (!run || !call || !isExactlyRead(storedEffects(call))) return { settled: false };
        const at = await clockOf(db, clock);
        const done = await AgentToolCallRepository.settle(db, workspaceId, call.id, { from: ['PROPOSED'], status: looked.ok ? 'EXECUTED' : 'FAILED', errorCode: looked.ok ? null : looked.error.code, verdict: null, result, settledAt: at });
        if (!done) return { settled: false };
        if (looked.ok) {
            if (landing) await writeTrail(db, scope, await landing(db, { workspaceId, bookId: run.bookId, requestedById: run.requestedById }), 'SYSTEM');
            return { settled: true, goesOn: true, stopped: null };
        }
        const trail: Trail = [];
        await stopRun(db, workspaceId, run, { reason: 'CALL_FAILED', at, claim: held.claim }, trail);
        await writeTrail(db, scope, trail, 'SYSTEM');
        return { settled: true, goesOn: false, stopped: 'CALL_FAILED' };
    });
}

/** A call that is still open because nobody knows what it did, with its folder; null once somebody settled it. */
export async function unknownCallToCheck(payload: { workspaceId: string; runId: string; callId: string }): Promise<({ bookId: string; tool: Tool; command: Command } & LinkToLookAt) | null> {
    const { workspaceId } = payload;
    return inHostScope(workspaceId, async (db) => {
        if (!(await WorkspaceRepository.isLive(db, workspaceId))) return null;
        const run = await AgentRunRepository.find(db, workspaceId, payload.runId);
        const call = run ? await AgentToolCallRepository.find(db, workspaceId, run.id, payload.callId) : null;
        if (!run || !call || call.status !== 'UNKNOWN' || call.settledAt) return null;
        const found = await linkToLookAt(db, workspaceId, run.projectLinkId);
        return found ? { bookId: run.bookId, tool: found.link.tool as Tool, command: storedCommand(call), ...found } : null;
    });
}

/**
 * A call nobody could account for, read back. MATCHED is EXECUTED; MISMATCHED with the state of before is FAILED;
 * anything else is for the author to look at, and stays UNKNOWN and open. The run it belonged to stays as it ended.
 */
export async function settleUnknownCall(workspaceId: string, at: { bookId: string; runId: string; callId: string }, back: ReadBack, clock: StepClock = {}, landing: Landing | null = null): Promise<'EXECUTED' | 'FAILED' | 'ASK_AUTHOR' | null> {
    const rules = rulesIn(back);
    return inHostScope(workspaceId, async (db, scope) => {
        const run = await AgentRunRepository.findInBook(db, workspaceId, at.bookId, at.runId);
        if (!run) return null;
        await ToolLocks.project(db, run.projectLinkId);
        await ToolLocks.run(db, run.id);
        const call = await AgentToolCallRepository.find(db, workspaceId, run.id, at.callId);
        if (!call || call.status !== 'UNKNOWN' || call.settledAt || !call.stateSha256) return null;
        const was = settleUnknown(call.stateSha256 as Sha256, back);
        const open = was === 'ASK_AUTHOR';
        // What the tool said at the time stays beside what was found later.
        const { injectionRules: earlier = [], ...said } = (call.result ? JSON.parse(call.result) : {}) as { injectionRules?: string[] };
        const result = resultForStorage({ ...said, readBack: back }, [...new Set([...earlier, ...rules])]);
        const as = { status: open ? 'UNKNOWN' : was, errorCode: was === 'EXECUTED' ? null : call.errorCode, verdict: back.verdict } as const;
        await AgentToolCallRepository.settle(db, workspaceId, call.id, { from: ['UNKNOWN'], ...as, result, settledAt: open ? null : await clockOf(db, clock) });
        const landed = landing && was === 'EXECUTED' ? await landing(db, { workspaceId, bookId: run.bookId, projectLinkId: run.projectLinkId, toolCallId: call.id, back }) : [];
        if (!open) await writeTrail(db, scope, [settledEvent(call, run.bookId, as), ...landed], 'SYSTEM');
        return was;
    });
}

// ─── The end of a run, and the steps of a model ────────────────────

/** Everything planned is done (no reason), or the host stops it. False: it was no longer this worker's. */
export async function endAgentRun(held: HeldRun, end: { reason: RunStopReason | null }, clock: StepClock = {}): Promise<boolean> {
    const { workspaceId } = held;
    return inHostScope(held.workspaceId, async (db, scope) => {
        const run = await holdRun(db, held);
        if (!run) return false;
        const at = await clockOf(db, clock);
        if (end.reason === null) return AgentRunRepository.end(db, workspaceId, run.id, { from: ['RUNNING'], status: 'DONE', stopReason: null, claim: held.claim, at });
        const trail: Trail = [];
        const stopped = await stopRun(db, workspaceId, run, { reason: end.reason, at, claim: held.claim }, trail);
        await writeTrail(db, scope, trail, 'SYSTEM');
        return stopped;
    });
}

/** One turn of a model (13.5's loop writes them). Kept whole, once, and never changed. */
export async function recordAgentStep(held: HeldRun, step: { aiCallId: string | null; request: unknown; answer: unknown; stopReason: string | null }): Promise<string | null> {
    const { workspaceId } = held;
    const [request, answer] = [toolJsonForStorage(step.request), step.answer === null ? null : toolJsonForStorage(step.answer)];
    return inHostScope(held.workspaceId, async (db) => {
        const run = await holdRun(db, held);
        if (!run) return null;
        const position = (await AgentStepRepository.lastPosition(db, workspaceId, run.id)) + 1;
        return (await AgentStepRepository.create(db, workspaceId, { bookId: run.bookId, runId: run.id, position, aiCallId: step.aiCallId, request, answer, stopReason: step.stopReason })).id;
    });
}
