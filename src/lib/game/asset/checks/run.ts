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
import type { ZodType } from 'zod';
import { runParseWorker, type ParseWorkerLimits } from '@/lib/sources/parse-worker';
import { PREFILTER_BOUNDS } from '../check-limits';
import { measuredSchema, notMeasured, type Measured } from './facts';
import { madePreviewSchema, type MadePreview } from '../preview-list';
import type { FileToMeasure, FileToShow } from './worker';

/** Room for a model at every bound of the reading before it: twice its lists, a picture at a time, and the validator. */
export const CHECK_WORKER: ParseWorkerLimits = { timeoutMs: 180_000, heapMb: 1_536, memoryMb: 4_096, wholeProcess: true };

/** The worker's file: beside the bundle that runs, or from source through tsx, as that was started. */
export const checkWorkerScript = (running: string): string => (running.endsWith('.ts') ? path.join(path.dirname(running), 'asset-check-worker.ts') : path.join(path.dirname(running), 'asset-check-worker.mjs'));

async function inWorker<T>(script: string, file: Omit<FileToMeasure, 'bounds'>, limits: ParseWorkerLimits, answer: ZodType<T>): Promise<{ answered: T } | { broke: 'TOOK_TOO_LONG' | 'TOO_MUCH_MEMORY' | 'CHECK_BROKE' }> {
    const from = script.endsWith('.ts') ? { ...limits, execArgv: ['--import', 'tsx'] } : limits;
    const outcome = await runParseWorker(script, { ...file, bounds: PREFILTER_BOUNDS }, from);
    if (outcome.kind === 'message') {
        const read = answer.safeParse(outcome.message);
        return read.success ? { answered: read.data } : { broke: 'CHECK_BROKE' };
    }
    return { broke: outcome.kind === 'TIMEOUT' ? 'TOOK_TOO_LONG' : outcome.kind === 'MEMORY' ? 'TOO_MUCH_MEMORY' : 'CHECK_BROKE' };
}

export async function measureInWorker(script: string, file: Omit<FileToMeasure, 'bounds'>, limits: ParseWorkerLimits = CHECK_WORKER): Promise<Measured> {
    const said = await inWorker(script, file, limits, measuredSchema);
    return 'answered' in said ? said.answered : notMeasured(said.broke);
}
/** The same worker, under the same bounds, writing a preview of the file (14.5) into a folder that is there and empty. */
export async function showInWorker(script: string, file: Omit<FileToShow, 'bounds'>, limits: ParseWorkerLimits = CHECK_WORKER): Promise<MadePreview> {
    const said = await inWorker(script, file, limits, madePreviewSchema);
    return 'answered' in said ? said.answered : { ok: false, reason: said.broke };
}
