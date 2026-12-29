/**
 * GOING BACK TO THE COPY FROM BEFORE A BATCH (Phase 13.3, D78): the job `run-rollback`, twice for one rollback.
 *
 *   ASKED      look: which files would come back or go, which of them are not as the batch left them, and how much the
 *              copy of now holds. Nothing is changed. The author reads it (SHOWN) and chooses for each such file
 *   APPROVED   look again. If it is not what they had read, it is shown again and nothing is changed. Else it is done
 *              (`rollBack`): a copy of now first, so that this can be taken back too; all of it, or nothing
 *
 * THE QUEUE STANDS STILL meanwhile: the host does one job at a time, and no run is made on the project between the yes
 * and the end (`openRollback`). A yes is used before a file moves, under the id of the copy of now, so that a host which
 * is cut off here can be told apart from one that finished (`bringUpToDisk`).
 *
 * THE EDITOR is asked for unsaved work, lets the files go, and loads them again. Where no tool answers for the project
 * there is no editor of ours to ask: the note says so, and a file another program holds stops the whole of it.
 */
import { randomBytes } from 'node:crypto';
import type { RunRollbackPayload } from '@/app-layer/jobs/types';
import { noteCheckpointBegun, noteCheckpointEnded, noteRollbackEnded, noteRollbackShown, projectOfCheckpoint, takeRollback } from '@/app-layer/usecases/checkpoint-steps';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { otherUndoSystems } from '@/lib/tools/checkpoint/others';
import { keepingMine, openEditorOf, previewRollback, quarantineFolder, rollBack, type Choices, type RollbackPreview } from '@/lib/tools/checkpoint/rollback';
import { listCheckpoints, type OpenEditor, type Project } from '@/lib/tools/checkpoint/store';
import { countOf, cutToShow, namedFiles, refusedBy, type CheckpointRefused, type RollbackChoices, type RollbackDid, type RollbackNote, type RollbackShown } from '@/lib/tools/checkpoint-view';
import { sha256Of } from '@/lib/tools/command';
import type { AdapterErrorCode, Tool } from '@/lib/tools/contract';
import { findProjectFolder } from '@/lib/tools/project-folder';
import { checkpointAtMost } from '@/lib/tools/run-vocabulary';
import { newCheckpointId, placeOf, projectOf, refusedAs } from './checkpoints';
import type { ToolHostDeps } from './deps';
import { sitDown, type Desk, type RunOutcome } from './run';

/** What a yes names: every file, not only the ones that were shown. */
const hashOf = (p: RollbackPreview): string => sha256Of(JSON.stringify([p.leftKnown, p.blocked, p.items.map((i) => [i.path, i.does, i.conflict]), p.lost]));

async function shownOf(p: RollbackPreview, project: Project, again: boolean): Promise<RollbackShown> {
    // The ones that need an answer come first, so that a cut hides none of them behind one that does not.
    const { shown, more } = cutToShow([...p.items.filter((i) => i.conflict), ...p.items.filter((i) => !i.conflict)], (i) => i.path);
    return {
        items: shown,
        more,
        conflicts: p.conflicts.length,
        blocked: namedFiles(p.blocked),
        ...(p.lost.length > 0 ? { lost: namedFiles(p.lost) } : {}),
        leftKnown: p.leftKnown,
        files: p.size.files,
        bytes: p.size.bytes,
        fits: p.size.fits,
        otherUndo: await otherUndoSystems(project.projectRoot, project.tool),
        sha256: hashOf(p),
        again,
    };
}

/** The author's answers, one for each file that needs one. A file they were never shown is under `others`. */
function choicesFor(p: RollbackPreview, said: RollbackChoices | undefined): Choices {
    const choices: Record<string, 'KEEP_MINE' | 'PUT_BACK'> = {};
    for (const file of p.conflicts) {
        const one = said && Object.hasOwn(said.files, file) ? said.files[file] : said?.others;
        if (one) choices[file] = one;
    }
    return choices;
}

/** There is no editor of ours to ask. Any other refusal is one that may hold the project, so nothing is moved under it. */
const NO_EDITOR: readonly string[] = ['NOT_INSTALLED', 'NOT_CONNECTED'];

async function carryOut(project: Project, note: RollbackNote, id: string, p: RollbackPreview, editor: OpenEditor | null, signal: AbortSignal): Promise<{ did: RollbackDid } | { refused: CheckpointRefused } | { unfinished: true }> {
    const undoId = note.undoId!;
    // What cannot be had any more stays as it is, as the author was shown; everything else goes back.
    const lost = new Set(p.lost);
    const done = await rollBack(project, id, { undoId, choices: { ...choicesFor(p, note.choices), ...keepingMine(p.lost) }, confirmedBytes: checkpointAtMost(note.shown!.bytes), ...(editor ? { editor } : {}), signal });
    if (!done.ok) return done.error.why === 'UNFINISHED' ? { unfinished: true } : { refused: refusedAs(done.error) };
    const r = done.value;
    return {
        did: {
            restored: r.restored.length,
            takenAway: namedFiles(r.takenAway),
            keptMine: namedFiles(r.keptMine.filter((f) => !lost.has(f))),
            ...(lost.size > 0 ? { lost: namedFiles(p.lost) } : {}),
            shared: namedFiles(r.shared),
            differs: namedFiles(r.differs),
            quarantine: r.takenAway.length > 0 ? quarantineFolder(project, id, undoId) : null,
            editorAsked: editor !== null,
            reloadFailed: r.reload?.code ?? null,
            cutOff: false,
        },
    };
}

