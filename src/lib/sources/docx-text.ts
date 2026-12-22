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
import { parseWorkerPath, runParseWorker, type ParseWorkerLimits } from './parse-worker';

export interface DocxTextLimits extends ParseWorkerLimits {
    /** HTML characters returned at most. */
    maxChars: number;
}

/**
 * The DOCX reader's bounds. Its memory is the web container's (A-40), so it is sized to fit there, not on its own: a
 * 150,000-word manuscript in Word's markup (3.7 MB of document.xml) peaked at about 170 MB of heap and external memory,
 * and twice that markup at about 265 MB. Nothing it allocates grows by doubling (the archive is handed over whole and
 * sized by `readZip`; mammoth's DOM is heap, read at interrupt points), so a worker stopped at its bound holds little
 * more than it. The heap's own cap is the same bound, so it never stands above what the parent watches.
 */
export const DOCX_TEXT_LIMITS: DocxTextLimits = { timeoutMs: 30_000, heapMb: 288, memoryMb: 288, maxChars: 12_000_000 };

export type DocxHtmlResult = { ok: true; html: string } | { ok: false; reason: 'SOURCE_PARSE_FAILED' | 'SOURCE_PARSE_TIMEOUT' | 'SOURCE_TOO_LONG' };

export function docxWorkerPath(cwd: string = process.cwd()): string {
    return parseWorkerPath('docx-text-worker.mjs', cwd);
}

/**
 * `transfer`: the archive is the caller's to give away (it owns its whole buffer and never reads it again), so it is
 * MOVED to the worker; otherwise one copy is (A-40: the web process never holds a second copy while the worker reads).
 */
export async function readDocxHtml(zip: Uint8Array, limits: DocxTextLimits = DOCX_TEXT_LIMITS, options: { transfer?: boolean } = {}): Promise<DocxHtmlResult> {
    const owned = options.transfer === true && zip.byteOffset === 0 && zip.byteLength === zip.buffer.byteLength && Object.prototype.toString.call(zip.buffer) === '[object ArrayBuffer]';
    // A copy is a NEW buffer (`new Uint8Array(view)`): a Buffer's `slice` is a view of its memory, never a copy.
    const bytes = owned ? zip : new Uint8Array(zip);
    const outcome = await runParseWorker(docxWorkerPath(), { bytes, maxChars: limits.maxChars }, limits, [bytes.buffer as ArrayBuffer]);
    if (outcome.kind === 'TIMEOUT') return { ok: false, reason: 'SOURCE_PARSE_TIMEOUT' };
    if (outcome.kind === 'MEMORY') return { ok: false, reason: 'SOURCE_TOO_LONG' };
    if (outcome.kind === 'FAILED') return { ok: false, reason: 'SOURCE_PARSE_FAILED' };
    const msg = outcome.message as { ok?: unknown; html?: unknown; reason?: unknown } | null;
    if (msg?.ok === true && typeof msg.html === 'string' && msg.html.length <= limits.maxChars) return { ok: true, html: msg.html };
    if (msg?.reason === 'SOURCE_TOO_LONG' || (msg?.ok === true && typeof msg.html === 'string')) return { ok: false, reason: 'SOURCE_TOO_LONG' };
    return { ok: false, reason: 'SOURCE_PARSE_FAILED' };
}
