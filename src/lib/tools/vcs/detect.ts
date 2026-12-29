/**
 * WHICH VERSION CONTROL A PROJECT IS UNDER (Phase 13.6): asked of the folder and those above it, by the names the systems
 * leave there. No program is started and no file is opened but Unity's own setting, so this much is said before the
 * author has told us whether the project's files are to be trusted.
 *
 * GIT is read further (`read.ts`). PERFORCE is named, and one rule of it is kept (`perforce.ts`, Q25). Every other system
 * reads OTHER and is not looked into. The nearest folder that has a mark decides; a folder with both Git's and
 * Perforce's is a Git one whose files are still Perforce's to unlock.
 *
 * WHAT IT CANNOT SEE. A Perforce workspace needs no file in it, and where it has one the author chose its name: the usual
 * ones are known here. Lore (`.lore/`) and Diversion (`.diversion/`, `.dvignore`) are young and may change their marks; a
 * mark we do not know reads NONE.
 *
 * Node only.
 */
import { constants, type Dirent } from 'node:fs';
import { open, readdir, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const VERSION_CONTROL_KINDS = ['GIT', 'PERFORCE', 'OTHER', 'NONE'] as const;
export type VersionControlKind = (typeof VERSION_CONTROL_KINDS)[number];

export interface Detected {
    readonly kind: VersionControlKind;
    /** Perforce's marks are there as well: a file nobody checked out is read-only. */
    readonly perforce: boolean;
}

const PERFORCE_MARKS = ['.p4config', '.p4config.txt', 'p4config.txt', '.p4ignore', '.p4ignore.txt', 'p4ignore.txt', '.p4root'];
const OTHER_MARKS = ['.hg', '.svn', '.bzr', '.jj', '.fslckout', '_FOSSIL_', '.plastic', '.lore', '.diversion', '.dvignore'];

const UNITY_SETTING = ['ProjectSettings', 'VersionControlSettings.asset'];
const UNITY_SETTING_MAX_BYTES = 64 * 1_024;
/** Unity writes down what the author chose in its own window. Read here and not through `paths.ts`, which asks this file. */
async function unitySays(root: string): Promise<string | null> {
    const file = await open(path.join(root, ...UNITY_SETTING), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch(() => null);
    if (!file) return null;
    try {
        if (!(await file.stat()).isFile()) return null;
        const { buffer, bytesRead } = await file.read(Buffer.alloc(UNITY_SETTING_MAX_BYTES), 0, UNITY_SETTING_MAX_BYTES, 0);
        return /^\s*m_Mode:[ \t]*([^\r\n]{1,80})/m.exec(buffer.toString('utf8', 0, bytesRead))?.[1].trim() ?? null;
    } catch {
        return null;
    } finally {
        await file.close();
    }
}

/** `root`: the project's real folder. */
export async function detectVersionControl(root: string): Promise<Detected> {
    const chosen = await unitySays(root);
    const perforceChosen = chosen === 'Perforce';
    // The systems keep their own programs and settings in the author's home folder, under the same names.
    const ownHome = await realpath(os.homedir()).catch(() => null);
    for (let at = root; ; at = path.dirname(at)) {
        // A folder above that may not be read says nothing; one further up still may.
        const names = new Set((await readdir(at, { withFileTypes: true }).catch((): Dirent[] => [])).map((e) => (process.platform === 'linux' ? e.name : e.name.toLowerCase())));
        const has = (marks: readonly string[]): boolean => marks.some((m) => names.has(process.platform === 'linux' ? m : m.toLowerCase()));
        const home = at === ownHome;
        const perforce = (!home && has(PERFORCE_MARKS)) || perforceChosen;
        if (names.has('.git')) return { kind: 'GIT', perforce };
        if (perforce) return { kind: 'PERFORCE', perforce };
        if (!home && has(OTHER_MARKS)) return { kind: 'OTHER', perforce };
        if (path.dirname(at) === at) break;
    }
    if (perforceChosen) return { kind: 'PERFORCE', perforce: true };
    return { kind: chosen !== null && /plastic|unity version control/i.test(chosen) ? 'OTHER' : 'NONE', perforce: false };
}
