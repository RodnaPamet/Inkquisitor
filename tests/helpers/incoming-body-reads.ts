/**
 * Every read of an incoming request's body under src/ (the review of owner decision 10), and the one file that may
 * make one.
 *
 * A request's body is read in ONE place, `readBoundedBytes` (src/lib/http/bounded-body.ts): every route reads JSON
 * with `readJsonBody`, anything else with `readBoundedBytes(req, BOUND)`, and a file to be read through
 * `withSourceUpload` (CLAUDE.md, "Request bodies"). That is what lets tests/helpers/upload-routes.ts find the routes
 * that read a large body by what they call: every call of those readers is followed and its bound weighed. A read any
 * other way — `req.formData()`, `r.arrayBuffer()`, `req.body`, in a route or in a helper it calls, whatever the
 * request is called and whatever type the helper gives it (its own `{ arrayBuffer(): … }` included, final review,
 * tests-3; an `any` reached without writing one, a JavaScript identity helper's return or a `JSON.parse` holder, fs
 * review, tests-3), in a TypeScript or a JavaScript file — would be a body of no known bound, behind the proxy's copy unless somebody remembered to list
 * its route, and the copy cuts it at 3 MiB (`arrayBuffer()` then reads the cut copy as if it were whole). So every such
 * read anywhere under src/ but the reader itself is refused, by the TypeScript checker over the real program
 * (incoming-body-scan.mjs says what counts as a read), with no allowlist.
 */
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { REPO_ROOT, repoRelativeFiles } from './repo-files';

/** The one file that reads a request's body itself. */
export const BODY_READER_FILE = 'src/lib/http/bounded-body.ts';

export interface IncomingBodyRead {
    file: string;
    line: number;
    /** The Body member read (`formData`, `body`, …), or `<computed>` / `<rest>` for one the scan cannot name. */
    member: string;
    /** `untyped`: a Body member on an `any` or `unknown` receiver, or one that does not declare it, in any file: which the scan cannot judge. */
    form: 'member' | 'element' | 'destructured' | 'computed' | 'untyped';
    /** The source of the read, one line, cut at 100 characters. */
    text: string;
}

export interface IncomingBodyScan {
    reads: IncomingBodyRead[];
    /** Body-member accesses the checker was asked about (a request's or not): the scan's reach. */
    candidates: number;
    /** Source files in the program it scanned. */
    files: number;
    /** The type errors in `virtualFiles` (a plant that would not compile is no evidence). */
    virtualDiagnostics: string[];
}

/**
 * The reads in every source file under src/ (git's population), and in `virtualFiles` (repository path → source),
 * which are compiled in the same program, as if they were in the tree. Run in a child process (incoming-body-scan.mjs).
 */
export function incomingBodyReads(virtualFiles: Readonly<Record<string, string>> = {}): IncomingBodyScan {
    const files = repoRelativeFiles().filter((f) => f.startsWith('src/') && /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(f));
    const run = spawnSync(process.execPath, [path.join(__dirname, 'incoming-body-scan.mjs')], {
        cwd: REPO_ROOT,
        input: JSON.stringify({ root: REPO_ROOT, files, virtualFiles }),
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
    if (run.status !== 0) throw new Error(`the incoming-body scan failed (exit ${run.status}): ${run.stderr}`);
    return JSON.parse(run.stdout) as IncomingBodyScan;
}

/** Each read outside the reader, named: `file:line member (text)`. */
export function incomingBodyReadProblems(reads: readonly IncomingBodyRead[]): string[] {
    return reads
        .filter((r) => r.file !== BODY_READER_FILE)
        .map((r) => `${r.file}:${r.line} ${r.member} (${r.text}): a read of an incoming request's body outside ${BODY_READER_FILE}; read it with readJsonBody or readBoundedBytes, so its bound is weighed and a route past a JSON body's is found as an upload route`);
}
