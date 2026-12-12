/**
 * EPUBCheck, run as a separate process (Phase 6.2, decision D39: "validated by running EPUBCheck as a separate
 * process; a failed validation is shown with its messages and the file is marked not store-ready"). Server-only.
 *
 * THE PROCESS: `java -cp <EPUBCHECK_JAR>:<its lib>/* com.adobe.epubcheck.tool.Checker --json - <file>` (`epubcheckArgv`;
 * never `-jar`, whose manifest Class-Path names the bundled jars `scripts/fetch-epubcheck.sh` replaces with patched
 * releases) through `child_process.spawn` with an argv ARRAY (never a
 * shell, so no file name is ever parsed as a command), a timeout that kills it, and a cap on what it may print (a
 * runaway output is cut and the run counts as failed). The EPUB is written to a private temporary directory (0700)
 * for the run and removed afterwards. The jar is a pinned release whose checksum is verified when it is fetched
 * (`scripts/fetch-epubcheck.sh`, used by the exporter image and CI).
 *
 * THE RESULT is kept as STRUCTURED DATA: each message's id (`OPF-030`, `RSC-005`, …), severity and location (path,
 * line, column), and the counts. The message SENTENCES are kept apart (`sentences`): one may quote the book, so the
 * caller stores them encrypted and nothing here logs them. EPUBCheck's report also carries the publication's
 * title and creator; they are read past and never kept.
 *
 * THE SANDBOX (6.H-b, D42): the JVM runs under bubblewrap (`sandbox.ts`: no network, a read-only root holding only
 * the system, the JDK and EPUBCheck's own directory, the run's private directory its one writable place — a tmpfs of
 * `diskBytes` with the EPUB bound into it read-only — an environment of its own) with a CPU, a memory and a disk cap
 * on its process tree; a full directory is `SandboxLimitError('disk')`. Its heap is bounded inside that cap
 * (`-Xmx`, half of it) and an OutOfMemoryError ends the JVM at once (exit 3), so a book that exhausts the validator
 * stops as a named limit (`SandboxLimitError`), never as a hang or the host's memory. Without a working sandbox the
 * validator is not run at all (`SandboxUnavailableError`), unless the operator set `EXPORT_SANDBOX=off`.
 */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { env } from '@/env';
import { assertSandboxAvailable, OUT_OF_SPACE_EXIT, OUT_OF_SPACE_MARKER, SandboxLimitError, sandboxedCommand, sandboxMode, toolEnv, toolPaths, watchTree, type SandboxLimits, type TreeWatch } from './sandbox';

export const EPUBCHECK_SEVERITIES = ['FATAL', 'ERROR', 'WARNING', 'USAGE', 'INFO'] as const;
export type EpubcheckSeverity = (typeof EPUBCHECK_SEVERITIES)[number];

export interface EpubcheckMessage {
    /** EPUBCheck's message id, e.g. `RSC-005`. */
    id: string;
    severity: EpubcheckSeverity;
    path: string | null;
    line: number | null;
    column: number | null;
}

export interface EpubcheckResult {
    checker: 'epubcheck';
    version: string;
    counts: { fatal: number; error: number; warning: number; usage: number };
    /** Passed: no FATAL and no ERROR. */
    passed: boolean;
    /** At most `MESSAGES_KEPT`, the most severe first. */
    messages: EpubcheckMessage[];
    /** The messages' sentences, in the same order (may quote the book: store encrypted, never log). */
    sentences: string[];
}

export const EPUBCHECK_TIMEOUT_MS = 5 * 60 * 1000;
/**
 * The validator's caps (6.H-b; sized to the exporter container, owner decision 2026-12-12, issue #96): CPU below the
 * wall-clock timeout, so a validator that spins is named as such; memory for the whole JVM and its directory, 768 MiB
 * (the heap is half of what the directory leaves: 320 MiB); the largest file it may write (it writes none but a crash
 * log); and its private directory, a 128 MiB tmpfs counted within the memory. Measured on the 150,000-word load book:
 * the JVM's tree peaked at 207 MiB and wrote nothing (docs/exporter-sandbox.md, "Fitting the container").
 */
