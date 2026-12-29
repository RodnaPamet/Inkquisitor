/**
 * THE CITATION SHAPES THE PATTERN WORK REFUSES, DEFINED ONCE (Phase 8.1; D53, D92). D53 cites the Odyssey by book and
 * Butler's paragraph, never by a line of the Greek. Two readers hold that rule with these shapes, and neither copies
 * them: the D53 guard (`tests/unit/patterns/odyssey-no-line-numbers.test.ts`), over every file of the pattern work,
 * and the dissection's validator, over every gloss a model writes (LINE_CITATION, `./dissect/validate.ts`).
 *
 *   EVERY READER FOLDS ITS TEXT FIRST (NFKC), so a full-width figure or letter, a ligature or a roman numeral
 *   character reads as its plain form ("Inf. ２６.９０" is "Inf. 26.90").
 *
 *   THE WORDS RULE (`lineCitationProblem`), over each line of a file: an Odyssey citation by book and line in the forms
 *   the research and the classical editions write one (the book in figures or in roman numerals of either case, a
 *   full stop, a colon or a comma, then the line in figures; or a dash or a slash, then a line past the last book,
 *   "Odyssey 12–165", "Odyssey 12/165", since a dash between two books is a range of them, "Od. 9–12 is a frame"), or
 *   the words of the Greek's line source (its editor, or a Greek line). The book shape's `Od` is case-sensitive on
 *   purpose: the stable keys are lower case (`od.12.14.song`) and name a book and a Butler paragraph. `Od` and
 *   `Odyssey` are read as whole words, but a figure or a numeral written straight after them is still the book: a
 *   figure always ("Od12.165"), and roman letters of either case when they are a numeral some book or canto has
 *   (`bookLineIn`: "OdXII.165", "Odxii.165"), so a name that begins with the letters is no citation ("Odil, 3 apples":
 *   IL is no numeral).
 *
 *   THE STRINGS RULE (`stringLineCitation`), over every string a pattern file holds once parsed or cooked: the book
 *   shape above, or a bare `number.number` that may be a book and a line of the Odyssey. A bare pair is let through
 *   when it is one of these: a Commedia citation (its cantica, abbreviated or named, before it), a stable key's own
 *   number (`inf.3`), a number no book or canto has (0, or past the highest unit of either work), a version's dotted
 *   triple, a subphase (`8.3`, one digit and one digit) or a range of one phase's subphases.
 *
 *   A GLOSS (`citationIn`): the dissection's gloss is one plain sentence about the passage, so it cites nothing at
 *   all. The gloss shapes are a HEURISTIC THAT REFUSES IN DOUBT: a gloss refused costs one occurrence, a citation let
 *   through brings a line number back (D53). So most exemptions are narrow and conjunctive, meant to let text through
 *   where the shape itself says it is no citation; two are broad and are accepted misses (WHAT PASSES, below); and the
 *   shapes still refuse some innocent text and let some real citations through, both listed below. Every shape above
 *   that is a citation is refused in a gloss, and so is:
 *     - the Odyssey's book shape with whatever joins its book and line, a dash or a slash before any line ("Odyssey
 *       12–14", "Od. 9–12" included: a gloss cites no book either), and with a line in roman numerals after a roman book
 *       ("Od. XII.clxv"; `bookLineIn`: well formed, and in capitals only written straight after the separator);
 *     - a Commedia citation by canto and line, its canto and line joined by a full stop, a comma, a colon, a dash or a
 *       slash ("Inf. 5.121", "Inf 5.121", "Inferno V, 121", "Inf. 26–90", "Inf. 26/90"; a roman line after a roman
 *       canto too, "Inferno XXVI.xc", "Inferno XXVI, xc", "Inferno XXVI.XC") or apart ("Inferno XXVI 90", "Inf. 26
 *       90", "Purgatorio 5 121": the counterpart of the Odyssey's spaced form), the cantica a whole word as `Od` is, a
 *       figure or a canto's numeral of either case written straight after it
 *       still the canto ("InfXXVI.90", "Infxxvi.90", "ParadisoXXXIII, 145", "InfernoXXVI 90"; "At the Parc, 3
 *       dancers": C is no canto); apart, an abbreviation followed by a space counts only with its full stop ("Inf. 26
 *       90"; "a Par 4 hole" is golf), and a count or measure word after the line makes it none ("the Paradiso 3 4
 *       times");
 *     - a stable key's form in any case (`od.12.165`, `inf.6.52`: the strings rule's exemption for a key is a file's,
 *       never a gloss's), and a paragraph mark ("¶ 3");
 *     - a line or verse number in words ("line 23", "lines 23-25", "verse 165", "verses 165", "verses 160 ff.",
 *       "verses 160-170"), unless a word of the closed list `COUNT_AND_MEASURE_WORDS`, plural count nouns and units
 *       only, follows the number ("verse 40 years before", "a verse 3 lines long", "a line 10 miles long", "in line 3
 *       hours", "a line 3 inches long"); any other word after it leaves a citation, an adverb, an adjective or a
 *       singular noun included ("line 10 of the canto", "line 90 long after", "at line 90 time stops");
 *     - a verse or line abbreviation with its number: in lower case always ("vv. 160", "v. 4", "l. 165", "ll. 160"),
 *       with a capital ("V. 121", "Vv. 160", "L. 34") unless it has a regnal number's shape (`regnalShape`: a
 *       capitalised name word just before it AND a count or measure word just after the number, "Henry V. 3 men";
 *       "Dante V. 121" is refused); quoted too ("'vv. 160-170'", "'l. 165'"): only a contraction's full stop is none, a
 *       letter then an apostrophe before the letters ("I'll. 3", "we'll. 3");
 *     - a book or a canto word with a line or verse after it, joined as the shapes above join one ("book 12, verse 165",
 *       "canto XXVI, 90", "in canto 26, 90", "book 12–165", "canto XXVI, xc");
 *     - a number pair joined by a colon ("12:165", "9:105", "XII:165"), unless it is a clock time ("9:45"; with its
 *       seconds, "12:30:45"), its second number is one digit ("2:1", "3:2", "10:4"), or its first is a number no book
 *       or canto has (0 or past 34: "98:85"; a roman numeral past XXXIV);
 *     - a book in capital roman numerals with its line after a full stop or a comma: unspaced always ("XII.165",
 *       "XI.40", "X.5"), spaced ("XII, 165", "(XII, 165)", "XXVI. 90", "X, 90") unless it has a regnal number's shape:
 *       a count or measure word just after the number AND, for a numeral of two letters or more, a capitalised name
 *       word just before it ("Louis XIV, 14 men", "Boniface VIII, 3 years later"; "Homer XII, 165", "After XII, 165
 *       the crew starves", "Thus XXVI. 90 ends." are refused); for a single letter, the count word alone and no
 *       cantica's English name before it ("and I, 30 years on" passes, "Purgatory V, 121" is refused); a word that
 *       introduces a citation ("See", "In", "At", "Compare" …) or names a cantica in English ("Hell", "Purgatory",
 *       "Paradise") is no name there (`NOT_A_NAME`);
 *     - an Odyssey citation whose book and line stand apart ("Od. XII 165", "Odyssey 12 165", "Odxii 165").
 *   In the colon pair, the roman book and line, the numeral written straight after a work's or a cantica's name and the
 *   Commedia's spaced form, a roman numeral is a book's or a canto's only from I to XXXIV, so a single L, C, D or M is
 *   a letter ("Appendix C.3", "Section C.3", "Appendix D.4", "Parc, 3" pass), and a numeral that is not well formed
 *   is none ("Odil", "Odic").
 *
 *   WHAT PASSES. Beside the word and number boundaries each shape is read within, the narrow, conjunctive exemptions:
 *   a regnal number's shape (a count or measure word after the number AND a name word before a numeral of two letters
 *   or more or a capital abbreviation, or, before a single-letter numeral, no cantica's English name); a count or unit
 *   word of the list after "verse N", "line N" or a spaced Commedia canto and line; a colon pair whose first number is
 *   past every book and canto; a roman numeral past XXXIV or not well formed; in the spaced Commedia form, a cantica
 *   abbreviated without its full stop; a contraction's full stop; and the strings rule's bare-pair exemptions, which a
 *   gloss shares (the subphase shape, one digit and one digit, "3.5 hours", and a range of them; a version; a first
 *   number of 0 or past 34). And two BROAD exemptions, which no context narrows and which are accepted misses rather
 *   than shapes nobody cites: a colon pair whose second number is one digit ("2:1", but also "1:1", an opening line),
 *   and one that reads as a clock time ("9:45").
 *
 *   ACCEPTED: INNOCENT TEXT IS REFUSED, among it: a colon pair whose first number some book or canto has and whose second has
 *   two to four digits, though it means a score, a ratio, a scale or an hour past 23 ("30:28", "25:18", "1:100",
 *   "1:250", "24:00"), which reads exactly as a book or canto and a line; a decimal, a dotted time or a section number
 *   whose first part is 1 to 34 ("a 12.5 mile walk", "at 9.30", "Section 12.3"); a numeral that is also a letter or a
 *   section number, written straight before its number ("a V.8 engine", "Section IV.2"); a word that runs on from a
 *   cantica's abbreviation in a canto's numeral ("The Infix, 3 letters long"); a regnal number with no word of the
 *   list after its number, or with a lower-case word before it ("Louis XIV, 14 of his men", "Elizabeth I, 1533",
 *   "stage IV, 2 years later"); a line or verse number followed by a word off the list ("the line 50 cars long"); "v."
 *   as versus ("a 5 v. 5 game"), a list of books ("books 3, 4 and 5"), a capitalised "Par" with its numbers joined
 *   ("Par 4, 380 yards"), two numbers after "Odyssey" ("Odyssey 2019 30 mpg"), a range joined by a dash or a slash
 *   after the work's or a cantica's name or after "book" or "canto" ("Od. 9–12", "books 3–5", "Par 4–5"), and a word
 *   that is a well-formed roman numeral after a roman canto ("Inferno XXVI, mix"). A gloss that needs one is refused
 *   LINE_CITATION and its occurrence dropped; the dissection prompt asks a gloss for no book, canto, line or paragraph
 *   number.
 *
 *   ACCEPTED: SOME REAL CITATIONS PASS, among them: a colon pair whose second number is one digit ("1:1", "I:1",
 *   "XXVI:9": an opening line, often cited) or that reads as a clock time ("9:45"), and a bare pair of the subphase
 *   shape ("9.1"); a cantica's English name with Arabic numbers ("Hell 26, 90", "Purgatory 5, 121", "Paradise 33
 *   145"), a comma after the work ("Odyssey, 9, 105", "Inferno, 26, 90"), a cantica not capitalised as a name
 *   ("inferno xxvi, 90", "INFERNO XXVI 90"); an abbreviation without its full stop, a spaced cantica ("Inf 26 90") or
 *   a verse or a line ("vv 160-170", "ll 160"); a word between "line" and its number ("line number 165", "line no.
 *   165"); a citation whose line is followed by a word of the list ("line 5 words fail him", "at line 9 steps away":
 *   the count reading is kept), or that has a regnal number's shape ("Henry V. 3 men" read as Book V, line 3); a
 *   number written in words ("canto twenty-six, line ninety"); a bare pair joined by a dash or a slash ("12/165",
 *   "12–165", "XII–165"), since a date, a score, a range or a road ("I-95") is written so; a roman line in capitals
 *   after a space ("Inferno XXVI, XC", read as a list of cantos) or after a book in figures ("Odyssey 12, ix"). And in
 *   a file the guard reads (the words and strings rules), a dash or a slash before a line some book has ("Odyssey
 *   12–14", read as Books 12 to 14), and every roman line.
 *
 *   These gloss shapes are the gloss's alone: the words and strings rules above never read them, since a file of the
 *   pattern work may well say "verse" or tell a time. The Greek's editor is NOT refused in a gloss: the name is a
 *   citation's only beside the poem, and an author's own book may well have a person of that name.
 *
 * This module spells the refused words, so the guard's word scan leaves it out (its one exemption besides itself).
 * Pure and client-safe.
 */
