/**
 * THE PATTERN SPAN CHECK (Phase 8.1, rule 2 applied to a dissection; D57): a quote counts only where code finds it in
 * the unit's own text, and the span it cites is where it was found. It is shared, so that the dissection's validator
 * (locating every quote it keeps, `spanLocator`) and 8.2's mount gate (checking a stored span against the committed
 * text, `spanHolds`) read a quote with ONE fold, and agree on every span the locator gives.
 *
 * THE FOLD (`patternFold`) is 4.0's (`foldWithOrigins`, `src/lib/sources/quote.ts`, used here and never changed, so the
 * source facts, the bible facts and the draft reading keep their behaviour and their records): Unicode NFKC, lower
 * case, curly quotes and dashes made plain, invisible characters dropped, and every run of whitespace one space, so a
 * line break and the indent of the next line of verse read as the one space a quote joins its lines with. 4.0 applies
 * NFKC one character at a time, so it composes nothing. A second pass, keeping each character's origin, then reads past
 * what a quoted copy of the same words may spell otherwise, and gathers what 4.0 left in pieces into whole characters:
 *   1. every single and double quotation mark is dropped (the Commedia transcription marks italics with single quotes,
 *      and a copied quote may begin inside a speech or leave its marks out);
 *   2. a run of dashes is one dash (the transcriptions' 7-bit double hyphen against an em dash), and a space beside a
 *      dash is dropped (a dash written with spaces against one written without);
 *   3. a LATIN, GREEK OR CYRILLIC letter is decomposed (NFD) and its combining marks are dropped, and so is every
 *      combining mark that follows such a letter in the fold (the transcriptions are 7-bit, and a model may write the
 *      accents back; a source in decomposed form loses its marks the same way). Nothing else is decomposed and no
 *      other mark is dropped: a Devanagari vowel sign stays on its consonant, so काम never reads as कम; a kana keeps its
 *      voicing mark, so が never reads as か. Any other character and the marks that follow it are one CHARACTER of the
 *      fold, recomposed (NFC), so a decomposed spelling of it (か and U+3099) reads as the composed one (が), and marks
 *      written in another order read alike (NFC puts them in canonical order). A kept mark with no character before it
 *      to join (at the start, or after a space, a dash or a quotation mark) is a character of its own;
 *   4. a run of Hangul conjoining jamo that make one syllable (Unicode's grapheme rules GB6 to GB8 over the
 *      Hangul_Syllable_Type of each, UAX #29), and a composed syllable with the jamo that continue it, are one
 *      character too, recomposed (NFC). So a decomposed (NFD) text reads as its composed spelling and the other way
 *      round, and 가 is never the first part of 갔, whichever way either is written;
 *   5. every variation selector (Unicode's Variation_Selector property: U+FE00 to U+FE0F, U+E0100 to U+E01EF and
 *      Mongolian's four) is dropped, whatever comes before it: it picks a glyph, never a different word, so a quote
 *      that leaves one out, or writes one the text does not, is the same quote;
 *   6. spaces are collapsed again and the trailing one dropped.
 * Both sides are folded alike, so each rule only ever lets more copies match. What the rules read alike is spelling:
 * a quotation mark, a dash's width and spacing, a variation selector, a character's composed or decomposed form, and
 * an accent of the three alphabets a quoted copy may spell without one (where an accent is all that tells two words
 * apart, as in año and ano, they read alike: the looseness the 7-bit transcriptions need). No rule reads two different
 * characters of any other script as one.
 *
 * A CHOICE, kept strict for the owner to decide: the marks of every other script are kept, Arabic harakat and Hebrew
 * niqqud among them, so a quote that leaves out the vowel points of a pointed text, or writes points into an unpointed
 * one, is NOT_FOUND. It refuses some true copies of the same words (the points are often optional) and never reads two
 * different words alike; loosening it, as rule 3 loosens Latin, Greek and Cyrillic, is the owner's decision, and a test
 * pins it until then.
 *
 * THE CHARACTERS of the fold are what each rule gathers: a letter of the three alphabets (with the marks and variation
 * selectors it dropped), a character with its kept marks, a Hangul syllable, a space, a dash, and every piece of one
 * original character that NFKC spelled as several (ﬁ as f and i, ㍿ as four ideographs). Every folded unit records the
 * original character it came from (`origin`, the first one of what was gathered) and how far its character reaches in
 * the original text (`originEnd`: past the last original character gathered into it, so past an invisible character
 * the fold dropped between a letter and a mark of it). A run of whole characters begins where `origin` changes and
 * ends where it changes again.
 *
 * THE SEARCH: a quote must fold to at least `PATTERN_QUOTE_MIN_FOLDED_CHARS` characters (4.0's floor, so a short quote
 * cannot match by chance) and occur as ONE contiguous run OF WHOLE CHARACTERS: it may not begin with a mark the fold
 * kept, and the run of the text it matches must begin and end between two characters of the fold, never inside one (a
 * quote ending in क against the text's का, in 가 against 갔, in f against ﬁ). The first such run is the one found; the
 * search is linear in the text (`firstWhole`). There is no folded maximum: what is stored is judged on its own length,
 * the unit's characters from `start` to `end`, by the caller (QUOTE_TOO_LONG).
 *
 * THE SPAN is mapped back to the text's own characters: `start` is where the first matched character came from, and
 * `end` is how far the last one reaches (its `originEnd`), past every mark and variation selector gathered into it,
 * whatever invisible character sits between them. So a stored slice never splits a character from its accent, and it
 * folds to exactly what the quote folds to: the stored slice is the quote's characters, in the text's spelling. A
 * caller that must find a later occurrence locates in the piece that holds it and moves the span by the piece's
 * offset, as the validator does.
 *
 * `spanLocator(text)` folds `text` once, the first time a quote needs it (never for a quote too short to look for), so
 * a call's many quotes cost one fold of its piece and one search each.
 *
 * Client-safe: pure. It reads characters only through calls (`codePointAt`, `charCodeAt`, a string's iterator), never
 * by element access, so a test can count its work.
 */
