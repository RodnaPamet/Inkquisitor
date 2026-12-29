/**
 * A GAME'S ENGINE FOLDERS (Phase 13.2, D77): link one by its path, list them, let one go.
 *
 * THE WEB SERVER NEVER LOOKS INTO THE FOLDER. It checks the path as text (`cleanRootPath`), stores it encrypted, and
 * keys it (`projectRootKey`) so that one folder is one game's: a second link to it is 409 FOLDER_LINKED_ELSEWHERE, held
 * by a partial unique index. The tool host looks (`recordProjectFound`), and says MISSING or MOVED when it is not there.
 *
 * `game.run` for all of it, the list included: a folder's path names the author's computer. For a GAME only; a novel is
 * the 404 a missing book gets, and so is everything here while the tools are not offered (`toolsOffered`).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { AgentRunRepository, AgentToolCallRepository, GameProjectLinkRepository, ToolConnectionRepository, ToolLocks, type GameProjectLinkRow } from '@/app-layer/repositories/tools.repository';
import { GameProjectLinkInput } from '@/app-layer/schemas/tools';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { NotFoundError, ValidationError } from '@/lib/errors/types';
import type { Tool } from '@/lib/tools/contract';
import { cleanRootPath } from '@/lib/tools/root-path';
import { isLiveRun, PROJECT_LINKS_LISTED_MAX, type LinkState } from '@/lib/tools/run-vocabulary';
import { projectRootKey, toolPathForStorage } from '@/lib/tools/storage';
import { isUniqueViolation, requireGame } from './bible-common';
import { requireWritableGame } from './book-writability';
import { assertToolsOffered, engineRefusal, mayNeedSettling, settleProject, writeTrail, type Trail } from './agent-run-common';

export interface GameProjectView {
    id: string;
    tool: Tool;
    rootPath: string;
    state: LinkState;
    engineVersion: string | null;
    createdAt: string;
    /** The run that is not over, if there is one. */
    liveRun: { id: string; status: string } | null;
    /** A change on it nobody has accounted for: no other starts until it is settled. */
    unsettled: { runId: string; callId: string } | null;
}

const viewOf = (l: GameProjectLinkRow, live: GameProjectView['liveRun'], unsettled: GameProjectView['unsettled']): GameProjectView => ({
    id: l.id,
    tool: l.tool as Tool,
    rootPath: l.rootPath,
    state: l.state as LinkState,
    engineVersion: l.engineVersion,
    createdAt: l.createdAt.toISOString(),
    liveRun: live,
    unsettled,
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
            projects.push(viewOf(l, live.get(l.id) ?? null, open ? { runId: open.runId, callId: open.id } : null));
        }
        return { projects, truncated: rows.length > PROJECT_LINKS_LISTED_MAX };
    });
}

/** Link a folder to a game. The same folder again, for the same game and tool, answers the link there is. */
export async function linkGameProject(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<{ project: GameProjectView; created: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const { tool, rootPath } = GameProjectLinkInput.parse(input);
    const clean = cleanRootPath(rootPath);
    if (!clean.ok) throw new ValidationError('That is not a folder this computer could have.', { reason: 'PATH_INVALID', problem: clean.problem });
    const path = toolPathForStorage(clean.path);
    const rootKey = projectRootKey(ctx.workspaceId, path);
    const link = () =>
        runInWorkspaceContext(ctx, async (db) => {
            await requireWritableGame(db, ctx, bookId);
            const held = await GameProjectLinkRepository.findLiveByRootKey(db, ctx.workspaceId, rootKey);
            if (held) {
                if (held.bookId === bookId && held.tool === tool) return { project: viewOf(held, null, null), created: false };
                throw engineRefusal('FOLDER_LINKED_ELSEWHERE');
            }
            const connection = (await ToolConnectionRepository.listForTool(db, ctx.workspaceId, tool)).find((c) => c.state === 'READY') ?? null;
            const row = await GameProjectLinkRepository.create(db, ctx.workspaceId, { bookId, tool, rootPath: path, rootKey, connectionId: connection?.id ?? null });
            await writeTrail(db, ctx, [{ action: 'GAME_PROJECT_LINKED', entityType: 'GameProjectLink', entityId: row.id, details: { bookId, tool } }]);
            return { project: viewOf(row, null, null), created: true };
        });
    try {
        return await link();
    } catch (err) {
        if (!isUniqueViolation(err)) throw err;
    }
    // Two people, or two clicks, at once: the index let one through. Asked again, the other finds that link, which is this
    // game's own as often as another's.
    try {
        return await link();
    } catch (err) {
        if (isUniqueViolation(err)) throw engineRefusal('FOLDER_LINKED_ELSEWHERE');
        throw err;
    }
}

/**
 * Let a folder go. Nothing in it is touched, and its runs stay as the record. Refused while a run on it is not over, and
 * while a change nobody has accounted for is open: linking the same folder again would forget it.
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
        if (!(await GameProjectLinkRepository.unlink(db, ctx.workspaceId, bookId, link.id))) throw new NotFoundError('Linked folder not found.');
        await writeTrail(db, ctx, [...trail, { action: 'GAME_PROJECT_UNLINKED', entityType: 'GameProjectLink', entityId: link.id, details: { bookId, tool: link.tool } }]);
    });
}
