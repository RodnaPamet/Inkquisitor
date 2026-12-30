/**
 * A STUDY'S FOLDER (Phase 17.1; D82): `<app data>/evidence/<folderId>/`, where large raw files of a study are kept
 * (17.5, 17.6). Never rows, never inside a game project, and named by a random id, so the folder's name says nothing
 * of the game. `<app data>` is `FILE_STORAGE_ROOT` (`appDataRoot`); unset, there is none and nothing is removed.
 *
 * No cascade takes a file: deleting a study removes its folder, and the purge of a workspace reads its studies'
 * `folderId`s FIRST and removes each. The local backup leaves `evidence/` out by name (11.6). Node only.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { appDataRoot } from '@/lib/tools/app-data';
import { EVIDENCE_FOLDER } from './vocabulary';

/** 128 random bits, hex: the only thing a folder's name is made of. Anything else is never joined to a path. */
const FOLDER_ID = /^[0-9a-f]{32}$/;

export function newFolderId(): string {
    return randomBytes(16).toString('hex');
}

export function evidenceFolder(root: string, folderId: string): string {
    if (!FOLDER_ID.test(folderId)) throw new Error('not a study folder id');
    return path.join(root, EVIDENCE_FOLDER, folderId);
}

/** Remove everything kept for one study. False when there was nothing. Throws when it could not. */
export async function removeEvidenceFolder(folderId: string, root: string | null = appDataRoot()): Promise<boolean> {
    if (root === null) return false;
    const folder = evidenceFolder(root, folderId);
    try {
        // Not asked for first: a folder that is not there says so. A link is removed as a link.
        await fs.rm(folder, { recursive: true, maxRetries: 3 });
        return true;
    } catch (err) {
        const { code } = err as NodeJS.ErrnoException;
        if (code === 'ENOENT' || code === 'ENOTDIR') return false;
        throw err;
    }
}
