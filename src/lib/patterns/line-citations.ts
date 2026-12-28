/**
 * THE CITATION SHAPES THE PATTERN WORK REFUSES, DEFINED ONCE (Phase 8.1; D53, D72). D53 cites the Odyssey by book and
 * Butler's paragraph, never by a line of the Greek. Two readers hold that rule with these shapes, and neither copies
 * them: the D53 guard (`tests/unit/patterns/odyssey-no-line-numbers.test.ts`), over every file of the pattern work,
 * and the dissection's validator, over every gloss a model writes (LINE_CITATION, `./dissect/validate.ts`).
 *
 *   THE WORDS RULE (`lineCitationProblem`), over each line of a file: an Odyssey citation by book and line in the forms
 *   the research and the classical editions write one (the book in figures or in roman numerals of either case, a
 *   full stop, a colon or a comma, then the line), or the words of the Greek's line source (its editor, or a Greek
 *   line). The book shape's `Od` is case-sensitive on purpose: the stable keys are lower case (`od.12.14.song`) and
 *   name a book and a Butler paragraph. `Od` and `Odyssey` are read as whole words (no letter after them), so a name
 *   that begins with the letters is no citation ("Odil, 3 apples": `Od` and the roman `il`).
 *
 *   THE STRINGS RULE (`stringLineCitation`), over every string a pattern file holds once parsed or cooked: the book
 *   shape above, or a bare `number.number` that may be a book and a line of the Odyssey. A bare pair is let through
 *   only when it is plainly something else: a Commedia citation (its cantica, abbreviated or named, before it), a
 *   stable key's own number (`inf.3`), a number no book or canto has (0, or past the highest unit of either work), a
 *   version's dotted triple, a subphase (`8.3`) or a range of one phase's subphases.
 *
 *   A GLOSS (`citationIn`): the dissection's gloss is one plain sentence about the passage, so it cites nothing at
 *   all. Every shape above that is a citation is refused there, and so is a Commedia citation by canto and line, a
 *   stable key's form in any case (`od.12.165`, `inf.6.52`: the exemption the strings rule makes for a key is for a
 *   file, never for a gloss), a paragraph mark, a line number written in words ("line 23"), and the forms a citation
 *   takes in lower case or with no full stop: a verse or line number ("verse 165", "verses 160-170", "vv. 160",
 *   "l. 165", "ll. 160"; the abbreviations in lower case only, so a regnal "Henry V. 3 men" is none, a plural "verses"
 *   only with a range or a list after it, so "read verses 3 times" is none, and a number followed by "times" is a
 *   count), a book or a canto with a line or verse after it ("book 12, verse 165", "canto XXVI, 90"), a number pair
 *   joined by a colon that is no clock time ("12:165", "9:105", "XII:165"; "9:45" is let through, and so is a pair
 *   whose second number is one digit, a score or a ratio: "2:1", "3:2", "10:4", and one whose first is past every
 *   book and canto: "98:85"), a book in roman numerals with its line and no space between ("XII.165", "XI.40"; spaced,
 *   it is the form a regnal number takes before a count, "Boniface VIII, 3 years", so only a book or canto word before
 *   it makes it a citation), and an Odyssey citation whose book and line stand apart ("Od. XII 165"). These gloss
 *   shapes are the gloss's alone: the words and
 *   strings rules above never read them, since a file of the pattern work may well say "verse" or tell a time. The
 *   Greek's editor is NOT refused in a gloss: the name is a citation's only beside the poem, and an author's own book
 *   may well have a person of that name.
 *
 * This module spells the refused words, so the guard's word scan leaves it out (its one exemption besides itself).
 * Pure and client-safe.
 */
import { CANTOS_OF, ODYSSEY_BOOKS } from './vocabulary';

/**
 * A citation of the Odyssey by book and line: the book in figures or in roman numerals of either case, then a full
 * stop, a colon or a comma, then the line. A list of books after a comma reads as one, and is written as a range.
 */
export const ODYSSEY_LINE_CITATION = /\bOd(?:yssey)?(?!\p{L})\.?\s*(?:\d+|[IVXLivxl]+)\s*[.,:]\s*\d+/u;

/** The two halves of the line-source words: the Greek's editor, and a line of the Greek. */
const EDITOR_WORD = 'murray';
const GREEK_LINE_WORDS = 'greek[\\s_-]*lines?\\b';

/** Words that may not return beside the pattern work: the Greek's editor, and a line of the Greek (case ignored). */
export const LINE_SOURCE_WORDS = new RegExp(`${EDITOR_WORD}|${GREEK_LINE_WORDS}`, 'i');
const GREEK_LINE = new RegExp(GREEK_LINE_WORDS, 'i');

/** What the words rule refuses in a line of a pattern file. */
export type LineCitationProblem = 'ODYSSEY_LINE' | 'LINE_SOURCE_WORD';

