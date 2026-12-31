/**
 * THE ONE RULE OF PERFORCE WE KEEP (Phase 13.6, Q25). There a file is read-only until somebody checks it out, and the
 * server learns of it only then. So a read-only file in a Perforce project is a file nobody checked out: a write to it is
 * refused in those words (`NOT_CHECKED_OUT`), and nothing of ours ever clears the flag, takes the file's place or asks the
 * server. Checking files out comes with 19.5.
 *
 * ELSEWHERE a read-only file is somebody's sign as well: Git LFS sets it on a file that has to be locked before it is
 * edited, and an author may have. It is refused too (`READ_ONLY`).
 *
 * WHO ASKS. `writeProjectFile` and `removeProjectFile` for every file of ours (`paths.ts`), and the tool host for every
 * file a plan says it will change, before the author is asked and again before the change. A tool that writes a file its
 * plan did not name is seen by the read-back alone.
 *
 * Node only.
 */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { detectVersionControl } from './detect';

export const READ_ONLY_REASONS = ['NOT_CHECKED_OUT', 'READ_ONLY'] as const;
export type ReadOnlyReason = (typeof READ_ONLY_REASONS)[number];

/** Whether the file's own flag says that nobody may write it. Windows shows its read-only mark in the same bits. */
export const isReadOnly = (mode: number): boolean => (mode & 0o222) === 0;

/** Why a file that is there is not written: null when it may be. `absolute` is a resolved place inside `root`. */
export async function readOnlyReason(root: string, absolute: string): Promise<ReadOnlyReason | null> {
    const there = await stat(absolute).catch(() => null);
    if (!there?.isFile() || !isReadOnly(there.mode)) return null;
    return (await detectVersionControl(root)).perforce ? 'NOT_CHECKED_OUT' : 'READ_ONLY';
}

/**
 * The files of a plan that may not be written, and why; null when all may. Asked by the tool host of what a dry run says
 * it would change: a tool of somebody else's would not ask. A path that leads nowhere is no file, and not ours to judge.
 */
export async function readOnlyFiles(root: string, files: readonly string[]): Promise<{ why: ReadOnlyReason; files: string[] } | null> {
    const found: string[] = [];
    for (const file of files) {
        const there = await stat(path.join(root, ...file.split('/'))).catch(() => null);
        if (there?.isFile() && isReadOnly(there.mode)) found.push(file);
    }
    if (found.length === 0) return null;
    return { why: (await detectVersionControl(root)).perforce ? 'NOT_CHECKED_OUT' : 'READ_ONLY', files: found };
}
