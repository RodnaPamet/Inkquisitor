/**
 * THE APP DATA OF A GAME'S ENGINE WORK (Phase 13.2): `<app data>/projects/<projectId>/`, where checkpoints, job folders
 * and pictures are kept (13.3, 14.1). `<app data>` is `FILE_STORAGE_ROOT`. `<projectId>` is the BOOK's id, so one game
 * keeps its files together whichever engine folders it links; `projectFileId`, in the project's own `project.json`, is
 * another thing. Node only.
 *
 * UNSET, THERE IS NO APP DATA (null), and the tool host refuses to start: the storage's own default is the system's
 * temporary folder, which is emptied, and a checkpoint kept there is not one. The purges ask the same question, so a
 * server that never had any removes nothing.
 *
 * THE FILES HERE ARE NOT ENCRYPTED, and no cascade takes them: the purge of a book and of a workspace calls
 * `removeProjectData`.
 *
 * COPIES IN A FOLDER THE AUTHOR CHOSE (13.3) lie outside the app data, in a folder of ours inside theirs:
 * `<chosen>/Inkquisitor checkpoints/<projectLinkId>/`. The purges remove exactly that, never the folder they chose
 * (`removeChosenCheckpoints`), after reading every such folder off the rows, which go with the book.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { CHOSEN_CHECKPOINTS } from './root-path';
import { env } from '@/env';

const PROJECTS = 'projects';
/** A cuid. Anything else is not a folder of ours, and is never joined to a path that is then removed. */
const BOOK_ID = /^[a-z0-9]{8,64}$/;

export function appDataRoot(configured: string | undefined = env.FILE_STORAGE_ROOT): string | null {
    const root = configured?.trim();
    return root ? path.resolve(root) : null;
}

export function projectDataFolder(root: string, bookId: string): string {
    if (!BOOK_ID.test(bookId)) throw new Error('not a book id');
    return path.join(root, PROJECTS, bookId);
}

export interface ChosenPlace {
    checkpointRoot: string;
    projectLinkId: string;
}
function chosenFolder(at: ChosenPlace): string {
    if (!BOOK_ID.test(at.projectLinkId)) throw new Error('not a project link id');
    if (!path.isAbsolute(at.checkpointRoot)) throw new Error('not a full path');
    return path.join(at.checkpointRoot, CHOSEN_CHECKPOINTS, at.projectLinkId);
}

/** Where the checkpoints of one linked project are. */
export const checkpointFolder = (appData: string, at: { bookId: string; projectLinkId: string; checkpointRoot: string | null }): string =>
    at.checkpointRoot === null ? path.join(projectDataFolder(appData, at.bookId), 'checkpoints') : chosenFolder({ checkpointRoot: at.checkpointRoot, projectLinkId: at.projectLinkId });

/**
 * Remove the copies kept in folders the author chose. How many of them were not there: a disk that is not connected
 * cannot be told from a folder the author deleted, so the caller says so in the log and goes on. Throws when one could not be removed.
 */
export async function removeChosenCheckpoints(places: readonly ChosenPlace[]): Promise<{ removed: number; missing: number }> {
    const count = { removed: 0, missing: 0 };
    for (const at of places) {
        const folder = chosenFolder(at);
        try {
            await fs.rm(folder, { recursive: true, maxRetries: 3 });
            count.removed++;
        } catch (err) {
            const { code } = err as NodeJS.ErrnoException;
            if (code !== 'ENOENT' && code !== 'ENOTDIR') throw err;
            count.missing++;
        }
        // Ours too, once no other project keeps copies there. One that is not empty stays.
        await fs.rmdir(path.dirname(folder)).catch(() => undefined);
    }
    return count;
}

/** Remove everything the app keeps for one game's engine work. False when there was nothing. Throws when it could not. */
export async function removeProjectData(bookId: string, root: string | null = appDataRoot()): Promise<boolean> {
    if (root === null) return false;
    const folder = projectDataFolder(root, bookId);
    try {
        // Not asked for first, and not forced: a folder that is not there says so. A link is removed as a link: what it
        // leads to is not ours.
        await fs.rm(folder, { recursive: true, maxRetries: 3 });
        return true;
    } catch (err) {
        const { code } = err as NodeJS.ErrnoException;
        if (code === 'ENOENT' || code === 'ENOTDIR') return false;
        throw err;
    }
}
