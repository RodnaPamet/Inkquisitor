/**
 * The memory watchdog's hardest case in a process of its own (4.H-a; A-96), run by tsx: workerScript pidFile bytes. It
 * prints `{ kind, slots }`.
 *
 * WHY A FRESH PROCESS. The watchdog judges a worker held in a native call by how far the PROCESS has grown. Memory an
 * earlier read freed stays with the process (the allocator keeps it), and a later worker fills it again without the
 * process growing. In a Jest worker whatever ran before decides how much of that there is, so the same test answered
 * MEMORY or TIMEOUT by its place in the run. Here nothing ran before.
 */
import * as fs from 'node:fs';
import { _parseWorkerSlots, runParseWorker } from '../../src/lib/sources/parse-worker';

const MB = 1024 * 1024;
const [script, pidFile, bytes] = process.argv.slice(2);

async function main(): Promise<void> {
    // This thread holds 256 MB of its own, touched.
    const own = new ArrayBuffer(256 * MB);
    new Uint8Array(own).fill(1);
    // `bytes` collected inside one blocking spawn, then held there: the worker never answers a heap read. The child
    // sleeps past the deadline, so the worker is still in its native call whenever it is measured. The bound leaves
    // room for the worker's own isolate and for tsx, which a worker of this process loads too.
    const running = runParseWorker(script, { bytes: Number(bytes), holdSeconds: 120, pidFile }, { timeoutMs: 60_000, heapMb: 64, memoryMb: 160 });
    // The worker is created in the microtasks above. Then, while it runs ahead on its own thread, this thread lets its
    // own memory go (the process's resident memory falls by as much as the worker's spike adds, as when the web process
    // collects its garbage) and is held for two seconds (a GC pause, another request's work) before it hears the worker
    // come online. Measured from 'online', or as the whole process's resident memory, the worker's 256 MB were hidden
    // and it ran to its deadline.
    setImmediate(() => {
        own.transfer(0);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2_000);
    });
    const { kind } = await running;
    process.stdout.write(JSON.stringify({ kind, slots: _parseWorkerSlots() }));
}

void main().finally(() => {
    // A terminated worker leaves its native call only when the call ends: end the program it waits for.
    try {
        const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
        if (Number.isInteger(pid) && pid > 0) process.kill(pid, 'SIGKILL');
    } catch {
        // never started, or already gone
    }
});
