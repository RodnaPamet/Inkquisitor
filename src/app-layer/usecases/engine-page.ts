/**
 * What the Engine page reads (Phase 13.2): the linked folders, the runs, and the run to open on. The page is a 404 while
 * the tools are not offered and for a novel, whoever asks; a viewer without `game.run` is told so, and gets nothing of
 * the author's computer.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { hasLimitedProtection } from '@/lib/tools/protection';
import { isLiveRun } from '@/lib/tools/run-vocabulary';
import { assertToolsOffered } from './agent-run-common';
import { getAgentRun, listAgentRuns, type RunView } from './agent-runs';
import { requireGame } from './bible-common';
import { bookEditAccess } from './book-writability';
import { listGameProjects } from './game-projects';

export interface EnginePageData {
    book: { id: string; title: string };
    initial: { projects: Awaited<ReturnType<typeof listGameProjects>>; runs: Awaited<ReturnType<typeof listAgentRuns>>; run: RunView | null } | null;
    canRun: boolean;
    limitedProtection: boolean;
}

export async function getEnginePage(ctx: WorkspaceRequestContext, bookId: string): Promise<EnginePageData> {
    assertToolsOffered();
    await assertPermission(ctx, 'bible.view');
    const { id, title } = await runInWorkspaceContext(ctx, (db) => requireGame(db, ctx, bookId));
    const page = { book: { id, title }, limitedProtection: hasLimitedProtection() };
    if (!ctx.permissions.game.run) return { ...page, initial: null, canRun: false };
    const projects = await listGameProjects(ctx, bookId);
    const runs = await listAgentRuns(ctx, bookId, null);
    const first = runs.runs.find((r) => isLiveRun(r.status)) ?? runs.runs[0];
    return { ...page, initial: { projects, runs, run: first ? await getAgentRun(ctx, bookId, first.id) : null }, canRun: (await bookEditAccess(ctx, bookId)).canEdit };
}
