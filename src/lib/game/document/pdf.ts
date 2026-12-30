/**
 * The design document as a PDF (12.9), on the bible PDF's own helpers: the embedded Noto Sans, text drawn only through
 * `drawableText`, long runs broken once, the cover and the running header. It lays out the model and adds nothing.
 *
 * BOUNDED as the bible's PDF is, by the same two figures: at most `BIBLE_PDF_MAX_LAID_OUT_CHARS` characters laid out and
 * `BIBLE_PDF_MAX_PAGES` pages (PDFKit's heap follows pages), refused with the bible's own `BiblePdfTooLarge`, and the event
 * loop has its turn every `BIBLE_PDF_YIELD_CHARS` characters.
 */
import { BIBLE_PDF_YIELD_CHARS, BiblePdfTooLarge, breakLongRuns } from '@/lib/bible/bible-pdf';
import { BIBLE_PDF_MAX_LAID_OUT_CHARS, BIBLE_PDF_MAX_PAGES } from '@/lib/bible/transfer-limits';
import { unknownKindsLine } from '@/lib/bible/unknown-kinds';
import { drawableText, PDF_FONT } from '@/lib/pdf/fonts';
import { addCoverPage, applyHeadersAndFooters, SAFE_BOTTOM_Y } from '@/lib/pdf/layout';
import { createPdfDocument, CONTENT_WIDTH, MARGINS, PALETTE } from '@/lib/pdf/pdfKitFactory';
import type { ReportMeta } from '@/lib/pdf/types';
import { DOCUMENT_WORDS as W } from './headings';
import { entryLine, type DocumentModel } from './model';

const INDENT = 14;

export async function designDocumentPdf(model: DocumentModel, meta: { generatedAt: string }): Promise<Uint8Array> {
    // No workspace and no person: a recorded game holds neither.
    const report: ReportMeta = { workspaceName: '', reportTitle: model.title, reportSubtitle: model.subtitle, generatedAt: meta.generatedAt };
    const doc = createPdfDocument(report);
    let pages = doc.bufferedPageRange().count;
    doc.on('pageAdded', () => {
        pages += 1;
        if (pages > BIBLE_PDF_MAX_PAGES) throw new BiblePdfTooLarge(BIBLE_PDF_MAX_PAGES, 'pages');
    });
    const chunks: Buffer[] = [];
    const done = new Promise<Buffer>((resolve, reject) => {
        doc.on('data', (c: Buffer) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });

    let total = 0;
    let sinceTurn = 0;
    const write = (value: string, indent = 0, options: PDFKit.Mixins.TextOptions = {}) => {
        const line = value.replace(/\s+/g, ' ').trim();
        total += line.length;
        if (total > BIBLE_PDF_MAX_LAID_OUT_CHARS) throw new BiblePdfTooLarge(BIBLE_PDF_MAX_LAID_OUT_CHARS);
        const width = CONTENT_WIDTH - indent;
        doc.text(breakLongRuns(doc, drawableText(line), width), MARGINS.left + indent, doc.y, { width, ...options });
        sinceTurn += line.length;
    };
    const pace = async () => {
        if (sinceTurn < BIBLE_PDF_YIELD_CHARS) return;
        sinceTurn = 0;
        await new Promise<void>((resolve) => setImmediate(resolve));
    };
    const room = (needed: number) => {
        if (doc.y + needed > SAFE_BOTTOM_Y) doc.addPage();
    };
    const body = () => doc.font(PDF_FONT.regular).fontSize(10).fillColor(PALETTE.text);
    const small = () => doc.font(PDF_FONT.regular).fontSize(8).fillColor(PALETTE.subtle);
    const bold = () => doc.font(PDF_FONT.bold).fontSize(10).fillColor(PALETTE.emphasis);

    addCoverPage(doc, report);
    if (model.unknown > 0) {
        doc.font(PDF_FONT.regular).fontSize(9).fillColor(PALETTE.muted);
        write(unknownKindsLine(model.unknown));
    }

    for (const section of model.sections) {
        doc.addPage();
        doc.font(PDF_FONT.bold).fontSize(18).fillColor(PALETTE.accent);
        write(section.heading);
        doc.moveDown(0.8);
        if (section.entries.length === 0 && section.open.length === 0) {
            doc.font(PDF_FONT.regular).fontSize(10).fillColor(PALETTE.muted);
            write(W.notWritten);
            continue;
        }
        for (const e of section.entries) {
            room(80);
            doc.font(PDF_FONT.bold).fontSize(14).fillColor(PALETTE.emphasis);
            write(e.name);
            small();
            write(entryLine(e));
            doc.moveDown(0.4);
            body();
            for (const line of e.summary) write(line, 0, { lineGap: 2 });
            for (const f of e.fields) {
                room(40);
                doc.moveDown(0.3);
                bold();
                write(f.label);
                body();
                for (const l of f.lines) write(f.lines.length > 1 ? `- ${l}` : l, f.lines.length > 1 ? INDENT : 0, { lineGap: 2 });
                await pace();
            }
            if (e.links.length > 0) {
                room(40);
                doc.moveDown(0.3);
                bold();
                write(W.links);
                body();
                for (const l of e.links) {
                    write(`- ${l.label} ${l.other}${l.note !== null ? `: ${l.note}` : ''}`, INDENT, { lineGap: 2 });
                    for (const f of l.fields) write(`${f.label}: ${f.text}`, INDENT * 2, { lineGap: 2 });
                }
            }
            doc.moveDown(0.9);
            await pace();
        }
        for (const o of section.open) {
            room(60);
            doc.font(PDF_FONT.bold).fontSize(12).fillColor(PALETTE.emphasis);
            write(o.name);
            small();
            write(`${o.kindLabel} · ${W.version(o.version)}`);
            body();
            for (const l of o.lines) write(`- ${l}`, INDENT, { lineGap: 2 });
            doc.moveDown(0.7);
            await pace();
        }
    }

    applyHeadersAndFooters(doc, report);
    doc.end();
    const pdf = await done;
    return new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength);
}
