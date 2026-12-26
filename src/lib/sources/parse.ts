/**
 * READING AN UPLOAD (Phase 4.0, D26): what it is, and its text as blocks.
 *
 * THE FORMAT IS SNIFFED FROM THE BYTES, the file name only telling Markdown
 * from plain text (both are text). In this order, so no text and no archive
 * that merely MENTIONS `%PDF-` near its start is handed to the PDF reader:
 *
 *   a ZIP's magic at byte 0        a DOCX or an EPUB (below), or `SOURCE_TYPE`
 *   `%PDF-` at byte 0              PDF
 *   valid UTF-8 with no NUL        Markdown (`.md`, `.markdown`) or plain text
 *   `%PDF-` in the first KiB of    PDF (a header behind a few bytes of junk, as
 *   bytes that are not text        readers accept)
 *
 *   PDF                            its text layer, in a bounded worker
 *                                  thread (`pdf-text.ts`). No text layer is
 *                                  refused `SOURCE_NO_TEXT_LAYER` (no OCR, D26).
 *   a ZIP holding `word/document.xml`  DOCX: through mammoth (BSD-2-Clause), as
 *                                  inflect-compliance reads Word.
 *   a ZIP whose `mimetype` is `application/epub+zip`   EPUB: the OPF's spine,
 *                                  each XHTML document through the HTML block
 *                                  reader, a chapter break between documents.
 *
 * Anything else is refused `SOURCE_TYPE`.
 *
 * BOUNDS. A ZIP is read ONLY through `readZipPaced` (`readZip`'s counts, sizes,
 * ratio, names, the local header against the central directory: a zip bomb is
 * refused `SOURCE_ARCHIVE_REFUSED`). EVERY entry of a DOCX or an EPUB — whatever its
 * name, since mammoth follows the package's relationships to a part of any
 * name — is refused when it declares an entity (`<!ENTITY`, a parameter entity
 * included: entity expansion is how a small XML file becomes a huge one), in
 * UTF-8 or UTF-16, `SOURCE_XML_REFUSED`; a DOCX entry whose DOCTYPE has an
 * internal subset or names an external DTD (no Word part has either), or that
 * holds a second DOCTYPE (well-formed XML holds one at most), is refused the
 * same. Mammoth is handed the ENTRIES `readZipPaced` accepted and this scan
 * passed, moved to its worker as its package (never an archive rebuilt for it),
 * so it reads nothing that was not checked, and it never inlines an
 * image (a photo is not text, and as a data URI it would count against the
 * text bound). Mammoth and the PDF reader each run in a bounded worker thread
 * (`parse-worker.ts`: a deadline, a heap limit, the worker's memory watched,
 * one at a time), never on the request's thread; the other readers are bounded
 * by their input, which these limits bound. A text past
 * `SOURCE_TEXT_MAX_CHARS`, or a document of more than `SOURCE_BLOCKS_MAX`
 * blocks, is refused `SOURCE_TOO_LONG`.
 *
 * THE REQUEST'S THREAD. The whole read of an upload holds a parse slot
 * (`withParseSlot`), taken before anything is inflated, copied or decoded, so
 * at most `PARSE_WORKERS_MAX` PDF, DOCX or EPUB uploads are decoded in the
 * process at once; a further `PARSE_WAITING_MAX` wait holding nothing but their
 * bytes, and one more is refused at once with a 429 `SOURCE_READER_BUSY`. A
 * plain text or Markdown read takes a slot of its own small pool
 * (`TEXT_READS_MAX`), never one behind those (the A-40 review). An archive is
 * inflated off this thread or a slice at a time (`readZipPaced`), and scanned a
 * `SCAN_SLICE_BYTES` slice at a time by native string searches, with no copy of
 * an entry made for the scan beyond a slice (the A-41 review: the scan's
 * lower-cased copies and its NUL strip were 1.5 s of one synchronous span). A
 * document's blocks (an EPUB's XHTML, a text's
 * lines, the HTML mammoth hands back, a PDF's pages) are read in slices of
 * `BLOCK_SLICE_CHARS`, the event loop turning between them, and counted as they
 * are read. Each upload is admitted before its route reads it
 * (`upload-admission.ts`: one a workspace, a few a process, its bytes charged).
 */