import { FACT_QUOTE_MIN_CHARS, foldWithOrigins } from '@/lib/sources/quote';
import { stripInvisible } from '@/lib/text/invisible-chars';

/** A quote that folds shorter than this could match by chance: refused (4.0's floor). */
export const PATTERN_QUOTE_MIN_FOLDED_CHARS: number = FACT_QUOTE_MIN_CHARS;

/** A text folded, with, for each UTF-16 unit of the fold, where in `text` the character it belongs to came from. */
export interface PatternFolded {
    readonly text: string;
    /** For each UTF-16 unit of `text`, the index of the original character it came from (for a gathered character, its first). */
    readonly origin: readonly number[];
    /** For each UTF-16 unit of `text`, the index just past the last original character gathered into the character it belongs to. */
    readonly originEnd: readonly number[];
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
/** Rule 5 of the header: dropped wherever it stands. */
const VARIATION_SELECTOR = /^\p{Variation_Selector}$/u;
/** The scripts whose letters lose their combining marks (rule 3 of the header). */
const LETTER_LOSES_MARKS = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]$/u;
/** The first code point that may decompose: below it, every character is its own base. */
const FIRST_NON_ASCII = 0x80;

/** Whether a UTF-16 unit is the first or the second half of a surrogate pair. */
function highSurrogate(unit: number): boolean {
    return unit >= 0xd800 && unit <= 0xdbff;
}
function lowSurrogate(unit: number): boolean {
    return unit >= 0xdc00 && unit <= 0xdfff;
}

/**
 * Whether `text` holds the two halves of one surrogate pair at `at - 1` and `at`, so that an offset `at` is inside a
 * character. Read unit by unit with an explicit bound, never by `codePointAt`: Node 24's optimised `codePointAt` was
 * seen to read the unit past the end of a sliced string whose last unit is a high surrogate.
 */
function insidePair(text: string, at: number): boolean {
    return at > 0 && at < text.length && highSurrogate(text.charCodeAt(at - 1)) && lowSurrogate(text.charCodeAt(at));
}

/** The width, in UTF-16 units, of the original character at `at` (read as `insidePair` reads, for the same reason). */
function originalWidth(text: string, at: number): number {
    return insidePair(text, at + 1) ? 2 : 1;
}

/** Whether an ASCII code point is a Latin letter (4.0's fold has lowered its case, but both cases are read). */
function asciiLetter(cp: number): boolean {
    return (cp >= 0x61 && cp <= 0x7a) || (cp >= 0x41 && cp <= 0x5a);
}

/** A code point's Hangul_Syllable_Type (UAX #29): a leading, vowel or trailing jamo, or a composed syllable with or without a trailing consonant. */
type HangulType = 'L' | 'V' | 'T' | 'LV' | 'LVT';

/** The first composed Hangul syllable (가); each leading jamo begins a block of 21 vowels times 28 trailing forms. */
const SYLLABLE_BASE = 0xac00;
const SYLLABLE_LAST = 0xd7a3;
const TRAILING_FORMS = 28;

