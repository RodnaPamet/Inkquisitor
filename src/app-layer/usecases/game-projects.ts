/**
 * A GAME'S ENGINE FOLDERS (Phase 13.2, D77): link one by its path, list them, let one go.
 *
 * THE WEB SERVER NEVER LOOKS INTO THE FOLDER. It checks the path as text (`cleanRootPath`), stores it encrypted, and
 * keys it (`projectRootKey`) so that one folder is one game's: a second link to it is 409 FOLDER_LINKED_ELSEWHERE, held
 * by a partial unique index. A folder that holds another linked one, or lies in it, is refused the same way, and so is
 * the app's own. The tool host looks (`src/app-layer/tool-host/folder.ts`), at where the folder really leads, and says
 * MISSING or MOVED when it is not there.
 *
 * WHAT WE KEEP IN IT is the author's to allow (`setProjectFolder`): nothing that holds a name until they say so. The
 * host writes it; here the answer is stored and a job is sent, by ids, after the transaction.
 *
 * `game.run` for all of it, the list included: a folder's path names the author's computer. For a GAME only; a novel is
 * the 404 a missing book gets, and so is everything here while the tools are not offered (`toolsOffered`).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { AgentRunRepository, AgentToolCallRepository, GameProjectLinkRepository, ProjectCheckpointRepository, ToolConnectionRepository, ToolLocks, type GameProjectLinkRow } from '@/app-layer/repositories/tools.repository';
import { enqueue } from '@/app-layer/jobs/queue';
import type { ProjectFolderPayload } from '@/app-layer/jobs/types';
import { CheckpointFolderInput, GameProjectLinkInput, ProjectFolderInput } from '@/app-layer/schemas/tools';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { NotFoundError, ValidationError } from '@/lib/errors/types';
import type { Tool } from '@/lib/tools/contract';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { appDataRoot } from '@/lib/tools/app-data';
import { chosenCheckpointsIn, cleanRootPath, pathsOverlap } from '@/lib/tools/root-path';
import { isLiveRun, PROJECT_LINKS_LISTED_MAX, type LinkState } from '@/lib/tools/run-vocabulary';
import { projectRootKey, toolPathForStorage } from '@/lib/tools/storage';
import type { VersionControlSummary } from '@/lib/tools/vcs/summary';
import { isUniqueViolation, requireGame } from './bible-common';
import { requireWritableGame } from './book-writability';
import { assertNoOpenRollback, assertToolsOffered, engineRefusal, mayNeedSettling, settleProject, writeTrail, type Trail } from './agent-run-common';

export interface GameProjectView {
    id: string;
    tool: Tool;
    rootPath: string;
    state: LinkState;
    engineVersion: string | null;
    /** Whether the tool host has looked at the folder yet. */
    looked: boolean;
    /** The program it is worked on with, in full; null until one was found. */
    program: { executable: string; toolVersion: string; state: string } | null;
    filesAllowed: boolean;
    bibleAllowed: boolean;
    bibleWrittenAt: string | null;
    /** The author trusts the project's files, so Git may be asked about them. */
    filesTrusted: boolean;
    /** What the tool host read of its version control; null: it has not looked. */
    versionControl: (VersionControlSummary & { readAt: string }) | null;
    createdAt: string;
    /** Where copies of it go; null: the app's own data. */
    checkpointRoot: string | null;
    /** It is being put back, or was cut off doing so: nothing else begins on it. */
    rollback: { runId: string; checkpointId: string; state: string } | null;
    /** The run that is not over, if there is one. */
    liveRun: { id: string; status: string } | null;
    /** A change on it nobody has accounted for: no other starts until it is settled. */
    unsettled: { runId: string; callId: string } | null;
}

type OfLink = Pick<GameProjectView, 'liveRun' | 'unsettled' | 'program' | 'rollback'>;
const NOTHING_YET: OfLink = { liveRun: null, unsettled: null, program: null, rollback: null };
/** The reading as it may be shown. A no counts at once, whether or not the host has looked again since. */
function versionControlOf(l: GameProjectLinkRow): GameProjectView['versionControl'] {
    if (!l.versionControl || !l.versionControlReadAt) return null;
    const read = JSON.parse(l.versionControl) as VersionControlSummary;
    return { ...read, git: read.git && !l.filesTrusted ? { state: 'NOT_TRUSTED' } : read.git, readAt: l.versionControlReadAt.toISOString() };
}
const viewOf = (l: GameProjectLinkRow, of: OfLink = NOTHING_YET): GameProjectView => ({
    id: l.id,
    tool: l.tool as Tool,
    rootPath: l.rootPath,
    state: l.state as LinkState,
    engineVersion: l.engineVersion,
    looked: l.projectFileId !== null,
    filesAllowed: l.filesAllowed,
    bibleAllowed: l.bibleAllowed,
    bibleWrittenAt: l.bibleWrittenAt?.toISOString() ?? null,
    checkpointRoot: l.checkpointRoot,
    filesTrusted: l.filesTrusted,
    versionControl: versionControlOf(l),
    createdAt: l.createdAt.toISOString(),
    ...of,
});