import { CANTOS_OF, ODYSSEY_BOOKS } from './vocabulary';

/**
 * What joins a book or a canto to its line in the shapes that name the work, a cantica or a book: a full stop, a comma
 * or a colon, and also a dash of any kind or a slash ("Odyssey 12/165", "Odyssey 12–165", "Inf. 26–90").
 */
const BOOK_LINE_SEPARATOR = String.raw`[.,:/\p{Pd}\u2212]`;
/** The separators that join a book and its line and never a range: a dash or a slash may join two books ("Od. 9–12"). */
const JOINED_SEPARATORS: ReadonlySet<string> = new Set(['.', ',', ':']);
/** A roman numeral of any value, in either case, standing alone: a line a classical edition numbers so ("XXVI.xc"). */
const ROMAN_LINE_NUMBER = String.raw`[IVXLCDMivxlcdm]+(?![\p{L}\p{N}])`;

/**
 * A citation of the Odyssey by book and line: the book in figures or in roman numerals of either case, then a full
 * stop, a colon, a comma, a dash or a slash (`BOOK_LINE_SEPARATOR`), then the line, in figures or, in a gloss alone,
 * in roman numerals after a roman book (`bookLineIn`). A list of books after a comma reads as one, and is written as a
 * range. `Od` and `Odyssey` are whole words: a letter after one makes no citation, unless the letters written straight
 * after the name are a roman numeral of either case (the `glued` group), which is the book when some book or canto has
 * it (`bookLineIn`: "OdXII.165", "Odxii.165", "Odysseyxii.165"; "Odil, 3 apples" is a name, IL no numeral). A figure
 * straight after the name is never a letter, so it is the book always ("Od12.165").
 */
