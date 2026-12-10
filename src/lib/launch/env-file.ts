/**
 * The env file the launch checklist judges: read and parsed HERE, never loaded into `process.env`, and refused when
 * it lives inside this repository where git tracks it or would let it be committed — the checklist must never be the
 * reason a production env file lands in git.
 *
 * THE FORMAT is Docker's `--env-file`: one `KEY=value` a line, the value taken LITERALLY to the end of the line
 * (trailing whitespace included: the production TEI prefixes end in a space); blank lines and lines starting with
 * `#` ignored. 7.4 has not settled whether production reads the file that way or as a dotenv file (Compose's
 * `env_file:`), so what the two read differently is REFUSED rather than guessed: a quoted value (Docker keeps the
 * quotes, a dotenv reader strips them), an inline ` # comment` (Docker keeps it as part of the value), whitespace
 * after the `=`, an `export ` prefix, a line with no `=` (Docker passes the variable through from the shell) and a
 * key given twice. A refusal names the line and the key, never the value. (A value ENDING in whitespace is the one
 * place the two still differ — a dotenv reader trims it — and it cannot be written for both: 7.4 decides.)
 *
 * WHERE THE FILE IS is judged on its REAL path (symlinks resolved, `realpathSync.native`) against the repository's
 * real path, so a link outside the repository to a tracked file, a path through a linked directory and a name such
 * as `..prod.env` (inside, though it starts with `..`) are all judged as what they are. Tracked is asked of git's own
 * list; on a case-insensitive file system it is compared case-folded too.
 */
import { realpathSync, statSync } from 'node:fs';
import * as path from 'node:path';
import type { EnvRecord } from '@/lib/startup-checks';
import { realGit, type GitRunner } from './git';

export type EnvFormatProblemCode = 'NO_EQUALS' | 'BAD_KEY' | 'EXPORT_PREFIX' | 'QUOTED_VALUE' | 'INLINE_COMMENT' | 'LEADING_WHITESPACE' | 'DUPLICATE_KEY';

export interface EnvFormatProblem {
    line: number;
    code: EnvFormatProblemCode;
    /** The variable's name, when the line has a well-formed one. Never the value. */
    key?: string;
}

export const ENV_FORMAT_TEXT: Record<EnvFormatProblemCode, string> = {
    NO_EQUALS: 'not KEY=value (a name alone is passed through from the shell by Docker)',
    BAD_KEY: 'not a variable name (letters, digits and underscores, not starting with a digit)',
    EXPORT_PREFIX: '`export ` is a shell word; write KEY=value',
    QUOTED_VALUE: 'a quoted value (Docker keeps the quotes as part of the value; write it unquoted)',
    INLINE_COMMENT: 'an inline ` #` comment (Docker keeps it as part of the value; put comments on their own line)',
    LEADING_WHITESPACE: 'whitespace after the `=` (readers disagree whether it is part of the value)',
    DUPLICATE_KEY: 'the variable is set twice',
};

export class EnvFileFormatError extends Error {
    constructor(readonly problems: readonly EnvFormatProblem[]) {
        super(`the env file has ${problems.length} line(s) the checklist will not guess at`);
        this.name = 'EnvFileFormatError';
    }
}

const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Parse an env file's text into a plain record, or throw `EnvFileFormatError`. Nothing touches `process.env`. */
export function parseEnvText(text: string): EnvRecord {
    const out: Record<string, string> = {};
    const problems: EnvFormatProblem[] = [];
    text.split('\n').forEach((raw, i) => {
        const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
        const n = i + 1;
        if (line.trim() === '' || line.trimStart().startsWith('#')) return;
        const eq = line.indexOf('=');
        if (eq < 0) {
            problems.push({ line: n, code: KEY.test(line.trim()) ? 'NO_EQUALS' : 'BAD_KEY', ...(KEY.test(line.trim()) ? { key: line.trim() } : {}) });
            return;
        }
        const key = line.slice(0, eq);
        const value = line.slice(eq + 1);
        if (!KEY.test(key)) {
            problems.push({ line: n, code: /^\s*export\s/.test(key) ? 'EXPORT_PREFIX' : 'BAD_KEY' });
            return;
        }
        const before = problems.length;
        if (value !== value.trimStart()) problems.push({ line: n, code: 'LEADING_WHITESPACE', key });
        else if (value.startsWith('"') || value.startsWith("'")) problems.push({ line: n, code: 'QUOTED_VALUE', key });
        if (/\s#/.test(value)) problems.push({ line: n, code: 'INLINE_COMMENT', key });
        if (Object.prototype.hasOwnProperty.call(out, key)) problems.push({ line: n, code: 'DUPLICATE_KEY', key });
        if (problems.length === before) out[key] = value;
    });
    if (problems.length) throw new EnvFileFormatError(problems);
    return Object.freeze(out);
}

export type EnvPathRefusal = 'TRACKED_BY_GIT' | 'NOT_IGNORED_BY_GIT' | 'NOT_A_FILE';

/** Whether `rel` (relative, from `path.relative`) leaves its base. `..prod.env` does not. */
export function isOutside(rel: string): boolean {
    return rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel);
}

/** Whether the file system holding `file` ignores case: the same file answers to its name in the other case. */
function caseInsensitiveAt(file: string): boolean {
    const dir = path.dirname(file);
    const base = path.basename(file);
    const swapped = [...base].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join('');
    if (swapped === base) return false;
    try {
        const a = statSync(file);
        const b = statSync(path.join(dir, swapped));
        return a.ino === b.ino && a.dev === b.dev;
    } catch {
        return false;
    }
}

/**
 * Why `file` may not be read as an env file, or null. A file that does not resolve is left to the read, which fails.
 * Outside the repository (by real path) it is allowed. Inside, it is refused when git tracks it (case-folded too
 * where the file system ignores case) and when git does not ignore it (one `git add -A` from being committed).
 */
export function envPathRefusal(file: string, repoRoot: string, git: GitRunner = realGit): EnvPathRefusal | null {
    let real: string;
    let root: string;
    try {
        real = realpathSync.native(path.resolve(file));
        root = realpathSync.native(path.resolve(repoRoot));
    } catch {
        return null;
    }
    try {
        if (!statSync(real).isFile()) return 'NOT_A_FILE';
    } catch {
        return null;
    }
    const rel = path.relative(root, real);
    if (isOutside(rel)) return null;
    const relPosix = rel.split(path.sep).join('/');
    const listed = git(['ls-files', '-z'], root);
    if (listed.code !== 0) return 'TRACKED_BY_GIT'; // git could not answer: refuse rather than guess
    const tracked = listed.stdout.split('\0').filter(Boolean);
    const fold = caseInsensitiveAt(real);
    const key = fold ? relPosix.toLowerCase() : relPosix;
    if (tracked.some((t) => (fold ? t.toLowerCase() : t) === key)) return 'TRACKED_BY_GIT';
    return git(['check-ignore', '-q', '--', relPosix], root).code === 0 ? null : 'NOT_IGNORED_BY_GIT';
}
