/**
 * THE SLOT FOR VERSION CONTROL (Phase 13.3; 13.6 brings the reader). A checkpoint copies every file of the project,
 * because nothing here can yet tell which ones a version-control system holds safely. A reader put here will say, for one
 * project, which system it is under, the state it stood at, and the clean tracked files that may stay in it; those are
 * then pinned and left out of the copy (docs/game/phases/13-tool-broker.md, 13.3).
 *
 * UNTIL THEN IT IS NULL: nothing in `.git` or its like is read or written, everything is copied, and a row says NONE.
 */
export type VersionControlKind = 'GIT' | 'PERFORCE' | 'OTHER';

export interface VersionControlSeen {
    kind: VersionControlKind;
    /** The commit or change the project stood at, for `ProjectCheckpoint.vcsBase`. */
    base: string | null;
}

/** What 13.6 implements. Null: this project is under none. */
export type VersionControlReader = (projectRoot: string) => Promise<VersionControlSeen | null>;

export const VERSION_CONTROL_READER: VersionControlReader | null = null;
