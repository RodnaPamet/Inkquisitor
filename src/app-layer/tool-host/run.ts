/**
 * ONE RUN, CARRIED OUT (Phase 13.2, D77): the job `game-run`. The steps that touch the database are
 * `usecases/tool-call-steps.ts`'s, each a transaction of its own; here is what happens between them, where the tool works
 * and no transaction is open. A job goes on until the author is needed, or the run is over; a yes sends a new one.
 *
 *   claim → the folder → the tool → [the approved call] → plan → look, or ask the author → ...
 *
 * AN APPROVED CALL: what the tool says now, asked again; the checkpoint; asked once more, and the yes used in the same
 * commit as the intention; are its files still the ones in the copy; then the capability, the change, the reading back,
 * and what changed meanwhile, whatever came of it. In that order, and no step twice. What the plan did not name stops
 * the run (13.3).
 *
 * THE SIGN OF LIFE has a timer of its own, so a slow render is not a dead worker. When it is told that the run is no
 * longer this worker's (the author stopped it), whatever is under way is called off.
 *
 * WHEN SOMETHING GOES WRONG, the run stops with a reason and a call that was sent stays UNKNOWN: this file never decides
 * that a change did not happen. Nothing a tool said, no path and no goal reaches a log line; ids and codes do.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { GameRunPayload, ToolCallCheckPayload } from '@/app-layer/jobs/types';
import type { AgentToolCallRow } from '@/app-layer/repositories/tools.repository';
import { storedCommand, type Landing } from '@/app-layer/usecases/agent-run-common';
import { assetDeskOf, type HostAssetDesk } from '@/app-layer/usecases/asset-prepare-steps';
import { landLevel, levelDeskOf, type HostLevelDesk } from '@/app-layer/usecases/level-build-steps';
import {
    beatAgentRun,
    callsSoFar,
    catalogueOf,
    claimAgentRun,
    endAgentRun,
    intendToolCall,
    linkOfRun,
    proposeToolCall,
    recheckApprovedCall,
    recordProjectFound,
    recordToolConnection,
    settleReadCall,
    settleToolCall,
    settleUnknownCall,
    unknownCallToCheck,
    type HeldRun,
} from '@/app-layer/usecases/tool-call-steps';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { projectDataFolder } from '@/lib/tools/app-data';
import type { CheckpointMeasured, CheckpointPlace, CheckpointRequest, CheckpointTaken } from '@/lib/tools/checkpoint-slot';
import { refusedBy } from '@/lib/tools/checkpoint-view';
import { openEditorOf } from '@/lib/tools/checkpoint/rollback';
import { checkCommand } from '@/lib/tools/command';
import { adapterError, type AdapterError, type ApplyOutcome, type CallOptions, type Command, type DryRun, type EditorAdapter, type Installation, type ReadBack, type Session, type Tool } from '@/lib/tools/contract';
import { mergeEffects, needsCheckpoint, type Effect } from '@/lib/tools/effects';
import type { EngineFacts } from '@/lib/tools/engine-check';
import { writePlan } from '@/lib/tools/plan-file';
import { findProjectFolder } from '@/lib/tools/project-folder';
import { checkpointAtMost, RUN_HEARTBEAT_MS, type RunStopReason } from '@/lib/tools/run-vocabulary';
import { readOnlyFiles, type ReadOnlyReason } from '@/lib/tools/vcs/perforce';
import type { ToolHostDeps } from './deps';
import { findInstalled, mayStartHere } from './discover';
import { openFolder } from './folder';
import { keepPrepared } from './prepare';

export interface RunOutcome {
    ran: boolean;
    /** Where the job left the run: a stop reason, or one of these. */
    outcome: string;
}

/** The run stops, and this is why. `detail` is a code for the log. */
class RunStops extends Error {
    constructor(
        readonly reason: RunStopReason,
        readonly detail: string,
    ) {
        super(detail);
    }
}
/** The run is over, or waits for the author, or is somebody else's: there is nothing left to do for this job. */
class JobIsOver extends Error {
    constructor(readonly outcome: string) {
        super(outcome);
    }
}

/** No call of any command may take longer; each command's own limit is shorter, and its adapter keeps it. */
const CALL_MAX_MS = 60 * 60_000;
const newCallId = (): string => randomBytes(16).toString('hex');

