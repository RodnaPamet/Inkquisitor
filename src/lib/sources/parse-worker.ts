/**
 * THE BOUNDED PARSE WORKER (Phase 4.0, D26): a reader of a hostile file runs
 * in a worker thread, never on the request's thread, under three bounds the
 * parent enforces:
 *
 *   deadline   one `timeoutMs` over the wait for a slot and the reading; past
 *              it the worker is terminated (`TIMEOUT`)
 *   memory     the worker's JavaScript heap is capped by `resourceLimits`, and
 *              the parent reads its heap AND external memory (typed arrays a
 *              decoder fills live outside the heap) every `MEMORY_POLL_MS`,
 *              terminating it past `memoryMb` (`MEMORY`). That read is
 *              answered by the worker's own thread at its next interrupt point,
 *              so a worker held in one native call (a synchronous inflate, a
 *              spawn collecting output) cannot answer it, and before 4.H-a the
 *              parent was blind until the call returned — or until the
 *              deadline, if it never did (#57 item 7). Now, while a read has
 *              gone unanswered for `MEMORY_STALL_MS`, the parent also reads the
 *              PROCESS's resident memory (less this thread's own heap and
 *              external memory), synchronously, needing nothing of the worker,
 *              and terminates it when that has grown past `memoryMb` since just
 *              before the worker started (read then, synchronously, so a
 *              parent slow to hear 'online' cannot move it past the
 *              allocation, and the parent's own garbage collection cannot hide
 *              it: A-96; the worker's thread
 *              itself stops only once its native call returns: the slot and
 *              the answer are freed at once). The residual window is one
 *              poll (or one stall) of allocation: the readers are pure
 *              JavaScript decoders (pdf.js's inflate, JSZip over a ZIP
 *              `readZip` already bounded), which allocate a piece at a time at
 *              interrupt points, so no single allocation is unbounded.
 *   slots      at most `PARSE_WORKERS_MAX` workers run in a process at once (one:
 *              their memory is the web container's, A-40); a further file waits
 *              its turn inside its own deadline
 *
 * A worker that crashes, runs out of heap or exits without answering is
 * `FAILED`. The script is a fixed file under `<cwd>/scripts` (the image copies
 * it), named by the caller from a constant, never from input. Measured before
 * this existed: a 1 MB PDF inflating one stream took the process past 2 GB
 * under the heap limit alone, and a 4 MB DOCX held mammoth on the request's
 * thread for 33 seconds at a 3.3 GB heap.
 */
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';

export interface ParseWorkerLimits {
    timeoutMs: number;
    /** The worker's old-generation heap, at most. */
    heapMb: number;
    /** The worker's heap plus its external memory, at most. */
    memoryMb: number;
}

export type ParseWorkerOutcome = { kind: 'message'; message: unknown } | { kind: 'TIMEOUT' } | { kind: 'MEMORY' } | { kind: 'FAILED' };

/**
 * Parse workers running in this process at once, at most. One (A-40): a worker's threads live in the web process, so its
 * memory is the web CONTAINER's, beside the main heap, and the readers' bounds (`pdf-text.ts`, `docx-text.ts`) are sized
 * so that this many of them at their worst and the main heap at its cap fit under the web tier's mem_limit on every host
 * (tests/unit/deploy/parse-worker-memory-budget.test.ts holds the sum). Two, at 768 MB each, did not: two hostile PDFs
 * at once took the Mac Mini's web container past its limit, and the kernel killed the whole web tier first.
 */
export const PARSE_WORKERS_MAX = 1;
/** How often the parent reads a running worker's memory. */
export const MEMORY_POLL_MS = 50;
/** A heap read unanswered this long means the worker is held in a native call: the process's memory is read instead (4.H-a). */
export const MEMORY_STALL_MS = 250;

/** A worker script's path: `<cwd>/scripts/<name>`, as the fonts are read from `<cwd>/fonts`. */
export function parseWorkerPath(name: 'pdf-text-worker.mjs' | 'docx-text-worker.mjs', cwd: string = process.cwd()): string {
    return path.join(cwd, 'scripts', name);
}

let running = 0;
const waiting: Array<() => void> = [];

function release(): void {
    const next = waiting.shift();
    if (next) next();
    else running--;
}

