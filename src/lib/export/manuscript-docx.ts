/**
 * STANDARD MANUSCRIPT FORMAT, as a DOCX (Phase 6.2, decision D39: "the docx library, our own template: title page,
 * running header, double spacing, scene breaks"). Server-only. Written with `docx` (MIT, credited in NOTICE); the
 * template is ours, following the format agents and editors ask for:
 *
 *   paper        US Letter, one-inch margins on every side
 *   type         the author's choice of Times New Roman, Courier New or Garamond, 12 pt, NAMED in the file and not
 *                embedded (D39): the reader's word processor supplies the face
 *   title page   the byline at the top left and the approximate word count at the top right ("about 82,000 words",
 *                to the nearest thousand past 10,000), the title centred halfway down and "by <byline>" under it;
 *                no running header on it
 *   header       every page after the title page: "Surname / TITLE / page", right-aligned, the pages numbered from
 *                the first page of the text
 *   text         double-spaced, the first line of every paragraph indented half an inch, no space between
 *                paragraphs, left-aligned (ragged right); bold, italic, underline and strike-through are kept; a quoted
 *                paragraph is indented; a list item has its bullet or number written out
 *   chapters     each on a new page, its title centred a third of the way down; a part on a page of its own
 *   scene breaks a centred "#" between two scenes (and where the author drew a rule inside one)
 *   end          a centred "END" after the last line
 *
 * The author's text reaches the file only as the text of runs, which `docx` escapes; characters XML 1.0 cannot carry
 * are dropped first (`stripXmlInvalid`). DETERMINISTIC: the package's dates are the recorded version's, and the
 * archive is re-written in name order with fixed entry times (`writeZip`), so a rebuild is byte-identical.
 */
import { AlignmentType, Document, Header, Packer, PageNumber, Paragraph, Tab, TabStopType, TextRun, type IRunOptions, type ISectionOptions } from 'docx';
import { readZip, writeZip } from '@/lib/archive/zip';
import type { SceneBlock, SceneRun } from '@/lib/manuscript/scene-blocks';
import { approximateWords, headerSurname, listNumbers, manuscriptItems, sceneBody, type ManuscriptPayload } from './book-model';
import { stripXmlInvalid } from './manuscript-files';
import { isRightToLeft } from './xhtml';
import { DOCX_FONT_NAME, type DocxFont } from './options';

/** Twentieths of a point (1440 to the inch). */
const INCH = 1440;
const HALF_INCH = 720;
/** Double spacing: 240 is single. */
const DOUBLE = 480;
/** 12 pt in half-points. */
const SIZE = 24;
const LETTER = { width: 12240, height: 15840 } as const;
const MARGIN = { top: INCH, right: INCH, bottom: INCH, left: INCH, header: HALF_INCH, footer: HALF_INCH } as const;
const TEXT_WIDTH = LETTER.width - MARGIN.left - MARGIN.right;
export const SCENE_BREAK = '#';

function runsOf(runs: readonly SceneRun[], rtl = false): TextRun[] {
    const out: TextRun[] = [];
    for (const run of runs) {
        const style: IRunOptions = { bold: run.bold || undefined, italics: run.italic || undefined, underline: run.underline ? {} : undefined, strike: run.strike || undefined, rightToLeft: rtl || undefined };
        stripXmlInvalid(run.text)
            .split('\n')
            .forEach((piece, i) => out.push(new TextRun({ ...style, text: piece, break: i > 0 ? 1 : undefined })));
    }
    return out;
}

const plainRun = (text: string): SceneRun => ({ text, bold: false, italic: false, underline: false, strike: false });

/**
 * A body paragraph. One whose text reads right to left (6.H-b, D42: its first strong character is Arabic, Hebrew or
 * their kin, `isRightToLeft`) is a bidirectional paragraph with right-to-left runs, so Word sets it from the right;
 * its text is the author's, character for character, whatever the script.
 */
function bodyParagraph(runs: readonly SceneRun[], indent: { left?: number; firstLine?: number } = { firstLine: HALF_INCH }, prefix: SceneRun[] = []): Paragraph {
    const rtl = isRightToLeft(runs.map((r) => r.text).join(''));
    return new Paragraph({ children: runsOf([...prefix, ...runs], rtl), indent, bidirectional: rtl || undefined, spacing: { line: DOUBLE, before: 0, after: 0 } });
}

function centred(text: string, opts: { pageBreakBefore?: boolean; before?: number } = {}): Paragraph {
    const rtl = isRightToLeft(text);
    return new Paragraph({
        alignment: AlignmentType.CENTER,
        pageBreakBefore: opts.pageBreakBefore,
        bidirectional: rtl || undefined,
        spacing: { line: DOUBLE, before: opts.before ?? 0, after: 0 },
        children: [new TextRun({ text: stripXmlInvalid(text), rightToLeft: rtl || undefined })],
    });
}

