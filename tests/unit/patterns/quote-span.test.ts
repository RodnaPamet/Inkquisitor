/**
 * THE PATTERN SPAN CHECK (`src/lib/patterns/quote-span.ts`, Phase 8.1): where a dissection's quote is in the unit's own
 * text, found by code with one fold, and whether a stored span still holds it (8.2's mount gate). Each case fails when
 * the behaviour it names regresses:
 *   - the fold reads a line break and the indent of the next line as one space, so a verse quote joined with one space
 *     is found, and the span's offsets are the source's own: the slice keeps the source's line break, its italic single
 *     quotes, its double hyphen and its unaccented letters;
 *   - italic single quotes, a double hyphen against an em dash (with or without spaces), straight against curly
 *     quotation marks, and the accents of Latin, Greek and Cyrillic letters written back or left out all read alike;
 *   - DIFFERENT WORDS NEVER READ ALIKE: no other letter is decomposed and no other mark is dropped, so a Devanagari
 *     vowel sign never drops off its consonant (काम is not कम) and a kana keeps its voicing mark (が is not か); such a
 *     letter and its marks are one character, recomposed, so its decomposed spelling reads as its composed one;
 *   - a Hangul syllable is one character however it is written: its decomposed (NFD) jamo are gathered and recomposed,
 *     so 가 is never the first part of 갔 in a composed or a decomposed text, and a composed quote is found in a
 *     decomposed text of the same words and the other way round;
 *   - a variation selector is dropped whatever comes before it (an emoji's, a CJK ideograph's, a Latin letter's), so a
 *     quote that leaves one out or writes one in is found;
 *   - A CHOICE PINNED FOR THE OWNER: the vowel points of Arabic and Hebrew are kept, so a quote that leaves them out of
 *     a pointed text (or writes them into an unpointed one) is NOT_FOUND, while points written in another order read
 *     alike;
 *   - a quote is found only as a run of whole characters: never one that ends before a mark the fold kept (करत in
 *     करता) or begins with one, nor one that begins or ends inside what NFKC spelled from one character (f of ﬁ), a
 *     later whole occurrence being found past one that is not, so a quote cut anywhere is either not found or found as
 *     exactly its own characters;
 *   - an invisible character the fold drops between a letter and its mark does not cut the span: the span reaches past
 *     the mark, the slice folds to the quote and `spanHolds` holds on it (a kana's voicing mark, a Devanagari vowel
 *     sign, a half-width voicing mark, a Latin accent);
 *   - a quote that folds too short to look for is TOO_SHORT, one that is not there NOT_FOUND, and the two are never
 *     confused; the floor is 4.0's;
 *   - a repeated line is found where the piece it was quoted from names it: the locator gives a text's first
 *     occurrence, a piece that starts at the second gives the second once moved by the piece's offset, and
 *     `spanHolds` accepts each occurrence at its own position;
 *   - a span never cuts a combining mark off its letter;
 *   - over seeded random texts (decomposed Hangul, variation selectors and invisible characters inside characters
 *     among their words), every copy of a span the fold reads alike is found, the slice folds to the quote, the shared
 *     locator answers as a fresh one does, `spanHolds` holds at the span and at no span one character off, `spanHolds`
 *     answers at every span exactly as the locator does over the rest of the text, and where the second pass has
 *     nothing to do the span is 4.0's own (`locateQuote`);
 *   - COUNTED WORK, never a clock: a locator folds its text once, lazily (not at all for a quote too short to look
 *     for), so fifty quotes cost one fold; the fold does linear work on hostile text (long runs of marks, of jamo, of
 *     variation selectors, of invisible characters between marks), and so does `spanHolds` after a span that ends
 *     before a long run of them; a search whose every candidate
 *     ends inside a character reads the text once, not once for each candidate; and its module reads characters only
 *     through calls the count sees (`stringElementReads`).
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

    it('drops the marks of Latin, Greek and Cyrillic letters only, and keeps every other letter whole with its marks', () => {
        expect(patternFold('Η θάλασσα ήταν ήσυχη').text).toBe('η θαλασσα ηταν ησυχη');
        expect(patternFold('Ёлка у дороги').text).toBe('елка у дороги');
        // Not decomposed: a Hangul syllable, a Devanagari consonant with its vowel sign, a kana with its voicing mark.
        expect(patternFold('학교에 갔다').text).toBe('학교에 갔다');
        expect(patternFold('हर दिन काम').text).toBe('हर दिन काम');
        expect(patternFold('かがみ').text).toBe('かがみ');
        // A decomposed spelling of such a character is recomposed, so it reads as the composed one.
        expect(patternFold('か\u3099み').text).toBe('がみ');
        expect(patternFold('ｶﾞﾗｽ').text).toBe('ガラス');
        // A mark with no letter before it in the fold is a character of its own, kept.
        expect(patternFold('\u0301abc').text).toBe('\u0301abc');
    });

    it('gathers decomposed Hangul jamo into their syllable, and a syllable with the jamo that continue it', () => {
        expect(patternFold('학교에 갔다'.normalize('NFD')).text).toBe('학교에 갔다');
        // A composed syllable followed by a trailing consonant jamo is the syllable that holds it.
        expect(patternFold('가\u11BB다').text).toBe('갔다');
        // Jamo that begin a new syllable are not gathered into the one before (UAX #29, GB6 to GB8).
        expect([...patternFold('\u1100\u1161\u1100\u1161').text]).toEqual(['가', '가']);
        expect([...patternFold('갔\u1161').text]).toEqual(['갔', '\u1161']);
        // A decomposed 가 next to a decomposed 갔 stays two syllables, the first never part of the second.
        expect(patternFold('가갔'.normalize('NFD')).text).toBe('가갔');
    });

    it('drops every variation selector, whatever comes before it', () => {
        expect(patternFold('the heart \u2764\uFE0F was gone').text).toBe('the heart \u2764 was gone');
        expect(patternFold('彼は葛\u{E0100}城へ').text).toBe('彼は葛城へ');
        expect(patternFold('彼は葛\uFE00城へ').text).toBe('彼は葛城へ');
        expect(patternFold('ca\uFE0Ffe\u180B').text).toBe('cafe');
        expect(patternFold('\uFE0F \uFE0F-x').text).toBe('-x');
    });

    it('gives every folded character the index of the character it came from', () => {
        const text = "it 'was'  — é\u0301x";
        const { text: folded, origin } = patternFold(text);
        expect(folded).toBe('it was-ex');
        expect(origin).toHaveLength(folded.length);
        expect([...folded].map((_, i) => text.slice(origin[i], origin[i] + 1))).toEqual(['i', 't', ' ', 'w', 'a', 's', '—', 'é', 'x']);
        // A recomposed character comes from where its letter is.
        expect(patternFold('か\u3099みか').origin).toEqual([0, 2, 3]);
        expect(patternFold('हर काम').origin).toEqual([0, 1, 2, 3, 3, 5]);
    });

    it('records how far each folded character reaches: past every mark, selector and invisible character gathered into it', () => {
        // が from か, a zero-width space and the voicing mark: it reaches past the mark.
        expect(patternFold('か\u200B\u3099み').originEnd).toEqual([3, 4]);
        // A Latin letter reaches past the accent it dropped, across a soft hyphen, and past a variation selector.
        expect(patternFold('cafe\u00AD\u0301 x').originEnd).toEqual([1, 2, 3, 6, 7, 8]);
        expect(patternFold('a\uFE0Fb').originEnd).toEqual([2, 3]);
        // A mark after a quotation mark is not gathered into the letter before it.
        expect(patternFold("e'\u0301x").originEnd).toEqual([1, 4]);
        // A decomposed syllable reaches past its last jamo; a character outside the basic plane past both of its units.
        expect(patternFold('\u1100\u1161\u11BB다').originEnd).toEqual([3, 4]);
        expect(patternFold('𝔞x').originEnd).toEqual([2, 3]);
        // Every piece of what NFKC spelled from one character reaches past that character.
        expect(patternFold('ﬁx').originEnd).toEqual([1, 1, 2]);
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

    it('finds the accents of Greek and Cyrillic letters either way, as it does Latin ones', () => {
        const greek = 'Η θάλασσα ήταν ήσυχη το πρωί';
        expect(greek.slice(...Object.values(located(greek, 'θαλασσα ηταν ησυχη το')))).toBe('θάλασσα ήταν ήσυχη το');
        const cyrillic = 'Ёлка стояла у самой дороги';
        expect(cyrillic.slice(...Object.values(located(cyrillic, 'елка стояла у самой')))).toBe('Ёлка стояла у самой');
    });

    it('never reads two different words of a script whose marks it keeps as alike', () => {
        // Hangul: 가 is not the first part of 갔 (the quote stops short of the syllable the text holds).
        const korean = '그는 오늘 아침 일찍 학교에 갔다. 그리고 집에 왔다.';
        expect(spanLocator(korean)('그는 오늘 아침 일찍 학교에 가')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(korean.slice(...Object.values(located(korean, '오늘 아침 일찍 학교에 갔다')))).toBe('오늘 아침 일찍 학교에 갔다');
        // Devanagari: काम (work) is not कम (less), in either direction.
        const hindi = 'वह हर दिन काम करता है और घर जाता है';
        expect(spanLocator(hindi)('वह हर दिन कम करता है')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(spanLocator('वह हर दिन कम करता है और घर जाता है')('वह हर दिन काम करता है')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(hindi.slice(...Object.values(located(hindi, 'वह हर दिन काम करता है')))).toBe('वह हर दिन काम करता है');
        // Japanese: が is not か, in either direction.
        const japanese = 'かがみの中にいる私をじっと見ていた';
        expect(spanLocator(japanese)('かかみの中にいる私をじっと見ていた')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(spanLocator('かかみの中にいる私をじっと見ていた')('かがみの中にいる私をじっと見ていた')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(japanese.slice(...Object.values(located(japanese, 'がみの中にいる私をじっと')))).toBe('がみの中にいる私をじっと');
    });

    it('reads a decomposed spelling of a character it keeps whole as the composed one, either way', () => {
        const decomposed = 'か\u3099みの中にいる私をじっと見ていた';
        expect(decomposed.slice(...Object.values(located(decomposed, 'がみの中にいる私をじっと')))).toBe('か\u3099みの中にいる私をじっと');
        const composed = 'かがみの中にいる私をじっと見ていた';
        expect(composed.slice(...Object.values(located(composed, 'か\u3099みの中にいる私をじっと')))).toBe('がみの中にいる私をじっと');
    });

    it('never reads 가 as the first part of 갔 in a decomposed text, and finds the same words across the two forms', () => {
        const composed = '그는 오늘 아침 일찍 학교에 갔다. 그리고 집에 왔다.';
        const decomposed = composed.normalize('NFD');
        expect(decomposed).not.toBe(composed);
        // 가 written either way is not found where the text, written either way, holds 갔.
        for (const text of [composed, decomposed]) {
            for (const quote of ['그는 오늘 아침 일찍 학교에 가', '그는 오늘 아침 일찍 학교에 가'.normalize('NFD')]) {
                expect(spanLocator(text)(quote)).toEqual({ ok: false, reason: 'NOT_FOUND' });
            }
        }
        // The same words are found across the two forms, and the span is the text's own spelling of them.
        const words = '오늘 아침 일찍 학교에 갔다';
        const inDecomposed = located(decomposed, words);
        expect(decomposed.slice(inDecomposed.start, inDecomposed.end)).toBe(words.normalize('NFD'));
        expect(spanHolds(decomposed, inDecomposed.start, inDecomposed.end, words)).toBe(true);
        const inComposed = located(composed, words.normalize('NFD'));
        expect(composed.slice(inComposed.start, inComposed.end)).toBe(words);
        expect(spanHolds(composed, inComposed.start, inComposed.end, words.normalize('NFD'))).toBe(true);
        // A span cut inside a decomposed 갔, before its trailing consonant, does not hold for a quote ending in 가.
        const cutAt = decomposed.indexOf('\u11BB');
        const before = '오늘 아침 일찍 학교에 가';
        const from = decomposed.indexOf('오늘'.normalize('NFD'));
        expect(patternFold(before).text.length).toBeGreaterThanOrEqual(PATTERN_QUOTE_MIN_FOLDED_CHARS);
        expect(patternFold(decomposed.slice(from, cutAt)).text).toBe(before);
        expect(spanHolds(decomposed, from, cutAt, before)).toBe(false);
        expect(spanHolds(decomposed, from, cutAt + 1, '오늘 아침 일찍 학교에 갔')).toBe(true);
    });

    it('drops a variation selector whatever comes before it, so a quote with or without one is found', () => {
        const withHeart = 'and then the heart \u2764\uFE0F of it all was gone';
        const plainHeart = 'and then the heart \u2764 of it all was gone';
        for (const [text, quote] of [[withHeart, 'the heart \u2764 of it all was gone'], [plainHeart, 'the heart \u2764\uFE0F of it all was gone']]) {
            const at = located(text, quote);
            expect(patternFold(text.slice(at.start, at.end)).text).toBe(patternFold(quote).text);
            expect(spanHolds(text, at.start, at.end, quote)).toBe(true);
        }
        for (const selector of ['\u{E0100}', '\uFE00']) {
            const text = `彼は葛${selector}城へ向かって歩いていった`;
            expect(text.slice(...Object.values(located(text, '彼は葛城へ向かって歩いて')))).toBe(`彼は葛${selector}城へ向かって歩いて`);
            expect(located('彼は葛城へ向かって歩いていった', `彼は葛${selector}城へ向かって歩いて`)).toEqual({ start: 0, end: 12 });
        }
        // A span that ends on the ideograph and leaves its selector off cuts the character: it does not hold.
        const ivs = '彼は葛城へ向かって歩いていった葛\u{E0100}';
        const end = located(ivs, '城へ向かって歩いていった葛');
        expect(ivs.slice(end.start, end.end)).toBe('城へ向かって歩いていった葛\u{E0100}');
        expect(spanHolds(ivs, end.start, end.end, '城へ向かって歩いていった葛')).toBe(true);
        expect(spanHolds(ivs, end.start, end.end - 2, '城へ向かって歩いていった葛')).toBe(false);
    });

    it('A CHOICE FOR THE OWNER: keeps the vowel points of Arabic and Hebrew, so a quote must write them as the text does', () => {
        const arabic = 'قَالَ الرَّجُلُ إِنَّهُ سَيَعُودُ غَدًا';
        const hebrew = 'וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר וַיְהִי אוֹר';
        const unpointed = (t: string) => [...t].filter((c) => !/\p{M}/u.test(c)).join('');
        for (const pointed of [arabic, hebrew]) {
            const bare = unpointed(pointed);
            expect(bare).not.toBe(pointed);
            // Points left out of a pointed text, or written into an unpointed one, are not the same quote.
            expect(spanLocator(pointed)(bare)).toEqual({ ok: false, reason: 'NOT_FOUND' });
            expect(spanLocator(bare)(pointed)).toEqual({ ok: false, reason: 'NOT_FOUND' });
            // Each is found as it is written.
            expect(located(pointed, pointed)).toEqual({ start: 0, end: pointed.length });
            expect(located(bare, bare)).toEqual({ start: 0, end: bare.length });
        }
        // Points written in another order read alike: each character is recomposed, which puts its marks in canonical order.
        const shin = 'שָׁלוֹם עֲלֵיכֶם וּבָרוּךְ הַבָּא';
        const reordered = shin.replace('\u05E9\u05B8\u05C1', '\u05E9\u05C1\u05B8');
        expect(reordered).not.toBe(shin);
        expect(located(shin, reordered)).toEqual({ start: 0, end: shin.length });
    });

    it('never cuts a character at an invisible character the fold drops between its letter and its mark', () => {
        const cases: [string, string, string][] = [
            // A kana and its voicing mark with a zero-width space between them.
            ['私はその部屋でじっと見ていたか\u200B\u3099みの中に', '私はその部屋でじっと見ていたが', '私はその部屋でじっと見ていたか\u200B\u3099'],
            // A Devanagari consonant and its vowel sign with a soft hyphen between them, at the end of the text.
            ['वह हर दिन काम करता है और घर क\u00AD\u093E', 'वह हर दिन काम करता है और घर का', 'वह हर दिन काम करता है और घर क\u00AD\u093E'],
            // The same with a zero-width joiner, mid-text.
            ['वह हर दिन का\u200Dम करता है', 'वह हर दिन काम करता', 'वह हर दिन का\u200Dम करता'],
            // A Latin letter and the accent it drops, with a zero-width space between them.
            ['she waited at the cafe\u200B\u0301 and went in', 'she waited at the café', 'she waited at the cafe\u200B\u0301'],
            // A half-width kana and its half-width voicing mark, which folds to a combining one.
            ['その窓は割れていたと言うｶﾞ', 'その窓は割れていたと言うガ', 'その窓は割れていたと言うｶﾞ'],
        ];
        for (const [text, quote, slice] of cases) {
            const at = located(text, quote);
            expect([quote, text.slice(at.start, at.end)]).toEqual([quote, slice]);
            expect([quote, patternFold(text.slice(at.start, at.end)).text]).toEqual([quote, patternFold(quote).text]);
            expect([quote, spanHolds(text, at.start, at.end, quote)]).toEqual([quote, true]);
            // A span that stops at the invisible character, before the mark, does not hold.
            expect([quote, spanHolds(text, at.start, at.end - 1, quote)]).toEqual([quote, false]);
        }
        // A quote that ends before the mark is not found, across the invisible character too.
        expect(spanLocator('私はその部屋でじっと見ていたか\u200B\u3099みの中に')('私はその部屋でじっと見ていたか')).toEqual({ ok: false, reason: 'NOT_FOUND' });
    });

    it('finds a quote only as whole characters: never ending before a mark it keeps, nor beginning with one', () => {
        // करत stops before the vowel sign of करता: no whole run of the text is करत, so it is not found.
        const hindi = 'वह हर दिन काम करता है और घर जाता है';
        expect(spanLocator(hindi)('वह हर दिन काम करत')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        // Nor か before a voicing mark written apart, nor a quote that begins with a mark.
        expect(spanLocator('私はその部屋でじっと見ていたか\u3099みの中')('私はその部屋でじっと見ていたか')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(spanLocator(hindi)('\u093E हर दिन काम करता')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        // Nor where the text holds that mark on its own, after a space, as a character of its own.
        const lone = 'वह \u093E हर दिन काम करता है';
        expect(patternFold(lone).text).toBe(lone);
        expect(spanLocator(lone)('\u093E हर दिन काम करता')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(located(lone, 'हर दिन काम करता')).toEqual({ start: lone.indexOf('हर'), end: lone.indexOf(' है') });
        // A later occurrence that is whole is found past the first, which is not.
        const twice = 'वह हर दिन काम करता है और वह हर दिन काम करत';
        const at = located(twice, 'वह हर दिन काम करत');
        expect(at).toEqual({ start: twice.lastIndexOf('वह'), end: twice.length });
        // A stored span that stops before a kept mark does not hold.
        const whole = located(hindi, 'वह हर दिन काम करता');
        expect(spanHolds(hindi, whole.start, whole.end, 'वह हर दिन काम करता')).toBe(true);
        expect(spanHolds(hindi, whole.start, whole.end - 1, 'वह हर दिन काम करत')).toBe(false);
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
        const text = 'the old sign read 𝔉𝔞𝔯𝔢 and the ﬁre was out of sight';
        const sign = located(text, 'the old sign read fare');
        expect(text.slice(sign.start, sign.end)).toBe('the old sign read 𝔉𝔞𝔯𝔢');
        const fire = located(text, 'fare and the fire');
        expect(fire).toEqual({ start: text.indexOf('𝔉'), end: text.indexOf('ﬁ') + 3 });
        // A quote that ends or begins inside what ﬁ folds to (f and i) is not found: the text holds no whole f there.
        expect(spanLocator(text)('fare and the f')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(spanLocator(text)('ire was out of sight')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(located(text, 'the fire was out of sight')).toEqual({ start: text.indexOf('the ﬁ'), end: text.length });
        // Also past a first candidate that begins inside ﬁ, to a second that does too.
        expect(spanLocator('the ﬁre was out of sight, and the ﬁre was out of sight')('ire was out of sight')).toEqual({ ok: false, reason: 'NOT_FOUND' });
        expect(spanHolds(text, sign.start, sign.end, 'the old sign read fare')).toBe(true);
        expect(spanHolds(text, sign.start, sign.end - 1, 'the old sign read fare')).toBe(false);
    });

    it('never holds a span that begins or ends inside a surrogate pair, however often it is asked', () => {
        // Node 24's optimised codePointAt was seen to read the unit past the end of a sliced string that ends on a high
        // surrogate, so a span cut inside 𝔢 read as one holding all of it once the check had run often enough. Asked
        // many times, so the engine optimises the check, it must still refuse every time.
        const text = 'the old sign read 𝔉𝔞𝔯𝔢 and the ﬁre was out of sight';
        const q = 'the old sign read fare';
        const whole = located(text, q);
        expect(spanHolds(text, whole.start, whole.end, q)).toBe(true);
        // A span that begins inside a pair (inside 𝔉) is refused too.
        const astral = 'and there 𝔉𝔞𝔯𝔢 the long harbour wall';
        const tail = '𝔉𝔞𝔯𝔢 the long harbour wall';
        const from = astral.indexOf(tail);
        expect(spanHolds(astral, from, astral.length, tail)).toBe(true);
        let held = 0;
        for (let n = 0; n < 3_000; n += 1) {
            if (spanHolds(text, whole.start, whole.end - 1, q)) held += 1;
            if (spanHolds(astral, from + 1, astral.length, tail)) held += 1;
        }
        expect(held).toBe(0);
        // A piece that itself ends on half a pair: no span the locator gives for it reaches past the piece's end.
        const piece = text.slice(0, whole.end - 1);
        const halfQuote = ['old sign read 𝔉𝔞𝔯', String.fromCharCode(piece.charCodeAt(piece.length - 1))].join('');
        let found = 0;
        let past = 0;
        for (let n = 0; n < 3_000; n += 1) {
            const got = spanLocator(piece)(halfQuote);
            if (got.ok) found += 1;
            if (got.ok && got.end > piece.length) past += 1;
        }
        expect(found).toBeGreaterThan(0);
        expect(past).toBe(0);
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

/**
 * Words of the kinds the fold reads past (apostrophes, accents composed and not, Greek and Cyrillic accents, dashes,
 * quotation marks, a voicing mark written apart, variation selectors) and of the kinds it keeps whole (Hangul
 * syllables composed and decomposed, Devanagari vowel signs, kana with and without a voicing mark, Hebrew points),
 * the near pairs among them side by side, and invisible characters the fold drops sitting inside characters (between a
 * letter and its mark, between the jamo of a syllable).
 */
