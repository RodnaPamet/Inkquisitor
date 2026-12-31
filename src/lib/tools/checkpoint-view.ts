/**
 * WHAT IS KEPT OF A CHECKPOINT AND OF A ROLLBACK FOR THE AUTHOR TO READ (Phase 13.3, D78): the JSON inside three
 * encrypted columns (`ProjectCheckpoint.manifest` and `.rollback`, and `AgentToolCall.result` where no copy could be
 * made). Every list is cut (`cutToShow`) and says how much was left out. Paths are the author's: they are shown,
 * and never logged, audited or sent in a job.
 *
 * Client-safe: types, and readers that take nothing for granted about what a row holds.
 */
import type { OtherUndo } from './checkpoint/others';
import type { StoreCode, Why } from './checkpoint/store';
import { FILES_NAMED_CHARS_MAX, FILES_NAMED_MAX } from './run-vocabulary';

export interface FilesNamed {
    names: string[];
    /** How many more there were. */
    more: number;
}
/** The first of them, as many as one row and one answer hold. */
export function cutToShow<T>(all: readonly T[], pathOf: (one: T) => string): { shown: T[]; more: number } {
    let room = FILES_NAMED_CHARS_MAX;
    const end = all.slice(0, FILES_NAMED_MAX).findIndex((one) => (room -= pathOf(one).length) < 0);
    const shown = all.slice(0, end < 0 ? FILES_NAMED_MAX : end);
    return { shown, more: all.length - shown.length };
}
export function namedFiles(files: readonly string[]): FilesNamed {
    const { shown, more } = cutToShow(files, (f) => f);
    return { names: shown, more };
}
export const countOf = (f: FilesNamed): number => f.names.length + f.more;

/** Every reason of the store, and two of the host's: each has its words on the page. */
export const REFUSED_WHYS = {
    PROJECT_MISSING: 1, UNREADABLE: 1, NAME_NOT_TEXT: 1, OTHER_DISK: 1, MOVING: 1, TOO_MANY_FILES: 1, ABORTED: 1, STORE_IN_PROJECT: 1, WRITE_REFUSED: 1,
    SIZE_NOT_CONFIRMED: 1, NO_SPACE: 1, DISK_ERROR: 1, ID_TAKEN: 1, NO_SUCH_CHECKPOINT: 1, NOT_READY: 1, BATCH_CLOSED: 1, EDITOR: 1, ROLLBACK_PENDING: 1,
    CHANGED_SINCE: 1, IN_THE_WAY: 1, NOTHING_TO_DO: 1, COPY_DAMAGED: 1, GONE_FROM_GIT: 1, FILE_HELD: 1, UNFINISHED: 1, STORE_MISSING: 1, CUT_OFF: 1,
} as const satisfies Readonly<Record<Why | 'STORE_MISSING' | 'CUT_OFF', 1>>;
/** What the host refuses for, beside the store. */
export const REFUSED_BY_HOST = ['FOLDER_MISSING', 'APPROVAL_EXPIRED', 'NOT_PERMITTED', 'HOST_STOPPED'] as const;

/** Why there is no copy, or why nothing was put back. */
export interface CheckpointRefused {
    code: StoreCode | (typeof REFUSED_BY_HOST)[number];
    why: keyof typeof REFUSED_WHYS | null;
    files: FilesNamed;
    space?: { neededBytes: number; freeBytes: number; disk: 'STORE' | 'PROJECT' };
}
export const refusedBy = (code: CheckpointRefused['code'], why: CheckpointRefused['why'] = null, files: readonly string[] = [], space?: CheckpointRefused['space']): CheckpointRefused => ({ code, why, files: namedFiles(files), ...(space ? { space } : {}) });

/** What changed in the project while a batch ran. Who changed it is not known. */
export interface BatchSeen {
    /** What the plan did not name comes first, so that a cut never hides it. */
    changes: Array<{ path: string; did: 'ADDED' | 'CHANGED' | 'REMOVED'; declared: boolean }>;
    more: number;
    changed: number;
    undeclared: number;
    /** Of the undeclared ones: the old content was left in Git, and could not be had right after the step. */
    lost?: FilesNamed;
    /** False: the tool was never asked, so whatever changed is somebody else's work, and going back would undo that alone. */
    sent?: false;
}

export type RollbackChoice = 'KEEP_MINE' | 'PUT_BACK';
/** For the files that are not as the batch left them. `others`: every one of them that is not named. */
export interface RollbackChoices {
    files: Record<string, RollbackChoice>;
    others: RollbackChoice | null;
}

/** What a rollback would do, as the host saw it. */
export interface RollbackShown {
    /** Files that need a choice come first. */
    items: Array<{ path: string; does: 'PUT_BACK' | 'TAKE_AWAY'; conflict: boolean; declared: boolean; shared: boolean }>;
    more: number;
    conflicts: number;
    /** These stand in the way and cannot be moved: nothing can be put back until they are gone. */
    blocked: FilesNamed;
    /** Their old content cannot be had any more: they stay as they are, whatever is chosen. */
    lost?: FilesNamed;
    /** False: the batch was cut off, so nobody knows how it left a file, and every one is asked about. */
    leftKnown: boolean;
    /** The copy of now that is made first. */
    files: number;
    bytes: number;
    fits: boolean;
    otherUndo: OtherUndo[];
    /** Of all of it, uncut: an approval names it. */
    sha256: string;
    /** It had changed since the author last read it, so it is shown again. */
    again: boolean;
}

/** What a rollback did. */
export interface RollbackDid {
    restored: number;
    /** What the batch had made, now in the quarantine. */
    takenAway: FilesNamed;
    keptMine: FilesNamed;
    /** Left as they were, because their old content cannot be had any more. */
    lost?: FilesNamed;
    /** They were one file with another name, and came back as files of their own. */
    shared: FilesNamed;
    /** Not as they should be when they were read again. */
    differs: FilesNamed;
    /** The folder the files taken away are in. */
    quarantine: string | null;
    /** Whether an open editor was asked for unsaved work and told to load the files again. */
    editorAsked: boolean;
    reloadFailed: string | null;
    /** The app stopped in the middle, and it was ended at the next start: the lists above were lost with it. */
    cutOff: boolean;
}

/** `ProjectCheckpoint.rollback`. Each member is there from the state that made it. */
export interface RollbackNote {
    shown?: RollbackShown;
    choices?: RollbackChoices;
    /** The copy of now, by the id it was given before it was made: how a rollback that was cut off is told apart. */
    undoId?: string;
    refused?: CheckpointRefused;
    did?: RollbackDid;
}

const parsed = (text: string | null): Record<string, unknown> | null => {
    if (text === null) return null;
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
};
export const batchSeenIn = (manifest: string | null): BatchSeen | null => {
    const v = parsed(manifest);
    return v && Array.isArray(v.changes) ? (v as unknown as BatchSeen) : null;
};
export const rollbackNoteIn = (rollback: string | null): RollbackNote => (parsed(rollback) ?? {}) as RollbackNote;
/** Why a call had no copy, out of its `result`. */
export const checkpointRefusedIn = (result: unknown): CheckpointRefused | null => {
    const v = typeof result === 'object' && result !== null ? (result as { checkpoint?: unknown }).checkpoint : null;
    return typeof v === 'object' && v !== null && typeof (v as { code?: unknown }).code === 'string' ? (v as CheckpointRefused) : null;
};
