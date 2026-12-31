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
 *              the answer are freed at once). What it reads is how far the
 *              process GREW: memory an earlier read freed stays with the
 *              process, and a stalled worker that fills it again is not seen
 *              until it needs more, so it may run to its deadline. It holds
 *              no more than the process already held, so the container's
 *              bound stands. The residual window is one
 *              poll (or one stall) of allocation: the readers are pure
 *              JavaScript decoders (pdf.js's inflate, JSZip over a ZIP
 *              `readZip` already bounded), which allocate a piece at a time at
 *              interrupt points, so no single allocation is unbounded.
 *   slots      at most `PARSE_WORKERS_MAX` reads of a PDF, a DOCX or an EPUB
 *              run in a process at once (one: their memory is the web
 *              container's, A-40), and at most `PARSE_WAITING_MAX` wait; a
 *              further one is refused at once (`BUSY`). An upload's whole read
 *              holds its slot (`withParseSlot`, from `parse.ts`), taken before
 *              an archive is inflated or a file copied, so a waiting upload
 *              holds nothing but its bytes. A plain text's or a Markdown file's
 *              read, which starts no worker and inflates no archive, takes a
 *              slot of its own small pool instead (`TEXT_READS_MAX`,
 *              `TEXT_WAITING_MAX`), so it is never queued behind the slow ones
 *              (the A-40 review). Each upload is first admitted by
 *              `upload-admission.ts`: one a workspace, `UPLOADS_IN_FLIGHT_MAX`
 *              a process and its bytes charged (a small one against a reserve
 *              of its own first), from before its route reads it to the end of
 *              its read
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
    /**
     * Hold `memoryMb` against what the PROCESS has grown by as well, at every poll (14.1: pictures decoded by a native
     * library are in neither the heap nor external memory). Only for a process that does one thing at a time.
     */
    wholeProcess?: boolean;
    /** How Node is to start the worker: a script that is TypeScript, run from source (14.1). */
    execArgv?: string[];
    /** Called off by the caller: answered as `TIMEOUT` (14.1: the tool host is going down). */
    signal?: AbortSignal;
}

export type ParseWorkerOutcome = { kind: 'message'; message: unknown } | { kind: 'TIMEOUT' } | { kind: 'MEMORY' } | { kind: 'FAILED' } | { kind: 'BUSY' };

/**
 * Reads running in this process at once, at most. One (A-40): a worker's threads live in the web process, so its memory
 * is the web CONTAINER's, beside the main heap and Node's own memory. Two, at 768 MB each, took the Mac Mini's web
 * container past its limit with two hostile PDFs at once, and the kernel killed the whole web tier. The honest sum (this
 * many reads at their worst, the reads waiting, the heap at its cap and Node outside it) is
 * src/lib/launch/web-memory-budget.ts, and the launch checklist's `web-memory` gate holds it against each host's
 * mem_limit: the readers' bounds are sized to read a 150,000-word Word manuscript, so the room is the deployment's to make.
 */
export const PARSE_WORKERS_MAX = 1;
/**
 * Parses waiting for a slot, at most; one more is refused at once (`BUSY`, the reader's 429). A waiting parse holds its
 * upload (at most `SOURCE_UPLOAD_MAX_BYTES`) and nothing more, and the memory budget counts these
 * (src/lib/launch/web-memory-budget.ts); past them a request is answered at once and lets its bytes go, rather than
 * holding them until its deadline.
 */
export const PARSE_WAITING_MAX = 2;
/**
 * Text and Markdown reads running at once, and waiting, at most (the A-40 review). They start no worker and inflate no
 * archive: their memory is their upload (counted by `upload-admission.ts`) and the main heap, so they have their own
 * small pool rather than a place in the worker's queue, where a plain Markdown import waited behind five slow DOCX reads
 * and was refused with them.
 */
export const TEXT_READS_MAX = 2;
export const TEXT_WAITING_MAX = 2;
/** How often the parent reads a running worker's memory. */
export const MEMORY_POLL_MS = 50;
/** A heap read unanswered this long means the worker is held in a native call: the process's memory is read instead (4.H-a). */
export const MEMORY_STALL_MS = 250;
/** How long a settled worker's answer waits for its thread to end before the slot is given up anyway. */
export const EXIT_WAIT_MS = 2_000;

/** A worker script's path: `<cwd>/scripts/<name>`, as the fonts are read from `<cwd>/fonts`. */
export function parseWorkerPath(name: 'pdf-text-worker.mjs' | 'docx-text-worker.mjs', cwd: string = process.cwd()): string {
    return path.join(cwd, 'scripts', name);
}

/** One pool of read slots: at most `max` running, at most `waitingMax` waiting, a further one refused at once. */
class SlotPool {
    private running = 0;
    private readonly waiting: Array<() => void> = [];

    constructor(
        private readonly max: number,
        private readonly waitingMax: number,
    ) {}

    release(): void {
        const next = this.waiting.shift();
        if (next) next();
        else this.running--;
    }

