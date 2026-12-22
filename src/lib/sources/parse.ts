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
 * BOUNDS. A ZIP is read ONLY through `readZip` (counts, sizes, ratio, names,
 * the local header against the central directory: a zip bomb is refused
 * `SOURCE_ARCHIVE_REFUSED`). EVERY entry of a DOCX or an EPUB — whatever its
 * name, since mammoth follows the package's relationships to a part of any
 * name — is refused when it declares an entity (`<!ENTITY`, a parameter entity
 * included: entity expansion is how a small XML file becomes a huge one), in
 * UTF-8 or UTF-16, `SOURCE_XML_REFUSED`; a DOCX entry whose DOCTYPE has an
 * internal subset or names an external DTD (no Word part has either), or that
 * holds a second DOCTYPE (well-formed XML holds one at most), is refused the
 * same. Mammoth is handed a ZIP REBUILT from the entries `readZip`
 * accepted, so it reads nothing that was not checked, and it never inlines an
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
 * at most `PARSE_WORKERS_MAX` uploads are decoded in the process at once; a
 * further `PARSE_WAITING_MAX` wait holding nothing but their bytes, and one
 * more is refused at once with a 429 `SOURCE_READER_BUSY`. A document's blocks
 * (an EPUB's XHTML, a text's lines, the HTML mammoth hands back, a PDF's pages)
 * are read in slices of `BLOCK_SLICE_CHARS`, the event loop turning between
 * them, and counted as they are read.
 */
import { Parser } from 'htmlparser2';
import { readZip, writeZip, ZipRefusal, type ZipLimits } from '@/lib/archive/zip';
import { RateLimitedError } from '@/lib/errors/types';
import { htmlNestingWithin } from '@/lib/security/html-nesting';
import { HtmlBlockReader, HtmlNestingTooDeep, normaliseLineBreaks, TextBlockReader, type DocBlock } from './document';
import { DOCX_TEXT_LIMITS, readDocxHtml, type DocxHtmlResult } from './docx-text';
import { ParseSlotRefusal, withParseSlot, type ParseSlot } from './parse-worker';
import { PDF_TEXT_LIMITS, readPdfText, type PdfTextResult } from './pdf-text';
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
/** What a `SOURCE_READER_BUSY` 429 tells the client to wait, in seconds (`Retry-After`): about one read's worth. */
export const READER_BUSY_RETRY_AFTER_SECONDS = 10;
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
    /** The DOCX reader over the rebuilt ZIP (tests: a fake; omitted: mammoth in the bounded worker). */
    readDocx?: (zip: Uint8Array) => Promise<DocxHtmlResult>;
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

/**
 * A DOCTYPE with an internal subset (`[`) or an external DTD (`SYSTEM` / `PUBLIC`); `<!DOCTYPE html>` alone is neither.
 * Scanned with indexOf, never a backtracking pattern. Only the FIRST declaration is read: well-formed XML holds at most
 * one (and no Word part holds even one), so a second is refused rather than read. Reading each was a kilobyte of work
 * per nine bytes of input, seconds of the request's thread for a small archive of entries that repeat it (A-41); this is
 * two forward scans of the entry at most, whatever it holds.
 */
function declaresDtd(lower: string): boolean {
    const at = lower.indexOf('<!doctype');
    if (at < 0) return false;
    if (lower.indexOf('<!doctype', at + 9) >= 0) return true;
    const window = lower.slice(at + 9, at + 9 + DOCTYPE_WINDOW);
    const end = window.indexOf('>');
    const decl = end >= 0 ? window.slice(0, end) : window;
    return decl.includes('[') || /\b(?:system|public)\b/.test(decl);
}

/**
 * Refuse an archive any entry of which declares an XML entity (or, with `dtd`, carries a DOCTYPE with an
 * internal subset or an external DTD). Every entry, whatever its name: a reader that follows the package's
 * relationships parses a part of any name as XML.
 */
function assertNoEntityDeclarations(entries: ReadonlyMap<string, Uint8Array>, refuse: { dtd: boolean }): void {
    for (const data of entries.values()) {
        // Latin-1 keeps every byte one character, so the marker is found whatever the encoding claims;
        // without its NULs, a UTF-16 document's ASCII markup reads as ASCII too.
        const latin1 = Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('latin1').toLowerCase();
        for (const text of latin1.includes('\u0000') ? [latin1, latin1.replace(/\u0000/g, '')] : [latin1]) {
            if (text.includes('<!entity') || (refuse.dtd && declaresDtd(text))) throw new SourceRefusal('SOURCE_XML_REFUSED');
        }
    }
}

function assertTextBound(text: string): void {
    if (text.length > SOURCE_TEXT_MAX_CHARS) throw new SourceRefusal('SOURCE_TOO_LONG');
}

/** The reader is busy: every parse slot held and `PARSE_WAITING_MAX` waiting. A 429 with `Retry-After`, never a 400. */
function readerBusy(): RateLimitedError {
    return new RateLimitedError('The file reader is busy. Try again in a moment.', { reason: 'SOURCE_READER_BUSY', retryAfterSeconds: READER_BUSY_RETRY_AFTER_SECONDS });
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
        this.since += chars;
        if (this.since < BLOCK_SLICE_CHARS) return;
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
 * A plain text's (or Markdown's) blocks, read in slices of whole lines of about `BLOCK_SLICE_CHARS` under `pacer`, and
 * refused past `SOURCE_BLOCKS_MAX` (counting `before`).
 */
async function textBlocksInSlices(text: string, markdown: boolean, before: number, pacer: Pacer): Promise<DocBlock[]> {
    const reader = new TextBlockReader(markdown);
    const normal = normaliseLineBreaks(text);
    for (let at = 0; at <= normal.length; ) {
        const cut = normal.indexOf('\n', Math.min(normal.length, at + BLOCK_SLICE_CHARS));
        const end = cut < 0 ? normal.length : cut;
        for (const line of normal.slice(at, end).split('\n')) reader.line(line);
        assertBlockBound(before + reader.count);
        await pacer.spent(end - at + 1);
        at = end + 1;
    }
    const blocks = reader.end();
    assertBlockBound(before + blocks.length);
    return blocks;
}

function readZipOrRefuse(bytes: Uint8Array): Map<string, Uint8Array> {
    try {
        return readZip(bytes, SOURCE_ZIP_LIMITS);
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
    assertNoEntityDeclarations(entries, { dtd: true });
    // Mammoth reads the ZIP rebuilt from what `readZip` accepted, in the bounded worker (`docx-text.ts`), never on this thread.
    // Rebuilt STORED: deflating it again was the request's thread held for seconds, for an archive nobody keeps (A-42).
    const zip = writeZip(entries, { store: true });
    // The entries are in the archive now: let them go before the worker runs, and hand the archive itself over rather
    // than a copy of it, so the web process holds neither while mammoth reads (A-40).
    entries.clear();
    const result = await (deps.readDocx ? deps.readDocx(zip) : readDocxHtml(zip, DOCX_TEXT_LIMITS, { transfer: true, slot }));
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
    assertNoEntityDeclarations(entries, { dtd: false });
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

/** What the upload is (sniffed from its bytes; the name tells Markdown from text). Throws `SourceRefusal`. */
export function sniffFormat(bytes: Uint8Array, filename: string): { format: SourceFormat; entries?: Map<string, Uint8Array>; text?: string } {
    if (bytes.byteLength === 0) throw new SourceRefusal('SOURCE_EMPTY');
    if (startsWith(bytes, ZIP_MAGIC)) {
        const entries = readZipOrRefuse(bytes);
        const mimetype = textOfEntry(entries, 'mimetype');
        if (mimetype !== null && mimetype.trim() === 'application/epub+zip') return { format: 'EPUB', entries };
        if (entries.has('word/document.xml') && entries.has('[Content_Types].xml')) return { format: 'DOCX', entries };
        throw new SourceRefusal('SOURCE_TYPE');
    }
    if (startsWith(bytes, PDF_MAGIC)) return { format: 'PDF' };
    const text = decodeUtf8(bytes);
    if (text !== null) return { format: /\.(?:md|markdown)$/i.test(filename.trim()) ? 'MARKDOWN' : 'TXT', text };
    if (hasPdfHeaderNearStart(bytes)) return { format: 'PDF' };
    throw new SourceRefusal('SOURCE_TYPE');
}

/**
 * Read an upload into blocks. Throws `SourceRefusal` (the reasons in the header), or a 429 `SOURCE_READER_BUSY`
 * (`RateLimitedError`, with `Retry-After`) when every parse slot is held and `PARSE_WAITING_MAX` reads wait already.
 *
 * The WHOLE read holds a parse slot (`withParseSlot`), taken before anything is inflated, copied or decoded: a ZIP's
 * entries, its rebuilt archive, a PDF's copy for its worker and a document's blocks exist for at most
 * `PARSE_WORKERS_MAX` uploads at once, and a waiting upload holds nothing but its own bytes (the A-40 review: with the
 * slot taken only by the worker, eight waiting DOCX uploads held their inflated archives and took the web process up
 * 832 MB). One deadline (`PARSE_DEADLINE_MS`) covers the wait and the read; past it, `SOURCE_PARSE_TIMEOUT`.
 */
export async function parseSource(bytes: Uint8Array, filename: string, deps: ParseDeps = {}): Promise<ParsedSource> {
    try {
        return await withParseSlot(PARSE_DEADLINE_MS, (slot) => parseHolding(bytes, filename, deps, slot));
    } catch (err) {
        if (err instanceof ParseSlotRefusal) throw err.reason === 'BUSY' ? readerBusy() : new SourceRefusal('SOURCE_PARSE_TIMEOUT');
        throw err;
    }
}

async function parseHolding(bytes: Uint8Array, filename: string, deps: ParseDeps, slot: ParseSlot): Promise<ParsedSource> {
    const sniffed = sniffFormat(bytes, filename);
    const pacer = new Pacer();
    let blocks: DocBlock[];
    switch (sniffed.format) {
        case 'PDF':
            blocks = await parsePdf(bytes, deps, slot, pacer);
            break;
        case 'DOCX':
            blocks = await parseDocx(sniffed.entries!, deps, slot, pacer);
            break;
        case 'EPUB':
            blocks = await parseEpub(sniffed.entries!, pacer);
            break;
        case 'MARKDOWN':
            assertTextBound(sniffed.text!);
            blocks = await textBlocksInSlices(sniffed.text!, true, 0, pacer);
            break;
        default:
            assertTextBound(sniffed.text!);
            blocks = await textBlocksInSlices(sniffed.text!, false, 0, pacer);
    }
    const chars = blocks.reduce((n, b) => n + (b.kind === 'break' ? 0 : b.text.length), 0);
    if (chars === 0) throw new SourceRefusal(sniffed.format === 'PDF' ? 'SOURCE_NO_TEXT_LAYER' : 'SOURCE_EMPTY');
    if (chars > SOURCE_TEXT_MAX_CHARS) throw new SourceRefusal('SOURCE_TOO_LONG');
    return { format: sniffed.format, blocks };
}
