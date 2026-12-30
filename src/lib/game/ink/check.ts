/**
 * EVERY INK EXPORT IS PLAYED BEFORE IT IS KEPT (12.9, D75). The source we wrote is compiled by the real ink compiler and
 * every knot is played, and what comes out is compared with the author's words (`check-thread.ts`). Only then is the file
 * stored: an escape we got wrong fails the export, it never changes a word.
 *
 * The compiler runs in a worker thread, by the source library's runner (`parse-worker.ts`): `INK_CHECK_MS` and a memory
 * bound, the thread ended at either. Past the time, the memory or `INK_CHECK_TURNS_MAX` lines played, the check proved
 * nothing: `INK_CHECK_STOPPED`. Node only, and the exporter's: this module starts the thread by its file and imports
 * nothing of the compiler.
 */
import path from 'node:path';
import { z } from 'zod';
import { runParseWorker, type ParseWorkerLimits } from '@/lib/sources/parse-worker';
import type { InkCheckAnswer, InkCheckInput } from './check-thread';
import type { InkSource } from './write';

/** Lines played, at most, in one check. */
export const INK_CHECK_TURNS_MAX = 5_000;
/** How long one check may take. */
export const INK_CHECK_MS = 30_000;

export const INK_CHECK_WORKER: ParseWorkerLimits = { timeoutMs: INK_CHECK_MS, heapMb: 256, memoryMb: 512 };

/**
 * The thread's file: beside the bundle that runs, or from source through tsx, as that was started. Always an absolute
 * path: a worker thread is started by one, never by a name relative to wherever the process stands.
 */
export const inkWorkerScript = (running: string): string => path.join(path.dirname(path.resolve(running)), running.endsWith('.ts') ? 'ink-check-worker.ts' : 'ink-check-worker.mjs');

const answerSchema: z.ZodType<InkCheckAnswer> = z.union([
    z.strictObject({ ok: z.literal(true), turns: z.int().min(0), knots: z.int().min(0) }),
    z.strictObject({ ok: z.literal(false), reason: z.enum(['INK_COMPILE_FAILED', 'INK_TEXT_CHANGED', 'INK_CHECK_STOPPED']), knot: z.string().nullable(), errors: z.int().min(0), refused: z.int().min(0) }),
]);

const stopped: InkCheckAnswer = { ok: false, reason: 'INK_CHECK_STOPPED', knot: null, errors: 0, refused: 0 };

/** What the thread is handed for a source. */
export function inkCheckInput(source: InkSource, turnsMax: number = INK_CHECK_TURNS_MAX): InkCheckInput {
    return { files: Object.fromEntries(source.files), knots: source.knots.map((k) => ({ ...k, lines: k.lines.map((l) => ({ text: l.text, tags: [...l.tags] })), choices: [...k.choices], after: [...k.after] })), turnsMax };
}

/** Compile and play `source` in a thread of its own. An answer that is not the thread's own shape proves nothing. */
export async function checkInkInWorker(script: string, source: InkSource, options: { limits?: ParseWorkerLimits; turnsMax?: number; signal?: AbortSignal } = {}): Promise<InkCheckAnswer> {
    const limits = { ...(options.limits ?? INK_CHECK_WORKER), ...(options.signal ? { signal: options.signal } : {}) };
    const outcome = await runParseWorker(script, { ...inkCheckInput(source, options.turnsMax) }, script.endsWith('.ts') ? { ...limits, execArgv: ['--import', 'tsx'] } : limits);
    if (outcome.kind !== 'message') return stopped;
    const read = answerSchema.safeParse(outcome.message);
    return read.success ? read.data : stopped;
}