import { Parser } from 'htmlparser2';
import { readZipPaced, ZipRefusal, type ZipLimits } from '@/lib/archive/zip';
import { htmlNestingWithin } from '@/lib/security/html-nesting';
import { BLOCK_TEXT_PIECE_CHARS, HtmlBlockReader, HtmlNestingTooDeep, TextBlockReader, type DocBlock } from './document';
import { DOCX_TEXT_LIMITS, readDocxHtml, type DocxHtmlResult } from './docx-text';
import { ParseSlotRefusal, withParseSlot, type ParseSlot, type ParseSlotPool } from './parse-worker';
import { PDF_TEXT_LIMITS, readPdfText, type PdfTextResult } from './pdf-text';
import { sourceReaderBusy } from './upload-admission';
import { SOURCE_TEXT_MAX_CHARS, type SourceFormat, type SourceRefusalReason } from './vocabulary';

export class SourceRefusal extends Error {
    constructor(
        readonly reason: SourceRefusalReason,
        /** A sub-reason the reason carries (the ZIP refusal's code), never text from the file. */
        readonly detail?: string,
    ) {
        super(`source refused: ${reason}`);
        this.name = 'SourceRefusal';
    }
}

/** The ZIP bounds a DOCX or an EPUB is read under. */
export const SOURCE_ZIP_LIMITS: ZipLimits = { maxEntries: 4_000, maxEntryBytes: 48 * 1024 * 1024, maxTotalBytes: 96 * 1024 * 1024, maxRatio: 60 };

/** EPUB spine documents read at most. */
export const EPUB_SPINE_MAX = 2_000;
/**
 * Blocks a source may hold, at most, refused `SOURCE_TOO_LONG` past it as they are read. A long novel is a few tens
 * of thousands of paragraphs (150,000 words of dialogue at ten words a paragraph is 15,000); 1.2 million empty-ish
 * paragraphs in a 5 MB EPUB held the request's thread for seconds before anything could refuse them (the A-40 review).
 */
export const SOURCE_BLOCKS_MAX = 200_000;
/**
 * How much of a document is read between two turns of the event loop: an HTML slice of this many characters, or text
 * lines up to it. Reading the blocks of a long document is the request's thread's own work (the readers in the bounded
 * worker hand back HTML or pages, and an EPUB's or a text's blocks are read here), so it is read in slices, never in
 * one go: a slice of tiny paragraphs is tens of milliseconds.
 */
export const BLOCK_SLICE_CHARS = 64 * 1024;
/**
 * One read of an upload: the wait for a parse slot and the reading, under the readers' own deadline (`withParseSlot`).
 */
export const PARSE_DEADLINE_MS = Math.max(DOCX_TEXT_LIMITS.timeoutMs, PDF_TEXT_LIMITS.timeoutMs);
/** What a `SOURCE_READER_BUSY` 429 tells the client to wait (`upload-admission.ts` refuses with the same). */
export { READER_BUSY_RETRY_AFTER_SECONDS } from './upload-admission';
/**
 * The EPUB's container and package (OPF) documents, at most: a real OPF of `EPUB_SPINE_MAX` documents is
 * well under a megabyte, and every element of it is collected, so a 40 MB one would be half a gigabyte of
 * objects and seconds on the request's thread before the spine's own bound could refuse it.
 */
export const EPUB_PACKAGE_MAX_BYTES = 4 * 1024 * 1024;

export interface ParsedSource {
    format: SourceFormat;
    blocks: DocBlock[];
}