const WORDS = [
    'the', 'harbour', 'bell', "o'er", "'tis", 'città', 'citta\u0300', 'naïve', 'café', 'there--silent', 'away—far', '“rise,”', '‘long’', 'Night', 'ROAD',
    'slower', 'step', 'and', 'door', 'river', 'é\u0301', 'ﬁre', 'well-known', 'θάλασσα', 'Ёлка', '갔다', '가다', '가', 'काम', 'कम', 'करता', 'करत', 'かがみ', 'か\u3099み', 'かかみ',
    '갔다'.normalize('NFD'), '가다'.normalize('NFD'), '가'.normalize('NFD'), '\u1100\u200B\u1161\u11BB다', 'か\u200B\u3099み', 'क\u00AD\u093Eम', 'का\u200Dम', 'cafe\u200B\u0301',
    'ｶﾞﾗｽ', '\u2764\uFE0F', '\u2764', '葛\u{E0100}城', '葛城', 'שָׁלוֹם', 'שלום',
];
const SPACES = [' ', ' ', ' ', '  ', '\n', '\r\n  ', '\n\t'];

const LOSES_MARKS = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]$/u;
const IS_MARK = /^\p{M}$/u;

/** `q` with the accents of its Latin, Greek and Cyrillic letters left out, and no other mark of it touched. */
function withoutLetterAccents(q: string): string {
    let out = '';
    let drop = false;
    for (const ch of q) {
        if (IS_MARK.test(ch)) {
            if (!drop) out += ch;
            continue;
        }
        const d = ch.normalize('NFD');
        drop = LOSES_MARKS.test(String.fromCodePoint(d.codePointAt(0)!));
        out += drop ? [...d].filter((c) => !IS_MARK.test(c)).join('') : ch;
    }
    return out;
}