function blockParagraphs(blocks: readonly SceneBlock[]): Paragraph[] {
    const numbers = listNumbers(blocks);
    return blocks.map((b, i) => {
        switch (b.kind) {
            case 'rule':
                return centred(SCENE_BREAK);
            case 'quote':
                return bodyParagraph(b.runs, { left: HALF_INCH });
            case 'bullet':
                return bodyParagraph(b.runs, undefined, [plainRun('• ')]);
            case 'number':
                return bodyParagraph(b.runs, undefined, [plainRun(`${numbers[i]}. `)]);
            default:
                return bodyParagraph(b.runs);
        }
    });
}

/** The short title the running header carries: the title's first four words, in capitals. */
export function headerTitle(title: string): string {
    return stripXmlInvalid(title).trim().split(/\s+/).slice(0, 4).join(' ').toUpperCase();
}

function titlePage(m: ManuscriptPayload): Paragraph[] {
    const byline = m.byline ?? '';
    return [
        new Paragraph({
            tabStops: [{ type: TabStopType.RIGHT, position: TEXT_WIDTH }],
            spacing: { line: 240, after: 0 },
            children: [new TextRun(stripXmlInvalid(byline)), new TextRun({ children: [new Tab(), `about ${approximateWords(m.words).toLocaleString('en-US')} words`] })],
        }),
        centred(m.bookTitle, { before: 4 * INCH }),
        ...(byline ? [centred(`by ${byline}`)] : []),
    ];
}

function textSections(m: ManuscriptPayload): Paragraph[] {
    const out: Paragraph[] = [];
    let first = true;
    for (const item of manuscriptItems(m)) {
        if (item.kind === 'part') {
            out.push(centred(item.title, { pageBreakBefore: !first, before: 3 * INCH }));
            first = false;
            continue;
        }
        out.push(centred(item.title, { pageBreakBefore: !first, before: 2 * INCH }));
        out.push(new Paragraph({ spacing: { line: DOUBLE, after: 0 }, children: [] }));
        first = false;
        const scenes = item.scenes.map(sceneBody).filter((s) => s.length > 0);
        scenes.forEach((blocks, i) => {
            if (i > 0) out.push(centred(SCENE_BREAK));
            out.push(...blockParagraphs(blocks));
        });
    }
    out.push(centred('END', { before: 0 }));
    return out;
}

/** The fixed ISO time a rebuild writes into the package (the recorded version's, to the second). */
function w3cdtf(at: Date): string {
    return `${at.toISOString().slice(0, 19)}Z`;
}

/** Re-write the package deterministically: the core properties' dates set to `at`, entries in name order, fixed times. */
export function normaliseDocx(bytes: Uint8Array, at: Date): Uint8Array {
    const files = readZip(bytes, { maxEntries: 200, maxEntryBytes: 512 * 1024 * 1024, maxTotalBytes: 1024 * 1024 * 1024, maxRatio: 10_000 });
    const core = files.get('docProps/core.xml');
    if (core) {
        const stamp = w3cdtf(at);
        const xml = new TextDecoder()
            .decode(core)
            .replace(/(<dcterms:created[^>]*>)[^<]*(<\/dcterms:created>)/, `$1${stamp}$2`)
            .replace(/(<dcterms:modified[^>]*>)[^<]*(<\/dcterms:modified>)/, `$1${stamp}$2`);
        files.set('docProps/core.xml', new TextEncoder().encode(xml));
    }
    return writeZip(files);
}

export interface DocxBuildOptions {
    font: DocxFont;
    /** The recorded version's time (the package's created / modified dates). */
    at: Date;
}

/** The manuscript in standard manuscript format, as a .docx file's bytes (deterministic for one payload and options). */
export async function manuscriptDocxSmf(m: ManuscriptPayload, opts: DocxBuildOptions): Promise<Uint8Array> {
    const font = DOCX_FONT_NAME[opts.font];
    const header = new Header({
        children: [
            new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun(`${stripXmlInvalid(headerSurname(m.byline))} / ${headerTitle(m.bookTitle)} / `), new TextRun({ children: [PageNumber.CURRENT] })],
            }),
        ],
    });
    const page = { size: LETTER, margin: MARGIN };
    const sections: ISectionOptions[] = [
        { properties: { page }, children: titlePage(m) },
        { properties: { page: { ...page, pageNumbers: { start: 1 } } }, headers: { default: header }, children: textSections(m) },
    ];
    const doc = new Document({
        title: stripXmlInvalid(m.bookTitle),
        creator: stripXmlInvalid(m.byline ?? ''),
        lastModifiedBy: stripXmlInvalid(m.byline ?? ''),
        revision: 1,
        styles: { default: { document: { run: { font, size: SIZE }, paragraph: { spacing: { line: DOUBLE } } } } },
        sections,
    });
    const packed = await Packer.toBuffer(doc);
    return normaliseDocx(new Uint8Array(packed.buffer, packed.byteOffset, packed.byteLength), opts.at);
}