/** The words rule: an Odyssey citation by book and line, or the words of the Greek's line source; null when the line holds neither. */
export function lineCitationProblem(line: string): LineCitationProblem | null {
    if (ODYSSEY_LINE_CITATION.test(line)) return 'ODYSSEY_LINE';
    if (LINE_SOURCE_WORDS.test(line)) return 'LINE_SOURCE_WORD';
    return null;
}

/** A `book.line` (or `canto.line`) shape anywhere in a string. */
const DOTTED_NUMBER = /\b\d+\.\d+/g;

/**
 * What may stand before a `canto.line` in a pattern string: a Commedia citation, by its cantica's abbreviation or its
 * name with any spacing, or a stable key's prefix.
 */
const OWNED_DOTTED_NUMBER = /(?:\b(?:Inf|Purg|Par)\.\s*|\b(?:Inferno|Purgatorio|Paradiso)\s+|\b(?:od|inf|purg|par)\.)$/;

/** A roadmap subphase's number: one digit, a full stop and one digit. */
const SUBPHASE_NUMBER = /^([1-9])\.\d$/;

/** The highest book or canto number of either work (the Inferno's 34 cantos): no unit past it, and none numbered 0. */
const HIGHEST_UNIT = Math.max(ODYSSEY_BOOKS, ...Object.values(CANTOS_OF));

/**
 * Whether a bare `number.number` is plainly no book and line of the Odyssey: a number no book or canto has, a version,
 * a subphase or a range of one phase's subphases. A bare subphase number is accepted: `8.3` reads as a subphase in the
 * pattern work's wording before it reads as a line of Book 8.
 */
function plainlyNoBookLine(value: string, m: RegExpMatchArray & { index: number }): boolean {
    const rest = value.slice(m.index + m[0].length);
    const book = Number(m[0].slice(0, m[0].indexOf('.')));
    if (book === 0 || book > HIGHEST_UNIT) return true;
    // A version's dotted triple: a citation's line is never followed by another full stop and a digit.
    if (/^\.\d/.test(rest)) return true;
    const subphase = SUBPHASE_NUMBER.exec(m[0]);
    if (subphase === null) return false;
    // A subphase alone, or the start of a range of subphases of one phase.
    if (!/^[\d\-–]/.test(rest)) return true;
    const range = /^[-–]([1-9])\.\d(?![\d\-–.])/.exec(rest);
    return range !== null && range[1] === subphase[1];
}

/** The first bare `number.number` in a string that may be a book and line of the Odyssey, or null. */
function bareBookLineIn(value: string): string | null {
    for (const m of value.matchAll(DOTTED_NUMBER)) {
        const at = m as RegExpMatchArray & { index: number };
        if (OWNED_DOTTED_NUMBER.test(value.slice(0, at.index)) || plainlyNoBookLine(value, at)) continue;
        return m[0];
    }
    return null;
}

/** What the strings rule refuses in a string: an Odyssey citation by book and line, or a bare pair that may be one (with the pair). */
export type StringLineCitation = { readonly kind: 'ODYSSEY_LINE' } | { readonly kind: 'BARE_BOOK_LINE'; readonly number: string };

/** The strings rule over one string value; null when it holds neither shape. */
export function stringLineCitation(value: string): StringLineCitation | null {
    if (ODYSSEY_LINE_CITATION.test(value)) return { kind: 'ODYSSEY_LINE' };
    const number = bareBookLineIn(value);
    return number === null ? null : { kind: 'BARE_BOOK_LINE', number };
}

/** A Commedia citation by canto and line, the cantica abbreviated or named and the canto in figures or roman numerals. */
const CANTO_LINE_CITATION = /\b(?:Inf(?:erno)?|Purg(?:atorio)?|Par(?:adiso)?)(?!\p{L})\.?\s*(?:\d+|[IVXLCivxlc]+)\s*[.,:]\s*\d+/u;
/**
 * A unit or a passage written as a stable key: a work's or a cantica's prefix, a full stop and a number (`od.12`,
 * `inf.6.52`, `par.33.145`), in any case. The strings rule lets the key form through in a pattern FILE, where it names
 * a unit; a gloss names no unit, so there it is refused whatever its case.
 */
const UNIT_KEY_CITATION = /\b(?:od|inf|purg|par)\.\d+/i;
/** A paragraph mark with its number (a Butler citation's form). */
const PARAGRAPH_MARK = /¶\s*\d+/;
/** A line number written in words. */
const LINE_NUMBER_WORDS = /\blines?\s+\d+/i;
/**
 * A verse or line number: the word "verse" with one number that is no count ("verse 165", "Verse 4"; "verse 3 times"
 * is a count), the plural with a range or a list ("verses 160-170", "verses 3 and 4"; "read verses 3 times" is none),
 * or an abbreviation in lower case ("vv. 160", "v. 4", "l. 165", "ll. 160"), which a capital or a contraction never
 * writes ("Henry V. 3 men", "I'll. 3").
 */
