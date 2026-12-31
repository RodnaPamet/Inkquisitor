/**
 * THE COPIES OF A PROJECT, KEPT BY THE TOOL HOST (Phase 13.3, D78): the store of `src/lib/tools/checkpoint/` in the slot
 * of a run (`checkpoint-slot.ts`), with a row beside every copy (`usecases/checkpoint-steps.ts`).
 *
 * WHERE THEY ARE. `<app data>/projects/<bookId>/checkpoints/<checkpointId>/`, or a folder of ours inside the one the
 * author chose, which is usually on the project's own disk. A folder they chose that is not there is never made: it is
 * most likely on a disk that is not connected, and the copies would land somewhere else.
 *
 * AT EACH START, AND BEFORE ANYTHING IS DONE TO A PROJECT (`resume`), a rollback that was cut off is ended and what was
 * only half copied is given up. When the host is idle, old copies go (`pruneAll`, Q25).
 *
 * WHAT GIT HOLDS (`checkpoint/version-control.ts`). While the author trusts the project's files, a file that is in the
 * last commit stays there under a mark of ours. Once they no longer do, whatever a way back still needs is brought in,
 * and the mark goes. A mark nobody needs any more is taken away at the start and when the host is idle (`clearMarks`):
 * after a crash, and once a folder was let go or its game was purged.
 *
 * A FOLDER THAT WAS LET GO is not touched, also when a rollback of it was cut off. Linked again before anything was done to
 * it since, that is ended first, under the new link: nothing may begin on a project that is half way.
 */
import { randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { servedWorkspace } from '@/app-layer/jobs/workspace-isolation';
import { GameProjectLinkRepository, ProjectCheckpointRepository, type GameProjectLinkRow } from '@/app-layer/repositories/tools.repository';
import { withoutDeletedWorkspaces } from '@/app-layer/repositories/workspace.repository';
import { bringUpToDisk, letGoMidway, liveLinksOf, noteBatchSeen, noteCheckpointBegun, noteCheckpointEnded, notePruned, placesOfCopies } from '@/app-layer/usecases/checkpoint-steps';
import { inHostScope } from '@/app-layer/usecases/tool-call-steps';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { checkpointFolder } from '@/lib/tools/app-data';
import { pruneCheckpoints } from '@/lib/tools/checkpoint/retention';
import { leaveGit, resumeRollbacks, wasCutOffHere } from '@/lib/tools/checkpoint/rollback';
import { declaredStillHeld, finishBatch, listCheckpoints, measureCheckpoint, takeCheckpoint, type BatchEnd, type Project, type Refusal } from '@/lib/tools/checkpoint/store';
import { gitKeeper, sweepMarks, type GitForTests } from '@/lib/tools/checkpoint/version-control';
import type { CheckpointPlace, CheckpointStore } from '@/lib/tools/checkpoint-slot';
import { cutToShow, namedFiles, refusedBy, type BatchSeen, type CheckpointRefused } from '@/lib/tools/checkpoint-view';
import type { Tool } from '@/lib/tools/contract';
import { versionControlPresent } from '@/lib/tools/vcs/read';

/** A copy's id, made before it is, so that its row can name it. */
export const newCheckpointId = (): string => randomBytes(16).toString('hex');

export const refusedAs = (e: Refusal): CheckpointRefused => refusedBy(e.code, e.why, e.files, e.space);
const no = (refused: CheckpointRefused): { ok: false; refused: CheckpointRefused } => ({ ok: false, refused });

/** The store's view of one project, or null: the folder the author chose is not there. */
export async function projectOf({ appData, disk, git }: CheckpointDeps, at: CheckpointPlace): Promise<Project | null> {
    if (at.checkpointRoot !== null && !(await stat(at.checkpointRoot).then((s) => s.isDirectory(), () => false))) return null;
    const versionControl = gitKeeper({ appData, workspaceId: at.workspaceId, projectLinkId: at.projectLinkId, trusted: at.filesTrusted, ...(git ? { git } : {}) });
    return { storeFolder: checkpointFolder(appData, at), projectKey: at.projectLinkId, projectRoot: at.projectRoot, tool: at.tool, versionControl, ...(disk ? { disk } : {}) };
}
export const placeOf = (workspaceId: string, link: Pick<GameProjectLinkRow, 'id' | 'bookId' | 'tool' | 'checkpointRoot' | 'filesTrusted'>, projectRoot: string): CheckpointPlace => ({
    workspaceId,
    bookId: link.bookId,
    projectLinkId: link.id,
    tool: link.tool as Tool,
    projectRoot,
    checkpointRoot: link.checkpointRoot,
    filesTrusted: link.filesTrusted,
});

const NOT_THERE = refusedBy('CHECKPOINT_REQUIRED', 'STORE_MISSING');

/** What the plan did not name comes first, so that no cut hides it. */
export function seenOf(end: BatchEnd): BatchSeen {
    const inOrder = [...end.changes.filter((c) => !c.declared), ...end.changes.filter((c) => c.declared)];
    const { shown, more } = cutToShow(inOrder, (c) => c.path);
    return { changes: shown.map(({ path, did, declared }) => ({ path, did, declared })), more, changed: inOrder.length, undeclared: end.changes.filter((c) => !c.declared).length, ...(end.lost.length > 0 ? { lost: namedFiles(end.lost) } : {}) };
}

export interface CheckpointDeps {
    /** `<app data>`. */
    appData: string;
    /** For a test. */
    disk?: Project['disk'];
    git?: GitForTests;
}

/** One project's copies in one folder: what was cut off is ended, and the rows say what is there. False: it is not ended. */
async function resumeIn(place: CheckpointPlace, p: Project): Promise<boolean> {
    const resumed = await resumeRollbacks(p);
    const infos = resumed.ok ? await listCheckpoints(p) : null;
    if (!resumed.ok || !infos?.ok) return false;
    const unfinished = resumed.value.filter((r) => r.end === 'UNFINISHED').length;
    const settled = await bringUpToDisk(place, infos.value, new Map(resumed.value.map((r) => [r.checkpointId, { unfinished: r.end === 'UNFINISHED' ? r.files : null }])));
    if (resumed.value.length > 0) logger.warn('tool_host.rollback_resumed', { component: 'tool-host', workspaceId: place.workspaceId, projectLinkId: place.projectLinkId, ended: resumed.value.length - unfinished, unfinished });
    return settled && unfinished === 0;
}

export function projectCheckpoints(deps: CheckpointDeps): CheckpointStore {
    /** The rollbacks of this very folder that were cut off under a link that was let go. Their copies may be gone for good: then nobody can end them. */
    const endLetGo = async (at: CheckpointPlace): Promise<boolean> => {
        let whole = true;
        for (const old of await letGoMidway(at)) {
            for (const place of await placesOfCopies(placeOf(at.workspaceId, old, at.projectRoot))) {
                const p = await projectOf(deps, place);
                if (p && (await wasCutOffHere(p).catch(() => false)) && !(await resumeIn(place, p))) whole = false;
            }
        }
        return whole;
    };
    return {
        async measure(at, signal) {
            const p = await projectOf(deps, at);
            if (!p) return no(NOT_THERE);
            const size = await measureCheckpoint(p, signal);
            if (!size.ok) return no(refusedAs(size.error));
            const { files, bytes, neededBytes, freeBytes, fits } = size.value;
            return fits ? { ok: true, files, bytes } : no(refusedBy('CHECKPOINT_NO_SPACE', 'NO_SPACE', [], { neededBytes, freeBytes, disk: 'STORE' }));
        },
        async take(request, signal) {
            const p = await projectOf(deps, request);
            if (!p) return no(NOT_THERE);
            const id = newCheckpointId();
            await noteCheckpointBegun(request, { id, runId: request.runId, kind: 'BATCH', vcs: (await versionControlPresent(request.projectRoot).catch(() => null))?.kind ?? null });
            const taken = await takeCheckpoint(p, { id, writes: request.writes, confirmedBytes: request.confirmedBytes, ...(request.editor ? { editor: request.editor } : {}), signal });
            const stands = await noteCheckpointEnded(request.workspaceId, id, taken.ok ? { info: taken.value } : { why: taken.error.why });
            if (!taken.ok) return no(refusedAs(taken.error));
            return stands ? { ok: true, checkpointId: id } : no(refusedBy('CHECKPOINT_REQUIRED', 'NOT_READY'));
        },
        async stillHeld(at, checkpointId) {
            const p = await projectOf(deps, at);
            const held = p ? await declaredStillHeld(p, checkpointId) : null;
            return held === null ? no(NOT_THERE) : held.ok ? { ok: true, moved: held.value.moved } : no(refusedAs(held.error));
        },
        async finish(at, checkpointId, sent) {
            const p = await projectOf(deps, at);
            const end = p ? await finishBatch(p, checkpointId) : null;
            if (!end) return no(NOT_THERE);
            if (!end.ok) return no(refusedAs(end.error));
            const seen: BatchSeen = { ...seenOf(end.value), ...(sent ? {} : { sent: false }) };
            await noteBatchSeen(at.workspaceId, checkpointId, seen);
            return { ok: true, seen };
        },
        async resume(at) {
            let whole = await endLetGo(at);
            for (const place of await placesOfCopies(at)) {
                const p = await projectOf(deps, place);
                // Its copies are on a disk that is not connected. A rollback cut off there keeps its row open, which stops the project.
                if (!p) {
                    if (!(await bringUpToDisk(place, null))) whole = false;
                    continue;
                }
                if (!(await resumeIn(place, p))) whole = false;
                // A no to trusting the project's files. What cannot be brought in yet is asked for again when the host is idle.
                if (!at.filesTrusted) await leaveGit(p);
            }
            return whole;
        },
    };
}

// ─── Every project ─────────────────────────────────────────────────

const PROJECTS_A_PAGE = 100;

/** Each project that has copies, or only those something was cut off on: one page of ids after another, and one project's failure is its own. */
async function eachProject(only: 'CUT_OFF' | 'ALL', work: (at: CheckpointPlace, letGo: boolean) => Promise<void>): Promise<void> {
    for (let after = ''; ; ) {
        const page = await runWithoutRls({ reason: 'tool-run-discovery' }, (db) => ProjectCheckpointRepository.projectsWithCopies(db, only, after, PROJECTS_A_PAGE));
        const live = await runWithoutRls({ reason: 'tool-run-discovery' }, (db) => withoutDeletedWorkspaces(db, page));
        for (const { workspaceId, projectLinkId } of live) {
            await servedWorkspace('run-rollback', { workspaceId }, async () => {
                const [link] = await inHostScope(workspaceId, (db) => GameProjectLinkRepository.listByIds(db, workspaceId, [projectLinkId]));
                if (link) await work(placeOf(workspaceId, link, link.rootPath), link.state === 'UNLINKED');
            });
        }
        if (page.length < PROJECTS_A_PAGE) return;
        after = page[page.length - 1].projectLinkId;
    }
}

/** At the start of the host, before it takes a job. A project whose folder is not there is asked about again before its next job. */
export const resumeAll = (store: CheckpointStore): Promise<void> =>
    eachProject('CUT_OFF', async (at, letGo) => {
        if (!letGo) return void (await store.resume(at));
        // Its folder may have been linked again, under this name or another.
        for (const link of await liveLinksOf(at.workspaceId)) await store.resume(placeOf(at.workspaceId, link, link.rootPath));
    });

/** When the host is idle. A project whose folder is not there keeps its copies: they may be all that is left of it. */
export async function pruneAll(deps: CheckpointDeps): Promise<number> {
    let count = 0;
    await eachProject('ALL', async (at, letGo) => {
        for (const place of await placesOfCopies(at)) {
            const p = await projectOf(deps, place);
            const r = p ? await pruneCheckpoints(p) : null;
            if (!p || !r?.ok) continue;
            await notePruned(place, r.value.pruned);
            count += r.value.pruned.length;
            if (!at.filesTrusted && !letGo) await leaveGit(p);
        }
    });
    if (count > 0) logger.info('tool_host.checkpoints_pruned', { component: 'tool-host', count });
    return count;
}

/** Takes away the marks in authors' repositories that no copy needs any more. Never throws for one that cannot be reached: it is asked for again. */
export async function clearMarks({ appData, git }: CheckpointDeps): Promise<{ taken: number; left: number }> {
    const count = await sweepMarks({
        appData,
        held: async (ids) => new Set(await runWithoutRls({ reason: 'tool-run-discovery' }, (db) => ProjectCheckpointRepository.stillWaysBack(db, ids))),
        roots: async (workspaceId) => (await liveLinksOf(workspaceId)).map((l) => l.rootPath),
        ...(git ? { git } : {}),
    });
    if (count.taken + count.left > 0) logger.info('tool_host.git_marks_cleared', { component: 'tool-host', ...count });
    return count;
}

/** How often old copies are looked for, at most. */
export const PRUNE_EVERY_MS = 60 * 60_000;
/** Prunes when it is told that nothing is under way, and not more often than that. It never throws: a copy too many is no harm. */
export function idlePruner(deps: CheckpointDeps, now: () => number = Date.now): () => Promise<void> {
    let last = -Infinity;
    let under = false;
    return async () => {
        if (under || now() - last < PRUNE_EVERY_MS) return;
        under = true;
        last = now();
        try {
            await pruneAll(deps);
            await clearMarks(deps);
        } catch (err) {
            logger.warn('tool_host.prune_failed', { component: 'tool-host', code: safeErrorMeta(err).code ?? safeErrorMeta(err).name });
        } finally {
            under = false;
        }
    };
}
