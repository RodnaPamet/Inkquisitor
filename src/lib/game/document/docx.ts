/**
 * The design document as a Word file (12.9), through the `docx` package and the manuscript's own normaliser, so the same
 * model and time give the same bytes. It lays out the model and adds nothing. No font is embedded: the file names
 * Times New Roman, as the manuscript's default does, and the reader's word processor supplies it.
 */
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { unknownKindsLine } from '@/lib/bible/unknown-kinds';
import { normaliseDocx } from '@/lib/export/manuscript-docx';
import { stripXmlInvalid } from '@/lib/export/manuscript-files';
import { DOCUMENT_WORDS as W } from './headings';
import { entryLine, type DocumentModel } from './model';

const FONT = 'Times New Roman';
/** Half-points: 12 pt. */
const SIZE = 24;

const clean = (text: string): string => stripXmlInvalid(text.replace(/\s+/g, ' ').trim());
const plain = (text: string): Paragraph => new Paragraph({ spacing: { after: 120 }, children: [new TextRun(clean(text))] });
const label = (text: string): Paragraph => new Paragraph({ spacing: { before: 120, after: 60 }, keepNext: true, children: [new TextRun({ text: clean(text), bold: true })] });
const bullet = (text: string, level = 0): Paragraph => new Paragraph({ bullet: { level }, children: [new TextRun(clean(text))] });
const heading = (text: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel]): Paragraph => new Paragraph({ heading: level, children: [new TextRun(clean(text))] });

export async function designDocumentDocx(model: DocumentModel, opts: { at: Date }): Promise<Uint8Array> {
    const body: Paragraph[] = [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(clean(model.title))] }), plain(model.subtitle)];
    if (model.unknown > 0) body.push(plain(unknownKindsLine(model.unknown)));
    for (const section of model.sections) {
        body.push(heading(section.heading, HeadingLevel.HEADING_1));
        if (section.entries.length === 0 && section.open.length === 0) {
            body.push(plain(W.notWritten));
            continue;
        }
        for (const e of section.entries) {
            body.push(heading(e.name, HeadingLevel.HEADING_2), new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: clean(entryLine(e)), italics: true })] }));
            for (const line of e.summary) body.push(plain(line));
            for (const f of e.fields) {
                body.push(label(f.label));
                body.push(...(f.lines.length > 1 ? f.lines.map((l) => bullet(l)) : f.lines.map(plain)));
            }
            if (e.links.length > 0) {
                body.push(label(W.links));
                for (const l of e.links) {
                    body.push(bullet(`${l.label} ${l.other}${l.note !== null ? `: ${l.note}` : ''}`));
                    for (const f of l.fields) body.push(bullet(`${f.label}: ${f.text}`, 1));
                }
            }
        }
        for (const o of section.open) {
            body.push(heading(o.name, HeadingLevel.HEADING_2), new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: clean(`${o.kindLabel} · ${W.version(o.version)}`), italics: true })] }));
            body.push(...o.lines.map((l) => bullet(l)));
        }
    }
    const doc = new Document({
        title: clean(model.title),
        creator: '',
        lastModifiedBy: '',
        revision: 1,
        styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
        sections: [{ children: body }],
    });
    const packed = await Packer.toBuffer(doc);
    return normaliseDocx(new Uint8Array(packed.buffer, packed.byteOffset, packed.byteLength), opts.at);
}
