/**
 * WHAT AN ANSWER STATES OF A FIGURE, A CONDITION'S JOIN AND A PLAYER'S LINE (12.5, D74, D75). Pure, no database, no
 * model: the game's reconcile proposes a figure, a condition and words a player reads only as far as these rules find
 * them in the cited answers, and `validate.ts` refuses the rest by code.
 *
 * FIGURES (`figureVerdict`). An answer's figures are read in digits ("12", "2.5", "1,200") and in words ("twelve",
 * "twenty-five", "a hundred", "half a second", "a dozen", "a minute"), each with the unit word right after it, if any.
 * A figure counts as STATED only when it is said as itself:
 *
 *   hedged     a hedge in the three words before it ("about", "around", "roughly", "maybe", "perhaps", "nearly",
 *              "at least", "no more than", "I guess", …) or right after it, a comma or a dash between or not ("or so",
 *              "ish", "give or take", ", maybe more", ", I think"), a question mark right after it ("Three?"), or one
 *              of two figures offered side by side ("three or four", "three to four", "3 4"), is not stated; but a
 *              condition's count, which means "at least" by what it is, is stated by "at least five" (`atLeast`);
 *   negated    a figure its own clause denies in the two words before it ("not ten", "never five", "can't be
 *              three", "instead of five") is not stated: "Five, not ten." states five alone;
 *   taken back a figure followed, later in the same answer, by a correction ("No", "Actually", "Make that", "I mean",
 *              "Sorry", "Wait", "Rather", "Scratch that", "Correction") that opens a clause and is itself followed by a
 *              figure, is taken back: "Three. No, four." states four, never three; a bare "No" or "Nope" (a mark or
 *              the end right after it) takes back every figure before it with no figure after: "Four. No." states
 *              nothing.
 *
 * A figure written with a minus ("-5", "minus five", "negative five") is that negative number, never its size.
 *
 * A value is then refused UNIT_NOT_STATED when the figure it matches carries another unit's word, or when it matches no
 * stated figure and an answer names another unit ("half a minute" for a field in seconds: never turned into 30). It is
 * refused NUMBER_NOT_STATED otherwise. Nothing here converts a unit, not even metres to centimetres: the author types it.
 *
 * JOINS (`joinStated`). A condition of several atoms says how they combine only when a cited answer does: "either",
 * "any" (and, weaker, "or") for ANY; "both", "all" (and, weaker, "and") for ALL. A strong word decides; a weak word
 * counts only when no strong word of either side is there, and only alone: "or" with an "and" beside it says neither.
 * A strong word right after a denial ("without any", "not either", "don't need all") says nothing of its side: "You
 * need the key and the hook; without any of them it stays shut" is ALL, by its "and".
 *
 * PLAYER TEXT (`verbatimIn`). Words a player reads are the author's own: the value must be one unbroken run of a cited
 * answer's words, quotation marks aside, every letter and its case kept. A sentence made from an answer is not the
 * author's line (D3 for a game).
 */
import type { NumberUnit } from '@/lib/bible/units';

// ─── Tokens ─────────────────────────────────────────────────────────

interface Token {
    /** Lower-cased word, or a punctuation mark that ends a clause (`,` `;` `:` `—` `.` `!` `?`). */
    t: string;
    /** The token as written (digits keep their commas and points). */
    raw: string;
    /** A clause starts at this token (the text's start, or after a clause mark). */
    clauseStart: boolean;
}