/** Settle what a silent worker or a lapsed approval left on these projects, each in a transaction of its own. */
export async function settleProjects(ctx: WorkspaceRequestContext, projectLinkIds: readonly string[]): Promise<void> {
    for (const id of projectLinkIds) {
        await runInWorkspaceContext(ctx, async (db) => {
            const trail: Trail = [];
            await settleProject(db, ctx.workspaceId, id, await ToolLocks.now(db), trail);
            await writeTrail(db, ctx, trail, 'SYSTEM');
        });
    }
}

export async function listGameProjects(ctx: WorkspaceRequestContext, bookId: string): Promise<{ projects: GameProjectView[]; truncated: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const waiting = await runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const now = await ToolLocks.now(db);
        return (await AgentRunRepository.liveOfBook(db, ctx.workspaceId, bookId, PROJECT_LINKS_LISTED_MAX)).filter((r) => mayNeedSettling(r, now)).map((r) => r.projectLinkId);
    });
    await settleProjects(ctx, waiting);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const rows = await GameProjectLinkRepository.listLive(db, ctx.workspaceId, bookId, PROJECT_LINKS_LISTED_MAX + 1);
        const live = new Map((await AgentRunRepository.liveOfBook(db, ctx.workspaceId, bookId, PROJECT_LINKS_LISTED_MAX + 1)).map((r) => [r.projectLinkId, { id: r.id, status: r.status }]));
        const projects: GameProjectView[] = [];
        for (const l of rows.slice(0, PROJECT_LINKS_LISTED_MAX)) {
            const open = await AgentToolCallRepository.unsettledOf(db, ctx.workspaceId, l.id);
            const rollback = await ProjectCheckpointRepository.openRollback(db, ctx.workspaceId, l.id);
            const connection = l.connectionId ? await ToolConnectionRepository.find(db, ctx.workspaceId, l.connectionId) : null;
            projects.push(
                viewOf(l, {
                    liveRun: live.get(l.id) ?? null,
                    unsettled: open ? { runId: open.runId, callId: open.id } : null,
                    rollback: rollback ? { runId: rollback.runId, checkpointId: rollback.id, state: rollback.rollbackState! } : null,
                    program: connection ? { executable: connection.executable, toolVersion: connection.toolVersion, state: connection.state } : null,
                }),
            );
        }
        return { projects, truncated: rows.length > PROJECT_LINKS_LISTED_MAX };
    });
}

export interface FolderDeps {
    send?: (name: 'project-folder' | 'project-bible', payload: ProjectFolderPayload) => Promise<unknown>;
}
const sendWith = (deps: FolderDeps): NonNullable<FolderDeps['send']> => deps.send ?? ((name, payload) => enqueue(name, payload));

/** The folders one is held apart from, as text. The host compares where they really lead. */
const LINKS_COMPARED_MAX = 500;

/** Link a folder to a game. The same folder again, for the same game and tool, answers the link there is. */
export async function linkGameProject(ctx: WorkspaceRequestContext, bookId: string, input: unknown, deps: FolderDeps = {}): Promise<{ project: GameProjectView; created: boolean }> {
    const linked = await linkFolder(ctx, bookId, input);
    if (!linked.created) return linked;
    try {
        await sendWith(deps)('project-folder', { workspaceId: ctx.workspaceId, projectLinkId: linked.project.id, userId: ctx.userId });
    } catch (err) {
        // The link stands. Its first run looks too, and so does "Look again".
        const { name, code } = safeErrorMeta(err);
        logger.error('game_project.look_not_sent', { component: 'game-projects', projectLinkId: linked.project.id, code: code ?? name });
    }
    return linked;
}