const ODYSSEY_LINE_CITATION = new RegExp(
    String.raw`\bOd(?:yssey)?(?:(?!\p{L})\.?\s*(?<book>\d+|[IVXLivxl]+)|(?<glued>[IVXLivxl]+))(?<before>\s*)(?<sep>${BOOK_LINE_SEPARATOR})(?<after>\s*)(?<line>\d+|${ROMAN_LINE_NUMBER})`,
    'gu',
);

/** Whether a text holds an Odyssey citation by book and line (`ODYSSEY_LINE_CITATION`), read as a gloss or as a file of the pattern work. */
function odysseyLineIn(text: string, reading: BookLineReading): boolean {
    return bookLineIn(text, ODYSSEY_LINE_CITATION, reading);
}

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
    const folded = line.normalize('NFKC');
    if (odysseyLineIn(folded, 'FILE')) return 'ODYSSEY_LINE';
    if (LINE_SOURCE_WORDS.test(folded)) return 'LINE_SOURCE_WORD';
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
    const folded = value.normalize('NFKC');
    if (odysseyLineIn(folded, 'FILE')) return { kind: 'ODYSSEY_LINE' };
    const number = bareBookLineIn(folded);
    return number === null ? null : { kind: 'BARE_BOOK_LINE', number };
}

/**
 * A Commedia citation by canto and line, the cantica abbreviated or named and the canto in figures or roman numerals. The
 * cantica is a whole word, as `Od` is (`ODYSSEY_LINE_CITATION`): a roman numeral of either case written straight after it
 * is the canto when some canto has it ("InfXXVI.90", "Infxxvi.90", "ParadisoXXXIII, 145"; "At the Parc, 3 dancers": C
 * is no canto), and a figure straight after it is the canto always ("Inf26.90").
 */
