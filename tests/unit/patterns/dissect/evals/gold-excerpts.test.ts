/**
 * THE GOLD REPORT'S EXCERPT BUILDER (Phase 8.1; D53; `scripts/patterns/build-gold-excerpts.js`,
 * docs/patterns/gold-excerpts.md). It fetches the two translations once, verifies them, strips them and cuts the
 * excerpts. No test reaches the network: these tests run the builder's own functions over a SYNTHETIC copy of each file,
 * laid out as the archive lays its file out (CRLF, the header and the small print, the credits, the cantica headers,
 * the translator's footnote, the start and end lines, the prefaces and the footnotes), with every canto and book at the
 * vocabulary's count. They hold:
 *
 *   - the builder's copies of the vocabulary's counts, its remnant list, its piece bound and its excerpt list to what
 *     the rest of the repository says (the loader's remnant list, the gold set's passages, the committed files);
 *   - the strip: CRLF made LF, the archive's text, credits, headers, markers and footnote dropped, the counts held;
 *   - every refusal: a remnant left in a kept text, a canto or book that counts otherwise, a footnote with no mark, a
 *     stray cantica header line, an excerpt past its bound or holding a bare number.number, a passage that is no place
 *     in its unit, and bytes that are not the pinned file's.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import setJson from '@/lib/patterns/dissect/evals/gold-set.json';
import { GOLD_EXCERPTS_DIR, GOLD_REMNANTS } from '@/lib/patterns/dissect/evals/gold-set';
import { DISSECT_PIECE_MAX_CHARS } from '@/lib/patterns/dissect/bounds';
import { BUTLER_PARAGRAPHS, CANTO_LINES } from '@/lib/patterns/vocabulary';

interface Passage {
    readonly work: 'ODYSSEY' | 'COMMEDIA';
    readonly book?: number;
    readonly paragraphs?: readonly [number, number];
    readonly cantica?: 'INFERNO' | 'PURGATORIO' | 'PARADISO';
    readonly canto?: number;
    readonly lines?: readonly [number, number];
}
interface Entry {
    readonly id: string;
    readonly passage: Passage;
}
interface Source {
    readonly file: string;
    readonly url: string;
    readonly commit: string;
    readonly sha256: string;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const builder = require('../../../../../scripts/patterns/build-gold-excerpts.js') as {
    SOURCES: Readonly<Record<'COMMEDIA' | 'ODYSSEY', Source>>;
    SOURCE_MAX_BYTES: number;
    EXCERPT_MAX_CHARS: number;
    CANTO_LINE_COUNTS: Readonly<Record<'INFERNO' | 'PURGATORIO' | 'PARADISO', readonly number[]>>;
    BUTLER_PARAGRAPH_COUNTS: readonly number[];
    REMNANTS: RegExp;
    GOLD_EXCERPTS: readonly Entry[];
    normaliseNewlines(text: string): string;
    romanValue(numeral: string): number;
    stripCommedia(raw: string): Map<string, string[]>;
    stripOdyssey(raw: string): string[][];
    countProblems(cantos: Map<string, string[]>, books: string[][]): string[];
    remnantProblems(cantos: Map<string, string[]>, books: string[][]): string[];
    cutExcerpt(entry: Entry, cantos: Map<string, string[]>, books: string[][]): string;
    excerptProblems(id: string, text: string): string[];
    sha256(bytes: Buffer): string;
    verifiedText(source: Source, bytes: Buffer): string;
    buildExcerpts(commediaText: string, odysseyText: string): { excerpts: { id: string; passage: Passage; text: string }[]; problems: string[] };
};

// ─── The synthetic files ────────────────────────────────────────────────────────────────────────────────────────────

const CANTICAS = ['INFERNO', 'PURGATORIO', 'PARADISO'] as const;
const HEADING_NAME = { INFERNO: 'Inferno', PURGATORIO: 'Purgatorio', PARADISO: 'Paradiso' } as const;
const roman = (n: number): string => {
    let out = '';
    let left = n;
    for (const [value, numeral] of [
        [10, 'X'],
        [9, 'IX'],
        [5, 'V'],
        [4, 'IV'],
        [1, 'I'],
    ] as const) {
        while (left >= value) {
            out += numeral;
            left -= value;
        }
    }
    return out;
};
/** A verse line as the synthetic file has it: words and plain numbers, never a dotted one. */
const verse = (cantica: string, canto: number, line: number) => `${cantica.toLowerCase()} canto ${canto} verse ${line} goes on`;
const CANTICA_TRAILER = ['The Divine Comedy', 'translated by Henry Wadsworth Longfellow', "(e-text courtesy ILT's Digital Dante Project)"];

