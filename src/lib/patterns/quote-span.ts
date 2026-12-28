/**
 * THE PATTERN SPAN CHECK (Phase 8.1, rule 2 applied to a dissection; D57): a quote counts only where code finds it in
 * the unit's own text, and the span it cites is where it was found. It is shared, so that the dissection's validator
 * (locating every quote it keeps, `spanLocator`) and 8.2's mount gate (checking a stored span against the committed
 * text, `spanHolds`) read a quote with ONE fold.
 *
 * THE FOLD (`patternFold`) is 4.0's (`foldWithOrigins`, `src/lib/sources/quote.ts`, used here and never changed, so the
 * source facts, the bible facts and the draft reading keep their behaviour and their records): Unicode NFKC, lower
 * case, curly quotes and dashes made plain, invisible characters dropped, and every run of whitespace one space, so a
 * line break and the indent of the next line of verse read as the one space a quote joins its lines with. A second
 * pass, keeping each character's origin, then reads past what a quoted copy of the same words may spell otherwise:
 *   1. every single and double quotation mark is dropped (the Commedia transcription marks italics with single quotes,
 *      and a copied quote may begin inside a speech or leave its marks out);
 *   2. a run of dashes is one dash (the transcriptions' 7-bit double hyphen against an em dash), and a space beside a
 *      dash is dropped (a dash written with spaces against one written without);
 *   3. a LATIN, GREEK OR CYRILLIC letter is decomposed (NFD) and its combining marks are dropped, and so is every
 *      combining mark that follows such a letter in the fold (the transcriptions are 7-bit, and a model may write the
 *      accents back; a source in decomposed form loses its marks the same way). Nothing else is decomposed and no
 *      other mark is dropped: a Hangul syllable stays one character, so 가 is never the first part of 갔; a Devanagari
 *      vowel sign stays on its consonant, so काम never reads as कम; a kana keeps its voicing mark, so が never reads as
 *      か. Any other character and the marks that follow it are one CHARACTER of the fold, recomposed (NFC), so a
 *      decomposed spelling of it (か and U+3099) reads as the composed one (が). A kept mark with no character before it
 *      to join (at the start, or after a space, a dash or a quotation mark) is a character of its own;
 *   4. spaces are collapsed again and the trailing one dropped.
 * Both sides are folded alike, so each rule only ever lets more copies match. What the rules read alike is spelling:
 * a quotation mark, a dash's width and spacing, and an accent of the three alphabets a quoted copy may spell without
 * one (where an accent is all that tells two words apart, as in año and ano, they read alike: the looseness the 7-bit
 * transcriptions need). No rule reads two different characters of any other script as one.
 *
 * THE SEARCH: a quote must fold to at least `PATTERN_QUOTE_MIN_FOLDED_CHARS` characters (4.0's floor, so a short quote
 * cannot match by chance) and occur as ONE contiguous run OF WHOLE CHARACTERS: it may not begin with a mark the fold
 * kept, and a run of the text it matches may not be followed by one, since that run would end inside a character (a
 * quote ending in क against the text's का). The first such run is the one found; the search is linear in the text
 * (`firstWhole`). There is no folded maximum: what is stored is judged on its own length, the unit's characters from
 * `start` to `end`, by the caller (QUOTE_TOO_LONG).
 *
 * THE SPAN is mapped back to the text's own characters: `start` is where the first matched character came from, and
 * `end` is just past the last one, past the combining marks that follow it too, so a stored slice never splits a
 * character from its accent, and it folds to exactly what the quote folds to: the stored slice is the quote's
 * characters, in the text's spelling. A caller that must find a later occurrence locates in the piece that holds it
 * and moves the span by the piece's offset, as the validator does.
 *
 * `spanLocator(text)` folds `text` once, the first time a quote needs it (never for a quote too short to look for), so
 * a call's many quotes cost one fold of its piece and one search each.
 *
 * Client-safe: pure. It reads characters only through calls (`codePointAt`, `charCodeAt`, a string's iterator), never
 * by element access, so a test can count its work.
 */