const CANTO_LINE_CITATION = new RegExp(
    String.raw`\b(?:Inf(?:erno)?|Purg(?:atorio)?|Par(?:adiso)?)(?:(?!\p{L})\.?\s*(?<book>\d+|[IVXLCivxlc]+)|(?<glued>[IVXLCivxlc]+))(?<before>\s*)(?<sep>${BOOK_LINE_SEPARATOR})(?<after>\s*)(?<line>\d+|${ROMAN_LINE_NUMBER})`,
    'gu',
);
/**
 * A unit or a passage written as a stable key: a work's or a cantica's prefix, a full stop and a number (`od.12`,
 * `inf.6.52`, `par.33.145`), in any case. The strings rule lets the key form through in a pattern FILE, where it names
 * a unit; a gloss names no unit, so there it is refused whatever its case.
 */
const UNIT_KEY_CITATION = /\b(?:od|inf|purg|par)\.\d+/i;
/** A paragraph mark with its number (a Butler citation's form). */
const PARAGRAPH_MARK = /¶\s*\d+/;

/**
 * The closed list of count and measure words, PLURAL COUNT NOUNS AND UNITS ONLY: after "verse N" or "line N" one makes
 * the number a count or a measure ("verse 40 years before", "a verse 3 lines long", "a line 10 miles long", "in line 3
 * hours", "the line 4 men deep"), after a spaced Commedia canto and line it makes the pair one too ("the Paradiso 3 4
 * times"), and after a regnal number's number it is half of that shape ("Louis XIV, 14 men"). No adverb or adjective
 * ("more", "over", "again", "apart", "long", "deep", "wide", "high") and no singular noun ("time", "step", "word",
 * "line") is on it: each follows a real line number in prose ("line 90 long after", "at line 90 time stops"). A plural
 * of the list may still open the next clause after a real line ("line 5 words fail him", "at line 9 steps away"): the
 * count reading is kept, an accepted miss. A plural off the list leaves a citation ("the line 50 cars long", "Charles
 * II. 2 dogs ran": accepted refusals), so a word joins it only as a unit or a count a measure is commonly written in.
 */
