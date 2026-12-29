/**
 * THE TOOLS PAGE (Phase 13.4, D77, D79): which programs were found on this computer, the look for them, and what the
 * author says of one: this file, not that one, turn it off.
 *
 * THE WEB SERVER LOOKS AT NOTHING. It checks a path as text and stores it encrypted; the tool host follows it, by a job
 * sent after the transaction. A file in a linked project's folder is refused here by its text, and there by where it
 * really is.
 *
 * `game.run` for all of it: a program's path names the author's computer. No book is named, so no writability is asked.
 * A 404 while the tools are not offered, so nothing is looked for in the hosted service.
 */
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { enqueue } from '@/app-layer/jobs/queue';
import type { ToolsDiscoverPayload } from '@/app-layer/jobs/types';
import { GameProjectLinkRepository, ToolConnectionRepository, ToolLocks, ToolLookRepository, TOOL_CONNECTIONS_READ_MAX, type ToolConnectionRow, type ToolLookRow } from '@/app-layer/repositories/tools.repository';
import { ToolChoiceInput, ToolUseInput } from '@/app-layer/schemas/tools';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { appDataRoot } from '@/lib/tools/app-data';
import { COMMANDS } from '@/lib/tools/catalogue';
import { TOOLS, type CommandId, type Tool } from '@/lib/tools/contract';
import { engineChecked } from '@/lib/tools/engine-check';
import { isLookNote, LOOK_STALE_MS, programOfChoice, UNKNOWN_VERSION, type FoundBy, type LookNote, type LookStatus } from '@/lib/tools/found-vocabulary';
import type { RecordFacts } from '@/lib/tools/records';
import { cleanRootPath, pathsOverlap, rootKeyText } from '@/lib/tools/root-path';
import type { ConnectionState } from '@/lib/tools/run-vocabulary';
import { toolPathForStorage } from '@/lib/tools/storage';
import { assertToolsOffered, writeTrail, type Trail } from './agent-run-common';

export interface FoundProgramView {
    id: string;
    /** Null: not checked. */
    toolVersion: string | null;
    executable: string;
    /** Null: no look found it, a run has it from its adapter. */
    foundBy: FoundBy | null;
    state: ConnectionState;
    publisherChecked: boolean;
    chosenByAuthor: boolean;
    /** A code of `FIND_PROBLEMS`, or of the adapter's errors. */
    problem: string | null;
    /** When the file was last there. */
    lastSeenAt: string | null;
    /** The add-on's version, as it last said it. */
    bridge: string | null;
    lastAnswerAt: string | null;
    /** How many of our commands somebody saw work on this very version and system, by hand. */
    checked: { commands: number; of: number };
}
export interface ToolsView {
    look: { status: LookStatus | null; /** One is waited for. */ open: boolean; finishedAt: string | null; notes: LookNote[] };
    tools: Array<{ tool: Tool; programs: FoundProgramView[]; truncated: boolean }>;
    /** Linux programs carry no signature of their maker's. */
    signatures: boolean;
}

const COMMAND_IDS = Object.keys(COMMANDS) as CommandId[];

const viewOf = (tool: Tool, c: ToolConnectionRow, facts: RecordFacts | undefined): FoundProgramView => ({
    id: c.id,
    toolVersion: c.toolVersion === UNKNOWN_VERSION ? null : c.toolVersion,
    executable: c.executable,
    foundBy: c.foundBy as FoundBy | null,
    state: c.state as ConnectionState,
    publisherChecked: c.publisherChecked,
    chosenByAuthor: c.chosenByAuthor,
    problem: c.lastErrorCode,
    lastSeenAt: c.lastSeenAt?.toISOString() ?? null,
    bridge: c.adapterVersion,
    lastAnswerAt: c.lastAnswerAt?.toISOString() ?? null,
    checked: { commands: COMMAND_IDS.filter((id) => engineChecked({ fake: false, tool, toolVersion: c.toolVersion }, id, facts)).length, of: COMMAND_IDS.length },
});

/** A look nobody has finished. One that says nothing for `LOOK_STALE_MS` went with its host. */
const isOpen = (look: ToolLookRow | null, now: Date): boolean => look !== null && (look.status === 'QUEUED' || look.status === 'RUNNING') && now.getTime() - look.askedAt.getTime() < LOOK_STALE_MS;

export async function getTools(ctx: WorkspaceRequestContext, o: { records?: RecordFacts } = {}): Promise<ToolsView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    return runInWorkspaceContext(ctx, async (db) => {
        const look = await ToolLookRepository.find(db, ctx.workspaceId);
        const tools: ToolsView['tools'] = [];
        for (const tool of TOOLS) {
            const rows = await ToolConnectionRepository.listForTool(db, ctx.workspaceId, tool);
            tools.push({ tool, programs: rows.map((r) => viewOf(tool, r, o.records)), truncated: rows.length === TOOL_CONNECTIONS_READ_MAX });
        }
        const status = (look?.status ?? null) as LookStatus | null;
        return { look: { status, open: isOpen(look, await ToolLocks.now(db)), finishedAt: look?.finishedAt?.toISOString() ?? null, notes: (look?.notes ?? []).filter(isLookNote) }, tools, signatures: process.platform === 'win32' || process.platform === 'darwin' };
    });
}

export interface ToolsDeps {
    send?: (payload: ToolsDiscoverPayload) => Promise<unknown>;
}