function hangulTypeOf(cp: number): HangulType | null {
    if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0xa960 && cp <= 0xa97c)) return 'L';
    if ((cp >= 0x1160 && cp <= 0x11a7) || (cp >= 0xd7b0 && cp <= 0xd7c6)) return 'V';
    if ((cp >= 0x11a8 && cp <= 0x11ff) || (cp >= 0xd7cb && cp <= 0xd7fb)) return 'T';
    if (cp >= SYLLABLE_BASE && cp <= SYLLABLE_LAST) return (cp - SYLLABLE_BASE) % TRAILING_FORMS === 0 ? 'LV' : 'LVT';
    return null;
}

/** What may follow each type within one syllable: UAX #29's GB6 (L × L, V, LV, LVT), GB7 (LV, V × V, T) and GB8 (LVT, T × T). */
const HANGUL_CONTINUES: Readonly<Record<HangulType, ReadonlySet<HangulType>>> = {
    L: new Set<HangulType>(['L', 'V', 'LV', 'LVT']),
    V: new Set<HangulType>(['V', 'T']),
    LV: new Set<HangulType>(['V', 'T']),
    T: new Set<HangulType>(['T']),
    LVT: new Set<HangulType>(['T']),
};

/** A character being gathered (rules 3 and 4): one that keeps its marks, a Hangul syllable, or a kept mark with nothing to join. */
interface Pending {
    chars: string;
    /** Where its first original character is. */
    from: number;
    /** Just past the last original character gathered into it. */
    past: number;
    /** Whether anything was gathered after its first code point, so that it must be recomposed. */
    marked: boolean;
    /** The Hangul_Syllable_Type of what it ends with, while a jamo may still continue it; null once it cannot. */
    hangul: HangulType | null;
}

/** Whether a code point of Hangul_Syllable_Type `next` continues the syllable `p` is gathering (rule 4). */
function continuesSyllable(p: Pending, next: HangulType | null): boolean {
    return next !== null && p.hangul !== null && HANGUL_CONTINUES[p.hangul].has(next);
}

/** `text` folded as the pattern span check compares it (the header's fold), with the origin and reach of every folded character. */
export function patternFold(text: string): PatternFolded {
    const first = foldWithOrigins(text);
    const folded = first.text;
    const chars: string[] = [];
    const origin: number[] = [];
    const originEnd: number[] = [];
    let last = '';
    /** Whether the last letter the fold holds loses the marks after it (rule 3): a Latin, Greek or Cyrillic one. */
    let marksDropped = false;
    /** Whether a mark or variation selector dropped now belongs to the last character pushed: a letter, with nothing but what it dropped since. */
    let joinsLast = false;
    let pending: Pending | null = null;
    const push = (c: string, from: number, past: number) => {
        chars.push(c);
        for (let k = 0; k < c.length; k += 1) {
            origin.push(from);
            originEnd.push(past);
        }
        last = c;
    };
    const pop = () => {
        const c = chars.pop();
        if (c !== undefined) {
            origin.length -= c.length;
            originEnd.length -= c.length;
        }
        last = chars.length > 0 ? chars[chars.length - 1] : '';
    };
    /** The last character pushed now reaches `past`: a mark or variation selector it dropped was gathered into it. */
    const reachLast = (past: number) => {
        for (let k = originEnd.length - last.length; k < originEnd.length; k += 1) originEnd[k] = past;
    };
    const flush = () => {
        if (pending === null) return;
        push(pending.marked ? pending.chars.normalize('NFC') : pending.chars, pending.from, pending.past);
        pending = null;
    };
    for (let i = 0; i < folded.length; ) {
        const cp = folded.codePointAt(i)!;
        const ch = String.fromCodePoint(cp);
        const from = first.origin[i];
        const past = from + originalWidth(text, from);
        i += ch.length;
        if (cp >= FIRST_NON_ASCII && VARIATION_SELECTOR.test(ch)) {
            if (pending !== null) pending.past = past;
            else if (joinsLast) reachLast(past);
            continue;
        }
        if (cp >= FIRST_NON_ASCII && MARK.test(ch)) {
            if (pending !== null) {
                pending.chars += ch;
                pending.marked = true;
                pending.hangul = null;
                pending.past = past;
            } else if (!marksDropped) pending = { chars: ch, from, past, marked: false, hangul: null };
            else if (joinsLast) reachLast(past);
            continue;
        }
        const hangul = hangulTypeOf(cp);
        if (pending !== null && continuesSyllable(pending, hangul)) {
            pending.chars += ch;
            pending.marked = true;
            pending.hangul = hangul;
            pending.past = past;
            continue;
        }
        flush();
        joinsLast = false;
        if (QUOTATION_MARKS.has(ch)) continue;
        if (ch === SPACE) {
            marksDropped = false;
            if (last !== '' && last !== SPACE && last !== DASH) push(SPACE, from, past);
            continue;
        }
        if (ch === DASH) {
            marksDropped = false;
            if (last === SPACE) pop();
            if (last !== DASH) push(DASH, from, past);
            continue;
        }
        if (cp < FIRST_NON_ASCII) {
            if (asciiLetter(cp)) {
                marksDropped = true;
                joinsLast = true;
                push(ch, from, past);
            } else {
                marksDropped = false;
                pending = { chars: ch, from, past, marked: false, hangul: null };
            }
            continue;
        }
        const decomposed = ch.normalize('NFD');
        if (LETTER_LOSES_MARKS.test(String.fromCodePoint(decomposed.codePointAt(0)!))) {
            marksDropped = true;
            joinsLast = true;
            for (const c of decomposed) if (!MARK.test(c)) push(c, from, past);
        } else {
            marksDropped = false;
            pending = { chars: ch, from, past, marked: false, hangul };
        }
    }
    flush();
    if (last === SPACE) pop();
    return { text: chars.join(''), origin, originEnd };
}