/** A tool, connected to the project, for the length of one job. */
export interface Desk {
    readonly root: string;
    readonly adapter: EditorAdapter;
    readonly fake: boolean;
    readonly ours: boolean;
    readonly jobsRoot: string;
    readonly installation: Installation;
    readonly session: Session;
    readonly options: (callId?: string) => CallOptions;
    /** What a level's read-back found, for its receipt (14.3). */
    readonly levels: HostLevelDesk;
    /** What was made of an asset, for its next version (14.4). */
    readonly assets: HostAssetDesk;
}
/** What the last read-back leaves behind; null: nothing beside the call. */
function landingOf({ levels }: Desk): Landing | null {
    const built = levels.takeLanded();
    return built && landLevel(built);
}

const engineOf = (d: Desk): EngineFacts => (d.fake ? { fake: true } : { fake: false, tool: d.session.tool, toolVersion: d.session.toolVersion });

/** The first installation that may be used, connected; or the adapter's code. One that nobody has checked may be used to look. */
export async function sitDown(deps: ToolHostDeps, at: { workspaceId: string; tool: Tool; root: string; bookId: string; projectLinkId: string }, signal: AbortSignal): Promise<{ desk: Desk } | { error: string }> {
    const { workspaceId, tool } = at;
    const dataFolder = projectDataFolder(deps.appData, at.bookId);
    const jobsRoot = path.join(dataFolder, 'jobs');
    await mkdir(jobsRoot, { recursive: true });
    const levels = levelDeskOf(at);
    const assets = assetDeskOf({ workspaceId, bookId: at.bookId, appData: deps.appData });
    const offered = deps.offer({
        tool,
        projectRoot: at.root,
        jobsRoot,
        dataFolder,
        verifyMac: deps.capabilities.verify,
        lock: deps.lock,
        find: (s) => findInstalled(deps, workspaceId, tool, s),
        mayStart: (executable, s) => mayStartHere(deps, workspaceId, tool, executable, s),
        levels,
        assets,
    });
    if (!offered) return { error: 'NOT_INSTALLED' };
    const { adapter, fake, ours } = offered;
    // One host, one job at a time: whatever lies here is of a call that was cut off.
    if (!fake) for (const left of await readdir(jobsRoot)) await dropJob(jobsRoot, left);
    const found = await adapter.discover(signal);
    const installation = found.find((i) => i.supported === 'YES') ?? found.find((i) => i.supported === 'UNTESTED');
    if (!installation) {
        for (const i of found) await recordToolConnection(workspaceId, { tool, toolVersion: i.toolVersion, executable: i.executable, adapterVersion: null, toolListSha256: null, supported: false, trusted: false });
        return { error: found.length > 0 ? 'VERSION_UNSUPPORTED' : 'NOT_INSTALLED' };
    }
    const options = (callId = newCallId()): CallOptions => ({ callId, deadlineMs: CALL_MAX_MS, signal });
    const connected = await adapter.connect({ installation, projectRoot: at.root }, options());
    return connected.ok ? { desk: { root: at.root, adapter, fake, ours, jobsRoot, installation, session: connected.value, options, levels, assets } } : { error: connected.error.code };
}

/** A call's own folder is of no use once it is settled: what came of it is in its row. The stand-in's stay, for a test to look at. */
const dropJob = (jobsRoot: string, folder: string): Promise<void> => rm(path.join(jobsRoot, folder), { recursive: true, force: true }).catch(() => undefined);
const callIsOver = async (d: Desk, callId: string): Promise<void> => (d.fake ? undefined : dropJob(d.jobsRoot, callId));

const dryRunOf = async (d: Desk, command: Command): Promise<DryRun> => {
    const r = await d.adapter.dryRun(d.session, command, d.options());
    if (!r.ok) throw new RunStops('CALL_FAILED', r.error.code);
    return r.value;
};
/** Why a file it would write may not be written: nobody checked it out of Perforce, or it is read-only. A tool might not ask. */
const readOnlyOf = async (d: Desk, dryRun: DryRun): Promise<ReadOnlyReason | null> => (await readOnlyFiles(d.root, dryRun.writes))?.why ?? null;
/** What was read back, or null: it could not be. */
const readBackOf = async (d: Desk, command: Command): Promise<ReadBack | null> => {
    const r = await d.adapter.readBack(d.session, command, d.options());
    return r.ok ? r.value : null;
};

