/**
 * A book's bible as one PDF (Phase 1.3), on the lifted PDFKit helpers
 * (src/lib/pdf/): a cover with the book's title, logline and stage, then a
 * section per kind that has entries — the kind's label and description, and
 * every element with its status, summary, filled fields under their template
 * labels and its relations read from its own end. It reads the same
 * `BibleBundle` the Markdown export writes, and words values the same way
 * (`valueLines`): a choice by its option label, a scale by its position, rich
 * text by its text.
 *
 * The PDF is for reading and sharing. It is not imported back; the bundle is
 * the format that round-trips.
 *
 * IN SLICES (audit A-58). PDFKit lays text out synchronously, and the web
 * process renders this PDF in a request: laid out in one go, a large bible
 * held that process's event loop for seconds, and every workspace's requests
 * (and its readiness probe) with it. So the layout gives the event loop back
 * after every `BIBLE_PDF_YIELD_CHARS` characters it lays out: a slice is a
 * count of characters, never a time, and the bytes are the same either way
 * (what PDFKit writes does not depend on when it is asked to).
 *
 * BOUNDED IN HEAP (audit A-58, second round). PDFKit buffers every page until
 * the document ends (`bufferPages`), so a render holds about 21 bytes of live
 * heap for every character it lays out (measured: 85 MB at four million, 171
 * MB at eight), and more in garbage on the way. So a render lays out at most
 * `BIBLE_PDF_MAX_LAID_OUT_CHARS` characters and is refused
 * (`BiblePdfTooLarge`) past it: before it starts, when what it would print
 * without its fields (names, summaries, relation lines) already passes the
 * bound, and otherwise at the character that passes it. The caller asks the
 * stored bytes first (`BIBLE_PDF_MAX_STORED_BYTES`), which bounds the fields;
 * this bound is what holds whatever the bible is made of (a relation line
 * prints the other element's name, which its stored bytes count once).
 */
import { createPdfDocument, CONTENT_WIDTH, MARGINS, PALETTE } from '@/lib/pdf/pdfKitFactory';
import { addCoverPage, applyHeadersAndFooters, SAFE_BOTTOM_Y } from '@/lib/pdf/layout';
import type { ReportMeta } from '@/lib/pdf/types';
import { drawableText, PDF_FONT } from '@/lib/pdf/fonts';
import { BIBLE_PDF_MAX_LAID_OUT_CHARS } from './transfer-limits';
import { BIBLE_KINDS } from './kinds';
import { getTemplate } from './templates';
import { readingOrder, relationLinesBySlug, sortElements, STATUS_WORDS, valueLines, type BibleBundle, type BundleElement } from './bundle-format';

const STAGE_WORDS: Readonly<Record<string, string>> = {
    CONCEPT: 'Concept',
    PLANNING: 'Planning',
    DRAFTING: 'Drafting',
    REVISING: 'Revising',
    PUBLISHING: 'Publishing',
};