export const COUNT_AND_MEASURE_WORDS: readonly string[] = [
    // Time.
    'seconds', 'minutes', 'hours', 'days', 'weeks', 'months', 'years', 'decades', 'centuries',
    // Length.
    'inches', 'feet', 'yards', 'miles', 'millimetres', 'millimeters', 'mm', 'centimetres', 'centimeters', 'cm', 'metres',
    'meters', 'kilometres', 'kilometers', 'km',
    // People.
    'men', 'women', 'people', 'persons', 'children',
    // Text.
    'words', 'lines', 'pages',
    // Steps and repetitions.
    'steps', 'paces', 'times',
];
const COUNT_WORDS = COUNT_AND_MEASURE_WORDS.join('|');
/** A whole number, or a decimal one ("3.5 miles"), ending where its digits end (never cut short to dodge a count). */
const WHOLE_NUMBER = '\\d+(?:\\.\\d+)?(?!\\.?\\d)';
/** Not followed by a count or measure word. */
const NOT_A_COUNT = `(?!\\s*(?:${COUNT_WORDS})\\b)`;
/** A count or measure word at the start of a text (what follows a number), case ignored. */
const COUNT_FOLLOWS = new RegExp(`^\\s*(?:${COUNT_WORDS})\\b`, 'i');

/** A line number written in words ("line 23", "lines 23-25"), unless a count or measure word follows the number. */
const LINE_NUMBER_WORDS = new RegExp(`\\blines?\\s+${WHOLE_NUMBER}${NOT_A_COUNT}`, 'i');
/**
 * A verse number: "verse 165", "Verse 4", "verses 165", "verses 160 ff.", "verses 160-170", "verses 3 and 4", unless
 * a count or measure word follows the number ("verse 3 times", "He read verses 3 times", "verse 40 years before").
 */
const VERSE_NUMBER = new RegExp(`\\bverses?\\s*${WHOLE_NUMBER}${NOT_A_COUNT}`, 'i');
/**
 * A verse or line abbreviation with its number: "vv. 160", "v. 4", "l. 165", "ll. 160", always in lower case, and
 * "V. 121", "Vv. 160", "L. 34" with a capital unless it has a regnal number's shape (`regnalShape`: "Henry V. 3 men";
 * "Dante V. 121" is refused). A contraction's full stop is none: a letter, an apostrophe, then the letters ("I'll. 3",
 * "we’ll. 3"). An apostrophe with no letter before it is a quotation mark, so a quoted abbreviation is refused ("'vv.
 * 160-170'", "'l. 165'", "'V. 4").
 */
