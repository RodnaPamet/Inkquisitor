/**
 * A LINKED FOLDER, FROM THE TOOL HOST'S SIDE (Phase 13.2): find it, and keep our own files in it as the author allows
 * (`src/lib/tools/project-folder.ts` holds the rules). Asked at the start of every run, and by two jobs of its own:
 *
 *   project-folder   after a link, after the author's answers, and when they ask us to look again
 *   project-bible    the bible as Markdown, at the author's click
 *
 * Neither runs beside a run that is not over: a new file of ours would be another project than the one its plan was
 * shown for. A rollback that was cut off is ended before anything of ours is written (13.3). What became of it is a state on the link; a log line carries ids, counts and codes.
 */
import type { ProjectBiblePayload, ProjectFolderPayload } from '@/app-layer/jobs/types';
import { bibleBundleFilesPaced, isExportTooLarge } from '@/app-layer/usecases/bible-export';
import { bibleForFolder, recordBibleWritten, recordFolderFound, takeFolderErrand, type LinkToLookAt } from '@/app-layer/usecases/tool-call-steps';
import { logger } from '@/lib/observability/logger';
import { findProjectFolder, keepProjectFolder, writeBible, type FolderFound } from '@/lib/tools/project-folder';
import { placeOf } from './checkpoints';
import type { ToolHostDeps } from './deps';

/** The folder where it is now, with our files in it; or the code of what stands in the way. */
export async function openFolder(deps: Pick<ToolHostDeps, 'appData' | 'checkpoints'>, workspaceId: string, at: LinkToLookAt): Promise<{ found: FolderFound; error: string | null }> {
    const { link } = at;
    const found = await findProjectFolder({ rootPath: link.rootPath, projectFileId: link.projectFileId, bookId: link.bookId, keepApart: [...at.others, deps.appData] });
    if (found.state !== 'LINKED') return { found, error: null };
    if (deps.checkpoints && !(await deps.checkpoints.resume(placeOf(workspaceId, link, found.root)))) return { found, error: 'ROLLBACK_PENDING' };
    const kept = await keepProjectFolder(found, { bookId: link.bookId, filesAllowed: link.filesAllowed });
    return { found, error: kept.ok ? null : kept.error.code };
}

export type FolderOutcome = { ran: boolean; outcome: string };

const said = (job: 'project-folder' | 'project-bible', of: ProjectFolderPayload, r: FolderOutcome, counts: Record<string, number> = {}): FolderOutcome => {
    logger.info('tool_host.folder', { component: 'tool-host', job, workspaceId: of.workspaceId, projectLinkId: of.projectLinkId, outcome: r.outcome, ...counts });
    return r;
};

/** Look at the folder, and write down where it is. */
async function lookAt(deps: ToolHostDeps, of: ProjectFolderPayload) {
    const errand = await takeFolderErrand(of);
    if (!errand.ok) return { no: errand.why } as const;
    const { found, error } = await openFolder(deps, of.workspaceId, errand);
    // A folder we may not write into keeps no id: the next look starts from the beginning.
    await recordFolderFound(of.workspaceId, of.projectLinkId, { state: found.state, projectFileId: found.state === 'LINKED' && !error ? found.projectFileId : errand.link.projectFileId });
    if (found.state !== 'LINKED') return { no: found.state } as const;
    return error ? ({ no: error } as const) : ({ errand, found } as const);
}

export async function executeProjectFolder(of: ProjectFolderPayload, deps: ToolHostDeps): Promise<FolderOutcome> {
    const looked = await lookAt(deps, of);
    return said('project-folder', of, 'no' in looked ? { ran: false, outcome: looked.no! } : { ran: true, outcome: 'LINKED' });
}

export async function executeProjectBible(of: ProjectBiblePayload, deps: ToolHostDeps): Promise<FolderOutcome> {
    const looked = await lookAt(deps, of);
    if ('no' in looked) return said('project-bible', of, { ran: false, outcome: looked.no! });
    const { errand, found } = looked;
    // Asked again here: the author may have taken the yes back since the click.
    if (!errand.link.bibleAllowed) return said('project-bible', of, { ran: false, outcome: 'NOT_ALLOWED' });
    let files: ReadonlyMap<string, string>;
    try {
        const bundle = await bibleForFolder({ workspaceId: of.workspaceId, bookId: errand.link.bookId, userId: of.userId });
        if (!bundle) return said('project-bible', of, { ran: false, outcome: 'NOT_PERMITTED' });
        files = await bibleBundleFilesPaced(bundle);
    } catch (err) {
        if (isExportTooLarge(err)) return said('project-bible', of, { ran: false, outcome: 'EXPORT_TOO_LARGE' });
        throw err;
    }
    const written = await writeBible(found, files, deps.signal);
    if (!written.ok) return said('project-bible', of, { ran: false, outcome: written.error.code });
    await recordBibleWritten(of.workspaceId, of.projectLinkId);
    return said('project-bible', of, { ran: true, outcome: 'WRITTEN' }, { ...written.value });
}