export interface BiblePdfMeta {
    workspaceName: string;
    /** The author's name as published (6.2: the book's pen name, else the workspace OWNER's account name); none prints nothing. */
    byline?: string | null;
    /** ISO timestamp. */
    generatedAt: string;
}

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** Characters laid out between two returns to the event loop (about 25 ms of PDFKit's layout). */
export const BIBLE_PDF_YIELD_CHARS = 20_000;

/** The event loop's turn: every callback already waiting runs before the layout goes on. */
function nextTurn(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}

/** A bible whose PDF would lay out more than `BIBLE_PDF_MAX_LAID_OUT_CHARS` characters (see the header). */
export class BiblePdfTooLarge extends Error {
    constructor(readonly max: number) {
        super('This bible is too large for one PDF.');
        this.name = 'BiblePdfTooLarge';
    }
}

type RelationLines = ReturnType<typeof relationLinesBySlug>;
type RelationLineOf = NonNullable<ReturnType<RelationLines['get']>>[number];

/** An element's heading, as laid out. */
function headingOf(e: BundleElement): string {
    return e.customLabel !== null ? `${e.name} (${e.customLabel})` : e.name;
}

/** One relation line, as laid out. */
function relationText(r: RelationLineOf): string {
    return `${r.label} ${r.other.name}${r.note !== null ? `: ${r.note.replace(/\s+/g, ' ')}` : ''}`;
}

/**
 * Characters the render lays out at least: every element's heading, status and summary and every relation line,
 * written exactly as the render writes them (the fields, whose printed text needs their markup read, are left out).
 * Stops counting once past `max`: the answer is then only "more than `max`".
 */
function laidOutAtLeast(elements: readonly BundleElement[], lines: RelationLines, max: number): number {
    let n = 0;
    for (const e of elements) {
        n += headingOf(e).length + STATUS_WORDS[e.status].length + (e.summary?.length ?? 0);
        for (const r of lines.get(e.slug) ?? []) n += relationText(r).length;
        if (n > max) return n;
    }
    return n;
}

/** Keep `needed` points of room below the cursor, or start a new page. */
function room(doc: PDFKit.PDFDocument, needed: number): void {
    if (doc.y + needed > SAFE_BOTTOM_Y) doc.addPage();
}

/**
 * `value` with a line break inserted wherever a run of characters with no
 * space in it would not fit `width` at the document's current font and size.
 *
 * PDFKit splits a word wider than the line itself, but measures what is left
 * of the word again after every line it fills, so one unbroken run costs time
 * in the square of its length: a 100,000-character run (a rich-text value an
 * editor may store) took six seconds to lay out, and every viewer may ask for
 * the PDF. Breaking the run here, measuring each character once, makes it
 * linear; the lines are the ones PDFKit would have made, give or take where
 * the first one starts. The run is cut between user-perceived characters
 * (grapheme clusters), never inside one, so a letter keeps its accents.
 */
export function breakLongRuns(doc: PDFKit.PDFDocument, value: string, width: number): string {
    const widths = new Map<string, number>();
    const widthOf = (ch: string) => {
        let w = widths.get(ch);
        if (w === undefined) widths.set(ch, (w = doc.widthOfString(ch)));
        return w;
    };
    return value.replace(/[^ \t\n]{2,}/g, (run) => {
        if (doc.widthOfString(run) <= width) return run;
        let out = '';
        let line = '';
        let used = 0;
        for (const { segment: ch } of graphemes.segment(run)) {
            const w = widthOf(ch);
            if (line !== '' && used + w > width) {
                out += `${line}\n`;
                line = '';
                used = 0;
            }
            line += ch;
            used += w;
        }
        return out + line;
    });
}

function text(doc: PDFKit.PDFDocument, value: string, options: PDFKit.Mixins.TextOptions = {}): void {
    doc.text(breakLongRuns(doc, drawableText(value), CONTENT_WIDTH), MARGINS.left, doc.y, { width: CONTENT_WIDTH, ...options });
}

export async function renderBiblePdf(bundle: BibleBundle, meta: BiblePdfMeta): Promise<Buffer> {
    const report: ReportMeta = {
        workspaceName: meta.workspaceName,
        reportTitle: bundle.book.title,
        reportSubtitle: 'Book bible',
        generatedAt: meta.generatedAt,
    };
    // Read at call time, so a test may lower it.
    const max = BIBLE_PDF_MAX_LAID_OUT_CHARS;
    const elements = sortElements(bundle.elements);
    const lines = relationLinesBySlug(elements);
    // Refused before anything is laid out when its headings, summaries and relation lines alone pass the bound.
    if (laidOutAtLeast(elements, lines, max) > max) throw new BiblePdfTooLarge(max);

    const doc = createPdfDocument(report);
    const chunks: Buffer[] = [];
    const done = new Promise<Buffer>((resolve, reject) => {
        doc.on('data', (c: Buffer) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });

    // Characters laid out since the event loop last had its turn (the header, IN SLICES), and in all (BOUNDED IN HEAP).
    let laidOut = 0;
    let total = 0;
    const write = (value: string, options?: PDFKit.Mixins.TextOptions) => {
        total += value.length;
        // Refused before the string that passes the bound is laid out; the document is dropped unfinished.
        if (total > max) throw new BiblePdfTooLarge(max);
        text(doc, value, options);
        laidOut += value.length;
    };
    const pace = async () => {
        if (laidOut < BIBLE_PDF_YIELD_CHARS) return;
        laidOut = 0;
        await nextTurn();
    };

    addCoverPage(doc, report);
    const { book } = bundle;
    doc.font(PDF_FONT.regular).fontSize(11).fillColor(PALETTE.text);
    if (meta.byline) write(`By ${meta.byline}`, { lineGap: 2 });
    if (book.logline !== null) write(book.logline, { lineGap: 2 });
    doc.moveDown(0.5);
    const details = [`Stage: ${STAGE_WORDS[book.stage] ?? book.stage}`];
    if (book.genre !== null) details.push(`Genre: ${book.genre}`);
    if (book.audience !== null) details.push(`Audience: ${book.audience}`);
    if (book.targetLength !== null) details.push(`Target length: ${book.targetLength.toLocaleString('en-GB')} words`);
    details.push(elements.length === 0 ? 'No entries yet' : elements.length === 1 ? '1 entry' : `${elements.length} entries`);
    doc.fontSize(9).fillColor(PALETTE.muted);
    for (const d of details) write(d);

    for (const kind of BIBLE_KINDS) {
        // Plot beats and timeline events in their story order (Phase 3.2).
        const ofKind = readingOrder(elements.filter((e) => e.kind === kind));
        if (ofKind.length === 0) continue;
        const template = getTemplate(kind);
        doc.addPage();
        doc.font(PDF_FONT.bold).fontSize(18).fillColor(PALETTE.accent);
        write(template.label);
        doc.font(PDF_FONT.regular).fontSize(9).fillColor(PALETTE.muted);
        write(template.description, { lineGap: 1 });
        doc.moveDown(1);

        for (const e of ofKind) {
            room(doc, 80);
            doc.font(PDF_FONT.bold).fontSize(14).fillColor(PALETTE.emphasis);
            write(headingOf(e));
            doc.font(PDF_FONT.regular).fontSize(8).fillColor(PALETTE.subtle);
            write(STATUS_WORDS[e.status]);
            doc.moveDown(0.4);
            if (e.summary !== null) {
                doc.fontSize(10).fillColor(PALETTE.text);
                write(e.summary, { lineGap: 2 });
                doc.moveDown(0.4);
                await pace();
            }
            for (const def of template.fields) {
                const value = e.fields.get(def.key);
                if (value === undefined) continue;
                room(doc, 36);
                doc.font(PDF_FONT.bold).fontSize(8).fillColor(PALETTE.muted);
                write(def.label);
                doc.font(PDF_FONT.regular).fontSize(10).fillColor(PALETTE.text);
                for (const line of valueLines(kind, def.key, value)) {
                    write(line, { lineGap: 1 });
                    await pace();
                }
                doc.moveDown(0.3);
            }
            const relationLines = lines.get(e.slug) ?? [];
            if (relationLines.length > 0) {
                room(doc, 36);
                doc.font(PDF_FONT.bold).fontSize(8).fillColor(PALETTE.muted);
                write('Relations');
                doc.font(PDF_FONT.regular).fontSize(10).fillColor(PALETTE.text);
                for (const r of relationLines) {
                    write(relationText(r));
                    await pace();
                }
            }
            doc.moveDown(0.6);
            doc.moveTo(MARGINS.left, doc.y).lineTo(MARGINS.left + CONTENT_WIDTH, doc.y).strokeColor(PALETTE.rule).lineWidth(0.5).stroke();
            doc.moveDown(0.8);
            await pace();
        }
    }

    applyHeadersAndFooters(doc, report);
    doc.end();
    return done;
}
