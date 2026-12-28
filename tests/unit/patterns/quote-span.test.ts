/**
 * THE PATTERN SPAN CHECK (`src/lib/patterns/quote-span.ts`, Phase 8.1): where a dissection's quote is in the unit's own
 * text, found by code with one fold, and whether a stored span still holds it (8.2's mount gate). Each case fails when
 * the behaviour it names regresses:
 *   - the fold reads a line break and the indent of the next line as one space, so a verse quote joined with one space
 *     is found, and the span's offsets are the source's own: the slice keeps the source's line break, its italic single
 *     quotes, its double hyphen and its unaccented letters;
 *   - italic single quotes, a double hyphen against an em dash (with or without spaces), straight against curly
 *     quotation marks, and accents written back or left out all read alike;
 *   - a quote that folds too short to look for is TOO_SHORT, one that is not there NOT_FOUND, and the two are never
 *     confused; the floor is 4.0's;
 *   - a repeated line is found where the piece it was quoted from names it: the locator gives a text's first
 *     occurrence, a piece that starts at the second gives the second once moved by the piece's offset, and
 *     `spanHolds` accepts each occurrence at its own position;
 *   - a span never cuts a combining mark off its letter;
 *   - over seeded random texts, every copy of a span the fold reads alike is found, the slice folds to the quote, the
 *     shared locator answers as a fresh one does, `spanHolds` holds at the span and at no span one character off, and
 *     where the second pass has nothing to do the span is 4.0's own (`locateQuote`);
 *   - COUNTED WORK, never a clock: a locator folds its text once, lazily (not at all for a quote too short to look
 *     for), so fifty quotes cost one fold; the fold does linear work on hostile text; and its module reads characters
 *     only through calls the count sees (`stringElementReads`).
 */
import { patternFold, PATTERN_QUOTE_MIN_FOLDED_CHARS, spanHolds, spanLocator, type SpanResult } from '@/lib/patterns/quote-span';
import { FACT_QUOTE_MIN_CHARS, locateQuote } from '@/lib/sources/quote';
import { countWork } from '../../helpers/counted-work';
import { rng, type Rng } from '../../helpers/random-graph';
import { stringElementReads } from '../../helpers/string-element-reads';

const MODULE = 'src/lib/patterns/quote-span.ts';

/** The located span, or a failure naming why. */
function located(text: string, quote: string): { start: number; end: number } {
    const r = spanLocator(text)(quote);
    if (!r.ok) throw new Error(`not located: ${r.reason}`);
    return { start: r.start, end: r.end };
}

describe('the fold', () => {
    it('reads a line break and the indent of the next line as one space, and drops the trailing one', () => {
        expect(patternFold('the stair,\r\n  and every step').text).toBe('the stair, and every step');
        expect(patternFold('slower now,\n\t\n   until\n').text).toBe('slower now, until');
    });

    it('drops quotation marks, makes a run of dashes one dash with no space beside it, and drops accents', () => {
        expect(patternFold("She called it ‘the long way’ o’er the hill").text).toBe('she called it the long way oer the hill');
        expect(patternFold('“Rise,” she said').text).toBe('rise, she said');
        expect(patternFold('there--silent -- and — still').text).toBe('there-silent-and-still');
        expect(patternFold('la città dolente').text).toBe('la citta dolente');
        expect(patternFold('la citta\u0300 dolente').text).toBe('la citta dolente');
    });

    it('gives every folded character the index of the character it came from', () => {
        const text = "it 'was'  — é\u0301x";
        const { text: folded, origin } = patternFold(text);
        expect(folded).toBe('it was-ex');
        expect(origin).toHaveLength(folded.length);
        expect([...folded].map((_, i) => text.slice(origin[i], origin[i] + 1))).toEqual(['i', 't', ' ', 'w', 'a', 's', '—', 'é', 'x']);
    });

    it('keeps 4.0’s floor', () => {
        expect(PATTERN_QUOTE_MIN_FOLDED_CHARS).toBe(FACT_QUOTE_MIN_CHARS);
    });
});

