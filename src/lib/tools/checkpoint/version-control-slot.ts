/**
 * THE SLOT FOR VERSION CONTROL (Phase 13.3, D78): what the checkpoint store asks of whoever reads the project's
 * repository, and nothing of how. The tool host puts `version-control.ts` here, which asks the reader of 13.6; a test its
 * own. With none everything is copied.
 *
 * WHAT IT MAY SAVE. A file whose very bytes are in the last commit need not be copied, once that commit is pinned: Git
 * holds them. A Git LFS object that is on this computer is given a second name in the store, where `git lfs prune` does
 * not reach it. IN DOUBT A FILE IS COPIED: an answer that is missing, late or a no costs room and nothing else.
 *
 * Nothing here ever throws or rejects: whatever goes wrong with Git is the answer "copy it", or "it cannot be had".
 */
import type { Sha256, Tool } from '../contract';
import type { CaseRule } from '../paths';
import type { Manifest } from './manifest';

export interface InGit {
    readonly blob: string;
    readonly size: number;
}
export interface VersionControlLook {
    /** The commit all of `git` is in. Null: none of it may stay there. */
    readonly commit: string | null;
    /** By the hash of the bytes: what the last commit holds. */
    readonly git: ReadonlyMap<Sha256, InGit>;
    /** By the same: where the LFS object of it is on this computer. Its bytes were not read. */
    readonly lfs: ReadonlyMap<Sha256, string>;
}

/** One file's bytes out of Git, or null. They are what their Git id says; the caller holds them against its own hash. */
export type ReadBlob = (blob: string) => Promise<Buffer | null>;

export interface VersionControlKeeper {
    /** What need not be copied, for exactly the files of this manifest. Null: copy everything. */
    look(o: { root: string; tool: Tool; caseRule: CaseRule; manifest: Manifest; signal?: AbortSignal }): Promise<VersionControlLook | null>;
    /** Keeps a commit from being cleaned away while the checkpoint leans on it. Only after a true may a file be left out. */
    pin(checkpointId: string, root: string, commit: string): Promise<boolean>;
    /** Takes that away again. False: it could not be, and it is written down, so that it is tried again. */
    unpin(checkpointId: string, root: string): Promise<boolean>;
    /** Opens the repository once for `work`, and always closes it. */
    reading<T>(root: string, signal: AbortSignal | undefined, work: (read: ReadBlob) => Promise<T>): Promise<T>;
}