import { FACT_QUOTE_MIN_CHARS, foldWithOrigins } from '@/lib/sources/quote';

/** A quote that folds shorter than this could match by chance: refused (4.0's floor). */
export const PATTERN_QUOTE_MIN_FOLDED_CHARS: number = FACT_QUOTE_MIN_CHARS;

/** A text folded, with, for each UTF-16 unit of `text`, the index of the original character it came from. */
export interface PatternFolded {
    readonly text: string;
    readonly origin: readonly number[];
}

/** Why a quote was not located: it folds too short to look for, or it does not occur in the text. */
export type SpanRefusal = 'TOO_SHORT' | 'NOT_FOUND';

/** Where a quote is, as offsets into the text it was located in, or why it is not. */
export type SpanResult = { readonly ok: true; readonly start: number; readonly end: number } | { readonly ok: false; readonly reason: SpanRefusal };

const SPACE = ' ';
const DASH = '-';
/** What 4.0's fold leaves of every single and double quotation mark: each is dropped. */
const QUOTATION_MARKS: ReadonlySet<string> = new Set(["'", '"']);
const MARK = /^\p{M}$/u;
/** The scripts whose letters lose their combining marks (rule 3 of the header). */
const LETTER_LOSES_MARKS = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]$/u;
/** The first code point that may decompose: below it, every character is its own base. */
const FIRST_NON_ASCII = 0x80;

/** Whether an ASCII code point is a Latin letter (4.0's fold has lowered its case, but both cases are read). */
function asciiLetter(cp: number): boolean {
    return (cp >= 0x61 && cp <= 0x7a) || (cp >= 0x41 && cp <= 0x5a);
}

/** `text` folded as the pattern span check compares it (the header's fold), with the origin of every folded character. */
export function patternFold(text: string): PatternFolded {
    const first = foldWithOrigins(text);
    const folded = first.text;
    const chars: string[] = [];
    const origin: number[] = [];
    let last = '';
    /** Whether the last letter the fold holds loses the marks after it (rule 3): a Latin, Greek or Cyrillic one. */
    let marksDropped = false;
    /** A character being gathered (rule 3): one that keeps its marks, or a kept mark with nothing to join, and the marks after it. */
    let pending: { chars: string; from: number; marked: boolean } | null = null;
    const push = (c: string, from: number) => {
        chars.push(c);
        for (let k = 0; k < c.length; k += 1) origin.push(from);
        last = c;
    };
    const pop = () => {
        const c = chars.pop();
        if (c !== undefined) origin.length -= c.length;
        last = chars.length > 0 ? chars[chars.length - 1] : '';
    };
    const flush = () => {
        if (pending === null) return;
        push(pending.marked ? pending.chars.normalize('NFC') : pending.chars, pending.from);
        pending = null;
    };
    for (let i = 0; i < folded.length; ) {
        const cp = folded.codePointAt(i)!;
        const ch = String.fromCodePoint(cp);
        const from = first.origin[i];
        i += ch.length;
        if (cp >= FIRST_NON_ASCII && MARK.test(ch)) {
            if (pending !== null) {
                pending.chars += ch;
                pending.marked = true;
            } else if (!marksDropped) pending = { chars: ch, from, marked: false };
            continue;
        }
        flush();
        if (QUOTATION_MARKS.has(ch)) continue;
        if (ch === SPACE) {
            marksDropped = false;
            if (last !== '' && last !== SPACE && last !== DASH) push(SPACE, from);
            continue;
        }
        if (ch === DASH) {
            marksDropped = false;
            if (last === SPACE) pop();
            if (last !== DASH) push(DASH, from);
            continue;
        }
        if (cp < FIRST_NON_ASCII) {
            if (asciiLetter(cp)) {
                marksDropped = true;
                push(ch, from);
            } else {
                marksDropped = false;
                pending = { chars: ch, from, marked: false };
            }
            continue;
        }
        const decomposed = ch.normalize('NFD');
        if (LETTER_LOSES_MARKS.test(String.fromCodePoint(decomposed.codePointAt(0)!))) {
            marksDropped = true;
            for (const c of decomposed) if (!MARK.test(c)) push(c, from);
        } else {
            marksDropped = false;
            pending = { chars: ch, from, marked: false };
        }
    }
    flush();
    if (last === SPACE) pop();
    return { text: chars.join(''), origin };
}

