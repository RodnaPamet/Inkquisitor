/**
 * A source as a run of BLOCKS (Phase 4.0): headings, paragraphs and scene or
 * chapter breaks, whatever format it came in. The chunker cuts along them.
 *
 *   HTML        (a DOCX through mammoth, an EPUB's XHTML) read with
 *               htmlparser2 — a real parser, never a tag-stripping pattern:
 *               `h1`–`h6` are headings, every other block element ends a
 *               paragraph, `hr` is a scene break, script-like elements are
 *               not text, entities are decoded once.
 *   Markdown    `#` headings, blank-line paragraphs, `***` / `---` breaks.
 *   Plain text  (a TXT, a PDF's pages) blank-line paragraphs; a line that is
 *               a chapter heading ("Chapter 3", "PART TWO", "Prologue") is a
 *               heading, a line of three stars or dashes a scene break.
 *
 * Pure. Text is plain (never HTML) and tidied (`tidyPlainText`).
 */
import { Parser, type ParserOptions } from 'htmlparser2';
import { HTML_NESTING_MAX } from '@/lib/security/html-nesting';
import { tidyPlainText } from '@/lib/search/plain-text';

export type DocBlock =
    | { readonly kind: 'heading'; readonly level: number; readonly text: string }
    | { readonly kind: 'para'; readonly text: string }
    | { readonly kind: 'break'; readonly strength: 'scene' | 'chapter' };

const HEADINGS: Readonly<Record<string, number>> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
const PARA_ELEMENTS: ReadonlySet<string> = new Set([
    'address', 'article', 'aside', 'blockquote', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'header', 'li', 'main', 'nav', 'ol', 'p',
    'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul', 'body',
]);
const NON_TEXT: ReadonlySet<string> = new Set(['script', 'style', 'template', 'noscript', 'textarea', 'iframe', 'object', 'embed', 'svg', 'math', 'head', 'title']);

/** How the HTML block reader parses a document. */
const HTML_BLOCKS_PARSE: ParserOptions = { decodeEntities: true, lowerCaseTags: true };

/**
 * Thrown by the HTML block reader at the first element past `HTML_NESTING_MAX` open at once (audit A-113):
 * htmlparser2's parse is quadratic in nesting depth, so the reader stops there rather than read on. Counted by the
 * reader's own parser, so it is exactly the parse it guards, and the parse never holds more than one element past the
 * bound: linear in the input.
 */
export class HtmlNestingTooDeep extends Error {
    constructor() {
        super(`HTML nests past ${HTML_NESTING_MAX} elements`);
        this.name = 'HtmlNestingTooDeep';
    }
}

/**
 * The HTML block reader, fed a document in pieces (`write`), so a long one can be read a slice at a time with the
 * event loop turning between slices (`parse.ts`); `end` flushes and returns the blocks. A piece may end anywhere, a
 * tag or an entity included (htmlparser2's tokenizer carries its state across writes): the blocks are the same as for
 * the whole document at once. `count` is the blocks so far, for a caller that bounds them. A document nested past
 * `HTML_NESTING_MAX` throws `HtmlNestingTooDeep` from `write` or `end`.
 */
export class HtmlBlockReader {
    private readonly blocks: DocBlock[] = [];
    private parts: string[] = [];
    private heading: number | null = null;
    private skipping = 0;
    private depth = 0;
    private readonly parser: Parser;

    constructor() {
        this.parser = new Parser(
            {
                onopentagname: () => {
                    this.depth += 1;
                    if (this.depth > HTML_NESTING_MAX) throw new HtmlNestingTooDeep();
                },
                onopentag: (name) => {
                    if (NON_TEXT.has(name)) {
                        this.skipping++;
                        return;
                    }
                    if (name in HEADINGS) {
                        this.flush();
                        this.heading = HEADINGS[name];
                    } else if (PARA_ELEMENTS.has(name)) this.flush();
                    else if (name === 'br') this.parts.push(' ');
                    else if (name === 'hr') {
                        this.flush();
                        this.blocks.push({ kind: 'break', strength: 'scene' });
                    }
                },
                onclosetag: (name) => {
                    this.depth -= 1;
                    if (NON_TEXT.has(name)) {
                        this.skipping = Math.max(0, this.skipping - 1);
                        return;
                    }
                    if (name in HEADINGS) {
                        this.flush();
                        this.heading = null;
                    } else if (PARA_ELEMENTS.has(name)) this.flush();
                },
                ontext: (text) => {
                    if (this.skipping === 0) this.parts.push(text);
                },
            },
            HTML_BLOCKS_PARSE,
        );
    }

