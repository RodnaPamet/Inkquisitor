/**
 * ONE BLOCK'S WORK IS BOUNDED (the final review). A source's blocks are read a slice at a time on the request's thread,
 * and a block was still built in one step when it ended: an 11 MB text with no blank line, or with no line break at
 * all, is one paragraph, and joining and tidying it (or testing its one line for a break) held the event loop for a
 * second. Now a block is built a piece of at most `BLOCK_TEXT_PIECE_CHARS` at a time (`BlockText`), a very long line
 * is read a piece at a time with the event loop turning between pieces, and line breaks are found where they are, never
 * by rewriting the whole text first.
 *
 * Counted, never timed: every global regex replace and every join the read makes is watched, and none may be handed
 * more than a piece. And the text read is exactly what it was: the same blocks as the readers before this change, whose
 * formulas are written out below, over seeded random texts of every kind of whitespace, line ending and very long line.
 */
import { BLOCK_TEXT_PIECE_CHARS, BlockText, blocksFromHtml, blocksFromMarkdown, blocksFromPlainText, HtmlBlockReader, isBreakLine, isChapterLine, type DocBlock } from '@/lib/sources/document';
import { BLOCK_SLICE_CHARS, parseSource } from '@/lib/sources/parse';
import { tidyPlainText } from '@/lib/search/plain-text';
import { rng, type Rng } from '../../helpers/random-graph';

const utf8 = (s: string) => new TextEncoder().encode(s);

/** A break line as it was read before this change (with no bound on the line's length). */
function priorIsBreakLine(line: string): boolean {
    const bare = line.replace(/\s/g, '');
    if (bare.length < 1 || bare.length > 40) return false;
    if (/^\*{3,}$/.test(bare) || /^-{3,}$/.test(bare) || /^~{3,}$/.test(bare) || /^_{3,}$/.test(bare)) return true;
    return bare === '#' || bare === '§';
}

/** The plain-text block reader as it was before this change: a paragraph's lines joined and tidied when it ends. */
function priorTextBlocks(text: string, markdown: boolean): DocBlock[] {
    const blocks: DocBlock[] = [];
    let para: string[] = [];
    const flush = () => {
        const t = para.join(' ').replace(/[^\S\n]+/g, ' ').trim();
        para = [];
        if (t !== '') blocks.push({ kind: 'para', text: t });
    };
    for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
        const line = raw.trim();
        if (line === '') {
            flush();
            continue;
        }
        if (markdown) {
            const hashes = /^(#{1,6})\s/.exec(line);
            if (hashes) {
                flush();
                const title = line.slice(hashes[1].length).trim();
                if (title !== '') blocks.push({ kind: 'heading', level: hashes[1].length, text: title });
                continue;
            }
        }
        if (priorIsBreakLine(line)) {
            flush();
            blocks.push({ kind: 'break', strength: 'scene' });
            continue;
        }
        if (!markdown && isChapterLine(line)) {
            flush();
            blocks.push({ kind: 'heading', level: 2, text: line });
            continue;
        }
        para.push(line);
    }
    flush();
    return blocks;
}

/** What the HTML block reader made of a block's text nodes before this change. */
const priorHtmlText = (parts: readonly string[]) => tidyPlainText(parts.join('')).replace(/\n/g, ' ');

const ALPHABET = ['a', 'b', 'Wren', ' ', ' ', '  ', '\t', '\n', '\n\n', '\r', '\r\n', '\u00a0', '\u2028', '\u3000', '\ufeff', 'é', '\ud83d\ude00', '*', '#', '# ', '<', '&', 'Chapter 3'];

function randomText(r: Rng, pieces: number): string {
    let out = '';
    for (let i = 0; i < pieces; i++) out += ALPHABET[Math.floor(r() * ALPHABET.length)];
    return out;
}