interface CommediaEdits {
    /** Change one canto's lines before the file is laid out. */
    readonly lines?: (cantica: string, canto: number, lines: string[]) => string[];
    /** Leave out the cantica trailers. */
    readonly noTrailers?: boolean;
    /** Leave out the mark of the Purgatorio 26 footnote. */
    readonly unmarkedFootnote?: boolean;
}

/** A Commedia laid out as the archive's 1004.txt is, every canto at the vocabulary's count, CRLF. */
function syntheticCommedia(edits: CommediaEdits = {}): string {
    const out = [
        'The Project Gutenberg Etext of The Divine Comedy of Dante',
        'small print and its licence',
        '*END*THE SMALL PRINT! FOR PUBLIC DOMAIN ETEXTS*Ver.04.29.93*END*',
        '',
        'This etext was prepared by a volunteer',
        'CREDITS and CONTENTS',
        '',
    ];
    for (const cantica of CANTICAS) {
        CANTO_LINES[cantica].forEach((count, i) => {
            const canto = i + 1;
            let lines = Array.from({ length: count }, (_, k) => verse(cantica, canto, k + 1));
            if (edits.lines) lines = edits.lines(cantica, canto, lines);
            out.push(`${HEADING_NAME[cantica]}: Canto ${roman(canto)}`, '');
            lines.forEach((l, k) => {
                // A tercet a stanza, indented as the file indents some lines.
                out.push(k % 3 === 0 ? `  ${l}` : l);
                if (k % 3 === 2) out.push('');
            });
            if (cantica === 'PURGATORIO' && canto === 26) {
                out[out.length - (out[out.length - 1] === '' ? 2 : 1)] += edits.unmarkedFootnote ? '' : '*';
                out.push('', '* A translator footnote, rendered in English,', '  over two lines.', '');
            }
            if (!edits.noTrailers && cantica !== 'PARADISO' && canto === CANTO_LINES[cantica].length) {
                out.push('', ...CANTICA_TRAILER, cantica === 'INFERNO' ? 'PURGATORIO' : 'PARADISO', '');
            }
        });
    }
    out.push('APPENDIX', 'Sonnets and an essay', 'TECHNICAL NOTES', 'End of the Project Gutenberg Etext of The Divine Comedy of Dante', 'a closing line');
    return out.join('\r\n');
}

/** A paragraph as the synthetic file has it, wrapped over two lines with a footnote marker in it. */
const prose = (book: number, paragraph: number) => `book ${book} paragraph ${paragraph} begins{${paragraph + 1}}\r\n   and   ends here`;

interface OdysseyEdits {
    readonly paragraphs?: (book: number, paragraphs: string[]) => string[];
}

/** An Odyssey laid out as the archive's 1727.txt is, every book at the vocabulary's count (¶0 the argument), CRLF. */
function syntheticOdyssey(edits: OdysseyEdits = {}): string {
    const out = [
        'The Project Gutenberg EBook of The Odyssey',
        '*** START OF THIS PROJECT GUTENBERG EBOOK THE ODYSSEY ***',
        '',
        'Produced by a volunteer',
        '',
        'PREFACE TO FIRST EDITION',
        '',
        'A preface paragraph.',
        '',
    ];
    BUTLER_PARAGRAPHS.forEach((count, i) => {
        const book = i + 1;
        let paragraphs = Array.from({ length: count + 1 }, (_, p) => (p === 0 ? `THE ARGUMENT OF BOOK ${book}` : prose(book, p)));
        if (edits.paragraphs) paragraphs = edits.paragraphs(book, paragraphs);
        out.push(`Book ${roman(book)}`, '');
        for (const p of paragraphs) out.push(p, '');
    });
    out.push('FOOTNOTES', '', '{1} A footnote.', '', '*** END OF THIS PROJECT GUTENBERG EBOOK THE ODYSSEY ***', 'the archive footer');
    return out.join('\r\n');
}

