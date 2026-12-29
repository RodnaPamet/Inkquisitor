/**
 * A LINKED FOLDER, FROM THE TOOL HOST'S SIDE (Phase 13.2): find it, and keep our own files in it as the author allows
 * (`src/lib/tools/project-folder.ts` holds the rules). Asked at the start of every run, and by two jobs of its own:
 *
 *   project-folder   after a link, after the author's answers, and when they ask us to look again. It reads the
 *                    project's version control too (13.6)
 *   project-bible    the bible as Markdown, at the author's click
 *
 * Neither runs beside a run that is not over: a new file of ours would be another project than the one its plan was
 * shown for. A rollback that was cut off is ended before anything of ours is written (13.3). What became of it is a state on the link; a log line carries ids, counts and codes.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { ProjectBiblePayload, ProjectFolderPayload } from '@/app-layer/jobs/types';
import { bibleBundleFilesPaced, isExportTooLarge } from '@/app-layer/usecases/bible-export';
import type { GameProjectLinkRow } from '@/app-layer/repositories/tools.repository';
import { bibleForFolder, recordBibleWritten, recordFolderFound, recordVersionControl, takeFolderErrand, type LinkToLookAt } from '@/app-layer/usecases/tool-call-steps';
import { logger } from '@/lib/observability/logger';
import { realDisk } from '@/lib/tools/checkpoint/files';
import { takeManifest } from '@/lib/tools/checkpoint/manifest';
import type { Tool } from '@/lib/tools/contract';
import { findProjectFolder, keepProjectFolder, writeBible, type FolderFound } from '@/lib/tools/project-folder';
import { readVersionControl, versionControlPresent } from '@/lib/tools/vcs/read';
import { summaryOf, type NotReadWhy } from '@/lib/tools/vcs/summary';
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
    if ('no' in looked) return said('project-folder', of, { ran: false, outcome: looked.no! });
    await readItsVersionControl(deps, of, looked.errand.link, looked.found);
    return said('project-folder', of, { ran: true, outcome: 'LINKED' });
}

/** Every file of the project is read for it, and a run waits meanwhile. A project too large for this says so. */
const VERSION_CONTROL_MAX_MS = 120_000;

/** That it is there, always; what it says of the files, once the author trusts them. What went wrong is in the summary, by a code. */
async function readItsVersionControl(deps: ToolHostDeps, of: ProjectFolderPayload, link: GameProjectLinkRow, { root, caseRule }: Extract<FolderFound, { state: 'LINKED' }>): Promise<void> {
    const { filesTrusted } = link;
    const tool = link.tool as Tool;
    let read = await versionControlPresent(root);
    let failed: NotReadWhy | null = null;
    if (filesTrusted && read.kind === 'GIT') {
        const late = AbortSignal.timeout(VERSION_CONTROL_MAX_MS);
        const signal = AbortSignal.any([deps.signal, late]);
        const project = await takeManifest({ root, tool, caseRule, disk: realDisk, signal });
        const scratch = path.join(deps.appData, 'scratch');
        if (project.ok) {
            await mkdir(scratch, { recursive: true });
            read = await readVersionControl({ root, tool, caseRule, manifest: project.value.manifest, scratch, signal });
        } else failed = 'PROJECT_NOT_READ';
        // The host is closing: what was known before stays.
        if (deps.signal.aborted) return;
        if (late.aborted && read.git?.state !== 'READ') failed = 'TOO_LONG';
    }
    const summary = summaryOf(read);
    if (failed) summary.git = { state: 'FAILED', why: failed };
    await recordVersionControl(of.workspaceId, of.projectLinkId, { filesTrusted, summary });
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
