/**
 * GIT LFS (Phase 13.6): the version that is installed, and where an object of it lies on this computer. No object is ever
 * fetched, and no lock is asked for, taken or broken: that asks a server, with the author's sign-in.
 *
 * BELOW 3.8.1 the page says "update Git LFS": CVE-2026-105802 and CVE-2026-105803 are fixed there. We start nothing of it
 * but `git lfs version`, so it is the author's own work that is at risk and not ours.
 *
 * Node only.
 */
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import type { GitPlace, GitSettings } from './git';

/** The first version with both fixes. */
export const LFS_FIXED = [3, 8, 1] as const;

/** `git-lfs/3.8.1 (GitHub; linux amd64; go 1.25.3)` → `3.8.1`. Null for anything else. */
export const parseLfsVersion = (said: string): string | null => /^git-lfs\/(\d{1,4}\.\d{1,4}\.\d{1,4})(?:[ \r\n-]|$)/.exec(said)?.[1] ?? null;

export function lfsNeedsUpdate(version: string): boolean {
    const parts = version.split('.').map(Number);
    for (const [i, fixed] of LFS_FIXED.entries()) {
        const at = parts[i] ?? 0;
        if (at !== fixed) return at < fixed;
    }
    return false;
}

/** Where this repository keeps its LFS objects: `lfs.storage`, which is read from the Git folder when it is no full path. */
export const lfsStore = (place: GitPlace, settings: GitSettings): string => path.resolve(place.commonDir, settings.values['lfs.storage'] || 'lfs');

export const lfsObjectFile = (store: string, sha256: string): string => path.join(store, 'objects', sha256.slice(0, 2), sha256.slice(2, 4), sha256);

/** The object's file when it is here and as long as it should be. Its bytes are not hashed: whoever uses them does that. */
export async function lfsObjectHere(store: string, sha256: string, size: number): Promise<string | null> {
    const file = lfsObjectFile(store, sha256);
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch(() => null);
    if (!handle) return null;
    try {
        const there = await handle.stat();
        return there.isFile() && there.size === size ? file : null;
    } finally {
        await handle.close();
    }
}