export const EPUBCHECK_LIMITS: SandboxLimits = { cpuSeconds: 4 * 60, memoryBytes: 768 * 1024 * 1024, fileBytes: 64 * 1024 * 1024, diskBytes: 128 * 1024 * 1024 };
/** The exit code `-XX:+ExitOnOutOfMemoryError` ends the JVM with. */
const JVM_OOM_EXIT = 3;
/** What `-XX:+ExitOnOutOfMemoryError` prints as it ends the JVM. */
const JVM_OOM_LINE = 'Terminating due to java.lang.OutOfMemoryError';
/** What EPUBCheck may print before it is cut (its JSON for a large, broken book is a few megabytes at most). */
export const EPUBCHECK_OUTPUT_MAX_BYTES = 16 * 1024 * 1024;
/** Messages kept on the export (the counts are always whole). */
export const MESSAGES_KEPT = 200;
const SENTENCE_MAX = 500;

export class EpubcheckUnavailableError extends Error {
    readonly code = 'VALIDATOR_UNAVAILABLE';
    readonly why: string;
    constructor(why: 'NOT_CONFIGURED' | 'FAILED_TO_RUN' | 'TIMEOUT' | 'OUTPUT_TOO_LARGE' | 'UNREADABLE_REPORT') {
        super(`EPUBCheck could not validate the file (${why}).`);
        this.name = 'EpubcheckUnavailableError';
        this.why = why;
    }
}

const SEVERITY_ORDER: Readonly<Record<EpubcheckSeverity, number>> = { FATAL: 0, ERROR: 1, WARNING: 2, USAGE: 3, INFO: 4 };

