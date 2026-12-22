/**
 * A DOCX as HTML, read by mammoth in a bounded worker thread (Phase 4.0, D26).
 *
 * `scripts/docx-text-worker.mjs` runs mammoth (BSD-2-Clause) over the ZIP
 * `parse.ts` REBUILT from what `readZip` accepted, through `parse-worker.ts`
 * (a deadline, a heap limit, the worker's heap and external memory watched,
 * one at a time): mammoth builds a DOM of each part, which for a large
 * `document.xml` is gigabytes of heap and tens of seconds of work, so it never
 * runs on the request's thread. Images are never read or inlined. Past the
 * deadline: `SOURCE_PARSE_TIMEOUT`; past the memory bound or `maxChars` of
 * HTML: `SOURCE_TOO_LONG`; anything else: `SOURCE_PARSE_FAILED`.
 */
import { ParseSlotRefusal, parseWorkerPath, runParseWorker, withParseSlot, type ParseSlot, type ParseWorkerLimits } from './parse-worker';

export interface DocxTextLimits extends ParseWorkerLimits {
    /** HTML characters returned at most. */
    maxChars: number;
}

/**
 * The DOCX reader's bounds: what a LONG WORD MANUSCRIPT needs, measured as Word writes one (the A-40 review). Word splits
 * a paragraph into a run wherever an edit, a spelling mark or a revision id falls, and gives each run its properties
 * (fonts, size, language) and an rsid: 150,000 words at four words a run is 10.6 MiB of document.xml, which mammoth
 * read in a process that grew about 510 MB (the bound it needs lies between 448 and 512 MB; 288 refused it, and every
 * shorter-run manuscript of that length). This bound reads it with room, and
 * tests/unit/sources/realistic-docx.test.ts reads it through the real worker. Nothing it allocates grows by doubling
 * (the archive is handed over whole and sized by `readZip`; mammoth's DOM is heap, read at interrupt points), so a
 * worker stopped at its bound holds about its bound and its isolate (measured: about 75 MB above it for a hostile
 * document). The heap's own cap is the same bound, so it never stands above what the parent watches. Its memory is the
 * web container's: src/lib/launch/web-memory-budget.ts counts it there.
 */
export const DOCX_TEXT_LIMITS: DocxTextLimits = { timeoutMs: 30_000, heapMb: 576, memoryMb: 576, maxChars: 12_000_000 };

export type DocxHtmlResult = { ok: true; html: string } | { ok: false; reason: 'SOURCE_PARSE_FAILED' | 'SOURCE_PARSE_TIMEOUT' | 'SOURCE_TOO_LONG' | 'SOURCE_READER_BUSY' };

export function docxWorkerPath(cwd: string = process.cwd()): string {
    return parseWorkerPath('docx-text-worker.mjs', cwd);
}

/**
 * `transfer`: the archive is the caller's to give away (it owns its whole buffer and never reads it again), so it is
 * MOVED to the worker; otherwise one copy is (A-40: the web process never holds a second copy while the worker reads).
 * `slot`: the parse slot the caller holds (`withParseSlot`: `parse.ts` takes it before it inflates the archive); without
 * it, a slot is taken here before anything is copied.
 */
export async function readDocxHtml(zip: Uint8Array, limits: DocxTextLimits = DOCX_TEXT_LIMITS, options: { transfer?: boolean; slot?: ParseSlot } = {}): Promise<DocxHtmlResult> {
    if (options.slot === undefined) {
        try {
            return await withParseSlot(limits.timeoutMs, (own) => readDocxHtml(zip, limits, { ...options, slot: own }));
        } catch (err) {
            if (err instanceof ParseSlotRefusal) return { ok: false, reason: err.reason === 'BUSY' ? 'SOURCE_READER_BUSY' : 'SOURCE_PARSE_TIMEOUT' };
            throw err;
        }
    }
    const owned = options.transfer === true && zip.byteOffset === 0 && zip.byteLength === zip.buffer.byteLength && Object.prototype.toString.call(zip.buffer) === '[object ArrayBuffer]';
    // A copy is a NEW buffer (`new Uint8Array(view)`): a Buffer's `slice` is a view of its memory, never a copy.
    const bytes = owned ? zip : new Uint8Array(zip);
    const outcome = await runParseWorker(docxWorkerPath(), { bytes, maxChars: limits.maxChars }, limits, [bytes.buffer as ArrayBuffer], options.slot);
    if (outcome.kind === 'BUSY') return { ok: false, reason: 'SOURCE_READER_BUSY' };
    if (outcome.kind === 'TIMEOUT') return { ok: false, reason: 'SOURCE_PARSE_TIMEOUT' };
    if (outcome.kind === 'MEMORY') return { ok: false, reason: 'SOURCE_TOO_LONG' };
    if (outcome.kind === 'FAILED') return { ok: false, reason: 'SOURCE_PARSE_FAILED' };
    const msg = outcome.message as { ok?: unknown; html?: unknown; reason?: unknown } | null;
    if (msg?.ok === true && typeof msg.html === 'string' && msg.html.length <= limits.maxChars) return { ok: true, html: msg.html };
    if (msg?.reason === 'SOURCE_TOO_LONG' || (msg?.ok === true && typeof msg.html === 'string')) return { ok: false, reason: 'SOURCE_TOO_LONG' };
    return { ok: false, reason: 'SOURCE_PARSE_FAILED' };
}
