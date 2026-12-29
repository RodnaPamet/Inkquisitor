/**
 * What a source-scanning guard reads: a list of repository paths and the text of each (Phase 10.1).
 *
 * A guard computes its offenders from a `Population`, git's by default, so a test can hand it git's list with files
 * PLANTED in memory: `withPlants({ 'desktop/x.ts': "import '…';" })`. The plant goes through the same population filter
 * and the same scan as a real file, so a guard that never looks under `desktop/` fails its own planted case, and nothing
 * is written into the tree, where every suite running beside this one would see it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT, repoRelative, repoRelativeFiles } from './repo-files';

export interface Population {
    /** Repository paths, POSIX separators. */
    readonly files: readonly string[];
    /** A file's text, named by its repository path or its absolute one. */
    readonly textOf: (file: string) => string;
}

const relOf = (file: string): string => (path.isAbsolute(file) ? repoRelative(file) : file);

/** The repository as git lists it. */
export const GIT_POPULATION: Population = {
    get files() {
        return repoRelativeFiles();
    },
    textOf: (file) => fs.readFileSync(path.join(REPO_ROOT, relOf(file)), 'utf8'),
};

/** The repository with `plants` (repository path → text) added, or standing in place of the file at that path. */
export function withPlants(plants: Readonly<Record<string, string>>): Population {
    return {
        files: [...new Set([...repoRelativeFiles(), ...Object.keys(plants)])].sort(),
        textOf: (file) => plants[relOf(file)] ?? GIT_POPULATION.textOf(file),
    };
}
