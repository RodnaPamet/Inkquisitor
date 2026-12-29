/**
 * WHAT IS KEPT AND SHOWN OF A READING (Phase 13.6): counts, and the first few names of each kind. The reading itself
 * (`read.ts`) names every file of the project and stays in the tool host. Only types are taken from it, so a page may
 * import this. The names are the author's files: stored encrypted, and drawn through `shownText`.
 */
import type { GitFailure } from './git';
import type { VersionControlKind } from './detect';
import type { FileState, GitState, Unfinished, VersionControl } from './read';

export const FILES_SHOWN_MAX = 20;

export interface Counted {
    count: number;
    /** The first `FILES_SHOWN_MAX`, by name. */
    shown: string[];
}
/** `PROJECT_NOT_READ`: the project's own files could not be read through, so there was nothing to hold against Git. */
export type NotReadWhy = GitFailure | 'PROJECT_NOT_READ';

export interface GitSummary {
    branch: string | null;
    commit: string | null;
    unfinished: Unfinished[];
    /** Changed, added or gone since the last commit. */
    changed: Counted;
    untracked: Counted;
    passedOver: Counted;
    nested: Counted;
    partial: boolean;
    otherFilters: boolean;
    lfs: { used: boolean; version: string | null; needsUpdate: boolean; binariesOutside: Counted; pointersOnly: Counted };
}
export interface VersionControlSummary {
    kind: VersionControlKind;
    perforce: boolean;
    git: null | { state: 'NOT_TRUSTED' } | { state: 'FAILED'; why: NotReadWhy } | ({ state: 'READ' } & GitSummary);
}

const counted = (all: readonly string[]): Counted => ({ count: all.length, shown: all.slice(0, FILES_SHOWN_MAX) });

function gitSummary(g: GitState): GitSummary {
    const inState = (...states: FileState[]): Counted => counted([...g.files].flatMap(([p, s]) => (states.includes(s.state) ? [p] : [])));
    const { used, version, needsUpdate, binariesOutside, pointersOnly } = g.lfs;
    return {
        branch: g.branch,
        commit: g.commit,
        unfinished: [...g.unfinished],
        changed: inState('CHANGED', 'ADDED', 'DELETED'),
        untracked: inState('UNTRACKED'),
        passedOver: counted(g.passedOver),
        nested: counted(g.nested),
        partial: g.partial,
        otherFilters: g.otherFilters,
        lfs: { used, version, needsUpdate, binariesOutside: counted(binariesOutside), pointersOnly: counted(pointersOnly) },
    };
}

export const summaryOf = ({ kind, perforce, git }: VersionControl): VersionControlSummary => ({ kind, perforce, git: git?.state === 'READ' ? { state: 'READ', ...gitSummary(git) } : git });