export interface ParseDeps {
    /** The PDF reader (tests: a fake; omitted: the bounded worker). */
    readPdf?: (bytes: Uint8Array) => Promise<PdfTextResult>;
    /**
     * The DOCX reader over the checked entries (tests: a fake; omitted: mammoth in the bounded worker). It takes what it
     * needs of them before its first `await`, as the real reader does (it moves them to its worker): the map is cleared
     * as soon as the call returns.
     */
    readDocx?: (entries: ReadonlyMap<string, Uint8Array>) => Promise<DocxHtmlResult>;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

function startsWith(bytes: Uint8Array, magic: readonly number[]): boolean {
    return magic.every((b, i) => bytes[i] === b);
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

/** `%PDF-` somewhere in the first KiB (a header behind junk): asked only of bytes that are neither a ZIP nor text. */
function hasPdfHeaderNearStart(bytes: Uint8Array): boolean {
    const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 1024)).toString('latin1');
    return head.includes('%PDF-');
}

function decodeUtf8(bytes: Uint8Array): string | null {
    try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        return text.includes('\u0000') ? null : text.replace(/^﻿/, '');
    } catch {
        return null;
    }
}

function textOfEntry(entries: ReadonlyMap<string, Uint8Array>, name: string): string | null {
    const raw = entries.get(name);
    return raw ? decodeUtf8(raw) : null;
}

/** How far past `<!DOCTYPE` its declaration is read for an internal subset or an external identifier. */
const DOCTYPE_WINDOW = 1_024;
/** Bytes of an archive's entries scanned between two turns of the event loop. */
export const SCAN_SLICE_BYTES = 1024 * 1024;

const ENTITY_MARK = '<!entity';
const DOCTYPE_MARK = '<!doctype';
/** What a reading keeps of a slice for the next: one character short of the longer marker, so no match is lost at a cut. */
const SCAN_CARRY = DOCTYPE_MARK.length - 1;

/**
 * A DOCTYPE with an internal subset (`[`) or an external DTD (`SYSTEM` / `PUBLIC`) in the window after the first
 * `<!DOCTYPE` (Latin-1, lower case); `<!DOCTYPE html>` alone is neither. Only the FIRST declaration is read: well-formed
 * XML holds at most one (and no Word part holds even one), so a second is refused rather than read (A-41).
 */
function windowDeclaresDtd(window: string): boolean {
    const end = window.indexOf('>');
    const decl = end >= 0 ? window.slice(0, end) : window;
    return decl.includes('[') || /\b(?:system|public)\b/.test(decl);
}

/** The scan's work, counted (tests only): slices read, native searches made, bytes converted. */
const scanWork = { slices: 0, searches: 0, bytes: 0 };

/** @internal test-only: the entity scan's work since the last call, and reset. */
export function _takeEntityScanWork(): { slices: number; searches: number; bytes: number } {
    const work = { ...scanWork };
    scanWork.slices = scanWork.searches = scanWork.bytes = 0;
    return work;
}

/**
 * One reading of an entry (as it is, or with its NULs skipped), fed a slice at a time: the markers are searched for in
 * each slice's text with the last `SCAN_CARRY` characters of the reading before it, so a marker cut by a slice is found
 * whole, and never twice (no marker fits in the carry).
 */
class ScanReading {
    private carry = '';
    private doctypes = 0;
    private window: string | null = null;

    constructor(
        private readonly entities: boolean,
        private readonly dtd: boolean,
    ) {}

    feed(text: string): void {
        const seen = this.carry + text;
        if (this.window !== null && this.window.length < DOCTYPE_WINDOW) this.window += text.slice(0, DOCTYPE_WINDOW - this.window.length);
        if (this.entities) {
            scanWork.searches++;
            if (seen.includes(ENTITY_MARK)) throw new SourceRefusal('SOURCE_XML_REFUSED');
        }
        if (this.dtd) {
            for (let at = seen.indexOf(DOCTYPE_MARK); at >= 0; at = seen.indexOf(DOCTYPE_MARK, at + DOCTYPE_MARK.length)) {
                scanWork.searches++;
                if (++this.doctypes > 1) throw new SourceRefusal('SOURCE_XML_REFUSED');
                this.window = seen.slice(at + DOCTYPE_MARK.length, at + DOCTYPE_MARK.length + DOCTYPE_WINDOW);
            }
            scanWork.searches++;
        }
        this.carry = seen.length > SCAN_CARRY ? seen.slice(seen.length - SCAN_CARRY) : seen;
    }