/** A line longer than a piece, cut wherever it falls (inside a run of spaces, between a surrogate pair's halves). */
function longLine(r: Rng): string {
    const words = ['Wren', 'swam', ' ', '  ', '\t', '\u00a0', '\ud83d\ude00', 'é'];
    let out = 'x';
    while (out.length < 3 * BLOCK_TEXT_PIECE_CHARS + 17) out += words[Math.floor(r() * words.length)];
    return `${out}y`;
}

/**
 * Watch every global regex replace and every join made while `fn` runs: the longest string a replace was handed and
 * the most parts a join was handed, in one step.
 */
async function watchingWork<T>(fn: () => Promise<T> | T): Promise<{ result: T; replaced: number; joined: number }> {
    const replace = String.prototype.replace;
    const replaceAll = String.prototype.replaceAll;
    const join = Array.prototype.join;
    let replaced = 0;
    let joined = 0;
    const watch = (self: string, pattern: unknown) => {
        if (pattern instanceof RegExp && pattern.global) replaced = Math.max(replaced, self.length);
    };
    String.prototype.replace = function (this: string, pattern: unknown, ...rest: unknown[]) {
        watch(this, pattern);
        return (replace as (...a: unknown[]) => string).call(this, pattern, ...rest);
    } as typeof replace;
    String.prototype.replaceAll = function (this: string, pattern: unknown, ...rest: unknown[]) {
        watch(this, pattern);
        return (replaceAll as (...a: unknown[]) => string).call(this, pattern, ...rest);
    } as typeof replaceAll;
    Array.prototype.join = function (this: unknown[], sep?: string) {
        joined = Math.max(joined, this.length);
        return join.call(this, sep);
    };
    try {
        const result = await fn();
        return { result, replaced, joined };
    } finally {
        String.prototype.replace = replace;
        String.prototype.replaceAll = replaceAll;
        Array.prototype.join = join;
    }
}

/** The event loop's turns while `fn` runs. */
async function countingTurns<T>(fn: () => Promise<T>): Promise<{ result: T; turns: number }> {
    let turns = 0;
    let running = true;
    const spin = () => {
        turns++;
        if (running) setImmediate(spin);
    };
    spin();
    try {
        return { result: await fn(), turns };
    } finally {
        running = false;
    }
}

describe('one block’s work is bounded (the final review)', () => {
    const SIZE = 2 * 1024 * 1024;

    it('reads a text with no line break at all a piece at a time, the event loop turning between pieces', async () => {
        const text = 'word '.repeat(SIZE / 5);
        const { result, turns } = await countingTurns(async () => watchingWork(() => parseSource(utf8(text), 'one-line.txt')));
        expect(result.result.blocks).toEqual([{ kind: 'para', text: text.trim() }]);
        // Before: the whole text was one slice and one line, tested for a break and tidied in one step each.
        expect(result.replaced).toBeLessThanOrEqual(BLOCK_TEXT_PIECE_CHARS);
        expect(turns).toBeGreaterThanOrEqual(Math.floor(text.length / BLOCK_SLICE_CHARS) - 1);
    });

    it('builds a paragraph of many lines and no blank line a piece at a time, never joined or tidied whole when it ends', async () => {
        for (const ending of ['\n', '\r\n', '\r']) {
            const text = `word  word\tword.${ending}`.repeat(SIZE / 18);
            const { result, replaced, joined } = await watchingWork(() => parseSource(utf8(text), 'lines.txt'));
            // Each line "word word word." (15 characters) and one space between lines.
            const lines = text.length / (16 + ending.length);
            expect([ending, result.blocks.length, (result.blocks[0] as { text: string }).text.length]).toEqual([ending, 1, 16 * lines - 1]);
            // Before: the text's line endings were rewritten whole, and the paragraph's lines joined and tidied whole.
            expect([ending, replaced <= BLOCK_TEXT_PIECE_CHARS, joined <= BLOCK_TEXT_PIECE_CHARS + 1]).toEqual([ending, true, true]);
        }
    });

    it('builds an HTML paragraph a text node at a time: no step over a piece, however long the paragraph', async () => {
        const html = `<p>${'word  \n '.repeat(SIZE / 8)}<br>end</p>`;
        const { result, replaced, joined } = await watchingWork(() => {
            const reader = new HtmlBlockReader();
            for (let at = 0; at < html.length; at += BLOCK_SLICE_CHARS) reader.write(html.slice(at, at + BLOCK_SLICE_CHARS));
            return reader.end();
        });
        expect(result).toEqual([{ kind: 'para', text: `${'word '.repeat(SIZE / 8)}end` }]);
        expect([replaced <= BLOCK_TEXT_PIECE_CHARS, joined <= BLOCK_TEXT_PIECE_CHARS + 1]).toEqual([true, true]);
    });

    it('never tests a long line for a break by reading it whole: a break line is at most BREAK_LINE_MAX_CHARS', () => {
        expect(isBreakLine('* * *')).toBe(true);
        expect(isBreakLine(`*${' '.repeat(500)}*${' '.repeat(500)}*`)).toBe(false);
    });
});

