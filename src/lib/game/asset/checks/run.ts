/**
 * THE CHECKS OF ONE FILE, KEPT APART (Phase 14.1, D77). A model is a hostile file until it is read, and the readers are
 * large: each file is measured in a worker thread of its own, by the source library's runner (`parse-worker.ts`): a
 * deadline, a heap limit, and a watch over its memory. Here that watch is over the whole process, because pictures are
 * decoded by a library whose memory is neither the worker's heap nor its own arrays; the tool host does one thing at a time.
 *
 * Whatever goes wrong is a code: too long, too much memory, or it broke. Each holds a version back, and says nothing is
 * known of it. Node only; the tool host's.
 */
import path from 'node:path';
import { runParseWorker, type ParseWorkerLimits } from '@/lib/sources/parse-worker';
import { PREFILTER_BOUNDS } from '../check-limits';
import { measuredSchema, notMeasured, type Measured } from './facts';
import type { FileToMeasure } from './worker';

/** Room for a model at every bound of the reading before it: twice its lists, a picture at a time, and the validator. */
export const CHECK_WORKER: ParseWorkerLimits = { timeoutMs: 180_000, heapMb: 1_536, memoryMb: 4_096, wholeProcess: true };

/** The worker's file: beside the bundle that runs, or from source through tsx, as that was started. */
export const checkWorkerScript = (running: string): string => (running.endsWith('.ts') ? path.join(path.dirname(running), 'asset-check-worker.ts') : path.join(path.dirname(running), 'asset-check-worker.mjs'));

export async function measureInWorker(script: string, file: Omit<FileToMeasure, 'bounds'>, limits: ParseWorkerLimits = CHECK_WORKER): Promise<Measured> {
    const from = script.endsWith('.ts') ? { ...limits, execArgv: ['--import', 'tsx'] } : limits;
    const outcome = await runParseWorker(script, { ...file, bounds: PREFILTER_BOUNDS }, from);
    switch (outcome.kind) {
        case 'message': {
            const read = measuredSchema.safeParse(outcome.message);
            return read.success ? read.data : notMeasured('CHECK_BROKE');
        }
        case 'TIMEOUT':
            return notMeasured('TOOK_TOO_LONG');
        case 'MEMORY':
            return notMeasured('TOO_MUCH_MEMORY');
        default:
            return notMeasured('CHECK_BROKE');
    }
}