    finish(): void {
        if (this.doctypes === 1 && this.window !== null && windowDeclaresDtd(this.window)) throw new SourceRefusal('SOURCE_XML_REFUSED');
    }
}

/**
 * Refuse an archive any entry of which declares an XML entity (or, with `dtd`, carries a DOCTYPE with an internal
 * subset or an external DTD, or a second DOCTYPE). Every entry, whatever its name: a reader that follows the package's
 * relationships parses a part of any name as XML.
 *
 * The markers are found in the bytes themselves, read as Latin-1 would read them (so whatever the encoding claims),
 * case-folded, both as they are and with their NULs skipped (a UTF-16 document's ASCII markup reads as ASCII that way):
 * an entity marker found as the bytes are is found with the NULs skipped too, so that reading alone answers it, and the
 * DOCTYPE rule is judged on each reading, from the `DOCTYPE_WINDOW` characters of that reading after its first match.
 *
 * A slice of at most `SCAN_SLICE_BYTES` at a time, the event loop turning between them (the A-41 review: two 40 MiB
 * entries' whole Latin-1 strings, their lower-cased copies and a NUL strip held the request's thread for 1.5 s), and
 * every step of a slice is native: its Latin-1 string, its lower case, its NULs dropped and a search for each marker
 * (the second round: a byte-by-byte machine that read every `<` in JavaScript took seven seconds of this thread over
 * two 40 MiB entries of `<a`, a 7.5 MB upload). So the work is a few passes over each byte however dense the markup,
 * counted by `_takeEntityScanWork` (tests/unit/sources/parse.test.ts), and no copy of an entry larger than a slice is
 * made.
 */
async function assertNoEntityDeclarations(entries: ReadonlyMap<string, Uint8Array>, refuse: { dtd: boolean }, turn: () => Promise<void>): Promise<void> {
    let untilTurn = SCAN_SLICE_BYTES;
    for (const entry of entries.values()) {
        const asIs = new ScanReading(false, refuse.dtd);
        const nulsSkipped = new ScanReading(true, refuse.dtd);
        for (let at = 0; at < entry.byteLength; ) {
            const take = Math.min(untilTurn, entry.byteLength - at);
            const text = Buffer.from(entry.buffer, entry.byteOffset + at, take).toString('latin1').toLowerCase();
            scanWork.slices++;
            scanWork.bytes += take;
            if (refuse.dtd) asIs.feed(text);
            nulsSkipped.feed(text.includes('\u0000') ? text.replaceAll('\u0000', '') : text);
            at += take;
            untilTurn -= take;
            if (untilTurn <= 0) {
                untilTurn = SCAN_SLICE_BYTES;
                await turn();
            }
        }
        asIs.finish();
        nulsSkipped.finish();
    }
}

function assertTextBound(text: string): void {
    if (text.length > SOURCE_TEXT_MAX_CHARS) throw new SourceRefusal('SOURCE_TOO_LONG');
}

/** The reader is busy: every slot of its pool held and its waiting places taken. A 429 with `Retry-After`, never a 400. */
function readerBusy(): Error {
    return sourceReaderBusy();
}

/** A reader's refusal, the busy one as the 429 it is. */
function readerRefusal(reason: SourceRefusalReason): Error {
    return reason === 'SOURCE_READER_BUSY' ? readerBusy() : new SourceRefusal(reason);
}

/**
 * Paces this thread's reading of a long document: after every `BLOCK_SLICE_CHARS` characters read, across every slice,
 * page and spine document of one upload, the event loop turns once, so no request waits behind the read for long.
 */
class Pacer {
    private since = 0;

    async spent(chars: number): Promise<void> {
        if (this.due(chars)) await this.turn();
    }

    /** Count `chars` read: true when the event loop is due its turn (`turn`), with no await for a read that is not. */
    due(chars: number): boolean {
        this.since += chars;
        return this.since >= BLOCK_SLICE_CHARS;
    }

