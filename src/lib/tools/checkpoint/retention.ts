/**
 * HOW LONG CHECKPOINTS ARE KEPT (Phase 13.3, Q25): `CHECKPOINT_DAYS`, `CHECKPOINT_MAX_BYTES` together, and the newest
 * `CHECKPOINT_KEEP_MIN` whatever they weigh. The tool host calls it when it is idle.
 *
 * Never pruned: one whose rollback is not finished, and the checkpoint of just before that rollback; one still being
 * written; one whose batch is running now. A pruned one keeps its note, which says PRUNED, and nothing else: no path, no copy,
 * no quarantine. The note is written first, so one that was cut off half way never reads as usable, and the next run
 * clears the rest: the mark in the project's `.git` too, which nothing leans on any more.
 */
import { readdir } from 'node:fs/promises';
import { Swap } from './journal';
import { CHECKPOINT_DAYS, CHECKPOINT_KEEP_MIN, CHECKPOINT_MAX_BYTES } from './limits';
import { emptyFolder, folderOf, listInfos, oneAtATime, openProject, pendingRollbacks, refuse, saveInfo, THIS_RUN, type CheckpointInfo, type Outcome, type Project } from './store';

const DAY_MS = 24 * 60 * 60 * 1_000;

/** Which of a project's checkpoints go, oldest first. `infos` newest first. Pure. */
export function dueForPruning(infos: readonly CheckpointInfo[], now: Date, busy: ReadonlySet<string>): string[] {
    const usable = infos.filter((i) => i.state === 'READY' || i.state === 'ROLLED_BACK');
    let weight = usable.reduce((n, i) => n + i.bytes, 0);
    const due: string[] = [];
    for (const i of usable.slice(CHECKPOINT_KEEP_MIN).reverse()) {
        const old = now.getTime() - Date.parse(i.createdAt) > CHECKPOINT_DAYS * DAY_MS;
        if (busy.has(i.id) || !(old || weight > CHECKPOINT_MAX_BYTES)) continue;
        due.push(i.id);
        weight -= i.bytes;
    }
    return due;
}

export async function pruneCheckpoints(p: Project): Promise<Outcome<{ pruned: string[] }>> {
    const opened = await openProject(p);
    if (!opened.ok) return opened;
    const g = opened.value;
    return oneAtATime(g, async () => {
        try {
            const infos = await listInfos(g);
            const busy = new Set(infos.filter((i) => i.kind === 'BATCH' && i.state === 'READY' && !i.afterSha256 && i.takenBy === THIS_RUN).map((i) => i.id));
            for (const { id } of await pendingRollbacks(g)) {
                const swap = await Swap.find(g, id);
                if (!swap) return refuse('ROLLBACK_PENDING', 'ROLLBACK_PENDING'); // which other one it needs is not known
                busy.add(id).add(swap.plan.undoId);
            }
            const due = new Set(dueForPruning(infos, g.disk.now(), busy));
            const pruned: string[] = [];
            for (const i of infos) {
                if (due.has(i.id)) {
                    await saveInfo(g, { ...i, state: 'PRUNED', declared: [], files: 0, bytes: 0, beforeSha256: null, afterSha256: null, kept: null });
                    pruned.push(i.id);
                    await g.disk.step('pruned');
                } else if (i.state !== 'PRUNED' && i.state !== 'INCOMPLETE') {
                    // One that leans on nothing any more may still have its mark: it could not be taken away the last time.
                    if (i.state !== 'WRITING' && !i.kept) await g.versionControl?.unpin(i.id, g.root);
                    continue;
                }
                if ((await readdir(folderOf(g, i.id))).length > 1) await emptyFolder(g, i.id);
                await g.versionControl?.unpin(i.id, g.root); // nothing to do where there is no mark
            }
            return { ok: true, value: { pruned } };
        } catch {
            return refuse('CHECKPOINT_REQUIRED', 'DISK_ERROR');
        }
    });
}
