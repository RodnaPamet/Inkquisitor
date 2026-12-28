/**
 * ONE UNIT'S TEXT, READ ONCE (Phase 8.1; D53, D70). What the dissection knows about a unit beyond its characters:
 *
 *   - its WORDS, normalised once (`normaliseText` over `groundingForm`, so case, look-alike letters, format characters,
 *     apostrophes and possessives read alike) with an index from each word to where it stands, so that whether a name
 *     occurs in the unit (`holds`) and where it first does (`firstAt`) cost one look-up and a few comparisons each,
 *     never a pass over the unit;
 *   - whether the unit holds a FIRST-PERSON SINGULAR pronoun, and where (`firstPersonAt`): D70's narrator mark counts
 *     as naming the work's narrator in exactly such a unit;
 *   - its POSITIONS: the scheme an offset into the unit is reported in, which is the work's (`positionsForWork`):
 *       LINE       the Divine Comedy: the 1-based count of NON-BLANK lines up to the line holding the offset, so the
 *                  blank lines between tercets do not count (Longfellow keeps the Italian's lines);
 *       PARAGRAPH  the Odyssey: the index of the maximal run of non-blank lines holding the offset, from ¶0, the
 *                  book's argument, as Butler's paragraphs are counted (D53: never a line of the poem);
 *       CHARACTER  an author's own work: the offset itself.
 *     These are the offsets `passagePlaces` (`../input-shape.ts`) places a cited passage at, so a dissection's places
 *     and the catalogue's citations agree. Lines are split on `\n`, and a line holding only whitespace (`\r` included)
 *     is blank. An excerpt that starts part way into its unit names its first line or paragraph (`firstPosition`).
 *
 * A name is held when its words (a leading "the", "a" or "an" dropped, as the name key drops it) occur one after
 * another among the unit's words, so "Ajax" is never found inside "Ajaxes", and "the Cyclops" is found in "a Cyclops".
 * A name that is nothing but an article is held nowhere.
 * Client-safe: pure.
 */
import { groundingForm } from '@/lib/enrichment/validate';
import { normaliseText, words } from '@/lib/interview/text';
import type { DissectedWork } from '@/lib/patterns/input-shape';

export type PositionKind = 'LINE' | 'PARAGRAPH' | 'CHARACTER';

/** How a unit's offsets are reported: by line, by paragraph or by character, numbered from `first`. */
export interface PositionScheme {
    readonly kind: PositionKind;
    readonly first: number;
}

/** The scheme each work's units are placed in: the Divine Comedy by line from 1, the Odyssey by paragraph from ¶0, an author's work by character from 0. */
export function positionsForWork(work: DissectedWork): PositionScheme {
    if ('own' in work) return { kind: 'CHARACTER', first: 0 };
    return work.catalogue === 'ODYSSEY' ? { kind: 'PARAGRAPH', first: 0 } : { kind: 'LINE', first: 1 };
}

/** One unit to dissect: its key, its text exactly as stored, and, for an excerpt, the number of its first line or paragraph. */
export interface DissectUnitText {
    readonly key: string;
    readonly text: string;
    readonly firstPosition?: number;
}

/** A unit read once: its words indexed, its first-person pronouns found, its positions laid out. */
export interface UnitIndex {
    readonly key: string;
    readonly text: string;
    /** The unit's scheme, its `first` the excerpt's own where the unit names one. */
    readonly positions: PositionScheme;
    /** How many words the unit holds. */
    readonly wordCount: number;
    /** The word index of the unit's first first-person singular pronoun, or null when it holds none (D70). */
    readonly firstPersonAt: number | null;
    /** Whether the name's words occur one after another in the unit (a leading article dropped). */
    holds(name: string): boolean;
    /** The word index of the first place they do, or null. */
    firstAt(name: string): number | null;
    /** The line, paragraph or character an offset into the unit's text stands at, in the unit's scheme. */
    positionAt(charOffset: number): number;
}

/**
 * The first-person singular pronouns, as the unit's words are read (lower case, the apostrophe made plain): `I`, `me`,
 * `my`, `mine`, `myself`, and `I` contracted. The narrator's mark counts as naming them in a unit holding one (D70).
 */
export const FIRST_PERSON_SINGULAR: ReadonlySet<string> = new Set(['i', 'me', 'my', 'mine', 'myself', "i'm", "i'd", "i've", "i'll"]);

/**
 * Every personal pronoun, as the unit's words are read: the first-person singular ones above, the other persons and
 * numbers, the reflexives and possessives, the second person of the translations (`thou`, `thee`, `thy`, `thine`,
 * `thyself`, `ye`), and their contractions. A `'s` contraction ("he's") reads as its pronoun already, since the
 * grounding form drops it.
 */
export const PERSONAL_PRONOUNS: ReadonlySet<string> = new Set([
    ...FIRST_PERSON_SINGULAR,
    ...['we', 'us', 'our', 'ours', 'ourselves', "we're", "we've", "we'll", "we'd"],
    ...['you', 'your', 'yours', 'yourself', 'yourselves', "you're", "you've", "you'll", "you'd"],
    ...['thou', 'thee', 'thy', 'thine', 'thyself', 'ye'],
    ...['he', 'him', 'his', 'himself', "he'd", "he'll"],
    ...['she', 'her', 'hers', 'herself', "she'd", "she'll"],
    ...['it', 'its', 'itself', "it'd", "it'll"],
    ...['they', 'them', 'their', 'theirs', 'themselves', "they're", "they've", "they'll", "they'd"],
]);

