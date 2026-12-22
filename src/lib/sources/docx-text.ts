/**
 * A DOCX as HTML, read by mammoth in a bounded worker thread (Phase 4.0, D26).
 *
 * `scripts/docx-text-worker.mjs` runs mammoth (BSD-2-Clause) over the archive's ENTRIES, as `parse.ts` read them with
 * `readZipPaced` and checked them (every entry scanned for an entity declaration and a DTD), through `parse-worker.ts`
 * (a deadline, a heap limit, the worker's heap and external memory watched, one at a time): mammoth builds a DOM of
 * each part, which for a large `document.xml` is gigabytes of heap and tens of seconds of work, so it never runs on the
 * request's thread. Mammoth is handed the entries themselves as its package (its `file` input: `exists` and `read` over
 * them), never an archive: nothing it reads was not checked, and no archive is rebuilt for it on the request's thread
 * (the A-41 / A-42 review: the stored rebuild was half a second of one synchronous span, and a second copy of every
 * entry in the web process). Images are never read or inlined. Past the deadline: `SOURCE_PARSE_TIMEOUT`; past the
 * memory bound or `maxChars` of HTML: `SOURCE_TOO_LONG`; anything else: `SOURCE_PARSE_FAILED`.
 */
import { isMarkedAsUntransferable } from 'node:worker_threads';
import { isZipEntryOwnBuffer } from '@/lib/archive/zip';
import { ParseSlotRefusal, parseWorkerPath, runParseWorker, withParseSlot, type ParseSlot, type ParseWorkerLimits } from './parse-worker';

export interface DocxTextLimits extends ParseWorkerLimits {
    /** HTML characters returned at most. */
    maxChars: number;
}

/**
 * The DOCX reader's bounds: what a LONG WORD MANUSCRIPT needs, measured as Word writes one (the A-40 review). Word splits
 * a paragraph into a run wherever an edit, a spelling mark or a revision id falls, and gives each run its properties
 * (fonts, size, language) and an rsid. The owner's floor (decision 4, 2026-12-22): never below the base's 512 MB heap
 * and 768 MB of memory, which read 150,000 words at three words a run (and 100,000 at two), where 576 / 576 refused
 * them. tests/unit/sources/realistic-docx.test.ts reads that manuscript through the real worker and holds the floor.
 * Nothing it allocates grows by doubling (the entries are handed over whole and sized by `readZipPaced`; mammoth's DOM
 * is heap, read at interrupt points), so a worker stopped at its bound holds about its bound and its isolate (measured:
 * about 75 MB above it for a hostile document). Its memory is the web container's: src/lib/launch/web-memory-budget.ts
 * counts it there.
 */
export const DOCX_TEXT_LIMITS: DocxTextLimits = { timeoutMs: 30_000, heapMb: 512, memoryMb: 768, maxChars: 12_000_000 };

export type DocxHtmlResult = { ok: true; html: string } | { ok: false; reason: 'SOURCE_PARSE_FAILED' | 'SOURCE_PARSE_TIMEOUT' | 'SOURCE_TOO_LONG' | 'SOURCE_READER_BUSY' };

export function docxWorkerPath(cwd: string = process.cwd()): string {
    return parseWorkerPath('docx-text-worker.mjs', cwd);
}

/**
 * The entries as the worker is handed them, and the buffers MOVED to it rather than copied. `transfer`: the entries are
 * the caller's to give away; an entry over a buffer `readZipPaced` allocated for it alone is then moved (A-40: the web
 * process holds no copy of it while mammoth reads), and any other entry (a view into a larger buffer, a Buffer from the
 * shared pool) is copied, so moving a buffer never takes anything else with it.
 */
function handOver(entries: ReadonlyMap<string, Uint8Array>, transfer: boolean): { list: Array<[string, Uint8Array]>; moved: ArrayBuffer[] } {
    const list: Array<[string, Uint8Array]> = [];
    const moved = new Set<ArrayBuffer>();
    for (const [name, view] of entries) {
        const buffer = view.buffer;
        const movable = transfer && buffer instanceof ArrayBuffer && isZipEntryOwnBuffer(view) && !isMarkedAsUntransferable(buffer);
        // A copy is a NEW buffer (`new Uint8Array(view)`): a Buffer's `slice` is a view of its memory, never a copy.
        const bytes = movable ? view : new Uint8Array(view);
        moved.add(bytes.buffer as ArrayBuffer);
        list.push([name, bytes]);
    }
    return { list, moved: [...moved] };
}

/**
 * `slot`: the parse slot the caller holds (`withParseSlot`: `parse.ts` takes it before it inflates the archive); without
 * it, a slot is taken here before anything is copied.
 */
export async function readDocxHtml(entries: ReadonlyMap<string, Uint8Array>, limits: DocxTextLimits = DOCX_TEXT_LIMITS, options: { transfer?: boolean; slot?: ParseSlot } = {}): Promise<DocxHtmlResult> {
    if (options.slot === undefined) {
        try {
            return await withParseSlot(limits.timeoutMs, (own) => readDocxHtml(entries, limits, { ...options, slot: own }));
        } catch (err) {
            if (err instanceof ParseSlotRefusal) return { ok: false, reason: err.reason === 'BUSY' ? 'SOURCE_READER_BUSY' : 'SOURCE_PARSE_TIMEOUT' };
            throw err;
        }
    }
    const { list, moved } = handOver(entries, options.transfer === true);
    const outcome = await runParseWorker(docxWorkerPath(), { entries: list, maxChars: limits.maxChars }, limits, moved, options.slot);
    if (outcome.kind === 'BUSY') return { ok: false, reason: 'SOURCE_READER_BUSY' };
    if (outcome.kind === 'TIMEOUT') return { ok: false, reason: 'SOURCE_PARSE_TIMEOUT' };
    if (outcome.kind === 'MEMORY') return { ok: false, reason: 'SOURCE_TOO_LONG' };
    if (outcome.kind === 'FAILED') return { ok: false, reason: 'SOURCE_PARSE_FAILED' };
    const msg = outcome.message as { ok?: unknown; html?: unknown; reason?: unknown } | null;
    if (msg?.ok === true && typeof msg.html === 'string' && msg.html.length <= limits.maxChars) return { ok: true, html: msg.html };
    if (msg?.reason === 'SOURCE_TOO_LONG' || (msg?.ok === true && typeof msg.html === 'string')) return { ok: false, reason: 'SOURCE_TOO_LONG' };
    return { ok: false, reason: 'SOURCE_PARSE_FAILED' };
}