/** A slot, or false when `signal` ends the wait first. */
function takeSlot(signal: AbortSignal): Promise<boolean> {
    if (running < PARSE_WORKERS_MAX) {
        running++;
        return Promise.resolve(true);
    }
    return new Promise((resolve) => {
        const turn = () => {
            signal.removeEventListener('abort', gaveUp);
            resolve(true);
        };
        const gaveUp = () => {
            const at = waiting.indexOf(turn);
            if (at >= 0) waiting.splice(at, 1);
            resolve(false);
        };
        waiting.push(turn);
        signal.addEventListener('abort', gaveUp, { once: true });
    });
}

/**
 * The process's resident memory less what THIS thread's isolate holds (its heap and its external memory, typed arrays
 * included): what a worker adds shows in it, and this thread's own allocations and garbage collection do not (A-96).
 * Whole-process RSS also moved with this thread: the web process freeing a few hundred MB of its own garbage while a
 * worker was held in a native call hid the worker's growth, and the worker ran to its deadline.
 */
function residentBeyondThisIsolate(): number {
    const m = process.memoryUsage();
    return m.rss - m.heapTotal - m.external;
}

/** @internal test-only: the slots in use and waiting. */
export function _parseWorkerSlots(): { running: number; waiting: number } {
    return { running, waiting: waiting.length };
}

/**
 * Run one worker to its first message (or its end), under the bounds above. `transferList` names buffers in `workerData`
 * MOVED to the worker rather than copied (the caller must not use them after).
 */
export async function runParseWorker(scriptPath: string, workerData: Record<string, unknown>, limits: ParseWorkerLimits, transferList: ArrayBuffer[] = []): Promise<ParseWorkerOutcome> {
    const deadline = AbortSignal.timeout(limits.timeoutMs);
    if (!(await takeSlot(deadline))) return { kind: 'TIMEOUT' };
    try {
        return await new Promise<ParseWorkerOutcome>((resolve) => {
            let settled = false;
            // What the process holds beyond this thread's own isolate, just BEFORE this worker starts: what a stalled worker is
            // measured against (its own isolate counts against `memoryMb`, a few tens of MB). Read here, synchronously, never
            // when this thread's loop gets round to the worker's 'online': the worker runs ahead of that on its own thread, so
            // a thread held for a moment (a GC pause, another request's work) took its baseline after the allocation it exists
            // to measure (A-96).
            const baseline = residentBeyondThisIsolate();
            const worker = new Worker(scriptPath, {
                workerData,
                transferList,
                resourceLimits: { maxOldGenerationSizeMb: limits.heapMb, maxYoungGenerationSizeMb: 64 },
                stdout: true,
                stderr: true,
            });
            // A reader may warn on stdout/stderr (pdf.js about fonts it skips): never a log line, since a warning could quote the document.
            worker.stdout.resume();
            worker.stderr.resume();
            const onDeadline = () => done({ kind: 'TIMEOUT' });
            const done = (outcome: ParseWorkerOutcome) => {
                if (settled) return;
                settled = true;
                clearInterval(poll);
                deadline.removeEventListener('abort', onDeadline);
                void worker.terminate();
                resolve(outcome);
            };
            const memoryBytes = limits.memoryMb * 1024 * 1024;
            // Until the worker is online (its isolate starting up), nothing is measured from outside.
            let online = false;
            worker.once('online', () => {
                online = true;
            });
            let readingSince: number | null = null;
            const poll = setInterval(() => {
                if (settled) return;
                if (readingSince !== null) {
                    // A read still unanswered: the worker is in a native call. Its memory is read from outside it.
                    if (online && performance.now() - readingSince >= MEMORY_STALL_MS && residentBeyondThisIsolate() - baseline > memoryBytes) done({ kind: 'MEMORY' });
                    return;
                }
                readingSince = performance.now();
                worker
                    .getHeapStatistics()
                    .then((h) => {
                        if (h.used_heap_size + h.external_memory > memoryBytes) done({ kind: 'MEMORY' });
                    })
                    .catch(() => undefined)
                    .finally(() => {
                        readingSince = null;
                    });
            }, MEMORY_POLL_MS);
            if (deadline.aborted) onDeadline();
            else deadline.addEventListener('abort', onDeadline, { once: true });
            worker.on('message', (message: unknown) => done({ kind: 'message', message }));
            worker.on('error', () => done({ kind: 'FAILED' }));
            worker.on('exit', () => done({ kind: 'FAILED' }));
        });
    } finally {
        release();
    }
}