async function sendLook(ctx: WorkspaceRequestContext, askedAt: Date, deps: ToolsDeps): Promise<void> {
    const payload: ToolsDiscoverPayload = { workspaceId: ctx.workspaceId, userId: ctx.userId };
    try {
        await (deps.send ?? ((p) => enqueue('tools-discover', p)))(payload);
    } catch (err) {
        // Nobody will do it, so it is not waited for.
        await runInWorkspaceContext(ctx, (db) => ToolLookRepository.turn(db, ctx.workspaceId, askedAt, 'FAILED'));
        throw err;
    }
}

/** The page was opened, or the author pressed "Look again". One look at a time: false when there is one already. */
export async function askForLook(ctx: WorkspaceRequestContext, deps: ToolsDeps = {}): Promise<{ asked: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const at = await runInWorkspaceContext(ctx, async (db) => {
        await ToolLocks.connections(db, ctx.workspaceId);
        const now = await ToolLocks.now(db);
        if (isOpen(await ToolLookRepository.find(db, ctx.workspaceId), now)) return null;
        await ToolLookRepository.ask(db, ctx.workspaceId, now);
        return now;
    });
    if (at) await sendLook(ctx, at, deps);
    return { asked: at !== null };
}

/** The author said something about a program, so it is looked at again, whatever look is under way. */
async function thenLook(ctx: WorkspaceRequestContext, deps: ToolsDeps, change: (db: PrismaTx, trail: Trail) => Promise<void>): Promise<void> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const at = await runInWorkspaceContext(ctx, async (db) => {
        await ToolLocks.connections(db, ctx.workspaceId);
        const trail: Trail = [];
        await change(db, trail);
        const now = await ToolLocks.now(db);
        await ToolLookRepository.ask(db, ctx.workspaceId, now);
        await writeTrail(db, ctx, trail);
        return now;
    });
    await sendLook(ctx, at, deps);
}

const NO_CHOICE = 'That is not a program that can be used.';
const LINKS_COMPARED_MAX = 500;

/** "Choose it myself": this very file. Before the tool host has seen it, it is a row that says so. */
export async function chooseTool(ctx: WorkspaceRequestContext, input: unknown, deps: ToolsDeps = {}): Promise<void> {
    const { tool, path: typed } = ToolChoiceInput.parse(input);
    const clean = cleanRootPath(typed);
    if (!clean.ok) throw new ValidationError(NO_CHOICE, { reason: 'PATH_INVALID', problem: clean.problem });
    const path = toolPathForStorage(programOfChoice(tool, clean.path));
    const own = appDataRoot();
    if (own && pathsOverlap(own, path)) throw new ValidationError(NO_CHOICE, { reason: 'PATH_INVALID', problem: 'OWN_FOLDER' });
    await thenLook(ctx, deps, async (db, trail) => {
        const links = await GameProjectLinkRepository.listLiveInWorkspace(db, ctx.workspaceId, LINKS_COMPARED_MAX);
        if (links.some((l) => pathsOverlap(l.rootPath, path))) throw new ValidationError(NO_CHOICE, { reason: 'INSIDE_A_PROJECT' });
        const rows = await ToolConnectionRepository.listForTool(db, ctx.workspaceId, tool);
        const known = rows.find((r) => r.foundBy !== null && rootKeyText(r.executable) === rootKeyText(path));
        await ToolConnectionRepository.forgetUnseenChoices(db, ctx.workspaceId, tool, known?.id ?? null);
        let id = known?.id;
        // Naming one that is turned off turns it on.
        if (known) await ToolConnectionRepository.setState(db, ctx.workspaceId, known.id, { state: backOn(known), chosenByAuthor: true });
        else {
            if (rows.filter((r) => r.lastSeenAt !== null).length >= TOOL_CONNECTIONS_READ_MAX) throw new ConflictError('No more programs of this tool can be kept.', { reason: 'TOO_MANY_PROGRAMS' });
            id = (await ToolConnectionRepository.create(db, ctx.workspaceId, { tool, executable: path, toolVersion: UNKNOWN_VERSION, adapterVersion: null, toolListSha256: null, state: 'NOT_FOUND', lastSeenAt: null, foundBy: 'AUTHOR', chosenByAuthor: true })).id;
        }
        trail.push({ action: 'TOOL_CHOSEN', entityType: 'ToolConnection', entityId: id!, details: { tool } });
    });
}

/** What one that was off is until it is looked at. What its add-on offered has to be looked at again. */
const backOn = (c: ToolConnectionRow): ConnectionState => (c.state !== 'OFF' ? (c.state as ConnectionState) : c.lastSeenAt ? 'FOUND' : 'NOT_FOUND');

/** "Turn off", and its way back. A run that is under way on it stops at its next change. */
export async function setToolUse(ctx: WorkspaceRequestContext, connectionId: string, input: unknown, deps: ToolsDeps = {}): Promise<void> {
    const { use } = ToolUseInput.parse(input);
    await thenLook(ctx, deps, async (db, trail) => {
        const row = await ToolConnectionRepository.find(db, ctx.workspaceId, connectionId);
        if (!row) throw new NotFoundError('Program not found.');
        if (use === (row.state !== 'OFF')) return;
        await ToolConnectionRepository.setState(db, ctx.workspaceId, row.id, { state: use ? backOn(row) : 'OFF' });
        trail.push({ action: use ? 'TOOL_TURNED_ON' : 'TOOL_TURNED_OFF', entityType: 'ToolConnection', entityId: row.id, details: { tool: row.tool } });
    });
}
