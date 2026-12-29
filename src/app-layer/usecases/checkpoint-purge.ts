/**
 * COPIES OF AN ENGINE PROJECT IN A FOLDER THE AUTHOR CHOSE (Phase 13.3, D78), for the two purges. The rows that name the
 * folders go with the book, so they are read first; the files go inside the purge, like the rest of what no cascade takes.
 *
 * A FOLDER THAT IS NOT THERE is passed, and said in the log: a disk that is not connected must not keep a book from being
 * deleted for ever. The page that offers the folder tells the author to delete it by hand in that case.
 */
import { GameProjectLinkRepository, ProjectCheckpointRepository } from '@/app-layer/repositories/tools.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { logger } from '@/lib/observability/logger';
import { removeChosenCheckpoints, type ChosenPlace } from '@/lib/tools/app-data';

const PAGE = 200;

/** Every such folder of one book: where its links put copies now, and where each copy was put before. */
export async function chosenCheckpointPlaces(db: PrismaTx, workspaceId: string, bookId: string): Promise<ChosenPlace[]> {
    const places = new Map<string, ChosenPlace>();
    const add = (projectLinkId: string, checkpointRoot: string | null) => {
        if (checkpointRoot !== null) places.set(`${projectLinkId}\n${checkpointRoot}`, { projectLinkId, checkpointRoot });
    };
    for (let after = ''; ; ) {
        const page = await GameProjectLinkRepository.chosenRoots(db, workspaceId, bookId, after, PAGE);
        for (const l of page) add(l.id, l.checkpointRoot);
        if (page.length < PAGE) break;
        after = page[page.length - 1].id;
    }
    for (let after = ''; ; ) {
        const page = await ProjectCheckpointRepository.chosenRoots(db, workspaceId, bookId, after, PAGE);
        for (const c of page) add(c.projectLinkId, c.storeRoot);
        if (page.length < PAGE) break;
        after = page[page.length - 1].id;
    }
    return [...places.values()];
}

/** Throws when one that is there could not be removed: the purge rolls back and is due again. */
export async function clearChosenCheckpoints(places: readonly ChosenPlace[], of: { workspaceId: string; bookId: string }): Promise<void> {
    if (places.length === 0) return;
    const { removed, missing } = await removeChosenCheckpoints(places);
    if (missing > 0) logger.warn('project_checkpoints.folder_not_there', { component: 'checkpoint-purge', ...of, removed, missing });
}