function pick<T>(r: Rng, list: readonly T[]): T {
    return list[Math.floor(r() * list.length)];
}

function randomText(r: Rng, words: number): string {
    const parts: string[] = [];
    for (let i = 0; i < words; i += 1) parts.push(pick(r, WORDS), pick(r, SPACES));
    return parts.join('');
}

/**
 * A copy of `quote` the fold reads alike: other case, other quotation marks, dashes respelled, accents gone or written,
 * composed or decomposed, variation selectors left out or written in, invisible characters between a character and
 * its marks, other spaces.
 */
function respelled(r: Rng, quote: string): string {
    let q = quote;
    if (r() < 0.5) q = r() < 0.5 ? q.toUpperCase() : q.toLowerCase();
    if (r() < 0.5) q = q.replace(/'/g, () => pick(r, ["'", '’', '']));
    if (r() < 0.5) q = q.replace(/[“”]/g, () => pick(r, ['"', '']));
    if (r() < 0.5) q = q.replace(/--|—/g, () => pick(r, ['—', '--', ' — ', ' - ', '-']));
    if (r() < 0.5) q = withoutLetterAccents(q);
    if (r() < 0.5) q = r() < 0.5 ? q.replace(/が/g, 'か\u3099') : q.replace(/か\u3099/g, 'が');
    if (r() < 0.5) q = q.normalize(pick(r, ['NFC', 'NFD']));
    if (r() < 0.5) q = r() < 0.5 ? q.replace(/\p{Variation_Selector}/gu, '') : q.replace(/[\u2764葛]/gu, (c) => `${c}${pick(r, ['\uFE0F', '\uFE00', '\u{E0100}'])}`);
    if (r() < 0.5) q = q.replace(/(?<=\S)(?=\p{M})/gu, () => pick(r, ['', '\u200B', '\u00AD', '\u2060']));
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

    it('a quote cut anywhere is either not found or found as exactly its own characters', () => {
        let found = 0;
        let refused = 0;
        for (let seed = 1; seed <= 60; seed += 1) {
            const r = rng(seed);
            const text = randomText(r, 40);
            const chars = [...text];
            const locate = spanLocator(text);
            for (let k = 0; k < 40; k += 1) {
                const from = Math.floor(r() * chars.length);
                const quote = chars.slice(from, from + 8 + Math.floor(r() * 30)).join('');
                if (patternFold(quote).text.length < PATTERN_QUOTE_MIN_FOLDED_CHARS) continue;
                const got = locate(quote);
                if (!got.ok) {
                    refused += 1;
                    continue;
                }
                expect([quote, patternFold(text.slice(got.start, got.end)).text]).toEqual([quote, patternFold(quote).text]);
                expect(spanHolds(text, got.start, got.end, quote)).toBe(true);
                found += 1;
            }
        }
        // Most cuts are found; the ones that end before a kept mark, or begin with one, are not.
        expect(found).toBeGreaterThan(1000);
        expect(refused).toBeGreaterThan(20);
    });

    it('spanHolds answers at every span exactly as the locator does over the rest of the text', () => {
        /** Whether `at` falls between the two halves of a surrogate pair, read independently of the module. */
        const insidePair = (text: string, at: number) => at > 0 && at < text.length && /[\uD800-\uDBFF]/.test(text.charAt(at - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(at));
        let held = 0;
        let refused = 0;
        for (let seed = 1; seed <= 40; seed += 1) {
            const r = rng(seed);
            const text = randomText(r, 40);
            for (let k = 0; k < 60; k += 1) {
                const s = Math.floor(r() * text.length);
                const e = Math.min(text.length, s + 1 + Math.floor(r() * 40));
                const quote = r() < 0.5 ? text.slice(s, e) : respelled(r, text.slice(s, e));
                const rest = spanLocator(text.slice(s))(quote);
                const expected = !insidePair(text, s) && !insidePair(text, e) && rest.ok && rest.start === 0 && rest.end === e - s;
                expect([s, e, quote, spanHolds(text, s, e, quote)]).toEqual([s, e, quote, expected]);
                if (expected) held += 1;
                else refused += 1;
            }
        }
        expect(held).toBeGreaterThan(300);
        expect(refused).toBeGreaterThan(300);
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
    const quotes = Array.from({ length: 200 }, () => wordSpan(r, head))
        .filter((q): q is string => q !== null)
        .slice(0, 50);

    it('a locator folds its text once, lazily, so fifty quotes cost one fold', () => {
        expect(text.length).toBeGreaterThan(30_000);
        expect(quotes.length).toBe(50);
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
            ['a kept letter carrying a long run of marks behind invisible characters', (n) => `क${'\u200B\u093E'.repeat(Math.ceil(n / 2))}`],
            ['line breaks and indents', (n) => 'w\r\n  \t'.repeat(Math.ceil(n / 6))],
            ['decomposed syllables', (n) => '\u1100\u1161\u11A8'.repeat(Math.ceil(n / 3))],
            ['one long run of leading jamo', (n) => '\u1100'.repeat(n)],
            ['variation selectors after ideographs', (n) => '葛\uFE00'.repeat(Math.ceil(n / 2))],
            ['a letter carrying a long run of variation selectors', (n) => `a${'\uFE0F'.repeat(n)}`],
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
        // spanHolds after a span that stops before such a run reads the run once, to see how far the character reaches.
        const cut = 'the long harbour wall e'.length;
        const holdsShort = countWork(() => {
            for (let i = 0; i < FACTOR; i += 1) expect(spanHolds(marked(500), 0, cut, 'the long harbour wall e')).toBe(false);
        });
        const holdsLong = countWork(() => expect(spanHolds(marked(500 * FACTOR), 0, cut, 'the long harbour wall e')).toBe(false));
        expect(holdsLong / holdsShort).toBeLessThan(2);
    });

    it('a search whose every candidate ends inside a character reads the text once, not once for each', () => {
        // Every candidate of the quote (a consonant with its vowel sign, a hundred times, then the consonant alone) ends
        // before the text's next vowel sign, so none is whole.
        const text = 'का'.repeat(8_000);
        const quote = `${'का'.repeat(100)}क`;
        const locate = spanLocator(text);
        expect(locate('का'.repeat(7))).toEqual({ ok: true, start: 0, end: 14 });
        const work = countWork(() => expect(locate(quote)).toEqual({ ok: false, reason: 'NOT_FOUND' }));
        expect(work).toBeLessThan(12 * text.length);
    });

    it('reads characters only through calls the count sees', () => {
        expect(stringElementReads([MODULE], { importClosure: true })).toEqual([]);
    });
});