const ARTICLES: ReadonlySet<string> = new Set(['the', 'a', 'an']);

/** A name's words as the unit's are read, a leading article dropped. */
function nameWords(name: string): readonly string[] {
    const w = words(normaliseText(groundingForm(name)));
    return w.length > 0 && ARTICLES.has(w[0]) ? w.slice(1) : w;
}

/**
 * Whether a name, a leading article aside, is nothing but personal pronouns ("she", "I", "him and her"). Such a name
 * names nobody: every unit that uses the pronoun would "hold" it, so a model could bind anyone to it and pass D70's
 * naming rule, and an "I" it declared would be a narrator the model marked, which D70 forbids. The validator refuses
 * it (NAME_INVALID). The cost is a figure whose name is itself a pronoun (a creature called "It"), which cannot be
 * declared and must be seeded.
 */
export function namesOnlyPronouns(name: string): boolean {
    const w = nameWords(name).filter((x) => x !== 'and');
    return w.length > 0 && w.every((x) => PERSONAL_PRONOUNS.has(x));
}

/** Whether a line holds nothing but whitespace (`\r` included). */
function blank(line: string): boolean {
    return line.trim() === '';
}

/** The start offset of every line, and whether it is blank. */
function linesOf(text: string): { readonly start: number; readonly blank: boolean }[] {
    const out: { start: number; blank: boolean }[] = [];
    let start = 0;
    for (;;) {
        const nl = text.indexOf('\n', start);
        const end = nl < 0 ? text.length : nl;
        out.push({ start, blank: blank(text.slice(start, end)) });
        if (nl < 0) break;
        start = nl + 1;
    }
    return out;
}

/**
 * The places an offset is looked up in: each a start offset and the number it reports, in ascending order of start.
 * LINE: every non-blank line, numbered from `first`. PARAGRAPH: the first line of every maximal run of non-blank
 * lines, numbered from `first`. CHARACTER needs none.
 */
function placeTable(text: string, scheme: PositionScheme): { readonly starts: readonly number[]; readonly numbers: readonly number[] } {
    const starts: number[] = [];
    const numbers: number[] = [];
    if (scheme.kind === 'CHARACTER') return { starts, numbers };
    let previousBlank = true;
    let n = scheme.first;
    for (const line of linesOf(text)) {
        if (!line.blank && (scheme.kind === 'LINE' || previousBlank)) {
            starts.push(line.start);
            numbers.push(n);
            n += 1;
        }
        previousBlank = line.blank;
    }
    return { starts, numbers };
}

/** The index of the last start at or before `offset`, or -1. */
function lastAtOrBefore(starts: readonly number[], offset: number): number {
    let lo = 0;
    let hi = starts.length - 1;
    let found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid] <= offset) {
            found = mid;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return found;
}

/** Read a unit once: its words indexed, its first-person pronouns found and its places laid out. */
export function indexUnit(unit: DissectUnitText, positions: PositionScheme): UnitIndex {
    const scheme: PositionScheme = { kind: positions.kind, first: unit.firstPosition ?? positions.first };
    const unitWords = words(normaliseText(groundingForm(unit.text)));
    const at = new Map<string, number[]>();
    let firstPersonAt: number | null = null;
    for (let i = 0; i < unitWords.length; i++) {
        const w = unitWords[i];
        const list = at.get(w);
        if (list === undefined) at.set(w, [i]);
        else list.push(i);
        if (firstPersonAt === null && FIRST_PERSON_SINGULAR.has(w)) firstPersonAt = i;
    }
    const memo = new Map<string, number | null>();
    const firstAt = (name: string): number | null => {
        const cached = memo.get(name);
        if (cached !== undefined) return cached;
        const n = nameWords(name);
        let found: number | null = null;
        if (n.length > 0) {
            for (const i of at.get(n[0]) ?? []) {
                let j = 1;
                while (j < n.length && unitWords[i + j] === n[j]) j++;
                if (j === n.length) {
                    found = i;
                    break;
                }
            }
        }
        memo.set(name, found);
        return found;
    };
    const table = placeTable(unit.text, scheme);
    const positionAt = (charOffset: number): number => {
        const offset = Math.max(0, Math.min(charOffset, unit.text.length));
        if (scheme.kind === 'CHARACTER') return scheme.first + offset;
        if (table.starts.length === 0) return scheme.first;
        const k = lastAtOrBefore(table.starts, offset);
        return k < 0 ? table.numbers[0] : table.numbers[k];
    };
    return Object.freeze({
        key: unit.key,
        text: unit.text,
        positions: Object.freeze(scheme),
        wordCount: unitWords.length,
        firstPersonAt,
        holds: (name: string) => firstAt(name) !== null,
        firstAt,
        positionAt,
    });
}