const placeOfRun = (held: HeldRun, d: Desk): CheckpointPlace => ({ workspaceId: held.workspaceId, bookId: held.bookId, projectLinkId: held.projectLinkId, tool: held.tool, projectRoot: d.root, checkpointRoot: held.checkpointRoot, filesTrusted: held.filesTrusted });
/** Whatever goes wrong with a copy, there is none: nothing is changed without it. Its name reaches the log, and nothing else of it. */
const noCopy = (held: HeldRun) => (err: unknown): { ok: false; refused: ReturnType<typeof refusedBy> } => {
    logger.warn('tool_host.checkpoint_failed', { component: 'tool-host', runId: held.runId, code: safeErrorMeta(err).code ?? safeErrorMeta(err).name });
    return { ok: false, refused: refusedBy('CHECKPOINT_REQUIRED', 'DISK_ERROR') };
};

/** From the author's yes to the proof. */
async function carryOut(deps: ToolHostDeps, held: HeldRun, d: Desk, call: AgentToolCallRow, signal: AbortSignal): Promise<void> {
    const command = storedCommand(call);
    const seen = async () => {
        const dryRun = await dryRunOf(d, command);
        return { dryRun, toolListSha256: d.session.toolListSha256, readOnly: await readOnlyOf(d, dryRun) };
    };
    const before = await seen();
    const still = await recheckApprovedCall(held, call.id, before);
    if (!still.ok) throw new JobIsOver(still.code);
    const store = needsCheckpoint(call.effects as Effect[]) ? deps.checkpoints : null;
    const place = placeOfRun(held, d);
    const wanted: CheckpointRequest = {
        ...place,
        runId: held.runId,
        toolCallId: call.id,
        writes: before.dryRun.writes,
        confirmedBytes: checkpointAtMost(Number(call.checkpointBytes ?? 0)),
        editor: openEditorOf(d.adapter, d.session, () => d.options()),
    };
    const checkpoint: CheckpointTaken | null = store ? await store.take(wanted, signal).catch(noCopy(held)) : null;
    /** The second look. It has no signal: what the batch left has to be known, most of all when it was called off. */
    const finish = async (sent: boolean) => (store && checkpoint?.ok ? store.finish(place, checkpoint.checkpointId, sent).catch(noCopy(held)) : null);
    let intended: Awaited<ReturnType<typeof intendToolCall>>;
    try {
        signal.throwIfAborted();
        intended = await intendToolCall(held, call.id, await seen(), checkpoint);
    } catch (err) {
        await finish(false); // the copy says that nothing was sent, and offers no rollback
        throw err;
    }
    if (!intended.ok) {
        await finish(false);
        throw new JobIsOver(intended.code);
    }
    const { commandSha256, stateSha256, checkpointId, effects, writes } = intended;
    const capability = deps.capabilities.mint({ callId: call.id, instanceId: d.session.instanceId, commandSha256, stateSha256, checkpointId, effects, writes, expiresAt: intended.expiresAt.toISOString() });
    // The author may have saved one of these files since it was copied. Then nothing is sent, and the plan is made again.
    const copied = store && checkpoint?.ok ? await store.stillHeld(place, checkpoint.checkpointId).catch(noCopy(held)) : null;
    const moved = copied !== null && (!copied.ok || copied.moved.length > 0);
    const said: ApplyOutcome = moved ? { outcome: 'FAILED', error: adapterError('STATE_CHANGED', 'MOVED_SINCE_COPY') } : await d.adapter.apply(d.session, intended.command, capability, d.options(call.id));
    const back = said.outcome === 'EXECUTED' || said.outcome === 'PARTIAL' ? await readBackOf(d, intended.command) : null;
    const after = await finish(!moved);
    // While nothing was sent, whatever changed is the author's own.
    const settled = await settleToolCall(held, call.id, said, back, checkpoint?.ok ? { moved, undeclared: moved ? 0 : after?.ok ? after.seen.undeclared : null } : null, {}, landingOf(d));
    await callIsOver(d, call.id);
    if (!settled.settled) throw new JobIsOver('CLAIM_LOST');
    if (!settled.goesOn) throw new JobIsOver(settled.stopped ?? 'STOPPED');
}

