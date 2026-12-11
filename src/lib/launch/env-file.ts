/**
 * The env file the launch checklist judges: read and parsed HERE, never loaded into `process.env`, and refused when
 * it lives inside this repository where git tracks it or would let it be committed — the checklist must never be the
 * reason a production env file lands in git.
 *
 * THE FORMAT is Docker Compose's (7.4, D47). Production runs on Docker Compose (`deploy/docker-compose.prod.yml`,
 * driven by `deploy/apply.sh`), and the one env file reaches the containers twice, both times through Compose's own
 * dotenv reader: as `--env-file` (interpolating the `${VAR:?…}` references in the compose file) and as each app
 * service's `env_file:` (its runtime environment). `docker run --env-file`'s literal format is NOT what production
 * reads, so the checklist does not read it either. What the checklist accepts is the subset of Compose's format that
 * has exactly one reading:
 *
 *   KEY=value       unquoted: the value runs to the end of the line. Refused when Compose would change it: whitespace
 *                   after the `=` or at the end (Compose trims it), a `$` (Compose expands it as a variable), and
 *                   whitespace followed by `#` (Compose cuts the value there, as a comment).
 *   KEY='value'     single-quoted: the value is the text between the quotes, literally (no `$` expansion, trailing
 *                   spaces kept). Refused: a backslash inside (Compose may read it as escaping the closing quote), no
 *                   closing quote on the line (Compose would read on into the next lines), anything after it.
 *   KEY=            an empty value.
 *
 * Refused outright, each by line and name and never quoting the value: a double-quoted value (Compose expands
 * escapes and variables inside it), `export `, a line with no `=` (Compose passes the variable through from the
 * shell), a name that is not a variable name, and a variable set twice. Blank lines and `#` lines are comments.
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

export type EnvFormatProblemCode =
    | 'NO_EQUALS'
    | 'BAD_KEY'
    | 'EXPORT_PREFIX'
    | 'DOUBLE_QUOTED_VALUE'
    | 'INLINE_COMMENT'
    | 'LEADING_WHITESPACE'
    | 'TRAILING_WHITESPACE'
    | 'UNQUOTED_DOLLAR'
    | 'QUOTE_BACKSLASH'
    | 'UNTERMINATED_QUOTE'
    | 'TEXT_AFTER_QUOTE'
    | 'DUPLICATE_KEY';

export interface EnvFormatProblem {
    line: number;
    code: EnvFormatProblemCode;
    /** The variable's name, when the line has a well-formed one. Never the value. */
    key?: string;
}

export const ENV_FORMAT_TEXT: Record<EnvFormatProblemCode, string> = {
    NO_EQUALS: 'not KEY=value (a name alone is passed through from the shell by Compose)',
    BAD_KEY: 'not a variable name (letters, digits and underscores, not starting with a digit)',
    EXPORT_PREFIX: '`export ` is a shell word; write KEY=value',
    DOUBLE_QUOTED_VALUE: "a double-quoted value (Compose expands escapes and $variables inside it); write it unquoted, or in single quotes",
    INLINE_COMMENT: 'whitespace then `#` in an unquoted value (Compose cuts the value there as a comment); single-quote the value, or put the comment on its own line',
    LEADING_WHITESPACE: 'whitespace after the `=` (Compose trims it)',
    TRAILING_WHITESPACE: "whitespace at the end of an unquoted value (Compose trims it); single-quote the value if the space is part of it",
    UNQUOTED_DOLLAR: "a `$` in an unquoted value (Compose expands it as a variable); single-quote the value",
    QUOTE_BACKSLASH: 'a backslash inside a single-quoted value (Compose may read it as escaping the quote)',
    UNTERMINATED_QUOTE: 'a single-quoted value with no closing quote on its line (Compose would read on into the next lines)',
    TEXT_AFTER_QUOTE: 'text after the closing quote',
    DUPLICATE_KEY: 'the variable is set twice',
};

export class EnvFileFormatError extends Error {
    constructor(readonly problems: readonly EnvFormatProblem[]) {
        super(`the env file has ${problems.length} line(s) the checklist will not guess at`);
        this.name = 'EnvFileFormatError';
    }
}

const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** One value as Compose reads it, or the problem that makes the line ambiguous. */
function readValue(raw: string): { value: string } | { problem: EnvFormatProblemCode } {
    if (raw === '') return { value: '' };
    if (raw !== raw.trimStart()) return { problem: 'LEADING_WHITESPACE' };
    if (raw.startsWith('"')) return { problem: 'DOUBLE_QUOTED_VALUE' };
    if (raw.startsWith("'")) {
        const close = raw.indexOf("'", 1);
        if (close < 0) return { problem: 'UNTERMINATED_QUOTE' };
        const inner = raw.slice(1, close);
        if (inner.includes('\\')) return { problem: 'QUOTE_BACKSLASH' };
        if (raw.slice(close + 1) !== '') return { problem: 'TEXT_AFTER_QUOTE' };
        return { value: inner };
    }
    if (/\s#/.test(raw)) return { problem: 'INLINE_COMMENT' };
    if (raw !== raw.trimEnd()) return { problem: 'TRAILING_WHITESPACE' };
    if (raw.includes('$')) return { problem: 'UNQUOTED_DOLLAR' };
    return { value: raw };
}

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
        if (!KEY.test(key)) {
            problems.push({ line: n, code: /^\s*export\s/.test(key) ? 'EXPORT_PREFIX' : 'BAD_KEY' });
            return;
        }
        const read = readValue(line.slice(eq + 1));
        if (Object.prototype.hasOwnProperty.call(out, key)) {
            problems.push({ line: n, code: 'DUPLICATE_KEY', key });
            return;
        }
        if ('problem' in read) {
            problems.push({ line: n, code: read.problem, key });
            out[key] = '';
            return;
        }
        out[key] = read.value;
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