const CLAUSE_MARKS = new Set([',', ';', ':', '—', '–', '.', '!', '?', '(', ')']);
// A number in digits (thousands grouped with commas, a decimal point), a word (letters, apostrophes), a %, a clause mark.
// A minus (hyphen or U+2212) directly before the digits, with no letter, digit or point before it, is the number's sign:
// "-5" is minus five, while "3-4" stays two figures and "x-5" a word and a figure.
const TOKEN = /(?:(?<![\p{L}\p{N}.,])[-\u2212](?=\d))?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)|[\p{L}][\p{L}'’]*|%|°|[,;:—–.!?()]/gu;

function tokens(text: string): Token[] {
    const out: Token[] = [];
    let clauseStart = true;
    for (const m of text.normalize('NFKC').matchAll(TOKEN)) {
        const raw = m[0];
        const t = raw.toLowerCase().split('’').join("'").split('\u2212').join('-');
        if (CLAUSE_MARKS.has(t)) {
            out.push({ t, raw, clauseStart: false });
            clauseStart = true;
            continue;
        }
        out.push({ t, raw, clauseStart });
        clauseStart = false;
    }
    return out;
}

// ─── Number words ───────────────────────────────────────────────────

const UNITS_WORDS: Readonly<Record<string, number>> = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS_WORDS: Readonly<Record<string, number>> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALE_WORDS: Readonly<Record<string, number>> = { hundred: 100, thousand: 1_000, million: 1_000_000 };

// ─── Units ──────────────────────────────────────────────────────────

/** A unit word as the answer writes it: one of the closed list's (`NumberUnit`), or another the list does not hold. */
type UnitRead = NumberUnit | 'OTHER';

/** One-word units, the closed list's and others an author may name (an hour, a centimetre, a foot …). */
const UNIT_WORD: Readonly<Record<string, UnitRead>> = {
    second: 'second', seconds: 'second', sec: 'second', secs: 'second', s: 'second',
    millisecond: 'millisecond', milliseconds: 'millisecond', ms: 'millisecond',
    minute: 'minute', minutes: 'minute', min: 'minute', mins: 'minute',
    metre: 'metre', metres: 'metre', meter: 'metre', meters: 'metre', m: 'metre',
    point: 'point', points: 'point', pt: 'point', pts: 'point', hp: 'point',
    percent: 'percent', '%': 'percent',
    degree: 'degree', degrees: 'degree', '°': 'degree',
    kilogram: 'kilogram', kilograms: 'kilogram', kilo: 'kilogram', kilos: 'kilogram', kg: 'kilogram',
    triangle: 'triangle', triangles: 'triangle', tris: 'triangle',
    pixel: 'pixel', pixels: 'pixel', px: 'pixel',
    megabyte: 'megabyte', megabytes: 'megabyte', mb: 'megabyte',
    fps: 'frame_per_second',
    hour: 'OTHER', hours: 'OTHER', hr: 'OTHER', hrs: 'OTHER', day: 'OTHER', days: 'OTHER',
    centimetre: 'OTHER', centimetres: 'OTHER', centimeter: 'OTHER', centimeters: 'OTHER', cm: 'OTHER',
    millimetre: 'OTHER', millimetres: 'OTHER', millimeter: 'OTHER', millimeters: 'OTHER', mm: 'OTHER',
    kilometre: 'OTHER', kilometres: 'OTHER', kilometer: 'OTHER', kilometers: 'OTHER', km: 'OTHER',
    foot: 'OTHER', feet: 'OTHER', ft: 'OTHER', inch: 'OTHER', inches: 'OTHER', yard: 'OTHER', yards: 'OTHER', mile: 'OTHER', miles: 'OTHER',
    gram: 'OTHER', grams: 'OTHER', g: 'OTHER', pound: 'OTHER', pounds: 'OTHER', lb: 'OTHER', lbs: 'OTHER', tonne: 'OTHER', tonnes: 'OTHER',
    gigabyte: 'OTHER', gigabytes: 'OTHER', gb: 'OTHER', kilobyte: 'OTHER', kilobytes: 'OTHER', kb: 'OTHER',
    radian: 'OTHER', radians: 'OTHER', polygon: 'OTHER', polygons: 'OTHER', polys: 'OTHER',
};

/** The unit the tokens from `i` name, and how many tokens it takes; null when none. */
function unitAt(ts: readonly Token[], i: number): { unit: UnitRead; length: number } | null {
    const a = ts[i]?.t;
    const b = ts[i + 1]?.t;
    const c = ts[i + 2]?.t;
    if (a === undefined) return null;
    if ((a === 'metre' || a === 'metres' || a === 'meter' || a === 'meters' || a === 'm') && b === 'per' && (c === 'second' || c === 's')) return { unit: 'metre_per_second', length: 3 };
    if ((a === 'frame' || a === 'frames') && b === 'per' && c === 'second') return { unit: 'frame_per_second', length: 3 };
    if (a === 'per' && b === 'cent') return { unit: 'percent', length: 2 };
    if ((a === 'hit' || a === 'health') && (b === 'point' || b === 'points')) return { unit: 'point', length: 2 };
    const one = UNIT_WORD[a];
    return one === undefined ? null : { unit: one, length: 1 };
}

// ─── Figures ────────────────────────────────────────────────────────

export interface FigureMention {
    value: number;
    /** The unit word after it: one of the closed list's, another, or none. */
    unit: UnitRead | null;
    hedged: boolean;
    /** Hedged by "at least" alone (a condition's count means exactly that: `figureVerdict`'s `atLeast`). */
    leastOnly: boolean;
    takenBack: boolean;
}

const HEDGE_BEFORE = new Set(['about', 'around', 'roughly', 'approximately', 'approx', 'maybe', 'perhaps', 'probably', 'possibly', 'nearly', 'almost', 'circa', 'somewhere', 'guess', 'reckon', 'suppose']);
const HEDGE_AFTER = new Set(['ish', 'odd', 'maybe', 'perhaps', 'probably', 'roughly', 'approximately']);
/** Two words after a comma that hedge the figure before it ("forty, I think"; "twelve, or so"). */
const HEDGE_TAIL_PAIRS = new Set(['i think', 'i guess', 'i suppose', 'i reckon', 'i believe', 'or so', 'or more', 'or less', 'or fewer', 'more or']);
/** Words that open a correction ("no" only when a mark or a figure follows it: "No one" and "No more" correct nothing). */
const CORRECTIONS = new Set(['no', 'actually', 'sorry', 'wait', 'rather', 'correction', 'nope']);
/** Two-word corrections, opening a clause. */
const CORRECTION_PAIRS = new Set(['make that', 'i mean', 'scratch that', 'change that', 'or rather']);
const ALTERNATIVES = new Set(['or', 'to']);
/** Words that deny what follows them in their clause ("not ten", "never five", "can't be three"). */
const DENIALS = new Set(['not', 'never', "isn't", "aren't", "wasn't", "weren't", "don't", "doesn't", "didn't", "won't", "can't", 'cannot', "shouldn't", "wouldn't", "mustn't", 'neither', 'nor']);
/** Two words that deny the figure after them. */
const DENIAL_PAIRS = new Set(['instead of', 'except for', 'other than']);

/** The (at most `n`) tokens before `at` in its own clause: none past a clause mark. */
function clauseBefore(ts: readonly Token[], at: number, n: number): string[] {
    const out: string[] = [];
    for (let j = at - 1; j >= 0 && out.length < n; j--) {
        if (CLAUSE_MARKS.has(ts[j]!.t)) break;
        out.unshift(ts[j]!.t);
    }
    return out;
}

/** Read one number written in words or digits at `i`: its value and how many tokens it takes; null when none. */
function numberAt(ts: readonly Token[], i: number): { value: number; length: number } | null {
    const tok = ts[i];
    if (!tok) return null;
    if (/^-?\d/.test(tok.t)) {
        const value = Number(tok.t.split(',').join(''));
        return Number.isFinite(value) ? { value, length: 1 } : null;
    }
    // "minus five", "negative ten": the number after it, negated (never its size alone).
    if (tok.t === 'minus' || tok.t === 'negative') {
        const after = ts[i + 1] && !/^-/.test(ts[i + 1]!.t) ? numberAt(ts, i + 1) : null;
        return after ? { value: -after.value, length: after.length + 1 } : null;
    }
    // "half a second" / "half an hour": a half of the unit after it.
    if (tok.t === 'half' && (ts[i + 1]?.t === 'a' || ts[i + 1]?.t === 'an') && unitAt(ts, i + 2)) return { value: 0.5, length: 2 };
    // "a minute", "an hour": one of the unit; "a dozen"; "a hundred (and twenty)", "a thousand", read as "one hundred …".
    if (tok.t === 'a' || tok.t === 'an') {
        const next = ts[i + 1]?.t;
        if (next === 'dozen') return { value: 12, length: 2 };
        if (next !== undefined && SCALE_WORDS[next] !== undefined) {
            const rest = wordsNumber(ts, i + 1, 1);
            return rest ? { value: rest.value, length: rest.length + 1 } : null;
        }
        if (unitAt(ts, i + 1)) return { value: 1, length: 1 };
        return null;
    }
    if (tok.t === 'dozen') return { value: 12, length: 1 };
    return wordsNumber(ts, i, 0);
}

/**
 * A number in words from `i` ("twenty five", "two thousand five hundred", "hundred and twenty" after "a"). It reads as
 * English writes one number and stops where a second begins: a ones word after a ones word or a teen ("three four"),
 * a tens word after a ones or a tens word ("five twenty"), and an "and" anywhere but after "hundred" or "thousand"
 * ("three and four" is two figures, never seven).
 */
function wordsNumber(ts: readonly Token[], i: number, initial: number): { value: number; length: number } | null {
    let total = 0;
    let current = initial;
    let length = 0;
    // What the last word read was: a ones word (1-9), a teen or zero, a tens word, a scale word, or "and" after a scale.
    let last: 'start' | 'one' | 'teen' | 'tens' | 'scale' | 'and' = initial > 0 ? 'one' : 'start';
    for (let j = i; j < ts.length; j++) {
        const w = ts[j]!.t;
        const units = UNITS_WORDS[w];
        const tens = TENS_WORDS[w];
        const scale = SCALE_WORDS[w];
        if (units !== undefined && (last === 'start' || last === 'scale' || last === 'and' || (last === 'tens' && units >= 1 && units <= 9))) {
            current += units;
            last = units >= 1 && units <= 9 ? 'one' : 'teen';
        } else if (tens !== undefined && (last === 'start' || last === 'scale' || last === 'and')) {
            current += tens;
            last = 'tens';
        } else if (scale !== undefined && (last === 'one' || last === 'teen' || last === 'tens' || (last === 'scale' && scale > 100))) {
            current = (current === 0 ? 1 : current) * scale;
            if (scale >= 1_000) {
                total += current;
                current = 0;
            }
            last = 'scale';
        } else if (w === 'and' && last === 'scale' && j + 1 < ts.length && (UNITS_WORDS[ts[j + 1]!.t] !== undefined || TENS_WORDS[ts[j + 1]!.t] !== undefined)) {
            last = 'and';
        } else break;
        length = j - i + 1;
    }
    return length > 0 && last !== 'and' ? { value: total + current, length } : null;
}

/** Every figure the text states, with its unit word and whether it is hedged or taken back (the header's rules). */
export function figuresIn(text: string): FigureMention[] {
    const ts = tokens(text);
    const found: Array<{ value: number; at: number; end: number; unit: UnitRead | null; hedged: boolean; leastOnly: boolean }> = [];
    for (let i = 0; i < ts.length; ) {
        const n = numberAt(ts, i);
        if (!n) {
            i++;
            continue;
        }
        let end = i + n.length;
        // "twenty-five": the hyphen is no token, so the two words stand side by side and `numberAt` reads them as one.
        const unit = unitAt(ts, end);
        found.push({ value: n.value, at: i, end, unit: unit?.unit ?? null, hedged: false, leastOnly: false });
        if (unit) end += unit.length;
        i = end;
    }
    // Hedges around each figure, and two figures offered side by side.
    for (let k = 0; k < found.length; k++) {
        const f = found[k]!;
        const before = ts.slice(Math.max(0, f.at - 3), f.at).map((x) => x.t);
        const lastBefore = before.at(-1);
        const twoBefore = before.slice(-2).join(' ');
        let hedged = before.some((w) => HEDGE_BEFORE.has(w)) || ['at most', 'up to', 'or so', 'more than', 'less than', 'fewer than', 'something like'].includes(twoBefore);
        if (lastBefore === 'than') hedged = true;
        const least = twoBefore === 'at least' && !hedged;
        const skip = f.unit !== null ? (unitAt(ts, f.end)?.length ?? 0) : 0;
        const afterUnit = ts.slice(f.end + skip, f.end + skip + 3).map((x) => x.t);
        const firstAfter = ts[f.end]?.t ?? '';
        if (HEDGE_AFTER.has(firstAfter) || HEDGE_AFTER.has(afterUnit[0] ?? '')) hedged = true;
        // "Three?": a figure asked, not said.
        if (firstAfter === '?' || afterUnit[0] === '?') hedged = true;
        // "not ten", "never five", "instead of five": a figure its clause denies is not stated.
        // Two words back, in its own clause: "can't open it without three keys" states three (a need, not a denial).
        const own = clauseBefore(ts, f.at, 2);
        if (own.some((w) => DENIALS.has(w)) || DENIAL_PAIRS.has(own.slice(-2).join(' '))) hedged = true;
        const two = afterUnit.slice(0, 2).join(' ');
        if (two === 'or so' || two === 'or more' || two === 'or less' || two === 'or fewer' || afterUnit.join(' ') === 'give or take') hedged = true;
        // The same hedges after a comma or a dash: "twelve minutes, maybe more", "forty, I think".
        if (afterUnit[0] === ',' || afterUnit[0] === '—' || afterUnit[0] === '–') {
            const tail = ts.slice(f.end + skip + 1, f.end + skip + 4).map((x) => x.t);
            const tailTwo = tail.slice(0, 2).join(' ');
            if (HEDGE_AFTER.has(tail[0] ?? '') || HEDGE_TAIL_PAIRS.has(tailTwo) || tail.join(' ') === 'give or take' || tail.join(' ') === 'more or less') hedged = true;
        }
        // Side by side: "three or four", "three to four", or two figures in digits with only a dash between ("3-4").
        const next = found[k + 1];
        const gapAt = f.end + skip;
        if (next && (next.at === gapAt || (next.at === gapAt + 1 && ALTERNATIVES.has(ts[gapAt]?.t ?? '')))) {
            hedged = true;
            next.hedged = true;
        }
        f.leastOnly = least && !hedged && !f.hedged;
        f.hedged = f.hedged || hedged || least;
    }
    // Corrections that open a clause and are followed by a figure: every figure before one is taken back.
    const corrections: number[] = [];
    /** A bare "No" / "Nope" (a mark or the end after it): it takes back what came before, with or without a figure after. */
    const bareNos: number[] = [];
    for (let i = 0; i < ts.length; i++) {
        const tok = ts[i]!;
        if (!tok.clauseStart) continue;
        const pair = `${tok.t} ${ts[i + 1]?.t ?? ''}`;
        // "No more than five" is a bound, not a correction.
        const following = ts[i + 1];
        const plainNo = tok.t === 'no' && !(following === undefined || CLAUSE_MARKS.has(following.t) || numberAt(ts, i + 1) !== null);
        if ((CORRECTIONS.has(tok.t) && !plainNo) || CORRECTION_PAIRS.has(pair)) corrections.push(i);
        if ((tok.t === 'no' || tok.t === 'nope') && (following === undefined || CLAUSE_MARKS.has(following.t))) bareNos.push(i);
    }
    return found.map((f) => ({
        value: f.value,
        unit: f.unit,
        hedged: f.hedged,
        leastOnly: f.leastOnly,
        takenBack: corrections.some((c) => c > f.at && found.some((g) => g.at > c)) || bareNos.some((c) => c > f.at),
    }));
}

export type FigureVerdict = 'STATED' | 'NUMBER_NOT_STATED' | 'UNIT_NOT_STATED';

/**
 * Whether `value` is a figure the answers state for a field in `unit` (the header's rules). A unit word that names
 * the field's own unit, or no unit word, keeps the figure; another unit refuses it.
 */
export function figureVerdict(value: number, unit: NumberUnit, answers: readonly string[], options: { atLeast?: boolean } = {}): FigureVerdict {
    const mentions = answers.flatMap(figuresIn);
    const other = (m: FigureMention) => m.unit !== null && m.unit !== unit;
    // A condition's count is "at least" by what it is: "you need at least five" states five for it, and for nothing else.
    const said = mentions.filter((m) => m.value === value && (!m.hedged || (options.atLeast === true && m.leastOnly)) && !m.takenBack);
    if (said.some((m) => !other(m))) return 'STATED';
    if (said.length > 0 || mentions.some(other)) return 'UNIT_NOT_STATED';
    return 'NUMBER_NOT_STATED';
}

// ─── Joins ──────────────────────────────────────────────────────────

const ANY_STRONG = new Set(['either', 'any', 'whichever']);
const ALL_STRONG = new Set(['both', 'all', 'every', 'each']);

/** Whether the answers say the join: the header's rule. */
export function joinStated(join: 'all' | 'any', answers: readonly string[]): boolean {
    const words = new Set<string>();
    let anyStrong = false;
    let allStrong = false;
    for (const answer of answers) {
        const ts = tokens(answer);
        for (let i = 0; i < ts.length; i++) {
            const w = ts[i]!.t;
            words.add(w);
            // "without any", "not either", "don't need all": a denied strong word says nothing of its side.
            const denied = clauseBefore(ts, i, 2).some((x) => DENIALS.has(x) || x === 'no' || x === 'without');
            if (ANY_STRONG.has(w) && !denied) anyStrong = true;
            if (ALL_STRONG.has(w) && !denied) allStrong = true;
        }
    }
    if (anyStrong || allStrong) return join === 'any' ? anyStrong && !allStrong : allStrong && !anyStrong;
    // A weak word decides only alone: "the key or the hook, and it opens the door" says neither.
    const or = words.has('or');
    const and = words.has('and');
    return join === 'any' ? or && !and : and && !or;
}

// ─── Player text ────────────────────────────────────────────────────

const WORD_CHAR = /[\p{L}\p{N}]/u;
const DOUBLE_QUOTES = new Set(['"', '\u201c', '\u201d', '\u201e', '\u00ab', '\u00bb', '\u2039', '\u203a']);
const SINGLE_QUOTES = new Set(["'", '\u2018', '\u2019']);

/**
 * The text without its quotation marks, never an apostrophe inside a word ("don't" stays whole): a double quote of any
 * kind, and a single one with no letter or digit on one of its sides, read a character at a time (linear in the text).
 */
function withoutQuotes(text: string): string {
    const chars = [...text.normalize('NFC')];
    let out = '';
    for (let i = 0; i < chars.length; i++) {
        const c = chars[i]!;
        if (DOUBLE_QUOTES.has(c)) out += ' ';
        else if (SINGLE_QUOTES.has(c)) {
            const inside = i > 0 && WORD_CHAR.test(chars[i - 1]!) && i + 1 < chars.length && WORD_CHAR.test(chars[i + 1]!);
            if (inside) out += c;
        } else out += c;
    }
    return out.split(/\s+/).filter((w) => w !== '').join(' ');
}

/**
 * Words that say the line is not settled (owner, 2026-12-31): a line the author only hedged ("maybe something like Ember"),
 * asked about ("Ember?") or would not give yet ("I do not want to name it yet") is not the author's line. Whole words,
 * any case, read once over the answer (linear); each is at most `HEDGE_MAX_CHARS` long.
 */
const HEDGE_PHRASES = [
    'maybe', 'perhaps', 'possibly', 'probably', 'might', 'could be', 'something like', 'or something', 'sort of', 'kind of',
    'not sure', 'unsure', 'undecided', 'not decided', "haven't decided", 'have not decided', 'working title', 'placeholder',
    'for now', "don't want", 'do not want', 'rather not', 'not yet',
];
const HEDGE_MAX_CHARS = Math.max(...HEDGE_PHRASES.map((h) => h.length));
const HEDGE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${HEDGE_PHRASES.map((h) => h.replace(/ /g, '\\s').replace(/'/g, "['\u2019]")).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const SENTENCE_END = new Set(['.', '!', '?', '\n']);

/**
 * Is `value` one unbroken run of `answer`'s words, quotation marks aside, case kept, starting and ending on a word's edge,
 * in a sentence that does not hedge it? A sentence hedges the line when, outside the line itself, it holds a word of
 * `HEDGE_PHRASES` or ends with a question mark (unless the line itself is a question).
 */
export function verbatimIn(value: string, answer: string): boolean {
    let v = withoutQuotes(value);
    const asked = /\?\s*$/.test(v);
    while (v !== '' && '.!?,;:'.includes(v[v.length - 1]!)) v = v.slice(0, -1);
    if (v === '') return false;
    const a = withoutQuotes(answer);
    // Where each sentence ends (the index of its stop, or the text's end), and the hedges, as counts before each place.
    const ends: number[] = new Array<number>(a.length + 1);
    let next = a.length;
    for (let i = a.length - 1; i >= 0; i--) {
        if (SENTENCE_END.has(a[i]!)) next = i;
        ends[i] = next;
    }
    ends[a.length] = a.length;
    const hedgeAt = new Map<number, number>();
    const before = new Int32Array(a.length + 1);
    for (const m of a.matchAll(HEDGE)) hedgeAt.set(m.index, m[0].length);
    for (let i = 0; i < a.length; i++) before[i + 1] = before[i]! + (hedgeAt.has(i) ? 1 : 0);
    const startOf = (at: number): number => {
        let s = at;
        while (s > 0 && !SENTENCE_END.has(a[s - 1]!)) s--;
        return s;
    };
    let sentenceStart = -1;
    let sentenceFrom = -1;
    for (let at = a.indexOf(v); at !== -1; at = a.indexOf(v, at + 1)) {
        const edgeBefore = at === 0 ? '' : a[at - 1]!;
        const edgeAfter = a[at + v.length] ?? '';
        if (WORD_CHAR.test(edgeBefore) || WORD_CHAR.test(edgeAfter)) continue;
        // the sentence's start, found once a sentence (occurrences come in order, so the walk back is shared)
        if (sentenceFrom === -1 || ends[sentenceFrom] !== ends[at]) {
            sentenceStart = startOf(at);
            sentenceFrom = at;
        }
        const end = ends[at]!;
        const e = at + v.length;
        const all = before[end]! - before[sentenceStart]!;
        // a hedge wholly inside the line is the line's own word ("Maybe Tomorrow")
        let inside = e - HEDGE_MAX_CHARS > at ? before[e - HEDGE_MAX_CHARS]! - before[at]! : 0;
        for (let i = Math.max(at, e - HEDGE_MAX_CHARS); i < e; i++) if ((hedgeAt.get(i) ?? Infinity) <= e - i) inside++;
        if (all - inside > 0) continue;
        if (a[end] === '?' && !asked) continue;
        return true;
    }
    return false;
}
