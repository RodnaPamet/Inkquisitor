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
 */
import { randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { servedWorkspace } from '@/app-layer/jobs/workspace-isolation';
import { GameProjectLinkRepository, ProjectCheckpointRepository, type GameProjectLinkRow } from '@/app-layer/repositories/tools.repository';
import { withoutDeletedWorkspaces } from '@/app-layer/repositories/workspace.repository';
import { bringUpToDisk, noteBatchSeen, noteCheckpointBegun, noteCheckpointEnded, notePruned, placesOfCopies } from '@/app-layer/usecases/checkpoint-steps';
import { inHostScope } from '@/app-layer/usecases/tool-call-steps';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { checkpointFolder } from '@/lib/tools/app-data';
import { pruneCheckpoints } from '@/lib/tools/checkpoint/retention';
import { resumeRollbacks } from '@/lib/tools/checkpoint/rollback';
import { declaredStillHeld, finishBatch, listCheckpoints, measureCheckpoint, takeCheckpoint, type BatchEnd, type Project, type Refusal } from '@/lib/tools/checkpoint/store';
import type { VersionControlReader } from '@/lib/tools/checkpoint/version-control-slot';
import type { CheckpointPlace, CheckpointStore } from '@/lib/tools/checkpoint-slot';
import { cutToShow, refusedBy, type BatchSeen, type CheckpointRefused } from '@/lib/tools/checkpoint-view';
import type { Tool } from '@/lib/tools/contract';

/** A copy's id, made before it is, so that its row can name it. */
export const newCheckpointId = (): string => randomBytes(16).toString('hex');

export const refusedAs = (e: Refusal): CheckpointRefused => refusedBy(e.code, e.why, e.files, e.space);
const no = (refused: CheckpointRefused): { ok: false; refused: CheckpointRefused } => ({ ok: false, refused });

/** The store's view of one project, or null: the folder the author chose is not there. */
export async function projectOf(appData: string, at: CheckpointPlace, disk?: Project['disk']): Promise<Project | null> {
    if (at.checkpointRoot !== null && !(await stat(at.checkpointRoot).then((s) => s.isDirectory(), () => false))) return null;
    return { storeFolder: checkpointFolder(appData, at), projectKey: at.projectLinkId, projectRoot: at.projectRoot, tool: at.tool, ...(disk ? { disk } : {}) };
}
export const placeOf = (workspaceId: string, link: Pick<GameProjectLinkRow, 'id' | 'bookId' | 'tool' | 'checkpointRoot'>, projectRoot: string): CheckpointPlace => ({
    workspaceId,
    bookId: link.bookId,
    projectLinkId: link.id,
    tool: link.tool as Tool,
    projectRoot,
    checkpointRoot: link.checkpointRoot,
});

const NOT_THERE = refusedBy('CHECKPOINT_REQUIRED', 'STORE_MISSING');

/** What the plan did not name comes first, so that no cut hides it. */
export function seenOf(end: BatchEnd): BatchSeen {
    const inOrder = [...end.changes.filter((c) => !c.declared), ...end.changes.filter((c) => c.declared)];
    const { shown, more } = cutToShow(inOrder, (c) => c.path);
    return { changes: shown.map(({ path, did, declared }) => ({ path, did, declared })), more, changed: inOrder.length, undeclared: end.changes.filter((c) => !c.declared).length };
}

export interface CheckpointDeps {
    /** `<app data>`. */
    appData: string;
    /** 13.6's reader; null: everything is copied. */
    versionControl: VersionControlReader | null;
    /** For a test. */
    disk?: Project['disk'];
}

export function projectCheckpoints({ appData, versionControl, disk }: CheckpointDeps): CheckpointStore {
    return {
        async measure(at, signal) {
            const p = await projectOf(appData, at, disk);
            if (!p) return no(NOT_THERE);
            const size = await measureCheckpoint(p, signal);
            if (!size.ok) return no(refusedAs(size.error));
            const { files, bytes, neededBytes, freeBytes, fits } = size.value;
            return fits ? { ok: true, files, bytes } : no(refusedBy('CHECKPOINT_NO_SPACE', 'NO_SPACE', [], { neededBytes, freeBytes, disk: 'STORE' }));
        },
        async take(request, signal) {
            const p = await projectOf(appData, request, disk);
            if (!p) return no(NOT_THERE);
            const id = newCheckpointId();
            await noteCheckpointBegun(request, { id, runId: request.runId, kind: 'BATCH', vcs: versionControl ? await versionControl(request.projectRoot) : null });
            const taken = await takeCheckpoint(p, { id, writes: request.writes, confirmedBytes: request.confirmedBytes, ...(request.editor ? { editor: request.editor } : {}), signal });
            const stands = await noteCheckpointEnded(request.workspaceId, id, taken.ok ? { info: taken.value } : { why: taken.error.why });
            if (!taken.ok) return no(refusedAs(taken.error));
            return stands ? { ok: true, checkpointId: id } : no(refusedBy('CHECKPOINT_REQUIRED', 'NOT_READY'));
        },
        async stillHeld(at, checkpointId) {
            const p = await projectOf(appData, at, disk);
            const held = p ? await declaredStillHeld(p, checkpointId) : null;
            return held === null ? no(NOT_THERE) : held.ok ? { ok: true, moved: held.value.moved } : no(refusedAs(held.error));
        },
        async finish(at, checkpointId) {
            const p = await projectOf(appData, at, disk);
            const end = p ? await finishBatch(p, checkpointId) : null;
            if (!end) return no(NOT_THERE);
            if (!end.ok) return no(refusedAs(end.error));
            const seen = seenOf(end.value);
            await noteBatchSeen(at.workspaceId, checkpointId, seen);
            return { ok: true, seen };
        },
        async resume(at) {
            let whole = true;
            for (const place of await placesOfCopies(at)) {
                const p = await projectOf(appData, place, disk);
                // Its copies are on a disk that is not connected. A rollback cut off there keeps its row open, which stops the project.
                const open = await inHostScope(at.workspaceId, (db) => ProjectCheckpointRepository.openRollback(db, at.workspaceId, at.projectLinkId));
                if (!p) {
                    if (open && open.storeRoot === place.checkpointRoot && open.rollbackState !== 'APPROVED') whole = false;
                    continue;
                }
                const resumed = await resumeRollbacks(p);
                const infos = resumed.ok ? await listCheckpoints(p) : null;
                if (!resumed.ok || !infos?.ok) {
                    whole = false;
                    continue;
                }
                await bringUpToDisk(place, infos.value, new Map(resumed.value.map((r) => [r.checkpointId, { unfinished: r.end === 'UNFINISHED' ? r.files : null }])));
                if (resumed.value.some((r) => r.end === 'UNFINISHED')) whole = false;
                if (resumed.value.length > 0) logger.warn('tool_host.rollback_resumed', { component: 'tool-host', workspaceId: at.workspaceId, projectLinkId: at.projectLinkId, ended: resumed.value.filter((r) => r.end !== 'UNFINISHED').length, unfinished: resumed.value.filter((r) => r.end === 'UNFINISHED').length });
            }
            return whole;
        },
    };
}

// ─── Every project ─────────────────────────────────────────────────

const PROJECTS_A_PAGE = 100;

/** Each project that has copies, or only those something was cut off on: one page of ids after another, and one project's failure is its own. */
async function eachProject(only: 'CUT_OFF' | 'ALL', work: (at: CheckpointPlace) => Promise<void>): Promise<void> {
    for (let after = ''; ; ) {
        const page = await runWithoutRls({ reason: 'tool-run-discovery' }, (db) => ProjectCheckpointRepository.projectsWithCopies(db, only, after, PROJECTS_A_PAGE));
        const live = await runWithoutRls({ reason: 'tool-run-discovery' }, (db) => withoutDeletedWorkspaces(db, page));
        for (const { workspaceId, projectLinkId } of live) {
            await servedWorkspace('run-rollback', { workspaceId }, async () => {
                const [link] = await inHostScope(workspaceId, (db) => GameProjectLinkRepository.listByIds(db, workspaceId, [projectLinkId]));
                if (link) await work(placeOf(workspaceId, link, link.rootPath));
            });
        }
        if (page.length < PROJECTS_A_PAGE) return;
        after = page[page.length - 1].projectLinkId;
    }
}

/** At the start of the host, before it takes a job. A project whose folder is not there is asked about again before its next job. */
export const resumeAll = (store: CheckpointStore): Promise<void> => eachProject('CUT_OFF', async (at) => void (await store.resume(at)));

/** When the host is idle. A project whose folder is not there keeps its copies: they may be all that is left of it. */
export async function pruneAll({ appData, disk }: Pick<CheckpointDeps, 'appData' | 'disk'>): Promise<number> {
    let count = 0;
    await eachProject('ALL', async (at) => {
        for (const place of await placesOfCopies(at)) {
            const p = await projectOf(appData, place, disk);
            const r = p ? await pruneCheckpoints(p) : null;
            if (!r?.ok) continue;
            await notePruned(place, r.value.pruned);
            count += r.value.pruned.length;
        }
    });
    if (count > 0) logger.info('tool_host.checkpoints_pruned', { component: 'tool-host', count });
    return count;
}

/** How often old copies are looked for, at most. */
export const PRUNE_EVERY_MS = 60 * 60_000;
/** Prunes when it is told that nothing is under way, and not more often than that. It never throws: a copy too many is no harm. */
export function idlePruner(deps: Pick<CheckpointDeps, 'appData' | 'disk'>, now: () => number = Date.now): () => Promise<void> {
    let last = -Infinity;
    let under = false;
    return async () => {
        if (under || now() - last < PRUNE_EVERY_MS) return;
        under = true;
        last = now();
        try {
            await pruneAll(deps);
        } catch (err) {
            logger.warn('tool_host.prune_failed', { component: 'tool-host', code: safeErrorMeta(err).code ?? safeErrorMeta(err).name });
        } finally {
            under = false;
        }
    };
}
