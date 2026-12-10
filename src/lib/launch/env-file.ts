/**
 * The env file the launch checklist judges: read and parsed HERE, never loaded into `process.env` (Node's
 * `util.parseEnv` returns an object and assigns nothing), and refused when it lives inside this repository where git
 * tracks it or would let it be committed — the checklist must never be the reason a production env file lands in git.
 */
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { parseEnv } from 'node:util';
import type { EnvRecord } from '@/lib/startup-checks';

/** Parse an env file's text into a plain record. Nothing is assigned to `process.env`. */
export function parseEnvText(text: string): EnvRecord {
    return Object.freeze({ ...parseEnv(text) });
}

export type EnvPathRefusal = 'TRACKED_BY_GIT' | 'NOT_IGNORED_BY_GIT';

/** How git is asked (a seam for the tests). Answers whether the command exited 0. */
export type GitProbe = (args: readonly string[], cwd: string) => boolean;

export const realGitProbe: GitProbe = (args, cwd) => {
    try {
        execFileSync('git', [...args], { cwd, stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
};

/**
 * Why `file` may not be read as an env file, or null. Outside `repoRoot` it is always allowed. Inside, it is refused
 * when git tracks it, and when git does not ignore it (one `git add -A` from being committed).
 */
export function envPathRefusal(file: string, repoRoot: string, git: GitProbe = realGitProbe): EnvPathRefusal | null {
    const abs = path.resolve(file);
    const rel = path.relative(path.resolve(repoRoot), abs);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
    if (git(['ls-files', '--error-unmatch', '--', rel], repoRoot)) return 'TRACKED_BY_GIT';
    if (!git(['check-ignore', '-q', '--', rel], repoRoot)) return 'NOT_IGNORED_BY_GIT';
    return null;
}