// ─── The copies the builder holds ───────────────────────────────────────────────────────────────────────────────────

describe('what the builder holds, held to the rest of the repository', () => {
    it('copies the vocabulary’s canto lines and Butler paragraphs exactly', () => {
        for (const cantica of CANTICAS) expect([cantica, builder.CANTO_LINE_COUNTS[cantica]]).toEqual([cantica, CANTO_LINES[cantica]]);
        expect(Object.keys(builder.CANTO_LINE_COUNTS).sort()).toEqual([...CANTICAS].sort());
        expect(builder.BUTLER_PARAGRAPH_COUNTS).toEqual(BUTLER_PARAGRAPHS);
    });

    it('refuses the remnants the loader refuses, by the same expression', () => {
        expect(builder.REMNANTS.source).toBe(GOLD_REMNANTS.source);
        expect(builder.REMNANTS.flags).toBe(GOLD_REMNANTS.flags);
    });

    it('cuts excerpts of one piece of the dissection', () => {
        expect(builder.EXCERPT_MAX_CHARS).toBe(DISSECT_PIECE_MAX_CHARS);
    });

    it('cuts exactly the excerpts the gold set lists, at the passages it cites', () => {
        expect(builder.GOLD_EXCERPTS.map((e) => ({ id: e.id, passage: e.passage }))).toEqual(setJson.excerpts.map((e) => ({ id: e.id, passage: e.passage })));
    });

    it('and the committed excerpt files are exactly those, one file an excerpt', () => {
        const files = readdirSync(join(process.cwd(), GOLD_EXCERPTS_DIR)).sort();
        expect(files).toEqual(builder.GOLD_EXCERPTS.map((e) => `${e.id}.txt`).sort());
    });

    it('pins each source by an immutable commit, its URL naming that commit, and a SHA-256', () => {
        for (const s of Object.values(builder.SOURCES)) {
            expect(s.commit).toMatch(/^[0-9a-f]{40}$/);
            expect(s.url.startsWith('https://raw.githubusercontent.com/GITenberg/')).toBe(true);
            expect(s.url).toContain(`/${s.commit}/${s.file}`);
            expect(s.sha256).toMatch(/^[0-9a-f]{64}$/);
        }
        expect(Object.keys(builder.SOURCES).sort()).toEqual(['COMMEDIA', 'ODYSSEY']);
    });
});

