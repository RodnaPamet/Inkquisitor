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
 * Pure. Text is plain (never HTML) and tidied: every run of whitespace one
 * space, trimmed (`BlockText`, the shape `tidyPlainText` gives a source).
 *
 * ONE BLOCK'S WORK IS BOUNDED TOO (the final review). A block is built a piece
 * of at most `BLOCK_TEXT_PIECE_CHARS` at a time (`BlockText`), never by one
 * pass over the whole paragraph when it ends: an 11 MB text with no blank line
 * (or no line break at all) is one paragraph, and joining and tidying it in one
 * go held the request's thread for a second. A plain text's very long line is
 * read the same way, a piece at a time (`TextBlockReader.readLine`), so the
 * caller (`parse.ts`) lets the event loop turn between its pieces.
 */
import { Parser, type ParserOptions } from 'htmlparser2';
import { HTML_NESTING_MAX } from '@/lib/security/html-nesting';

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

/** The most of a block's text one step of its reading takes: a piece of a line, or of a text node. */
export const BLOCK_TEXT_PIECE_CHARS = 64 * 1024;

/** Every run of whitespace (a line break included): one quantified class, nothing nested. */
const WHITESPACE_RUN = /\s+/g;

/**
 * A block's text, built a piece at a time: every run of whitespace one space, none at either end, exactly the text
 * of tidying the whole at once (`tidyPlainText` and a line break read as a space), with no step longer than its piece.
 * A piece is tidied as it is added (pieces of at most `BLOCK_TEXT_PIECE_CHARS` from every caller, so each step is
 * bounded), a space after a space dropped across pieces, and the pieces joined into runs of about that size as they
 * come, so the block's end joins a few runs, never a part for every line or text node of it.
 */
export class BlockText {
    private runs: string[] = [];
    private pending: string[] = [];
    private pendingChars = 0;
    /** True at the start: a leading space is dropped, as a trim would. */
    private afterSpace = true;

    /** Add `text` (any whitespace, line breaks included, reads as one space). */
    add(text: string): void {
        let t = text.replace(WHITESPACE_RUN, ' ');
        if (this.afterSpace && t.charCodeAt(0) === 32) t = t.slice(1);
        if (t === '') return;
        this.pending.push(t);
        this.pendingChars += t.length;
        this.afterSpace = t.charCodeAt(t.length - 1) === 32;
        if (this.pendingChars >= BLOCK_TEXT_PIECE_CHARS) this.compact();
    }

    /** Add one space (a line break, a `<br>`), unless the text is empty so far or already ends in one. */
    space(): void {
        if (this.afterSpace) return;
        this.pending.push(' ');
        this.pendingChars += 1;
        this.afterSpace = true;
    }

    private compact(): void {
        if (this.pending.length === 0) return;
        this.runs.push(this.pending.length === 1 ? this.pending[0] : this.pending.join(''));
        this.pending = [];
        this.pendingChars = 0;
    }

    /** The text so far (a trailing space trimmed), the builder emptied for the next block. */
    take(): string {
        if (this.pending.length === 0 && this.runs.length === 0) return '';
        this.compact();
        const joined = this.runs.length === 1 ? this.runs[0] : this.runs.join('');
        this.runs = [];
        this.afterSpace = true;
        return joined.charCodeAt(joined.length - 1) === 32 ? joined.slice(0, -1) : joined;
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
    private readonly text = new BlockText();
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
                    else if (name === 'br') this.text.space();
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
                    // A text node arrives at most a written slice at a time (the parser hands back what each write held).
                    if (this.skipping === 0) this.text.add(text);
                },
            },
            HTML_BLOCKS_PARSE,
        );
    }

    private flush(): void {
        const text = this.text.take();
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

/** A break line's most characters, spaces included: forty marks, spaced out. Anything longer is text, unread. */
export const BREAK_LINE_MAX_CHARS = 400;

/** A line of only stars, dashes, tildes or hashes (spaces aside): a scene break. Checked without a nested quantifier. */
export function isBreakLine(line: string): boolean {
    if (line.length > BREAK_LINE_MAX_CHARS) return false;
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
    private readonly para = new BlockText();

    constructor(private readonly markdown: boolean) {}

    private flush(): void {
        const t = this.para.take();
        if (t !== '') this.blocks.push({ kind: 'para', text: t });
    }

    get count(): number {
        return this.blocks.length;
    }

    /** One line, read in one go. */
    line(raw: string): void {
        const text = this.paragraphLine(raw);
        if (text === null) return;
        for (let at = 0; at < text.length; at += BLOCK_TEXT_PIECE_CHARS) this.para.add(text.slice(at, at + BLOCK_TEXT_PIECE_CHARS));
    }

    /**
     * One line, a `BLOCK_TEXT_PIECE_CHARS` piece of it at a time: each step reads one piece and yields its length, so
     * a caller can let the event loop turn between the pieces of a very long line. What is read is the same as `line`.
     */
    *readLine(raw: string): Generator<number, void, void> {
        const text = this.paragraphLine(raw);
        if (text === null) return;
        for (let at = 0; at < text.length; at += BLOCK_TEXT_PIECE_CHARS) {
            const piece = text.slice(at, at + BLOCK_TEXT_PIECE_CHARS);
            this.para.add(piece);
            yield piece.length;
        }
    }

    /**
     * A line read as what it is: a blank line ends the paragraph, a heading, a break or a chapter line is a block of
     * its own (null: nothing left to read), and any other line is the paragraph's next, its trimmed text returned for
     * the caller to add (after the one space a line break inside a paragraph reads as). Each test here is bounded by
     * the line's ends, never a pass over a long line (`isBreakLine` and `isChapterLine` refuse a long one at once).
     */
    private paragraphLine(raw: string): string | null {
        const line = raw.trim();
        if (line === '') {
            this.flush();
            return null;
        }
        if (this.markdown) {
            const hashes = /^(#{1,6})\s/.exec(line);
            if (hashes) {
                this.flush();
                const title = line.slice(hashes[1].length).trim();
                if (title !== '') this.blocks.push({ kind: 'heading', level: hashes[1].length, text: title });
                return null;
            }
        }
        if (isBreakLine(line)) {
            this.flush();
            this.blocks.push({ kind: 'break', strength: 'scene' });
            return null;
        }
        if (!this.markdown && isChapterLine(line)) {
            this.flush();
            this.blocks.push({ kind: 'heading', level: 2, text: line });
            return null;
        }
        this.para.space();
        return line;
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