async function linkFolder(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<{ project: GameProjectView; created: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const { tool, rootPath } = GameProjectLinkInput.parse(input);
    const clean = cleanRootPath(rootPath);
    if (!clean.ok) throw new ValidationError('That is not a folder this computer could have.', { reason: 'PATH_INVALID', problem: clean.problem });
    const path = toolPathForStorage(clean.path);
    const own = appDataRoot();
    if (own && pathsOverlap(own, path)) throw new ValidationError('That is a folder of this app.', { reason: 'PATH_INVALID', problem: 'OWN_FOLDER' });
    const rootKey = projectRootKey(ctx.workspaceId, path);
    try {
        return await runInWorkspaceContext(ctx, async (db) => {
            await requireWritableGame(db, ctx, bookId);
            // Two clicks at once: the second waits here, and then finds the first one's link.
            await ToolLocks.folders(db, ctx.workspaceId);
            const held = await GameProjectLinkRepository.findLiveByRootKey(db, ctx.workspaceId, rootKey);
            if (held) {
                if (held.bookId === bookId && held.tool === tool) return { project: viewOf(held), created: false };
                throw engineRefusal('FOLDER_LINKED_ELSEWHERE');
            }
            const live = await GameProjectLinkRepository.listLiveInWorkspace(db, ctx.workspaceId, LINKS_COMPARED_MAX);
            if (live.some((l) => pathsOverlap(l.rootPath, path) || (l.checkpointRoot !== null && pathsOverlap(chosenCheckpointsIn(l.checkpointRoot), path)))) throw engineRefusal('FOLDER_LINKED_ELSEWHERE');
            const connection = (await ToolConnectionRepository.listForTool(db, ctx.workspaceId, tool)).find((c) => c.state === 'READY') ?? null;
            const row = await GameProjectLinkRepository.create(db, ctx.workspaceId, { bookId, tool, rootPath: path, rootKey, connectionId: connection?.id ?? null });
            await writeTrail(db, ctx, [{ action: 'GAME_PROJECT_LINKED', entityType: 'GameProjectLink', entityId: row.id, details: { bookId, tool } }]);
            return { project: viewOf(row), created: true };
        });
    } catch (err) {
        // The index holds it too, whoever writes.
        if (isUniqueViolation(err)) throw engineRefusal('FOLDER_LINKED_ELSEWHERE');
        throw err;
    }
}

/**
 * Let a folder go. Nothing in it is touched, and its runs stay as the record. Refused while a run on it is not over, and
 * while a change nobody has accounted for is open: linking the same folder again would forget it. Refused too while it is
 * being put back, unless the folder is not there any more: then nobody can finish that.
 */
export async function unlinkGameProject(ctx: WorkspaceRequestContext, bookId: string, projectLinkId: string): Promise<void> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    await runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const link = await GameProjectLinkRepository.find(db, ctx.workspaceId, bookId, projectLinkId);
        if (!link || link.state === 'UNLINKED') throw new NotFoundError('Linked folder not found.');
        const trail: Trail = [];
        const live = await settleProject(db, ctx.workspaceId, link.id, await ToolLocks.now(db), trail);
        if (live && isLiveRun(live.status)) throw engineRefusal('RUN_IN_PROGRESS', { runId: live.id });
        const open = await AgentToolCallRepository.unsettledOf(db, ctx.workspaceId, link.id);
        if (open) throw engineRefusal('CALL_UNSETTLED', { runId: open.runId, callId: open.id });
        if (link.state === 'LINKED') await assertNoOpenRollback(db, ctx.workspaceId, link.id);
        if (!(await GameProjectLinkRepository.unlink(db, ctx.workspaceId, bookId, link.id))) throw new NotFoundError('Linked folder not found.');
        await writeTrail(db, ctx, [...trail, { action: 'GAME_PROJECT_UNLINKED', entityType: 'GameProjectLink', entityId: link.id, details: { bookId, tool: link.tool } }]);
    });
}

// ─── What we keep in it ────────────────────────────────────────────

/** A live link of a game that may be written to, with no run on it: a new file there would be another project than the one a plan was shown for. */
async function requireQuietLink(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, projectLinkId: string, trail: Trail): Promise<GameProjectLinkRow> {
    await requireWritableGame(db, ctx, bookId);
    const live = await settleProject(db, ctx.workspaceId, projectLinkId, await ToolLocks.now(db), trail);
    const link = await GameProjectLinkRepository.find(db, ctx.workspaceId, bookId, projectLinkId);
    if (!link || link.state === 'UNLINKED') throw new NotFoundError('Linked folder not found.');
    if (live) throw engineRefusal('RUN_IN_PROGRESS', { runId: live.id });
    return link;
}

