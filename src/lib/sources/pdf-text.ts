/**
 * A PDF's text layer, read in a bounded worker thread (Phase 4.0, D26).
 *
 * `scripts/pdf-text-worker.mjs` does the reading, through `parse-worker.ts`
 * (a deadline, a heap limit, the worker's heap and external memory watched,
 * one at a time). It is handed a COPY of the bytes. Past the deadline:
 * `SOURCE_PARSE_TIMEOUT`; past the memory bound (a stream that inflates to
 * gigabytes): `SOURCE_TOO_LONG`; a crash: `SOURCE_PARSE_FAILED`. Nothing here
 * is rendered and no OCR is attempted (D26): a PDF whose pages hold no text is
 * refused `SOURCE_NO_TEXT_LAYER` by the caller, never guessed at.
 */
import { ParseSlotRefusal, parseWorkerPath, runParseWorker, withParseSlot, type ParseSlot, type ParseWorkerLimits } from './parse-worker';

export interface PdfTextLimits extends ParseWorkerLimits {
    maxPages: number;
    maxChars: number;
}

/**
 * The PDF reader's bounds. Its memory is the web container's (A-40), so it is sized to fit there, not on its own: a
 * 150,000-word novel's text layer peaked at about 61 MB of heap and external memory, and pdf.js grows a decode buffer
 * by DOUBLING, so a worker stopped at its bound can hold up to about twice it (the budget counts it so). The heap's own
 * cap is the same bound, so it never stands above what the parent watches.
 */
export const PDF_TEXT_LIMITS: PdfTextLimits = { timeoutMs: 30_000, maxPages: 3_000, maxChars: 12_000_000, heapMb: 128, memoryMb: 128 };

export type PdfTextResult = { ok: true; pages: string[] } | { ok: false; reason: 'SOURCE_ENCRYPTED' | 'SOURCE_PARSE_FAILED' | 'SOURCE_PARSE_TIMEOUT' | 'SOURCE_TOO_LONG' | 'SOURCE_READER_BUSY' };

/** Where the worker script is: `<cwd>/scripts`, as the fonts are read from `<cwd>/fonts` (the image copies both). */
export function pdfWorkerPath(cwd: string = process.cwd()): string {
    return parseWorkerPath('pdf-text-worker.mjs', cwd);
}

/**
 * `slot`: the parse slot the caller holds (`withParseSlot`, the whole upload's read in `parse.ts`), so the copy below is
 * made only once a slot is held, never by a read still waiting for one; without it, a slot is taken here first.
 */
export async function readPdfText(bytes: Uint8Array, limits: PdfTextLimits = PDF_TEXT_LIMITS, slot?: ParseSlot): Promise<PdfTextResult> {
    if (slot === undefined) {
        try {
            return await withParseSlot(limits.timeoutMs, (own) => readPdfText(bytes, limits, own));
        } catch (err) {
            if (err instanceof ParseSlotRefusal) return { ok: false, reason: err.reason === 'BUSY' ? 'SOURCE_READER_BUSY' : 'SOURCE_PARSE_TIMEOUT' };
            throw err;
        }
    }
    // One copy, MOVED to the worker (never copied a second time on its way there). A NEW buffer: a Buffer's `slice` is
    // a view of its memory, and moving that would take the caller's bytes (and a pooled buffer's neighbours) with it.
    const copy = new Uint8Array(bytes);
    const outcome = await runParseWorker(pdfWorkerPath(), { bytes: copy, maxPages: limits.maxPages, maxChars: limits.maxChars }, limits, [copy.buffer], slot);
    if (outcome.kind === 'BUSY') return { ok: false, reason: 'SOURCE_READER_BUSY' };
    if (outcome.kind === 'TIMEOUT') return { ok: false, reason: 'SOURCE_PARSE_TIMEOUT' };
    if (outcome.kind === 'MEMORY') return { ok: false, reason: 'SOURCE_TOO_LONG' };
    if (outcome.kind === 'FAILED') return { ok: false, reason: 'SOURCE_PARSE_FAILED' };
    const msg = outcome.message as { ok?: unknown; pages?: unknown; reason?: unknown } | null;
    if (msg?.ok === true && Array.isArray(msg.pages) && msg.pages.every((p) => typeof p === 'string')) return { ok: true, pages: msg.pages as string[] };
    if (msg?.reason === 'SOURCE_ENCRYPTED' || msg?.reason === 'SOURCE_TOO_LONG') return { ok: false, reason: msg.reason };
    return { ok: false, reason: 'SOURCE_PARSE_FAILED' };
}