function num(v: unknown): number {
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/** EPUBCheck's JSON report as the stored result (pure: the tests feed it reports). */
export function parseEpubcheckReport(raw: string): EpubcheckResult {
    let report: unknown;
    try {
        report = JSON.parse(raw);
    } catch {
        throw new EpubcheckUnavailableError('UNREADABLE_REPORT');
    }
    if (!report || typeof report !== 'object') throw new EpubcheckUnavailableError('UNREADABLE_REPORT');
    const r = report as { checker?: Record<string, unknown>; messages?: unknown };
    const checker = r.checker ?? {};
    const all: Array<EpubcheckMessage & { sentence: string }> = [];
    for (const m of Array.isArray(r.messages) ? r.messages : []) {
        if (!m || typeof m !== 'object') continue;
        const o = m as { ID?: unknown; severity?: unknown; message?: unknown; locations?: unknown };
        const severity = (EPUBCHECK_SEVERITIES as readonly string[]).includes(String(o.severity)) ? (String(o.severity) as EpubcheckSeverity) : 'ERROR';
        const loc = Array.isArray(o.locations) && o.locations[0] && typeof o.locations[0] === 'object' ? (o.locations[0] as { path?: unknown; line?: unknown; column?: unknown }) : {};
        const id = typeof o.ID === 'string' && /^[A-Z]{2,5}-\d{3}[a-z]?$/.test(o.ID) ? o.ID : 'UNKNOWN';
        all.push({
            id,
            severity,
            path: typeof loc.path === 'string' ? loc.path.slice(0, 200) : null,
            line: typeof loc.line === 'number' && loc.line >= 0 ? loc.line : null,
            column: typeof loc.column === 'number' && loc.column >= 0 ? loc.column : null,
            sentence: typeof o.message === 'string' ? o.message.slice(0, SENTENCE_MAX) : '',
        });
    }
    all.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
    const kept = all.slice(0, MESSAGES_KEPT);
    const counts = { fatal: num(checker.nFatal), error: num(checker.nError), warning: num(checker.nWarning), usage: num(checker.nUsage) };
    return {
        checker: 'epubcheck',
        version: typeof checker.checkerVersion === 'string' ? checker.checkerVersion.slice(0, 20) : 'unknown',
        counts,
        passed: counts.fatal === 0 && counts.error === 0 && !all.some((m) => m.severity === 'FATAL' || m.severity === 'ERROR'),
        messages: kept.map((m) => ({ id: m.id, severity: m.severity, path: m.path, line: m.line, column: m.column })),
        sentences: kept.map((m) => m.sentence),
    };
}

export interface EpubcheckOptions {
    jar?: string;
    java?: string;
    timeoutMs?: number;
    maxOutputBytes?: number;
    /** The caps (tests lower them). */
    limits?: SandboxLimits;
}

/** EPUBCheck's main class (its manifest's `Main-Class`; `EPUBCHECK_MAIN_CLASS` in `scripts/fetch-epubcheck.sh`). */
export const EPUBCHECK_MAIN_CLASS = 'com.adobe.epubcheck.tool.Checker';

/**
 * The JVM's argv for one run: the jar and every jar beside it in `lib/` on the class path (the JVM expands the `*`
 * itself: no shell is involved), the main class named, the report as JSON on stdout. Not `-jar`: the jar's manifest
 * Class-Path names the bundled libraries' original files, which the fetch script deletes for patched releases.
 */
export function epubcheckArgv(jar: string, file: string, opts: { heapMiB?: number; tmpDir?: string } = {}): string[] {
    const classPath = [jar, path.join(path.dirname(jar), 'lib', '*')].join(path.delimiter);
    const jvm = ['-Xss8m'];
    if (opts.heapMiB) jvm.push(`-Xmx${opts.heapMiB}m`, '-XX:+ExitOnOutOfMemoryError', '-XX:+UseSerialGC', '-XX:-UsePerfData', '-XX:TieredStopAtLevel=1');
    if (opts.tmpDir) jvm.push(`-Djava.io.tmpdir=${opts.tmpDir}`, `-XX:ErrorFile=${path.join(opts.tmpDir, 'hs_err.log')}`);
    return [...jvm, '-cp', classPath, EPUBCHECK_MAIN_CLASS, '--json', '-', file];
}

/** The JVM's heap inside a memory cap: half of what the private directory leaves of it, at least 64 MiB. */
export function heapFor(limits: SandboxLimits): number {
    return Math.max(64, Math.floor((limits.memoryBytes - limits.diskBytes) / 2 / (1024 * 1024)));
}

/** Whether a validator is configured (an EPUB is still built without one, and marked NOT_VALIDATED). */
export function epubcheckConfigured(opts: EpubcheckOptions = {}): boolean {
    return Boolean(opts.jar ?? env.EPUBCHECK_JAR);
}

/** Run EPUBCheck over an EPUB's bytes. */
export async function runEpubcheck(bytes: Uint8Array, opts: EpubcheckOptions = {}): Promise<EpubcheckResult> {
    const jar = opts.jar ?? env.EPUBCHECK_JAR;
    if (!jar) throw new EpubcheckUnavailableError('NOT_CONFIGURED');
    const java = opts.java ?? env.EPUBCHECK_JAVA ?? '/usr/bin/java';
    const timeoutMs = opts.timeoutMs ?? EPUBCHECK_TIMEOUT_MS;
    const maxOutput = opts.maxOutputBytes ?? EPUBCHECK_OUTPUT_MAX_BYTES;
    const limits = opts.limits ?? EPUBCHECK_LIMITS;
    const mode = sandboxMode();
    assertSandboxAvailable(mode);
    let javaPaths: string[];
    try {
        // The JDK's home (the real java's grandparent) and EPUBCheck's own directory (the jar and its lib/).
        javaPaths = [...toolPaths(java, (real) => path.dirname(path.dirname(real))), path.dirname(path.resolve(jar))];
    } catch {
        throw new EpubcheckUnavailableError('FAILED_TO_RUN');
    }
    const javaReal = fs.realpath(java).catch(() => java);
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'inkquisitor-epubcheck-'));
    let watch: TreeWatch | null = null;
    try {
        await fs.chmod(dir, 0o700);
        const file = path.join(dir, 'book.epub');
        try {
            await fs.writeFile(file, bytes, { mode: 0o600 });
        } catch (err) {
            // The exporter's own /tmp full (it is sized: deploy/docker-compose.prod.yml) is the same cap, by name.
            if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw new SandboxLimitError('disk');
            throw err;
        }
        // The EPUB is the tool's one input, bound read-only into its directory (under bubblewrap a tmpfs of its own).
        const spec = { dir, readOnly: javaPaths, inputs: [file], limits };
        const cmd = sandboxedCommand(spec, [await javaReal, ...epubcheckArgv(path.resolve(jar), file, { heapMiB: heapFor(limits), tmpDir: dir })], mode);
        const stdout = await new Promise<string>((resolve, reject) => {
            // An argv array (the one shell is the sandbox's fixed ulimit prefix, which reads no argument), and an
            // environment of its own: the JVM inherits none of this process's secrets.
            const childEnv = (mode === 'off' ? toolEnv(spec) : {}) as unknown as NodeJS.ProcessEnv;
            const child = spawn(cmd.file, cmd.args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv });
            // A cap reached settles the run AT ONCE: it never waits for the child's stdio to close, which a process the
            // kill missed (bubblewrap's sandbox process, killed before its setup asked to die with its parent) could
            // hold open for ever. The kill also sweeps every process naming the run's directory.
            watch = child.pid === undefined ? null : watchTree(child.pid, limits, (limit) => finish(new SandboxLimitError(limit)), { marker: dir, disk: mode === 'bwrap' ? { dir } : undefined });
            const chunks: Buffer[] = [];
            let size = 0;
            let settled = false;
            const finish = (err: Error | null, out?: string) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                watch?.stop();
                if (err) {
                    child.stdout.destroy();
                    child.stderr.destroy();
                    reject(err);
                } else resolve(out ?? '');
            };
            const timer = setTimeout(() => {
                watch?.kill();
                child.kill('SIGKILL');
                finish(new EpubcheckUnavailableError('TIMEOUT'));
            }, timeoutMs);
            timer.unref?.();
            child.stdout.on('data', (chunk: Buffer) => {
                size += chunk.byteLength;
                if (size > maxOutput) {
                    watch?.kill();
                    child.kill('SIGKILL');
                    finish(new EpubcheckUnavailableError('OUTPUT_TOO_LARGE'));
                    return;
                }
                chunks.push(chunk);
            });
            child.on('error', () => finish(new EpubcheckUnavailableError('FAILED_TO_RUN')));
            // EPUBCheck exits 1 when it finds errors: the report decides, not the code.
            // stderr is read only for the JVM's own out-of-memory line (HotSpot prints it on stdout, before any report)
            // and the sandbox's full-directory line (its last few kilobytes; never logged: a message there could quote
            // the book).
            let tail = '';
            child.stderr.on('data', (chunk: Buffer) => {
                tail = (tail + chunk.toString('utf8')).slice(-4096);
            });
            child.on('close', (code) => {
                if (watch?.tripped) finish(new SandboxLimitError(watch.tripped));
                // The JVM failed and the sandbox's shell found its directory full (it filled before the watchdog looked).
                else if (code === OUT_OF_SPACE_EXIT && tail.includes(OUT_OF_SPACE_MARKER)) finish(new SandboxLimitError('disk'));
                else if (code === JVM_OOM_EXIT && (tail.includes(JVM_OOM_LINE) || Buffer.concat(chunks).subarray(0, 4096).includes(JVM_OOM_LINE))) finish(new SandboxLimitError('memory'));
                else finish(null, Buffer.concat(chunks).toString('utf8'));
            });
        });
        // The JSON report is the last thing printed; anything a JVM prints first (a JAVA_TOOL_OPTIONS notice goes to stderr) is not read.
        const start = stdout.indexOf('{');
        if (start < 0) throw new EpubcheckUnavailableError('UNREADABLE_REPORT');
        return parseEpubcheckReport(stdout.slice(start));
    } finally {
        // Whatever ended the run, nothing of its tree outlives it: the kill is awaited, not only sent.
        await (watch as TreeWatch | null)?.killAndWait();
        await fs.rm(dir, { recursive: true, force: true });
    }
}