async function onQuietLink(ctx: WorkspaceRequestContext, bookId: string, projectLinkId: string, then: (db: PrismaTx, link: GameProjectLinkRow, trail: Trail) => Promise<void>): Promise<ProjectFolderPayload> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    await runInWorkspaceContext(ctx, async (db) => {
        const trail: Trail = [];
        const mine: Trail = [];
        await then(db, await requireQuietLink(db, ctx, bookId, projectLinkId, trail), mine);
        await writeTrail(db, ctx, trail, 'SYSTEM');
        await writeTrail(db, ctx, mine);
    });
    return { workspaceId: ctx.workspaceId, projectLinkId, userId: ctx.userId };
}

/** The author's answers: files that hold names, the bible beside them, and whether the project's files are trusted. The host makes the folders, and reads its version control again. */
export async function setProjectFolder(ctx: WorkspaceRequestContext, bookId: string, projectLinkId: string, input: unknown, deps: FolderDeps = {}): Promise<void> {
    assertToolsOffered();
    const said = ProjectFolderInput.parse(input);
    if (said.bibleAllowed && !said.filesAllowed) throw new ValidationError('The bible needs the first yes.', { reason: 'BIBLE_NEEDS_FILES' });
    const errand = await onQuietLink(ctx, bookId, projectLinkId, async (db, link, trail) => {
        await assertNoOpenRollback(db, ctx.workspaceId, link.id);
        await GameProjectLinkRepository.allow(db, ctx.workspaceId, bookId, link.id, said);
        if (said.filesTrusted === undefined || said.filesTrusted === link.filesTrusted) return;
        trail.push({ action: 'GAME_PROJECT_TRUST_SET', entityType: 'GameProjectLink', entityId: link.id, details: { bookId, trusted: said.filesTrusted } });
    });
    await sendWith(deps)('project-folder', errand);
}

/**
 * "Look again": the author has put the folder back, or plugged the disk in. Allowed while a rollback was cut off: the host
 * ends that first, whatever it was asked for.
 */
export async function lookAtProjectFolder(ctx: WorkspaceRequestContext, bookId: string, projectLinkId: string, deps: FolderDeps = {}): Promise<void> {
    await sendWith(deps)('project-folder', await onQuietLink(ctx, bookId, projectLinkId, async () => undefined));
}

/** Write the bible into the folder, over what an earlier writing left there. Only after both answers. */
export async function writeBibleToProject(ctx: WorkspaceRequestContext, bookId: string, projectLinkId: string, deps: FolderDeps = {}): Promise<void> {
    const errand = await onQuietLink(ctx, bookId, projectLinkId, async (db, link) => {
        await assertNoOpenRollback(db, ctx.workspaceId, link.id);
        if (!link.bibleAllowed) throw new ValidationError('The bible may not be written there.', { reason: 'BIBLE_NOT_ALLOWED' });
    });
    await sendWith(deps)('project-bible', errand);
}

/**
 * Where copies of the project go from now on (13.3): a folder the author chose, which is usually on the project's own
 * disk, or null, the app's own data. The copies there are stay where they are, and the host still finds and prunes them.
 */
export async function setCheckpointFolder(ctx: WorkspaceRequestContext, bookId: string, projectLinkId: string, input: unknown): Promise<void> {
    assertToolsOffered();
    const { folder } = CheckpointFolderInput.parse(input);
    const clean = folder === null ? null : cleanRootPath(folder);
    if (clean && !clean.ok) throw new ValidationError('That is not a folder this computer could have.', { reason: 'PATH_INVALID', problem: clean.problem });
    const chosen = clean?.ok ? toolPathForStorage(clean.path) : null;
    const own = appDataRoot();
    if (own && chosen && pathsOverlap(own, chosenCheckpointsIn(chosen))) throw new ValidationError('That is a folder of this app.', { reason: 'PATH_INVALID', problem: 'OWN_FOLDER' });
    await onQuietLink(ctx, bookId, projectLinkId, async (db, link, trail) => {
        await assertNoOpenRollback(db, ctx.workspaceId, link.id);
        if (chosen) {
            const live = await GameProjectLinkRepository.listLiveInWorkspace(db, ctx.workspaceId, LINKS_COMPARED_MAX);
            if (live.some((l) => pathsOverlap(l.rootPath, chosenCheckpointsIn(chosen)))) throw new ValidationError('That folder lies in a linked project.', { reason: 'PATH_INVALID', problem: 'IN_A_PROJECT' });
        }
        if (link.checkpointRoot === chosen) return;
        await GameProjectLinkRepository.keepCopiesIn(db, ctx.workspaceId, bookId, link.id, chosen);
        trail.push({ action: 'PROJECT_CHECKPOINT_FOLDER_SET', entityType: 'GameProjectLink', entityId: link.id, details: { bookId, chosen: chosen !== null } });
    });
}