/** Plan the next command: look at once, ask the author, or go on where they said yes for the run. */
async function goOn(deps: ToolHostDeps, held: HeldRun, d: Desk, next: Command, signal: AbortSignal): Promise<void> {
    const engine = engineOf(d);
    const asked = checkCommand(catalogueOf(engine), held.tool, next);
    let command = next;
    let dryRun: DryRun | null = null;
    let failed: AdapterError | null = null;
    // Anything but a look names the file of its plan, so that is written first. Whatever else is wrong with a command is
    // the next step's to refuse.
    if (!asked.ok && asked.error.detail === 'PLAN') {
        const planned = await writePlan(d.root, next);
        if (!planned.ok) throw new RunStops('CALL_FAILED', planned.error.code);
        command = planned.value;
        const said = await d.adapter.dryRun(d.session, command, d.options());
        if (said.ok) dryRun = said.value;
        else failed = said.error;
    }
    const readOnly = dryRun && (await readOnlyOf(d, dryRun));
    // The size of the copy is part of what the author is asked, so it is measured before they are.
    const known = checkCommand(catalogueOf(engine), held.tool, command);
    const copies = known.ok && needsCheckpoint(mergeEffects(known.value.effects, dryRun?.effects ?? []));
    const checkpoint: CheckpointMeasured | null = copies && !failed && !readOnly && deps.checkpoints ? await deps.checkpoints.measure(placeOfRun(held, d), signal).catch(noCopy(held)) : null;
    signal.throwIfAborted();
    const proposed = await proposeToolCall(held, { command, dryRun, failed, engine, toolListSha256: d.session.toolListSha256, starting: false, checkpoint, readOnly, records: deps.records });
    if (!proposed.ok) throw new JobIsOver(proposed.code);
    if (proposed.next === 'WAIT') throw new JobIsOver('WAITING_APPROVAL');
    if (proposed.next === 'GO') return carryOut(deps, held, d, proposed.call, signal);
    const looked = await d.adapter.observe(d.session, command, d.options(proposed.call.id));
    const made = d.assets.takeMade();
    const settled =
        looked.ok && made
            ? await keepPrepared(deps, held, { id: proposed.call.id, jobFolder: path.join(d.jobsRoot, proposed.call.id), looked: looked.value }, made, signal)
            : await settleReadCall(held, proposed.call.id, looked);
    await callIsOver(d, proposed.call.id);
    if (!settled.settled) throw new JobIsOver('CLAIM_LOST');
    if (!settled.goesOn) throw new JobIsOver(settled.stopped ?? 'STOPPED');
}

async function work(deps: ToolHostDeps, held: HeldRun, approved: AgentToolCallRow | null, signal: AbortSignal): Promise<string> {
    const at = await linkOfRun(held);
    if (!at) throw new RunStops('CALL_FAILED', 'NOT_LINKED');
    const { found, error } = await openFolder(deps, held.workspaceId, at);
    if (found.state !== 'LINKED') {
        await recordProjectFound(held, { state: found.state, connectionId: at.link.connectionId, engineVersion: at.link.engineVersion, projectFileId: at.link.projectFileId });
        // The yes was for a project that is not there any more.
        throw new RunStops(approved ? 'STATE_CHANGED' : 'CALL_FAILED', found.state);
    }
    if (error) throw new RunStops('CALL_FAILED', error);
    const sat = await sitDown(deps, { workspaceId: held.workspaceId, tool: held.tool, root: found.root, bookId: held.bookId, projectLinkId: held.projectLinkId }, signal);
    if ('error' in sat) throw new RunStops('CALL_FAILED', sat.error);
    const { desk } = sat;
    try {
        const s = desk.session;
        const connection = await recordToolConnection(held.workspaceId, { tool: s.tool, toolVersion: s.toolVersion, executable: desk.installation.executable, adapterVersion: s.adapterVersion, toolListSha256: s.toolListSha256, supported: true, trusted: desk.ours });
        if (!(await recordProjectFound(held, { state: 'LINKED', connectionId: connection.id, engineVersion: s.toolVersion, projectFileId: found.projectFileId }))) throw new JobIsOver('CLAIM_LOST');
        if (approved) await carryOut(deps, held, desk, approved, signal);
        for (;;) {
            signal.throwIfAborted();
            const next = await deps.planner({ runId: held.runId, tool: held.tool, fake: desk.fake, asked: held.asked }, await callsSoFar(held));
            if (!next) return (await endAgentRun(held, { reason: null })) ? 'DONE' : 'CLAIM_LOST';
            await goOn(deps, held, desk, next, signal);
        }
    } finally {
        await desk.session.close().catch(() => undefined);
    }
}