    private flush(): void {
        const text = tidyPlainText(this.parts.join('')).replace(/\n/g, ' ');
        this.parts = [];
        if (text === '') return;
        this.blocks.push(this.heading !== null ? { kind: 'heading', level: this.heading, text } : { kind: 'para', text });
    }

    get count(): number {
        return this.blocks.length;
    }

    write(html: string): void {
        this.parser.write(html);
    }

    end(): DocBlock[] {
        this.parser.end();
        this.flush();
        return this.blocks;
    }
}

/** Blocks from an HTML (or XHTML) document; throws `HtmlNestingTooDeep` for one nested past the bound. */
export function blocksFromHtml(html: string): DocBlock[] {
    const reader = new HtmlBlockReader();
    reader.write(html);
    return reader.end();
}

/** A line of only stars, dashes, tildes or hashes (spaces aside): a scene break. Checked without a nested quantifier. */
export function isBreakLine(line: string): boolean {
    const bare = line.replace(/\s/g, '');
    if (bare.length < 1 || bare.length > 40) return false;
    if (/^\*{3,}$/.test(bare) || /^-{3,}$/.test(bare) || /^~{3,}$/.test(bare) || /^_{3,}$/.test(bare)) return true;
    return bare === '#' || bare === '§';
}

const HEADING_WORDS = /^(?:chapter|part|book|prologue|epilogue|interlude|act|section)\b/i;

/** A short line that names a chapter: "Chapter 3", "CHAPTER THREE: The River", "Part Two", "Prologue". */
export function isChapterLine(line: string): boolean {
    const t = line.trim();
    if (t.length === 0 || t.length > 80) return false;
    return HEADING_WORDS.test(t) && !/[.!?,;]$/.test(t);
}

/**
 * The plain-text (or Markdown) block reader, fed a line at a time (`line`), so a long text can be read in slices with
 * the event loop turning between them (`parse.ts`); `end` flushes and returns the blocks. `count` is the blocks so far.
 * Lines are the text's after `\r\n` and `\r` became `\n` (`normaliseLineBreaks`).
 *
 *   plain text   blank-line paragraphs, chapter lines as headings, break lines as breaks
 *   Markdown     `#` headings, blank-line paragraphs, `***` / `---` breaks; everything else read as plain text
 */
export class TextBlockReader {
    private readonly blocks: DocBlock[] = [];
    private para: string[] = [];

    constructor(private readonly markdown: boolean) {}

    private flush(): void {
        const t = this.para.join(' ').replace(/[^\S\n]+/g, ' ').trim();
        this.para = [];
        if (t !== '') this.blocks.push({ kind: 'para', text: t });
    }

    get count(): number {
        return this.blocks.length;
    }

    line(raw: string): void {
        const line = raw.trim();
        if (line === '') {
            this.flush();
            return;
        }
        if (this.markdown) {
            const hashes = /^(#{1,6})\s/.exec(line);
            if (hashes) {
                this.flush();
                const title = line.slice(hashes[1].length).trim();
                if (title !== '') this.blocks.push({ kind: 'heading', level: hashes[1].length, text: title });
                return;
            }
        }
        if (isBreakLine(line)) {
            this.flush();
            this.blocks.push({ kind: 'break', strength: 'scene' });
            return;
        }
        if (!this.markdown && isChapterLine(line)) {
            this.flush();
            this.blocks.push({ kind: 'heading', level: 2, text: line });
            return;
        }
        this.para.push(line);
    }

    end(): DocBlock[] {
        this.flush();
        return this.blocks;
    }
}

/** A text's line breaks as `\n` alone (`\r\n` and a lone `\r` both end a line). */
export function normaliseLineBreaks(text: string): string {
    return text.replace(/\r\n?/g, '\n');
}

function readLines(text: string, markdown: boolean): DocBlock[] {
    const reader = new TextBlockReader(markdown);
    for (const raw of normaliseLineBreaks(text).split('\n')) reader.line(raw);
    return reader.end();
}

/** Blocks from plain text: blank-line paragraphs, chapter lines as headings, break lines as breaks. */
export function blocksFromPlainText(text: string): DocBlock[] {
    return readLines(text, false);
}

/** Blocks from Markdown: `#` headings, blank-line paragraphs, `***` / `---` breaks; everything else read as plain text. */
export function blocksFromMarkdown(text: string): DocBlock[] {
    return readLines(text, true);
}

/** The document's text as the chunker lays it out: blocks joined by blank lines, breaks omitted. */
export function blocksText(blocks: readonly DocBlock[]): string {
    return blocks
        .filter((b): b is Exclude<DocBlock, { kind: 'break' }> => b.kind !== 'break')
        .map((b) => b.text)
        .join('\n\n');
}