    async turn(): Promise<void> {
        this.since = 0;
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
}

/**
 * A document's markup nested past `HTML_NESTING_MAX` is refused (audit A-113): htmlparser2's parse is quadratic in
 * depth, and these parses run on the request's thread. The HTML block reader stops at the bound itself
 * (`HtmlNestingTooDeep`); an XML document is checked before it is parsed.
 */
const NESTING_TOO_DEEP = 'NESTING_TOO_DEEP';

/** The blocks read so far, refused past `SOURCE_BLOCKS_MAX`. */
function assertBlockBound(count: number): void {
    if (count > SOURCE_BLOCKS_MAX) throw new SourceRefusal('SOURCE_TOO_LONG');
}

/**
 * An HTML document's blocks, read a `BLOCK_SLICE_CHARS` slice at a time under `pacer`, and refused past
 * `SOURCE_BLOCKS_MAX` (counting `before`, the blocks already read from earlier documents of the upload) and past
 * `HTML_NESTING_MAX` open elements (`NESTING_TOO_DEEP`).
 */
async function htmlBlocksInSlices(html: string, before: number, pacer: Pacer): Promise<DocBlock[]> {
    const reader = new HtmlBlockReader();
    try {
        for (let at = 0; at < html.length; at += BLOCK_SLICE_CHARS) {
            const slice = html.slice(at, at + BLOCK_SLICE_CHARS);
            reader.write(slice);
            assertBlockBound(before + reader.count);
            await pacer.spent(slice.length);
        }
        const blocks = reader.end();
        assertBlockBound(before + blocks.length);
        return blocks;
    } catch (err) {
        if (err instanceof HtmlNestingTooDeep) throw new SourceRefusal('SOURCE_PARSE_FAILED', NESTING_TOO_DEEP);
        throw err;
    }
}

/**
 * A plain text's (or Markdown's) blocks, read a line at a time under `pacer` (the event loop turning every
 * `BLOCK_SLICE_CHARS` read), and refused past `SOURCE_BLOCKS_MAX` (counting `before`). A line ends at `\n`, `\r\n` or
 * a lone `\r`, found by native searches from where the last line ended, so the text is never rewritten or split whole
 * first; a line longer than `BLOCK_TEXT_PIECE_CHARS` is read a piece at a time (`TextBlockReader.readLine`), with the
 * pacer between its pieces, so no line or paragraph, however long, is one step (the final review).
 */
async function textBlocksInSlices(text: string, markdown: boolean, before: number, pacer: Pacer): Promise<DocBlock[]> {
    const reader = new TextBlockReader(markdown);
    // The next `\n` and `\r` at or after `at` (-1: none left), each searched for again only once passed.
    let lf = -2;
    let cr = -2;
    for (let at = 0; at <= text.length; ) {
        if (lf !== -1 && lf < at) lf = text.indexOf('\n', at);
        if (cr !== -1 && cr < at) cr = text.indexOf('\r', at);
        const end = lf === -1 ? (cr === -1 ? text.length : cr) : cr === -1 ? lf : Math.min(lf, cr);
        const line = text.slice(at, end);
        if (line.length <= BLOCK_TEXT_PIECE_CHARS) {
            reader.line(line);
            if (pacer.due(line.length + 1)) await pacer.turn();
        } else {
            for (const read of reader.readLine(line)) if (pacer.due(read)) await pacer.turn();
        }
        assertBlockBound(before + reader.count);
        at = end + (text.charCodeAt(end) === 13 && text.charCodeAt(end + 1) === 10 ? 2 : 1);
    }
    const blocks = reader.end();
    assertBlockBound(before + blocks.length);
    return blocks;
}

async function readZipOrRefuse(bytes: Uint8Array, turn: () => Promise<void>): Promise<Map<string, Uint8Array>> {
    try {
        return await readZipPaced(bytes, SOURCE_ZIP_LIMITS, turn);
    } catch (err) {
        if (err instanceof ZipRefusal) throw new SourceRefusal('SOURCE_ARCHIVE_REFUSED', err.reason);
        throw err;
    }
}


const XML_ELEMENTS_PARSE = { xmlMode: true, decodeEntities: true } as const;

/** An XML document's elements, read with htmlparser2 in XML mode: (name, attributes) in document order. */
function xmlElements(xml: string): Array<{ name: string; attrs: Record<string, string> }> {
    if (!htmlNestingWithin(xml, XML_ELEMENTS_PARSE)) throw new SourceRefusal('SOURCE_PARSE_FAILED', NESTING_TOO_DEEP);
    const out: Array<{ name: string; attrs: Record<string, string> }> = [];
    const parser = new Parser({ onopentag: (name, attrs) => out.push({ name: name.toLowerCase(), attrs }) }, XML_ELEMENTS_PARSE);
    parser.parseComplete(xml);
    return out;
}

/** A path inside the archive, resolved against a directory (no escape above the root). */
export function resolveZipPath(dir: string, href: string): string | null {
    const clean = decodeURIComponentSafe(href.split('#')[0]);
    if (clean === null || clean === '' || clean.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(clean)) return null;
    const segments = dir === '' ? [] : dir.split('/');
    for (const seg of clean.split('/')) {
        if (seg === '' || seg === '.') continue;
        if (seg === '..') {
            if (segments.length === 0) return null;
            segments.pop();
        } else segments.push(seg);
    }
    return segments.join('/');
}

function decodeURIComponentSafe(s: string): string | null {
    try {
        return decodeURIComponent(s);
    } catch {
        return null;
    }
}

async function parseDocx(entries: Map<string, Uint8Array>, deps: ParseDeps, slot: ParseSlot, pacer: Pacer): Promise<DocBlock[]> {
    await assertNoEntityDeclarations(entries, { dtd: true }, nextTurn);
    // Mammoth reads the checked entries themselves, in the bounded worker (`docx-text.ts`), never on this thread and never
    // through an archive rebuilt for it (the A-42 review). They are MOVED to the worker, so the web process holds none of
    // them while mammoth reads (A-40, and the review of the budget: a cleared map left them to a collection nothing
    // forced, beside the worker); the map is cleared after, so nothing here reads a moved entry.
    const read = deps.readDocx ? deps.readDocx(entries) : readDocxHtml(entries, DOCX_TEXT_LIMITS, { transfer: true, slot });
    entries.clear();
    const result = await read;
    if (!result.ok) throw readerRefusal(result.reason);
    assertTextBound(result.html);
    return htmlBlocksInSlices(result.html, 0, pacer);
}

/** The container or the OPF as text, refused past `EPUB_PACKAGE_MAX_BYTES` before anything parses it. */
function packageText(entries: ReadonlyMap<string, Uint8Array>, name: string): string | null {
    const raw = entries.get(name);
    if (raw && raw.byteLength > EPUB_PACKAGE_MAX_BYTES) throw new SourceRefusal('SOURCE_TOO_LONG');
    return textOfEntry(entries, name);
}

async function parseEpub(entries: Map<string, Uint8Array>, pacer: Pacer): Promise<DocBlock[]> {
    // An EPUB 2 document carries the XHTML DOCTYPE as a matter of course; its markup is read by htmlparser2, which never fetches or expands one.
    await assertNoEntityDeclarations(entries, { dtd: false }, nextTurn);
    const container = packageText(entries, 'META-INF/container.xml');
    if (container === null) throw new SourceRefusal('SOURCE_PARSE_FAILED');
    const rootfile = xmlElements(container).find((e) => e.name === 'rootfile' && typeof e.attrs['full-path'] === 'string');
    const opfPath = rootfile ? resolveZipPath('', rootfile.attrs['full-path']) : null;
    const opf = opfPath ? packageText(entries, opfPath) : null;
    if (opf === null || opfPath === null) throw new SourceRefusal('SOURCE_PARSE_FAILED');
    const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
    const elements = xmlElements(opf);
    const manifest = new Map<string, { href: string; type: string }>();
    for (const e of elements) {
        if (e.name === 'item' && e.attrs.id && e.attrs.href) manifest.set(e.attrs.id, { href: e.attrs.href, type: (e.attrs['media-type'] ?? '').toLowerCase() });
    }
    const spine = elements.filter((e) => e.name === 'itemref' && e.attrs.idref).map((e) => e.attrs.idref);
    if (spine.length === 0 || spine.length > EPUB_SPINE_MAX) throw new SourceRefusal(spine.length === 0 ? 'SOURCE_PARSE_FAILED' : 'SOURCE_TOO_LONG');
    const blocks: DocBlock[] = [];
    let chars = 0;
    for (const idref of spine) {
        const item = manifest.get(idref);
        if (!item || !(item.type.includes('html') || /\.x?html?$/i.test(item.href))) continue;
        const path = resolveZipPath(opfDir, item.href);
        const xhtml = path ? textOfEntry(entries, path) : null;
        if (xhtml === null) continue;
        chars += xhtml.length;
        if (chars > SOURCE_TEXT_MAX_CHARS * 2) throw new SourceRefusal('SOURCE_TOO_LONG');
        // In slices, the event loop turning between them, and the blocks bounded as they are read (the A-40 review: an
        // EPUB of tiny paragraphs held the request's thread for seconds here).
        const doc = await htmlBlocksInSlices(xhtml, blocks.length, pacer);
        if (doc.length === 0) continue;
        if (blocks.length > 0) blocks.push({ kind: 'break', strength: 'chapter' });
        for (const b of doc) blocks.push(b);
    }
    return blocks;
}

async function parsePdf(bytes: Uint8Array, deps: ParseDeps, slot: ParseSlot, pacer: Pacer): Promise<DocBlock[]> {
    // The bytes are copied for the worker only now, with the slot held (`readPdfText`): never by a read still waiting.
    const result = await (deps.readPdf ? deps.readPdf(bytes) : readPdfText(bytes, PDF_TEXT_LIMITS, slot));
    if (!result.ok) throw readerRefusal(result.reason);
    const visible = result.pages.reduce((n, p) => n + p.replace(/\s/g, '').length, 0);
    // No OCR (D26): a scanned PDF's pages are images, and their text layer is empty.
    if (visible < 10) throw new SourceRefusal('SOURCE_NO_TEXT_LAYER');
    const blocks: DocBlock[] = [];
    for (const page of result.pages) for (const b of await textBlocksInSlices(page, false, blocks.length, pacer)) blocks.push(b);
    return blocks;
}

/** The event loop's next turn. */
function nextTurn(): Promise<void> {
    return new Promise<void>((resolve) => setImmediate(resolve));
}

/**
 * Which reader an upload goes to, from its first bytes alone, before any slot is taken: a ZIP or a PDF (the worker's
 * pool), or text (the text pool; a PDF header behind junk in bytes that are not text is found there and moved).
 */
function readerOf(bytes: Uint8Array): 'ARCHIVE' | 'PDF' | 'TEXT' {
    if (startsWith(bytes, ZIP_MAGIC)) return 'ARCHIVE';
    if (startsWith(bytes, PDF_MAGIC)) return 'PDF';
    return 'TEXT';
}

/** A text upload's format: the name tells Markdown from plain text. */
function textFormatOf(filename: string): 'MARKDOWN' | 'TXT' {
    return /\.(?:md|markdown)$/i.test(filename.trim()) ? 'MARKDOWN' : 'TXT';
}

/** What the upload is, as `parseSource` decides it (sniffed from its bytes; the name tells Markdown from text). Throws `SourceRefusal`. */
export async function sniffFormat(bytes: Uint8Array, filename: string): Promise<{ format: SourceFormat }> {
    if (bytes.byteLength === 0) throw new SourceRefusal('SOURCE_EMPTY');
    const reader = readerOf(bytes);
    if (reader === 'ARCHIVE') return { format: archiveFormat(await readZipOrRefuse(bytes, nextTurn)) };
    if (reader === 'PDF') return { format: 'PDF' };
    if (decodeUtf8(bytes) !== null) return { format: textFormatOf(filename) };
    if (hasPdfHeaderNearStart(bytes)) return { format: 'PDF' };
    throw new SourceRefusal('SOURCE_TYPE');
}

/** An archive's format, from its entries. Throws `SourceRefusal`. */
function archiveFormat(entries: ReadonlyMap<string, Uint8Array>): 'EPUB' | 'DOCX' {
    const mimetype = textOfEntry(entries, 'mimetype');
    if (mimetype !== null && mimetype.trim() === 'application/epub+zip') return 'EPUB';
    if (entries.has('word/document.xml') && entries.has('[Content_Types].xml')) return 'DOCX';
    throw new SourceRefusal('SOURCE_TYPE');
}

/**
 * Read an upload into blocks. Throws `SourceRefusal` (the reasons in the header), or a 429 `SOURCE_READER_BUSY`
 * (`RateLimitedError`, with `Retry-After`) when every slot of its pool is held and its waiting places are taken.
 *
 * The WHOLE read holds a parse slot (`withParseSlot`), taken before anything is inflated, copied or decoded: a ZIP's
 * entries, a PDF's copy for its worker and a document's blocks exist for at most `PARSE_WORKERS_MAX` uploads at once,
 * and a waiting upload holds nothing but its own bytes (the A-40 review: with the slot taken only by the worker, eight
 * waiting DOCX uploads held their inflated archives and took the web process up 832 MB). A text or Markdown read takes
 * a slot of the text pool instead, never queued behind those. One deadline (`PARSE_DEADLINE_MS`) covers the wait and the
 * read; past it, `SOURCE_PARSE_TIMEOUT`.
 */
export async function parseSource(bytes: Uint8Array, filename: string, deps: ParseDeps = {}): Promise<ParsedSource> {
    if (bytes.byteLength === 0) throw new SourceRefusal('SOURCE_EMPTY');
    const reader = readerOf(bytes);
    if (reader === 'TEXT') {
        const text = await holdingSlot('TEXT', () => readText(bytes, filename));
        if (text !== null) return text;
        // Not text: a PDF header behind a few bytes of junk, as readers accept, or nothing this product reads.
        if (!hasPdfHeaderNearStart(bytes)) throw new SourceRefusal('SOURCE_TYPE');
    }
    return holdingSlot('WORKER', (slot) => (reader === 'ARCHIVE' ? readArchive(bytes, deps, slot) : readPdf(bytes, deps, slot)));
}

async function holdingSlot<T>(pool: ParseSlotPool, read: (slot: ParseSlot) => Promise<T>): Promise<T> {
    try {
        return await withParseSlot(PARSE_DEADLINE_MS, read, pool);
    } catch (err) {
        if (err instanceof ParseSlotRefusal) throw err.reason === 'BUSY' ? readerBusy() : new SourceRefusal('SOURCE_PARSE_TIMEOUT');
        throw err;
    }
}

/** A text or Markdown upload's blocks, or null when its bytes are not UTF-8 text. */
async function readText(bytes: Uint8Array, filename: string): Promise<ParsedSource | null> {
    const text = decodeUtf8(bytes);
    if (text === null) return null;
    const format = textFormatOf(filename);
    assertTextBound(text);
    return finished(format, await textBlocksInSlices(text, format === 'MARKDOWN', 0, new Pacer()));
}

async function readArchive(bytes: Uint8Array, deps: ParseDeps, slot: ParseSlot): Promise<ParsedSource> {
    const entries = await readZipOrRefuse(bytes, nextTurn);
    const format = archiveFormat(entries);
    const pacer = new Pacer();
    return finished(format, format === 'DOCX' ? await parseDocx(entries, deps, slot, pacer) : await parseEpub(entries, pacer));
}

async function readPdf(bytes: Uint8Array, deps: ParseDeps, slot: ParseSlot): Promise<ParsedSource> {
    return finished('PDF', await parsePdf(bytes, deps, slot, new Pacer()));
}

function finished(format: SourceFormat, blocks: DocBlock[]): ParsedSource {
    const chars = blocks.reduce((n, b) => n + (b.kind === 'break' ? 0 : b.text.length), 0);
    if (chars === 0) throw new SourceRefusal(format === 'PDF' ? 'SOURCE_NO_TEXT_LAYER' : 'SOURCE_EMPTY');
    if (chars > SOURCE_TEXT_MAX_CHARS) throw new SourceRefusal('SOURCE_TOO_LONG');
    return { format, blocks };
}