const VERSE_ABBREVIATION = /(?<!\p{L}['\u2019])\b([vV][vV]?|[lL][lL]?)\.\s*\d+/gu;
/** A book or a canto, in figures or roman numerals, then a separator and its line or verse: "book 12, verse 165", "bk 12: 165", "canto XXVI, 90". */
const BOOK_AND_LINE = new RegExp(
    String.raw`\b(?:books?|bks?\.?|cantos?)\s*(?<book>\d+|[ivxlc]+)\b(?<before>\s*)(?<sep>[;]|${BOOK_LINE_SEPARATOR})(?<after>\s*)(?:(?:verses?|vv?\.|ll?\.|lines?)\s*)?(?<line>\d+|${ROMAN_LINE_NUMBER})`,
    'giu',
);
/**
 * A pair of numbers joined by a colon (its first in figures or roman numerals), standing alone, its second of two to
 * four digits; a clock time is let through (`clockTime`), and so is a time with its seconds ("12:30:45" is read whole,
 * never as "30:45"), a pair whose second number is one digit (a score or a ratio: "2:1", "3:2", "10:4"), and one whose
 * first number no book or canto has (0, past `HIGHEST_UNIT`, or a roman numeral that is none: `bookNumeral`). The
 * one-digit second part is an ACCEPTED MISS, not a shape nobody cites: a line under 10 is cited too, an opening line
 * most of all ("1:1", "I:1", "XXVI:9" pass), and so is a citation shaped as a clock time ("9:45").
 */
const COLON_PAIR = /(?<![\p{L}\p{N}:.])(\d{1,3}|[IVXLC]+):(\d{2,4})(?![\p{L}\p{N}]|:\d)/gu;
/** A clock time: an hour of the day and two-digit minutes. */
const clockTime = (first: string, second: string): boolean => /^\d+$/.test(first) && Number(first) <= 23 && /^[0-5]\d$/.test(second);
/**
 * A book in capital roman numerals, then a full stop or a comma, then its line: "XII.165", "IX,105", and spaced, "XII,
 * 165", "(XII, 165)", "XXVI. 90", "X, 90". Spaced, it is also the form a regnal number takes before a count ("Boniface
 * VIII, 3 years later", "Louis XIV, 14 men", "Henry V. 3 men"), so a spaced one is let through only with a regnal
 * number's shape (`regnalShape`): a count or measure word after the number, and a capitalised name word before a
 * numeral of two letters or more, or no cantica's English name before a single letter ("and I, 30 years on": a pronoun
 * or a letter; "Purgatory V, 121" is a citation). A numeral that no book or canto has is no book ("Appendix C.3",
 * "Section C.3": `bookNumeral`).
 */
const ROMAN_BOOK_LINE = /\b([IVXLC]+)(\s*)[.,](\s*)\d+/g;
/**
 * An Odyssey citation whose book and line stand apart: "Od. XII 165", "Odyssey 12 165", and with the numeral written
 * straight after the name, "OdXII 165", "Odxii 165", when some book or canto has it (`gluedNumeralCounts`: "Odil 3
 * apples" is none).
 */
const ODYSSEY_SPACED = /\bOd(?:yssey)?(?:(?!\p{L})\.?\s*(?:\d+|[IVXLivxl]+)|([IVXLivxl]+))\s+\d+/gu;
/**
 * A Commedia citation whose canto and line stand apart, the counterpart of `ODYSSEY_SPACED`: the cantica named as a
 * whole word, or abbreviated WITH its full stop, a canto some cantica has, in figures or roman numerals, a space and the
 * line ("Inferno XXVI 90", "Inf. 26 90", "Purgatorio 5 121", "Paradiso 33 145"), or a roman numeral of either case
 * written straight after the cantica, abbreviated or named ("InfernoXXVI 90", "InfXXVI 90": no golf score is written
 * so). An abbreviation without its full stop, a space after it, is none ("a Par 4 hole 380 yards", "the Par 4 10th hole":
 * golf; "Inf 26 90" passes, an accepted miss), and a count or measure word after the line makes the pair none.
 */
const CANTO_SPACED =
    /(?:(?:\b(?:Inf|Purg|Par)\.|\b(?:Inferno|Purgatorio|Paradiso)(?!\p{L})\.?)\s*(\d+|[IVXLCivxlc]+)|\b(?:Inf(?:erno)?|Purg(?:atorio)?|Par(?:adiso)?)([IVXLCivxlc]+))\s+\d+(?!\.?\d)/gu;

/** A roman numeral of a book or canto: I to XXXIV (the Inferno's 34 cantos are the most), never L, C, D or M. */
function bookNumeral(numeral: string): boolean {
    const s = numeral.toUpperCase();
    if (s === '' || !/^X{0,3}(?:IX|IV|V?I{0,3})$/.test(s)) return false;
    const value = (c: string): number => (c === 'X' ? 10 : c === 'V' ? 5 : 1);
    let total = 0;
    for (let i = 0; i < s.length; i++) {
        const here = value(s.charAt(i));
        total += i + 1 < s.length && here < value(s.charAt(i + 1)) ? -here : here;
    }
    return total >= 1 && total <= HIGHEST_UNIT;
}

/** A book or canto number, in figures or roman numerals, that some book or canto has (1 to `HIGHEST_UNIT`). */
function unitNumber(unit: string): boolean {
    return /^\d+$/.test(unit) ? Number(unit) >= 1 && Number(unit) <= HIGHEST_UNIT : bookNumeral(unit);
}

/**
 * Whether a match of a name-led citation shape counts: one whose numeral was written straight after the name (the
 * shape's one capturing group, the glued numeral) counts only when the numeral is one some book or canto has
 * (`bookNumeral`), since a name that runs on in numeral letters is a word ("Odil", "Parc"); every other match counts.
 */
function gluedNumeralCounts(m: RegExpMatchArray): boolean {
    const glued = m[1];
    return glued === undefined || bookNumeral(glued);
}

/** Whether a text holds a match of a name-led citation shape whose one capturing group is the glued numeral (`ODYSSEY_SPACED`) that counts. */
function nameLedCitationIn(text: string, shape: RegExp): boolean {
    for (const m of text.matchAll(shape)) if (gluedNumeralCounts(m)) return true;
    return false;
}

/** A well-formed roman numeral of any value, in either case ("xc", "CLXV"; "mid", "dim" and "did" are none). */
function romanNumeral(numeral: string): boolean {
    return numeral !== '' && /^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/.test(numeral.toUpperCase());
}

/**
 * How a book-line shape is read: as a GLOSS, which cites nothing, so every match counts; or as a FILE of the pattern
 * work (the D53 guard's words and strings rules), where a book range is written ("Od. 9–12 is a frame"), so a dash or a
 * slash counts there only with a line no book has (past `ODYSSEY_BOOKS`: "Odyssey 12–165"), and a roman line not at all.
 */
type BookLineReading = 'GLOSS' | 'FILE';

/**
 * Whether a text holds a match of a book-line shape (`ODYSSEY_LINE_CITATION`, `CANTO_LINE_CITATION`, `BOOK_AND_LINE`:
 * named groups `book` or `glued`, `before`, `sep`, `after`, `line`) that counts:
 *   - a numeral written straight after the name (`glued`) only when some book or canto has it (`bookNumeral`), since a
 *     name that runs on in numeral letters is a word ("Odil", "Parc");
 *   - a line in figures always in a gloss; in a file, with a dash or a slash, only past the last book (the reading above);
 *   - a line in roman numerals ("Inferno XXVI.xc") only in a gloss, only after a roman book, only well formed
 *     (`romanNumeral`), and in capitals only written straight after its separator ("XXVI.XC"), since "Inferno XXVI,
 *     XXVII" lists cantos and "XXVI. I" opens a sentence.
 */
function bookLineIn(text: string, shape: RegExp, reading: BookLineReading): boolean {
    for (const m of text.matchAll(shape)) {
        const g = m.groups ?? {};
        if (g.glued !== undefined && !bookNumeral(g.glued)) continue;
        const line = g.line ?? '';
        if (/^\d+$/.test(line)) {
            if (reading === 'FILE' && !JOINED_SEPARATORS.has(g.sep ?? '') && Number(line) <= ODYSSEY_BOOKS) continue;
            return true;
        }
        if (reading === 'FILE') continue;
        const book = g.book ?? g.glued ?? '';
        if (/^\d+$/.test(book) || !bookNumeral(book) || !romanNumeral(line)) continue;
        if (line === line.toUpperCase() && ((g.before ?? '') !== '' || (g.after ?? '') !== '')) continue;
        return true;
    }
    return false;
}

/** The three canticas' English names: a numeral after one is its canto, never a regnal number. */
const ENGLISH_CANTICAS: ReadonlySet<string> = new Set(['Hell', 'Purgatory', 'Paradise']);
/** The capitalised words that introduce a citation, or name a cantica in English: never the name a regnal number follows. */
const NOT_A_NAME: ReadonlySet<string> = new Set(['See', 'Cf', 'Compare', 'In', 'At', 'From', 'And', 'Or', 'Also', ...ENGLISH_CANTICAS]);
/** A capitalised word (a capital and lower-case letters) standing alone just before the end of a text, then white space. */
const NAME_WORD_AT_END = /(?<![\p{L}\p{N}'\u2019])(\p{Lu}\p{Ll}+)\s+$/u;

/** The capitalised word standing just before `at`, or null. */
function capitalisedWordBefore(text: string, at: number): string | null {
    return NAME_WORD_AT_END.exec(text.slice(0, at))?.[1] ?? null;
}

/** Whether a capitalised name word stands just before `at` ("Louis XIV", "Henry V."), none of `NOT_A_NAME`. */
function nameWordBefore(text: string, at: number): boolean {
    const word = capitalisedWordBefore(text, at);
    return word !== null && !NOT_A_NAME.has(word);
}

/**
 * Whether a roman numeral or a capital abbreviation, starting at `start`, with its number ending at `end`, has a regnal
 * number's shape: BOTH a count or measure word just after the number ("Louis XIV, 14 men", "Henry V. 3 men") AND, for
 * a numeral of two letters or more or an abbreviation, a capitalised name word just before it (`nameWordBefore`), or,
 * for a single-letter numeral (a pronoun or a letter: "and I, 30 years on"), no cantica's English name before it. One
 * half alone exempts nothing: "Homer XII, 165" and "After XII, 165 the crew starves" have the name and no count,
 * "stage IV, 2 years later" the count and no name.
 */
function regnalShape(text: string, start: number, end: number, single: boolean): boolean {
    if (!COUNT_FOLLOWS.test(text.slice(end))) return false;
    if (single) return !ENGLISH_CANTICAS.has(capitalisedWordBefore(text, start) ?? '');
    return nameWordBefore(text, start);
}

/** Whether a text holds a verse or line abbreviation with its number that has no regnal number's shape (`VERSE_ABBREVIATION`). */
function verseAbbreviationIn(text: string): boolean {
    for (const m of text.matchAll(VERSE_ABBREVIATION)) {
        const first = m[1].charAt(0);
        if (first === first.toUpperCase() && regnalShape(text, m.index, m.index + m[0].length, false)) continue;
        return true;
    }
    return false;
}

/** Whether a text holds a colon pair that is no clock time, and whose first number some book or canto has. */
function colonPairIn(text: string): boolean {
    for (const m of text.matchAll(COLON_PAIR)) {
        if (clockTime(m[1], m[2])) continue;
        if (!unitNumber(m[1])) continue;
        return true;
    }
    return false;
}

/** Whether a text holds a roman book and its line (`ROMAN_BOOK_LINE`): a book's numeral, unspaced, or spaced with no regnal number's shape. */
function romanLineIn(text: string): boolean {
    for (const m of text.matchAll(ROMAN_BOOK_LINE)) {
        if (!bookNumeral(m[1])) continue;
        const spaced = m[2] !== '' || m[3] !== '';
        if (spaced && regnalShape(text, m.index, m.index + m[0].length, m[1].length < 2)) continue;
        return true;
    }
    return false;
}

/** Whether a text holds a spaced Commedia citation (`CANTO_SPACED`) whose canto some cantica has, with no count after it. */
function cantoSpacedIn(text: string): boolean {
    for (const m of text.matchAll(CANTO_SPACED)) {
        // The canto apart from the cantica, or written straight after it.
        if (!unitNumber(m[1] ?? m[2])) continue;
        if (COUNT_FOLLOWS.test(text.slice(m.index + m[0].length))) continue;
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
    'CANTO_SPACED',
] as const;
export type GlossCitationShape = (typeof GLOSS_CITATION_SHAPES)[number];

/** The first citation shape a gloss holds (the header's list, in that order), or null when it cites nothing. */
export function citationIn(raw: string): GlossCitationShape | null {
    // Read as a reader sees it: full-width digits and letters, ligatures and the like folded to their plain forms.
    const text = raw.normalize('NFKC');
    if (odysseyLineIn(text, 'GLOSS')) return 'ODYSSEY_LINE';
    if (GREEK_LINE.test(text)) return 'LINE_SOURCE';
    if (bookLineIn(text, CANTO_LINE_CITATION, 'GLOSS')) return 'CANTO_LINE';
    if (UNIT_KEY_CITATION.test(text)) return 'UNIT_KEY';
    if (bareBookLineIn(text) !== null) return 'BARE_BOOK_LINE';
    if (PARAGRAPH_MARK.test(text)) return 'PARAGRAPH';
    if (LINE_NUMBER_WORDS.test(text)) return 'LINE_NUMBER';
    if (VERSE_NUMBER.test(text) || verseAbbreviationIn(text)) return 'VERSE';
    if (bookLineIn(text, BOOK_AND_LINE, 'GLOSS')) return 'BOOK_LINE';
    if (colonPairIn(text)) return 'COLON_PAIR';
    if (romanLineIn(text)) return 'ROMAN_LINE';
    if (nameLedCitationIn(text, ODYSSEY_SPACED)) return 'ODYSSEY_SPACED';
    if (cantoSpacedIn(text)) return 'CANTO_SPACED';
    return null;
}