/** Whether `text` holds a combining mark at `at` (in a fold, one the fold kept: it belongs to the character before it). */
function markAt(text: string, at: number): boolean {
    return at < text.length && MARK.test(String.fromCodePoint(text.codePointAt(at)!));
}

/**
 * Where `q` first occurs in `t` as a run of whole characters (the header's search), or -1: a run that does not begin
 * with a mark and is not followed by one. Linear in `t`: `indexOf` finds the first candidate, and only when that one
 * ends inside a character does one Knuth–Morris–Pratt scan look past it, so a text whose every candidate ends inside
 * a character costs one pass, never one pass for each candidate.
 */
function firstWhole(t: string, q: string): number {
    if (markAt(q, 0)) return -1;
    const first = t.indexOf(q);
    if (first < 0 || !markAt(t, first + q.length)) return first;
    const fail = new Int32Array(q.length);
    for (let i = 1, k = 0; i < q.length; i += 1) {
        const c = q.charCodeAt(i);
        while (k > 0 && c !== q.charCodeAt(k)) k = fail[k - 1];
        if (c === q.charCodeAt(k)) k += 1;
        fail[i] = k;
    }
    for (let i = first + 1, k = 0; i < t.length; i += 1) {
        const c = t.charCodeAt(i);
        while (k > 0 && c !== q.charCodeAt(k)) k = fail[k - 1];
        if (c === q.charCodeAt(k)) k += 1;
        if (k === q.length) {
            if (!markAt(t, i + 1)) return i + 1 - q.length;
            k = fail[k - 1];
        }
    }
    return -1;
}

/** Just past the code point at `at` in `text`, and past every combining mark that follows it. */
function endAfter(text: string, at: number): number {
    let end = at + String.fromCodePoint(text.codePointAt(at)!).length;
    while (end < text.length) {
        const c = String.fromCodePoint(text.codePointAt(end)!);
        if (!MARK.test(c)) break;
        end += c.length;
    }
    return end;
}

/**
 * A locator for many quotes in ONE text: each call answers where its quote is (the header's check), folding `text`
 * once, on the first quote that is long enough to look for.
 */
export function spanLocator(text: string): (quote: string) => SpanResult {
    let folded: PatternFolded | null = null;
    return (quote) => {
        const q = patternFold(quote).text;
        if (q.length < PATTERN_QUOTE_MIN_FOLDED_CHARS) return { ok: false, reason: 'TOO_SHORT' };
        folded ??= patternFold(text);
        const at = firstWhole(folded.text, q);
        if (at < 0) return { ok: false, reason: 'NOT_FOUND' };
        const start = folded.origin[at];
        return { ok: true, start, end: endAfter(text, folded.origin[at + q.length - 1]) };
    };
}

/**
 * Whether `text` holds `quote` at exactly `start`..`end`: the span is one the locator gives for that quote over the
 * text from `start` (its first character is the quote's first, its last the quote's last, nothing of the text left out
 * between them and no combining mark of the last cut off). 8.2's mount gate asks it of every stored quote, so a span
 * is checked where it was stored, also when the same words occur earlier in the text.
 */
export function spanHolds(text: string, start: number, end: number, quote: string): boolean {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end > text.length || start >= end) return false;
    const found = spanLocator(text.slice(start, end))(quote);
    return found.ok && found.start === 0 && found.end === end - start && endAfter(text, end - 1) <= end;
}