/** Whether `text` holds a combining mark at `at`. */
function markAt(text: string, at: number): boolean {
    return at < text.length && MARK.test(String.fromCodePoint(text.codePointAt(at)!));
}

/** Whether a run of the fold may begin or end at unit `at`: at either end of it, or where one character of it ends and the next begins. */
function between(f: PatternFolded, at: number): boolean {
    return at === 0 || at >= f.text.length || f.origin[at] !== f.origin[at - 1];
}

/**
 * Where `q` first occurs in the fold `f` as a run of whole characters (the header's search), or -1. Linear in the
 * fold: `indexOf` finds the first candidate, and only when that one begins or ends inside a character does one
 * Knuth–Morris–Pratt scan look past it, so a text whose every candidate ends inside a character costs one pass, never
 * one pass for each candidate.
 */
function firstWhole(f: PatternFolded, q: string): number {
    if (markAt(q, 0)) return -1;
    const t = f.text;
    const first = t.indexOf(q);
    if (first < 0 || (between(f, first) && between(f, first + q.length))) return first;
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
            const at = i + 1 - q.length;
            if (between(f, at) && between(f, i + 1)) return at;
            k = fail[k - 1];
        }
    }
    return -1;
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
        const at = firstWhole(folded, q);
        if (at < 0) return { ok: false, reason: 'NOT_FOUND' };
        return { ok: true, start: folded.origin[at], end: folded.originEnd[at + q.length - 1] };
    };
}

/**
 * Whether the original character `ch` might be gathered into the character before it (rules 3 to 5): what 4.0's fold
 * drops (an invisible character), or what it spells beginning with a mark or a Hangul jamo or syllable. It answers yes
 * more often than the fold gathers (a jamo that begins a new syllable), never less.
 */
function mayContinue(ch: string): boolean {
    const folded = stripInvisible(ch).normalize('NFKC');
    if (folded === '') return true;
    const cp = folded.codePointAt(0)!;
    return MARK.test(String.fromCodePoint(cp)) || hangulTypeOf(cp) !== null;
}

/** Past every character from `at` on that might still belong to the character before `at` (`mayContinue`). */
function continuationEnd(text: string, at: number): number {
    let end = at;
    while (end < text.length) {
        const ch = String.fromCodePoint(text.codePointAt(end)!);
        if (!mayContinue(ch)) break;
        end += ch.length;
    }
    return end;
}

/**
 * Whether `text` holds `quote` at exactly `start`..`end`: the span is the one the locator gives for that quote over the
 * text from `start` (its first character is the quote's first, its last the quote's last and reaches exactly `end`,
 * nothing of the text left out between them and nothing of the last character cut off). The text is folded from
 * `start` only as far as the last character could reach (`continuationEnd`), which is enough: nothing after that
 * changes the fold before it. So `spanHolds` holds on every span `spanLocator` gives for a quote, and on no span that
 * cuts a character. 8.2's mount gate asks it of every stored quote, so a span is checked where it was stored, also
 * when the same words occur earlier in the text.
 */
export function spanHolds(text: string, start: number, end: number, quote: string): boolean {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end > text.length || start >= end) return false;
    // A span that begins or ends inside a surrogate pair cuts a character; refused here, before the text is sliced, so
    // the fold never reads a slice that ends on half of one.
    if (insidePair(text, start) || insidePair(text, end)) return false;
    const found = spanLocator(text.slice(start, continuationEnd(text, end)))(quote);
    return found.ok && found.start === 0 && found.end === end - start;
}