/** Beats until it is stopped. Tells `lost` once the run is no longer ours. */
function keepAlive(held: HeldRun, everyMs: number, lost: () => void): () => void {
    let asking = false;
    const timer = setInterval(() => {
        if (asking) return;
        asking = true;
        void beatAgentRun(held)
            .then((ours) => {
                if (!ours) lost();
            })
            // The database did not answer. The next beat asks again; if none gets through, the run is taken for lost.
            .catch((err: unknown) => logger.warn('tool_host.beat_failed', { component: 'tool-host', runId: held.runId, code: safeErrorMeta(err).code ?? safeErrorMeta(err).name }))
            .finally(() => (asking = false));
    }, everyMs);
    return () => clearInterval(timer);
}

export async function executeGameRun(payload: GameRunPayload, deps: ToolHostDeps): Promise<RunOutcome> {
    const ids = { component: 'tool-host', workspaceId: payload.workspaceId, runId: payload.runId };
    const over = (r: RunOutcome): RunOutcome => {
        logger.info('tool_host.run', { ...ids, outcome: r.outcome });
        return r;
    };
    if (deps.signal.aborted) return over({ ran: false, outcome: 'HOST_STOPPED' });
    const taken = await claimAgentRun(payload);
    if (!taken.claimed) return over({ ran: false, outcome: taken.why });
    const { held, approved } = taken;
    const notOurs = new AbortController();
    const stopBeating = keepAlive(held, deps.beatMs ?? RUN_HEARTBEAT_MS, () => notOurs.abort(new JobIsOver('CLAIM_LOST')));
    try {
        return over({ ran: true, outcome: await work(deps, held, approved, AbortSignal.any([deps.signal, notOurs.signal])) });
    } catch (err) {
        if (err instanceof JobIsOver) return over({ ran: true, outcome: err.outcome });
        const reason: RunStopReason = deps.signal.aborted ? 'HOST_STOPPED' : err instanceof RunStops ? err.reason : 'CALL_FAILED';
        const meta = safeErrorMeta(err);
        logger.warn('tool_host.run_stopped', { ...ids, reason, code: err instanceof RunStops ? err.detail : (meta.code ?? meta.name) });
        // A call that was sent becomes UNKNOWN here, whatever broke afterwards.
        await endAgentRun(held, { reason });
        return over({ ran: true, outcome: reason });
    } finally {
        stopBeating();
    }
}

/** "Check what happened": the job `tool-call-check`. It reads back, and changes nothing. */
export async function executeToolCallCheck(payload: ToolCallCheckPayload, deps: ToolHostDeps): Promise<RunOutcome> {
    const over = (r: RunOutcome): RunOutcome => {
        logger.info('tool_host.check', { component: 'tool-host', workspaceId: payload.workspaceId, runId: payload.runId, callId: payload.callId, outcome: r.outcome });
        return r;
    };
    const open = await unknownCallToCheck(payload);
    if (!open) return over({ ran: false, outcome: 'NOT_OPEN' });
    // Nothing of ours is written into the folder here: the state is compared with the one from before the change.
    const found = await findProjectFolder({ rootPath: open.link.rootPath, projectFileId: open.link.projectFileId, bookId: open.link.bookId, keepApart: [...open.others, deps.appData] });
    if (found.state !== 'LINKED') return over({ ran: false, outcome: found.state });
    const sat = await sitDown(deps, { workspaceId: payload.workspaceId, tool: open.tool, root: found.root, bookId: open.bookId, projectLinkId: open.link.id }, deps.signal);
    if ('error' in sat) return over({ ran: false, outcome: sat.error });
    try {
        const back = await sat.desk.adapter.readBack(sat.desk.session, open.command, sat.desk.options());
        if (!back.ok) return over({ ran: false, outcome: back.error.code });
        return over({ ran: true, outcome: (await settleUnknownCall(payload.workspaceId, { bookId: open.bookId, runId: payload.runId, callId: payload.callId }, back.value, {}, landingOf(sat.desk))) ?? 'NOT_OPEN' });
    } finally {
        await sat.desk.session.close().catch(() => undefined);
    }
}