describe('the text read is exactly what it was', () => {
    it('BlockText gives what tidying the whole gave, for any pieces, a <br>’s space among them', () => {
        const r = rng(4_401);
        for (let n = 0; n < 2_000; n++) {
            const parts: string[] = [];
            const built = new BlockText();
            for (let k = Math.floor(r() * 8); k > 0; k--) {
                if (r() < 0.2) {
                    parts.push(' ');
                    built.space();
                } else {
                    const part = randomText(r, Math.floor(r() * 6));
                    parts.push(part);
                    built.add(part);
                }
            }
            expect([parts, built.take()]).toEqual([parts, priorHtmlText(parts)]);
        }
    });

    it('a plain text or Markdown upload, short lines or long, any line endings, reads to the blocks it read before', async () => {
        const r = rng(9_173);
        for (let n = 0; n < 300; n++) {
            const long = n % 25 !== 0 ? null : n % 50 === 0 ? `# ${longLine(r)}` : longLine(r);
            const text = long !== null ? `${randomText(r, 20)}\n${long}${['\n', '\r\n', '\r', ''][(n / 25) % 4]}${randomText(r, 20)}` : randomText(r, Math.floor(r() * 60));
            for (const markdown of [false, true]) {
                const expected = priorTextBlocks(text, markdown);
                expect([text.slice(0, 40), markdown ? blocksFromMarkdown(text) : blocksFromPlainText(text)]).toEqual([text.slice(0, 40), expected]);
                const visible = expected.reduce((c, b) => c + (b.kind === 'break' ? 0 : b.text.length), 0);
                if (visible === 0) continue;
                const read = await parseSource(utf8(text), markdown ? 'r.md' : 'r.txt');
                expect([text.slice(0, 40), read.blocks]).toEqual([text.slice(0, 40), expected]);
            }
        }
    }, 60_000);

    it('an HTML document reads to the blocks it read before, whole or in slices', () => {
        const r = rng(2_219);
        const tags = ['<p>', '</p>', '<br>', '<h2>', '</h2>', '<hr>', '<div>', '</div>', '<em>', '</em>', '&amp;', '&nbsp;'];
        for (let n = 0; n < 300; n++) {
            let html = '';
            for (let k = Math.floor(r() * 30); k > 0; k--) html += r() < 0.4 ? tags[Math.floor(r() * tags.length)] : randomText(r, Math.floor(r() * 4));
            const whole = blocksFromHtml(html);
            const reader = new HtmlBlockReader();
            for (let at = 0; at < html.length; at += 7) reader.write(html.slice(at, at + 7));
            expect([html, reader.end()]).toEqual([html, whole]);
            for (const b of whole) if (b.kind !== 'break') expect(b.text).toBe(b.text.replace(/\s+/g, ' ').trim());
        }
    });
});