const VERSE_NUMBER = /\bverse\s*\d+(?!\d)(?!\s*(?:times|more|over|again)\b)|\bverses\s*\d+\s*(?:[-\u2010-\u2015]|to\b|and\b|,)\s*\d+/i;
const VERSE_ABBREVIATION = /(?<!['\u2019])\b(?:vv?|ll?)\.\s*\d+/;
/** A book or a canto, in figures or roman numerals, then a separator and its line or verse: "book 12, verse 165", "bk 12: 165", "canto XXVI, 90". */
const BOOK_AND_LINE = /\b(?:books?|bks?\.?|cantos?)\s*(?:\d+|[ivxlc]+)\b\s*[,.:;]\s*(?:(?:verses?|vv?\.|ll?\.|lines?)\s*)?\d+/i;
/**
 * A pair of numbers joined by a colon (its first in figures or roman numerals), standing alone, its second of two to
 * four digits; a clock time is let through (`clockTime`), and so is a time with its seconds ("12:30:45" is read whole,
 * never as "30:45"), a pair whose second number is one digit (a score or a ratio: "2:1", "3:2", "10:4"; a line of a
 * book under 10 is cited by nobody), and one whose first number no book or canto has (0, or past `HIGHEST_UNIT`).
 */
const COLON_PAIR = /(?<![\p{L}\p{N}:.])(\d{1,3}|[IVXLC]+):(\d{2,4})(?![\p{L}\p{N}]|:\d)/gu;
/** A clock time: an hour of the day and two-digit minutes. */
const clockTime = (first: string, second: string): boolean => /^\d+$/.test(first) && Number(first) <= 23 && /^[0-5]\d$/.test(second);
/**
 * A book in capital roman numerals with its line after a full stop or a comma and no space: "XII.165", "IX,105". Spaced
 * ("XII, 165") it is the form a regnal number takes before a count ("Boniface VIII, 3 years later", "Louis XIV, 14
 * men"), so it is a citation only with a book or canto word before it, which `BOOK_AND_LINE` reads.
 */
const ROMAN_BOOK_LINE = /\b[IVXLC]+[.,]\d+/;
/** An Odyssey citation whose book and line stand apart: "Od. XII 165", "Odyssey 12 165"; `Od` a whole word ("Odil 3 apples" is none). */
const ODYSSEY_SPACED = /\bOd(?:yssey)?(?!\p{L})\.?\s*(?:\d+|[IVXLivxl]+)\s+\d+/u;

/** Whether a text holds a colon pair that is no clock time, and whose first number some book or canto has. */
function colonPairIn(text: string): boolean {
    for (const m of text.matchAll(COLON_PAIR)) {
        if (clockTime(m[1], m[2])) continue;
        if (/^\d+$/.test(m[1]) && (Number(m[1]) === 0 || Number(m[1]) > HIGHEST_UNIT)) continue;
        return true;
    }
    return false;
}

/** The citation shapes a gloss may not hold, in the order `citationIn` asks them. */
export const GLOSS_CITATION_SHAPES = [
    'ODYSSEY_LINE',
    'LINE_SOURCE',
    'CANTO_LINE',
    'UNIT_KEY',
    'BARE_BOOK_LINE',
    'PARAGRAPH',
    'LINE_NUMBER',
    'VERSE',
    'BOOK_LINE',
    'COLON_PAIR',
    'ROMAN_LINE',
    'ODYSSEY_SPACED',
] as const;
export type GlossCitationShape = (typeof GLOSS_CITATION_SHAPES)[number];

/** The first citation shape a gloss holds (the header's list, in that order), or null when it cites nothing. */
export function citationIn(text: string): GlossCitationShape | null {
    if (ODYSSEY_LINE_CITATION.test(text)) return 'ODYSSEY_LINE';
    if (GREEK_LINE.test(text)) return 'LINE_SOURCE';
    if (CANTO_LINE_CITATION.test(text)) return 'CANTO_LINE';
    if (UNIT_KEY_CITATION.test(text)) return 'UNIT_KEY';
    if (bareBookLineIn(text) !== null) return 'BARE_BOOK_LINE';
    if (PARAGRAPH_MARK.test(text)) return 'PARAGRAPH';
    if (LINE_NUMBER_WORDS.test(text)) return 'LINE_NUMBER';
    if (VERSE_NUMBER.test(text) || VERSE_ABBREVIATION.test(text)) return 'VERSE';
    if (BOOK_AND_LINE.test(text)) return 'BOOK_LINE';
    if (colonPairIn(text)) return 'COLON_PAIR';
    if (ROMAN_BOOK_LINE.test(text)) return 'ROMAN_LINE';
    if (ODYSSEY_SPACED.test(text)) return 'ODYSSEY_SPACED';
    return null;
}
