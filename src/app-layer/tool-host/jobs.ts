/**
 * THE TOOL HOST'S JOBS (Phase 13.2). They are registered here, by the process that runs them, and not in
 * `executor-registry.ts`: the worker and the exporter register everything that file names, and neither may reach a tool.
 *
 * `settleRunsLeftBehind` is asked as the host starts and then on a timer: it ends the runs of every workspace whose
 * worker went silent, so that a change nobody accounted for is UNKNOWN and the author is told.
 */
import { emptyResult, executorRegistry } from '@/app-layer/jobs/executor-registry';
import type { JobName, JobRunResult } from '@/app-layer/jobs/types';
import { servedWorkspace } from '@/app-layer/jobs/workspace-isolation';
import { AgentRunRepository } from '@/app-layer/repositories/tools.repository';
import { withoutDeletedWorkspaces } from '@/app-layer/repositories/workspace.repository';
import { settleLostRuns } from '@/app-layer/usecases/tool-call-steps';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { runJob } from '@/lib/observability/job-runner';
import { STALE_RUN_MS } from '@/lib/tools/run-vocabulary';
import { executeAssetCheck, executeAssetFile, executeAssetPreview } from './assets';
import { executeAssetErrand } from './errands';
import type { ToolHostDeps } from './deps';
import { executeToolsDiscover } from './discover';
import { executeProjectBible, executeProjectFolder } from './folder';
import { executeRunRollback } from './rollback';
import { executeGameRun, executeToolCallCheck } from './run';

async function timed(name: JobName, part: () => Promise<{ ran: boolean; outcome: string }>, details: Record<string, string>): Promise<JobRunResult> {
    const startedAt = new Date().toISOString();
    const startMs = performance.now();
    return runJob(name, async () => {
        const r = await part();
        return { ...emptyResult(name, startedAt, startMs), itemsScanned: 1, itemsActioned: r.ran ? 1 : 0, itemsSkipped: r.ran ? 0 : 1, details: { ...details, outcome: r.outcome } };
    });
}

export function registerToolHostJobs(deps: ToolHostDeps): void {
    executorRegistry.register('game-run', (p) => timed('game-run', () => executeGameRun(p, deps), { runId: p.runId }));
    executorRegistry.register('tool-call-check', (p) => timed('tool-call-check', () => executeToolCallCheck(p, deps), { callId: p.callId }));
    executorRegistry.register('run-rollback', (p) => timed('run-rollback', () => executeRunRollback(p, deps), { checkpointId: p.checkpointId }));
    executorRegistry.register('project-folder', (p) => timed('project-folder', () => executeProjectFolder(p, deps), { projectLinkId: p.projectLinkId }));
    executorRegistry.register('project-bible', (p) => timed('project-bible', () => executeProjectBible(p, deps), { projectLinkId: p.projectLinkId }));
    executorRegistry.register('tools-discover', (p) => timed('tools-discover', () => executeToolsDiscover(p, deps), {}));
    executorRegistry.register('asset-file', (p) => timed('asset-file', () => executeAssetFile(p, deps), { assetId: p.assetId }));
    executorRegistry.register('asset-check', (p) => timed('asset-check', () => executeAssetCheck(p, deps), { versionId: p.versionId }));
    executorRegistry.register('asset-preview', (p) => timed('asset-preview', () => executeAssetPreview(p, deps), { versionId: p.versionId }));
    executorRegistry.register('asset-errand', (p) => timed('asset-errand', () => executeAssetErrand(p, deps), { errandId: p.errandId }));
}

const WORKSPACES_A_SWEEP = 100;

/** How many runs it ended. */
export async function settleRunsLeftBehind(now: () => Date = () => new Date()): Promise<number> {
    const found = await runWithoutRls({ reason: 'tool-run-discovery' }, async (db) => {
        const ids = await AgentRunRepository.workspacesWithHeldRuns(db, new Date(now().getTime() - STALE_RUN_MS), WORKSPACES_A_SWEEP);
        return withoutDeletedWorkspaces(db, ids.map((workspaceId) => ({ workspaceId })));
    });
    let ended = 0;
    for (const { workspaceId } of found) ended += (await servedWorkspace('game-run', { workspaceId }, () => settleLostRuns(workspaceId))) ?? 0;
    return ended;
}