describe('the strip', () => {
    it('makes every line ending LF, a lone CR included', () => {
        expect(builder.normaliseNewlines('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
    });

    it('reads the headings’ numerals', () => {
        expect([1, 4, 9, 14, 19, 24, 26, 34].map((n) => builder.romanValue(roman(n)))).toEqual([1, 4, 9, 14, 19, 24, 26, 34]);
    });

    it('keeps the Commedia’s cantos alone: every line trimmed, no blank line, the archive, the trailers and the footnote gone', () => {
        const cantos = builder.stripCommedia(syntheticCommedia());
        expect(cantos.size).toBe(100);
        expect(cantos.get('INFERNO:3')!.slice(0, 2)).toEqual([verse('INFERNO', 3, 1), verse('INFERNO', 3, 2)]);
        // The last canto of the Inferno ends at its last verse, its trailer dropped; the footnote's mark is gone too.
        expect(cantos.get('INFERNO:34')!.at(-1)).toBe(verse('INFERNO', 34, CANTO_LINES.INFERNO[33]));
        expect(cantos.get('PURGATORIO:26')!.at(-1)).toBe(verse('PURGATORIO', 26, CANTO_LINES.PURGATORIO[25]));
        const all = [...cantos.values()].flat();
        expect(all.every((l) => l === l.trim() && l !== '')).toBe(true);
        expect(all.some((l) => /footnote|Longfellow|APPENDIX|Etext|prepared/i.test(l) || l.includes('*'))).toBe(false);
        expect(builder.remnantProblems(cantos, [])).toEqual([]);
    });

    it('keeps the Odyssey’s books alone: paragraphs collapsed to one line, ¶0 the argument, the markers and prefaces gone', () => {
        const books = builder.stripOdyssey(syntheticOdyssey());
        expect(books).toHaveLength(24);
        expect(books[10][0]).toBe('THE ARGUMENT OF BOOK 11');
        expect(books[10][15]).toBe('book 11 paragraph 15 begins and ends here');
        const all = books.flat();
        expect(all.some((p) => /\{\d+\}|Produced|PREFACE|FOOTNOTES|footnote/.test(p))).toBe(false);
        expect(builder.countProblems(builder.stripCommedia(syntheticCommedia()), books)).toEqual([]);
    });

    it('removes Butler’s editorial brackets, keeping their words, one opened in a paragraph and closed in the next too', () => {
        const books = builder.stripOdyssey(
            syntheticOdyssey({
                paragraphs: (b, p) => (b === 11 ? p.map((x, i) => (i === 8 ? 'losing all your men, [in another ship' : i === 9 ? 'and all will come true].' : i === 3 ? 'it was [do not] hold back' : x)) : p),
            }),
        );
        expect([books[10][3], books[10][8], books[10][9]]).toEqual(['it was do not hold back', 'losing all your men, in another ship', 'and all will come true.']);
        expect(books.flat().some((x) => /[[\]]/.test(x))).toBe(false);
        // A placeholder is no editorial bracket: it is left whole, for the remnant check to refuse.
        const greek = builder.stripOdyssey(syntheticOdyssey({ paragraphs: (b, p) => (b === 7 ? [...p.slice(0, -1), 'a [Greek] word'] : p) }));
        expect(greek[6][greek[6].length - 1]).toBe('a [Greek] word');
    });

    it('the remnant list catches the archive’s words and passes ordinary words that hold them', () => {
        for (const bad of ['Project Gutenberg', 'an etext', 'e-texts', 'the small print', '*** END', 'Produced by', 'prepared by', 'Digital Dante', 'ILT', 'Michael S. Hart', '[Greek]', 'word{12}']) {
            expect([bad, builder.REMNANTS.test(bad)]).toEqual([bad, true]);
        }
        for (const good of ['a pretext', 'the texts', 'built', 'his quilt']) expect([good, builder.REMNANTS.test(good)]).toEqual([good, false]);
    });
});

describe('what the builder refuses', () => {
    it('a remnant of the archive left in a kept canto or book, named by its unit', () => {
        const cantos = builder.stripCommedia(syntheticCommedia({ lines: (c, n, l) => (c === 'INFERNO' && n === 5 ? [...l.slice(0, -1), 'a line of Project Gutenberg'] : l) }));
        expect(builder.remnantProblems(cantos, [])).toEqual(['INFERNO:5 holds a remnant of the archive']);
        const books = builder.stripOdyssey(syntheticOdyssey({ paragraphs: (b, p) => (b === 7 ? [...p.slice(0, -1), 'a [Greek] word'] : p) }));
        expect(builder.remnantProblems(new Map(), books)).toEqual(['book 7 holds a remnant of the archive']);
    });

    it('a canto or a book that counts otherwise than the vocabulary', () => {
        const short = builder.stripCommedia(syntheticCommedia({ lines: (c, n, l) => (c === 'INFERNO' && n === 3 ? l.slice(1) : l) }));
        const long = builder.stripOdyssey(syntheticOdyssey({ paragraphs: (b, p) => (b === 11 ? [...p, 'one paragraph too many'] : p) }));
        expect(builder.countProblems(short, long)).toEqual(['INFERNO canto 3 has 135 lines, not 136', 'book 11 has 55 paragraphs after its argument, not 54']);
    });

    it('a footnote whose place is not marked, and a cantica header line left in a canto', () => {
        expect(() => builder.stripCommedia(syntheticCommedia({ unmarkedFootnote: true }))).toThrow('PURGATORIO canto 26 has a footnote with 0 marks');
        expect(() => builder.stripCommedia(syntheticCommedia({ noTrailers: true }))).toThrow('the last canto of the INFERNO does not end with the cantica header');
        expect(() => builder.stripCommedia(syntheticCommedia({ lines: (c, n, l) => (c === 'PARADISO' && n === 2 ? [...l.slice(0, -1), CANTICA_TRAILER[0]] : l) }))).toThrow('a cantica header line inside PARADISO canto 2');
        expect(() => builder.stripCommedia(syntheticCommedia({ lines: (c, n, l) => (c === 'INFERNO' && n === 9 ? [...l.slice(0, -1), 'a stray * mark'] : l) }))).toThrow('an asterisk left in INFERNO canto 9');
    });

    it('an excerpt past one piece, with whitespace at its edge, holding a remnant or a bare number.number', () => {
        expect(builder.excerptProblems('g99a', 'x'.repeat(8_001))).toEqual(['g99a is 8001 characters, past 8000']);
        expect(builder.excerptProblems('g99a', ' padded')).toEqual(['g99a is empty or has whitespace at its start or end']);
        expect(builder.excerptProblems('g99a', 'the small print')).toEqual(['g99a holds a remnant of the archive']);
        expect(builder.excerptProblems('g99a', 'see 11.38 here')).toEqual(['g99a holds a bare number.number']);
        expect(builder.excerptProblems('g99a', 'a clean excerpt')).toEqual([]);
    });

    it('a passage that is no place in its unit', () => {
        const cantos = builder.stripCommedia(syntheticCommedia());
        const books = builder.stripOdyssey(syntheticOdyssey());
        expect(() => builder.cutExcerpt({ id: 'g99a', passage: { work: 'COMMEDIA', cantica: 'INFERNO', canto: 3, lines: [130, 137] } }, cantos, books)).toThrow('g99a: no such lines in INFERNO canto 3');
        expect(() => builder.cutExcerpt({ id: 'g99b', passage: { work: 'ODYSSEY', book: 15, paragraphs: [40, 49] } }, cantos, books)).toThrow('g99b: no such paragraphs in book 15');
    });

    it('bytes that are not the pinned file’s, before a byte of them is read', () => {
        expect(() => builder.verifiedText(builder.SOURCES.ODYSSEY, Buffer.from('not the Odyssey'))).toThrow(/1727\.txt: SHA-256 [0-9a-f]{64}, not the pinned e8adbea2/);
        const fake = { ...builder.SOURCES.COMMEDIA, sha256: builder.sha256(Buffer.from('a stand-in')) };
        expect(builder.verifiedText(fake, Buffer.from('a stand-in'))).toBe('a stand-in');
    });
});

describe('the cut', () => {
    let cut: ReturnType<typeof builder.buildExcerpts> | null = null;
    /** Cut once, inside a test, so that a strip that throws fails the tests rather than the file. */
    const built = () => (cut ??= builder.buildExcerpts(syntheticCommedia(), syntheticOdyssey()));

    it('cuts every excerpt with no problem from files laid out as the archive’s', () => {
        expect(built().problems).toEqual([]);
        expect(built().excerpts.map((e) => e.id)).toEqual(builder.GOLD_EXCERPTS.map((e) => e.id));
    });

    it('joins a canto excerpt’s lines by one line break and an Odyssey excerpt’s paragraphs by one blank line', () => {
        const byId = new Map(built().excerpts.map((e) => [e.id, e.text]));
        expect(byId.get('g02a')).toBe(Array.from({ length: 21 }, (_, k) => verse('INFERNO', 3, k + 1)).join('\n'));
        expect(byId.get('g01a')).toBe('book 11 paragraph 1 begins and ends here\n\nbook 11 paragraph 2 begins and ends here');
        expect(byId.get('g15c')).toBe('book 11 paragraph 38 begins and ends here');
        expect(byId.get('g13b')!.startsWith('book 9 paragraph 1 ')).toBe(true);
    });

    it('cuts nothing while the strip or the counts have a problem', () => {
        const broken = builder.buildExcerpts(syntheticCommedia({ lines: (c, n, l) => (c === 'PARADISO' && n === 17 ? l.slice(2) : l) }), syntheticOdyssey());
        expect(broken.excerpts).toEqual([]);
        expect(broken.problems).toEqual(['PARADISO canto 17 has 140 lines, not 142']);
    });
});