describe('locating a quote', () => {
    const VERSE = ['The lantern swung above the narrow stair,', '  and every step she took was slower now,', 'until the door gave way beneath her hand.'].join('\r\n');

    it('finds a verse quote joined with one space, and the span is the source’s own lines', () => {
        const at = located(VERSE, 'every step she took was slower now, until the door gave way');
        expect(VERSE.slice(at.start, at.end)).toBe('every step she took was slower now,\r\nuntil the door gave way');
        const indented = located(VERSE, 'narrow stair, and every step');
        expect(VERSE.slice(indented.start, indented.end)).toBe('narrow stair,\r\n  and every step');
    });

    it('finds italic single quotes, double hyphens against dashes, and accents either way, keeping the source’s spelling', () => {
        const italic = "She called it 'the long way' and would say no more o'er the table.";
        for (const q of ['She called it ‘the long way’ and would', 'called it the long way and would say', 'no more o’er the table']) {
            const at = located(italic, q);
            expect(italic.slice(at.start, at.end)).toMatch(/'/);
        }
        const dashed = 'He stood there--silent--and watched the sea.';
        for (const q of ['stood there — silent — and watched', 'there—silent—and watched the sea', 'there - silent - and watched']) {
            const at = located(dashed, q);
            expect(dashed.slice(at.start, at.end)).toContain('--');
        }
        const plain = 'they came at last to the citta dolente by the river';
        expect(plain.slice(...Object.values(located(plain, 'the città dolente by the river')))).toBe('the citta dolente by the river');
        const accented = 'they came at last to the città dolente by the river';
        expect(accented.slice(...Object.values(located(accented, 'the citta dolente by the river')))).toBe('the città dolente by the river');
        const decomposed = 'they came at last to the citta\u0300 dolente by the river';
        expect(decomposed.slice(...Object.values(located(decomposed, 'the città dolente by the river')))).toBe('the citta\u0300 dolente by the river');
    });

    it('tells a quote too short to look for from one that is not there', () => {
        const text = 'they came at last to the citta dolente by the river';
        expect(spanLocator(text)('citta dole')).toEqual({ ok: false, reason: 'TOO_SHORT' });
        expect(spanLocator(text)("' ' ' ' ' ' ' ' ' ' ' ' citta")).toEqual({ ok: false, reason: 'TOO_SHORT' });
        expect(spanLocator(text)('came at las')).toEqual({ ok: false, reason: 'TOO_SHORT' });
        expect(spanLocator(text)('came at last')).toEqual({ ok: true, start: 5, end: 17 });
        expect(spanLocator(text)('a quote the text does not hold')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(spanLocator(text)('the citta dolente by the sea')).toEqual({ ok: false, reason: 'NOT_FOUND' });
    });

    it('finds a repeated line where the piece it was quoted from names it, and holds each occurrence at its own place', () => {
        const line = 'and the bell rang out across the harbour';
        const unit = [line, 'the gulls rose up in one white cloud', line, 'and nobody came down to the quay'].join('\n');
        const first = unit.indexOf(line);
        const second = unit.indexOf(line, first + 1);
        expect(second).toBeGreaterThan(first);
        // The unit's text gives the first occurrence; a piece that starts at the second gives the second, moved by its offset.
        expect(located(unit, line).start).toBe(first);
        const piece = { text: unit.slice(second), offset: second };
        const inPiece = located(piece.text, line);
        expect(inPiece.start + piece.offset).toBe(second);
        expect(unit.slice(inPiece.start + piece.offset, inPiece.end + piece.offset)).toBe(line);
        // A stored span is checked where it was stored, not where the first occurrence is.
        expect(spanHolds(unit, first, first + line.length, line)).toBe(true);
        expect(spanHolds(unit, second, second + line.length, line)).toBe(true);
        expect(spanHolds(unit, second + 1, second + line.length, line)).toBe(false);
    });

    it('never cuts a combining mark off the last letter', () => {
        const text = 'she waited at the door of the cafe\u0301\u0327 and went in';
        for (const q of ['at the door of the café', 'at the door of the cafe']) {
            const at = located(text, q);
            expect(text.slice(at.start, at.end)).toBe('at the door of the cafe\u0301\u0327');
            expect(spanHolds(text, at.start, at.end, q)).toBe(true);
            expect(spanHolds(text, at.start, at.end - 1, q)).toBe(false);
            expect(spanHolds(text, at.start, at.end - 2, q)).toBe(false);
        }
    });

    it('never splits a character outside the basic plane, or one that folds to several', () => {
        const text = 'the old sign read 𝔉𝔞𝔯𝔢 and the ﬁre was out';
        const sign = located(text, 'the old sign read fare');
        expect(text.slice(sign.start, sign.end)).toBe('the old sign read 𝔉𝔞𝔯𝔢');
        const fire = located(text, 'fare and the f');
        expect(fire).toEqual({ start: text.indexOf('𝔉'), end: text.indexOf('ﬁ') + 1 });
        expect(spanHolds(text, sign.start, sign.end, 'the old sign read fare')).toBe(true);
        expect(spanHolds(text, sign.start, sign.end - 1, 'the old sign read fare')).toBe(false);
    });

    it('spanHolds refuses a span that is not one', () => {
        const text = 'the gulls rose up in one white cloud';
        const q = 'rose up in one white';
        const at = located(text, q);
        expect(spanHolds(text, at.start, at.end, q)).toBe(true);
        for (const [s, e] of [[at.start - 1, at.end], [at.start + 1, at.end], [at.start, at.end - 1], [at.start, at.end + 1], [-1, at.end], [at.start, text.length + 1], [at.end, at.start], [at.start, at.start], [0.5, at.end]]) {
            expect(spanHolds(text, s, e, q)).toBe(false);
        }
        expect(spanHolds(text, 0, text.length, 'gulls rose')).toBe(false);
    });
});

// ─── Seeded random texts ────────────────────────────────────────────────────────────────────────────────────────────

/** Words of the kinds the fold reads past: apostrophes, accents (composed and not), dashes, quotation marks. */
const WORDS = ['the', 'harbour', 'bell', "o'er", "'tis", 'città', 'citta\u0300', 'naïve', 'café', 'there--silent', 'away—far', '“rise,”', '‘long’', 'Night', 'ROAD', 'slower', 'step', 'and', 'door', 'river', 'é\u0301', 'ﬁre', 'well-known'];
const SPACES = [' ', ' ', ' ', '  ', '\n', '\r\n  ', '\n\t'];

function pick<T>(r: Rng, list: readonly T[]): T {
    return list[Math.floor(r() * list.length)];
}

function randomText(r: Rng, words: number): string {
    const parts: string[] = [];
    for (let i = 0; i < words; i += 1) parts.push(pick(r, WORDS), pick(r, SPACES));
    return parts.join('');
}

/** A copy of `quote` the fold reads alike: other case, other quotation marks, dashes respelled, accents gone or written, other spaces. */
function respelled(r: Rng, quote: string): string {
    let q = quote;
    if (r() < 0.5) q = r() < 0.5 ? q.toUpperCase() : q.toLowerCase();
    if (r() < 0.5) q = q.replace(/'/g, () => pick(r, ["'", '’', '']));
    if (r() < 0.5) q = q.replace(/[“”]/g, () => pick(r, ['"', '']));
    if (r() < 0.5) q = q.replace(/--|—/g, () => pick(r, ['—', '--', ' — ', ' - ', '-']));
    if (r() < 0.5) q = q.normalize('NFD').replace(/\p{M}/gu, '');
    if (r() < 0.5) q = q.replace(/\s+/g, () => pick(r, [' ', '  ', '\n']));
    return q;
}

/** A span of whole words of `text` (between two whitespace runs), or null when it would fold too short. */
function wordSpan(r: Rng, text: string): string | null {
    const bounds = [...text.matchAll(/\S+/g)].map((m) => [m.index, m.index + m[0].length]);
    if (bounds.length < 2) return null;
    const a = Math.floor(r() * bounds.length);
    const b = Math.min(bounds.length - 1, a + 1 + Math.floor(r() * 6));
    const q = text.slice(bounds[a][0], bounds[b][1]);
    return patternFold(q).text.length >= PATTERN_QUOTE_MIN_FOLDED_CHARS ? q : null;
}

describe('over seeded random texts', () => {
    it('finds every copy the fold reads alike, the slice folds to it, a fresh locator agrees, and spanHolds is tight', () => {
        let checked = 0;
        for (let seed = 1; seed <= 60; seed += 1) {
            const r = rng(seed);
            const text = randomText(r, 40);
            const shared = spanLocator(text);
            for (let k = 0; k < 25; k += 1) {
                const span = wordSpan(r, text);
                if (span === null) continue;
                const quote = respelled(r, span);
                const got: SpanResult = shared(quote);
                expect(got).toEqual(spanLocator(text)(quote));
                expect(got.ok).toBe(true);
                if (!got.ok) continue;
                expect(patternFold(text.slice(got.start, got.end)).text).toBe(patternFold(quote).text);
                expect(spanHolds(text, got.start, got.end, quote)).toBe(true);
                for (const [s, e] of [[got.start - 1, got.end], [got.start + 1, got.end], [got.start, got.end - 1], [got.start, got.end + 1]]) {
                    if (s >= 0 && e <= text.length && s < e) expect([s, e, spanHolds(text, s, e, quote)]).toEqual([s, e, false]);
                }
                checked += 1;
            }
            // A quote the text does not hold is NOT_FOUND, from the shared locator and a fresh one alike.
            const absent = 'a lighthouse keeper counted ships';
            expect(shared(absent)).toEqual({ ok: false, reason: 'NOT_FOUND' });
            expect(spanLocator(text)(absent)).toEqual({ ok: false, reason: 'NOT_FOUND' });
        }
        expect(checked).toBeGreaterThan(1000);
    });

    it('where the second pass has nothing to do, the span is 4.0’s own', () => {
        const plain = ['the', 'harbour', 'bell', 'rang', 'and', 'Night', 'came', 'down', 'river'];
        let checked = 0;
        for (let seed = 1; seed <= 40; seed += 1) {
            const r = rng(seed);
            const text = Array.from({ length: 50 }, () => `${pick(r, plain)}${pick(r, SPACES)}`).join('');
            for (let k = 0; k < 20; k += 1) {
                const span = wordSpan(r, text);
                if (span === null) continue;
                const got = spanLocator(text)(span);
                expect(got).toEqual({ ok: true, ...locateQuote(span, text)! });
                checked += 1;
            }
        }
        expect(checked).toBeGreaterThan(500);
    });
});

// ─── Counted work ───────────────────────────────────────────────────────────────────────────────────────────────────

describe('counted work', () => {
    const text = randomText(rng(7), 6_000);
    const r = rng(11);
    const head = text.slice(0, 400);
    const quotes = Array.from({ length: 50 }, () => wordSpan(r, head)).filter((q): q is string => q !== null);

    it('a locator folds its text once, lazily, so fifty quotes cost one fold', () => {
        expect(text.length).toBeGreaterThan(30_000);
        expect(quotes.length).toBeGreaterThanOrEqual(40);
        for (const q of quotes) expect(spanLocator(text)(q).ok).toBe(true);
        const one = countWork(() => void spanLocator(text)(quotes[0]));
        const all = countWork(() => {
            const locate = spanLocator(text);
            for (const q of quotes) void locate(q);
        });
        // Every further quote costs its own fold and its search, far less than folding the text again.
        expect(all - one).toBeLessThan(one / 4);
        // Nothing is folded until a quote needs it, and a quote too short to look for never does.
        expect(countWork(() => void spanLocator(text))).toBe(0);
        expect(countWork(() => void spanLocator(text)('too short'))).toBeLessThan(500);
    });

    it('the fold does linear work on hostile text', () => {
        const FACTOR = 16;
        const shapes: [string, (n: number) => string][] = [
            ['dashes with spaces beside them', (n) => 'a - - -- — '.repeat(Math.ceil(n / 11))],
            ['quotation marks and spaces', (n) => "' \" ‘ ’ “ ” ".repeat(Math.ceil(n / 12))],
            ['decomposed accents', (n) => 'e\u0301a\u0300'.repeat(Math.ceil(n / 4))],
            ['one letter carrying a long run of marks', (n) => `e${'\u0301'.repeat(n)}`],
            ['line breaks and indents', (n) => 'w\r\n  \t'.repeat(Math.ceil(n / 6))],
        ];
        for (const [name, make] of shapes) {
            const short = make(500);
            const long = make(500 * FACTOR);
            const shortWork = countWork(() => {
                for (let i = 0; i < FACTOR; i += 1) void patternFold(short);
            });
            const longWork = countWork(() => void patternFold(long));
            expect([name, longWork / shortWork < 2]).toEqual([name, true]);
        }
        // Locating a quote that ends on a letter carrying a long run of marks reads the run once.
        const marked = (n: number) => `${'the long harbour wall'} e${'\u0301'.repeat(n)}`;
        const shortWork = countWork(() => {
            for (let i = 0; i < FACTOR; i += 1) void spanLocator(marked(500))('the long harbour wall e');
        });
        const longWork = countWork(() => void spanLocator(marked(500 * FACTOR))('the long harbour wall e'));
        expect(longWork / shortWork).toBeLessThan(2);
    });

    it('reads characters only through calls the count sees', () => {
        expect(stringElementReads([MODULE], { importClosure: true })).toEqual([]);
    });
});