export async function executeRunRollback(of: RunRollbackPayload, deps: ToolHostDeps): Promise<RunOutcome> {
    const said = (outcome: string, ran = false, counts: Record<string, number> = {}): RunOutcome => {
        logger.info('tool_host.rollback', { component: 'tool-host', workspaceId: of.workspaceId, checkpointId: of.checkpointId, outcome, ...counts });
        return { ran, outcome };
    };
    const { workspaceId, checkpointId } = of;

    // The project comes first: what an earlier rollback left is ended before the row of this one says that it began.
    const about = await projectOfCheckpoint(of);
    if (!about) return said('NOT_OPEN');
    const found = about.at ? await findProjectFolder({ rootPath: about.at.link.rootPath, projectFileId: about.at.link.projectFileId, bookId: about.at.link.bookId, keepApart: [...about.at.others, deps.appData] }) : null;
    const root = found?.state === 'LINKED' ? found.root : null;
    const whole = root !== null && about.at && deps.checkpoints ? await deps.checkpoints.resume(placeOf(workspaceId, about.at.link, root)) : true;

    const undoId = newCheckpointId();
    const errand = await takeRollback(of, undoId);
    if (!errand.ok) return said(errand.why);
    const { row, note, link } = errand;
    const refuse = async (refused: CheckpointRefused): Promise<RunOutcome> => {
        await noteRollbackEnded(row, workspaceId, note, { refused });
        return said(refused.why ?? refused.code);
    };
    if (!root) return refuse(refusedBy('FOLDER_MISSING'));
    if (!whole) return refuse(refusedBy('ROLLBACK_PENDING', 'ROLLBACK_PENDING'));
    // The copies are where they were put, whatever folder the author has chosen since.
    const place = { ...placeOf(workspaceId, link, root), checkpointRoot: row.storeRoot };
    const project = await projectOf(deps, place);
    if (!project) return refuse(refusedBy('ROLLBACK_REFUSED', 'STORE_MISSING'));

    let desk: Desk | null = null;
    /** From here on a file may have moved: whatever goes wrong, the disk says how far it came. */
    let begun = false;
    try {
        const preview = await previewRollback(project, checkpointId);
        if (!preview.ok) return await refuse(refusedAs(preview.error));
        if (preview.value.items.length === 0 && preview.value.blocked.length === 0) return await refuse(refusedBy('ROLLBACK_REFUSED', preview.value.lost.length > 0 ? 'GONE_FROM_GIT' : 'NOTHING_TO_DO', preview.value.lost));
        if (errand.does === 'LOOK' || hashOf(preview.value) !== note.shown?.sha256) {
            await noteRollbackShown(workspaceId, checkpointId, { ...(note.did ? { did: note.did } : {}), shown: await shownOf(preview.value, project, errand.does === 'DO') });
            return said('SHOWN', true, { files: preview.value.items.length, conflicts: preview.value.conflicts.length });
        }

        const sat = await sitDown(deps, { workspaceId: workspaceId, tool: link.tool as Tool, root, bookId: link.bookId, projectLinkId: link.id }, deps.signal);
        if ('desk' in sat) desk = sat.desk;
        else if (!NO_EDITOR.includes(sat.error)) return await refuse(refusedBy(sat.error as AdapterErrorCode, 'EDITOR'));
        const editor = desk ? openEditorOf(desk.adapter, desk.session, () => ({ callId: randomBytes(16).toString('hex'), deadlineMs: EDITOR_CALL_MS, signal: deps.signal })) : null;
        await noteCheckpointBegun(place, { id: undoId, runId: row.runId, kind: 'UNDO', vcs: null });
        begun = true;
        const end = await carryOut(project, note, checkpointId, preview.value, editor, deps.signal);
        if ('unfinished' in end) {
            // Tried once more at once. What still cannot be moved is named, and every later start tries again.
            const ended = await deps.checkpoints?.resume(place);
            return said(ended ? 'CUT_OFF' : 'UNFINISHED', true);
        }
        const infos = await listCheckpoints(project);
        const undo = infos.ok ? infos.value.find((i) => i.id === undoId) : undefined;
        await noteCheckpointEnded(workspaceId, undoId, undo ? { info: undo } : { why: 'refused' in end ? (end.refused.why ?? end.refused.code) : 'DISK_ERROR' });
        await noteRollbackEnded(row, workspaceId, note, end);
        if ('refused' in end) return said(end.refused.why ?? end.refused.code);
        await deps.checkpoints?.resume(place); // the state of the copy itself, and anything of ours left in the project
        return said('DONE', true, { restored: end.did.restored, takenAway: countOf(end.did.takenAway), differs: countOf(end.did.differs) });
    } catch (err) {
        logger.error('tool_host.rollback_failed', { component: 'tool-host', workspaceId, checkpointId, code: safeErrorMeta(err).code ?? safeErrorMeta(err).name });
        if (!begun) return await refuse(refusedBy('ROLLBACK_REFUSED', 'DISK_ERROR'));
        // Left RUNNING if this throws as well: the next start settles it by what is on the disk.
        await deps.checkpoints?.resume(place);
        return said('CUT_OFF');
    } finally {
        await desk?.session.close().catch(() => undefined);
    }
}

/** How long an editor may take to answer. A rebuilding one is slow. */
const EDITOR_CALL_MS = 10 * 60_000;