    /**
     * A slot: TAKEN, or TIMEOUT when `signal` ends the wait first, or BUSY at once when `waitingMax` are waiting already
     * (the A-40 review: an unbounded queue of waiting parses held their uploads for as long as the deadline let them).
     */
    take(signal: AbortSignal): Promise<'TAKEN' | 'TIMEOUT' | 'BUSY'> {
        if (signal.aborted) return Promise.resolve('TIMEOUT');
        if (this.running < this.max) {
            this.running++;
            return Promise.resolve('TAKEN');
        }
        if (this.waiting.length >= this.waitingMax) return Promise.resolve('BUSY');
        return new Promise((resolve) => {
            const turn = () => {
                signal.removeEventListener('abort', gaveUp);
                resolve('TAKEN');
            };
            const gaveUp = () => {
                const at = this.waiting.indexOf(turn);
                if (at >= 0) this.waiting.splice(at, 1);
                resolve('TIMEOUT');
            };
            this.waiting.push(turn);
            signal.addEventListener('abort', gaveUp, { once: true });
        });
    }

    stats(): { running: number; waiting: number } {
        return { running: this.running, waiting: this.waiting.length };
    }
}

/** The readers that start a worker or inflate an archive (PDF, DOCX, EPUB). */
const workerPool = new SlotPool(PARSE_WORKERS_MAX, PARSE_WAITING_MAX);
/** Plain text and Markdown reads. */
const textPool = new SlotPool(TEXT_READS_MAX, TEXT_WAITING_MAX);

/** Which pool a read takes its slot from. */
export type ParseSlotPool = 'WORKER' | 'TEXT';

/** Why `withParseSlot` gave no slot: every slot held and `PARSE_WAITING_MAX` waiting (BUSY), or its deadline (TIMEOUT). */
export class ParseSlotRefusal extends Error {
    constructor(readonly reason: 'BUSY' | 'TIMEOUT') {
        super(`parse slot refused: ${reason}`);
        this.name = 'ParseSlotRefusal';
    }
}

/** A slot `withParseSlot` holds for its caller, and the one deadline over the wait and the read. */
export interface ParseSlot {
    readonly deadline: AbortSignal;
}

/** The WORKER slots `withParseSlot` holds now: a worker started with one of these takes no second slot (a TEXT slot never counts). */
const heldSlots = new WeakSet<ParseSlot>();

/**
 * Run `read` holding a parse slot, under one deadline of `timeoutMs` over the wait and the read. A whole upload's read
 * takes it BEFORE it inflates an archive or copies a file (`parse.ts`), so at most `PARSE_WORKERS_MAX` uploads are ever
 * decoded in the process at once and a waiting one holds nothing but its own bytes (the A-40 review: each waiting DOCX
 * held its inflated entries and its rebuilt archive, and eight of them took the web process up 832 MB). Throws
 * `ParseSlotRefusal` when no slot is given.
 */
export async function withParseSlot<T>(timeoutMs: number, read: (slot: ParseSlot) => Promise<T>, pool: ParseSlotPool = 'WORKER'): Promise<T> {
    const slots = pool === 'WORKER' ? workerPool : textPool;
    const deadline = AbortSignal.timeout(timeoutMs);
    const taken = await slots.take(deadline);
    if (taken !== 'TAKEN') throw new ParseSlotRefusal(taken);
    const slot: ParseSlot = Object.freeze({ deadline });
    if (pool === 'WORKER') heldSlots.add(slot);
    try {
        return await read(slot);
    } finally {
        heldSlots.delete(slot);
        slots.release();
    }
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

/** @internal test-only: the worker slots in use and waiting. */
export function _parseWorkerSlots(): { running: number; waiting: number } {
    return workerPool.stats();
}

/** @internal test-only: the text slots in use and waiting. */
export function _parseTextSlots(): { running: number; waiting: number } {
    return textPool.stats();
}

/**
 * Run one worker to its first message (or its end), under the bounds above. `transferList` names buffers in `workerData`
 * MOVED to the worker rather than copied (the caller must not use them after). `slot`: a slot `withParseSlot` holds for
 * the caller (the whole upload's read, `parse.ts`); without one, the worker takes a slot of its own, under the same bound.
 */
export async function runParseWorker(scriptPath: string, workerData: Record<string, unknown>, limits: ParseWorkerLimits, transferList: ArrayBuffer[] = [], slot?: ParseSlot): Promise<ParseWorkerOutcome> {
    if (slot === undefined || !heldSlots.has(slot)) {
        try {
            return await withParseSlot(limits.timeoutMs, (own) => runParseWorker(scriptPath, workerData, limits, transferList, own));
        } catch (err) {
            if (err instanceof ParseSlotRefusal) return { kind: err.reason };
            throw err;
        }
    }
    // The slot's deadline (the wait and the read so far) and the reader's own, whichever ends first.
    const deadline = AbortSignal.any([slot.deadline, AbortSignal.timeout(limits.timeoutMs), ...(limits.signal ? [limits.signal] : [])]);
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
            ...(limits.execArgv ? { execArgv: limits.execArgv } : {}),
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
            // The answer waits for the worker's thread to end (at most `EXIT_WAIT_MS`), so the slot it frees is free: a
            // reader stopped at its bound still holds its memory until its thread exits, and the next upload's worker
            // started beside it would be two at once. A pure JavaScript reader ends at its next interrupt point, in
            // milliseconds; one held in a native call ends when the call does, so the wait is capped.
            const exited = worker.terminate().catch(() => undefined);
            let timer: ReturnType<typeof setTimeout> | undefined;
            const capped = new Promise<void>((r) => {
                timer = setTimeout(r, EXIT_WAIT_MS);
                timer.unref();
            });
            void Promise.race([exited, capped]).then(() => {
                clearTimeout(timer);
                resolve(outcome);
            });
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
            if (limits.wholeProcess && residentBeyondThisIsolate() - baseline > memoryBytes) return done({ kind: 'MEMORY' });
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
}
