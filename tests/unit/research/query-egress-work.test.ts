/**
 * The egress index's work (interview-1). A book written in a script without spaces between words is cut into words
 * by `Intl.Segmenter`; called once a token, that call's own cost made a Japanese book's index about ten times an
 * English one's, all of it one synchronous span on the request's thread. The index segments each piece of text in
 * ONE call, and the build the usecases call gives the event loop a turn every `INDEX_YIELD_EVERY_CHARS`.
 *
 * Counted, never timed: segmenter calls, the characters segmented between two turns, and the shingles themselves.
 */
import fs from 'node:fs';
import { groundingForm } from '@/lib/enrichment/validate';
import { normaliseText, words } from '@/lib/interview/text';
import { SCENE_TEXT_MAX_CHARS } from '@/lib/manuscript/vocabulary';
import {
    buildBookTextIndex,
    buildBookTextIndexYielding,
    egressWords,
    HARD_CUT_WINDOW_CHARS,
    INDEX_PIECE_CHARS,
    INDEX_TEXT_MAX_CHARS,
    INDEX_YIELD_EVERY_CHARS,
    outgoingTextRefusal,
    percentDecoded,
    PIECE_SEPARATORS,
    SHINGLE_CONTENT_WORDS,
    SHINGLE_WORDS,
    textShingles,
} from '@/lib/research/query-egress';
import { rng } from '../../helpers/random-graph';
import { repoFiles, repoRelative } from '../../helpers/repo-files';
import { codeOf } from '../../helpers/source-blocks';

const JA = '彼女は古い屋敷の階段を上り、二階の窓から庭を見下ろした。執事が毒を盛ったのだと、誰もが信じていた。しかし真実は違っていた。';

function japanese(chars: number, tag = ''): string {
    let s = tag;
    while (s.length < chars) s += JA;
    return s;
}

/** Characters handed to the segmenter, the calls, and the longest one call was handed, while `spy` is installed. */
function countSegmenter(): { calls: () => number; chars: () => number; longest: () => number; restore: () => void } {
    const original = Intl.Segmenter.prototype.segment;
    let calls = 0;
    let chars = 0;
    let longest = 0;
    const spy = jest.spyOn(Intl.Segmenter.prototype, 'segment').mockImplementation(function (this: Intl.Segmenter, input: string) {
        calls += 1;
        chars += input.length;
        longest = Math.max(longest, input.length);
        return original.call(this, input);
    });
    return { calls: () => calls, chars: () => chars, longest: () => longest, restore: () => spy.mockRestore() };
}

/** What `a` holds and `b` does not, the first few (an empty list when `a` is within `b`). */
function notIn(a: ReadonlySet<string>, b: ReadonlySet<string>): string[] {
    const out: string[] = [];
    for (const x of a) if (!b.has(x) && out.push(x) >= 5) break;
    return out;
}

/** Clauses of Japanese with no punctuation and no space: a run of them is one token, and no piece separator stands in it. */
const JA_CLAUSES = [
    '彼女は', '古い', '屋敷の', '階段を', '上り', '二階の', '窓から', '庭を', '見下ろした', '執事が', '毒を', '盛った', 'のだと',
    '誰もが', '信じていた', 'しかし', '真実は', '違っていた', 'リサは', '水車小屋に', '兄への', '手紙を', '隠した', '夜明け前に',
    '馬車が', '門の', '前で', '止まり', '若い', '医者が', '降りてきた', '雨の', '中を', '歩いて', '村の', '教会まで',
];

/** A seeded, unpunctuated Japanese text of exactly `chars` characters. */
function unpunctuatedJapanese(chars: number, seed: number): string {
    const next = rng(seed);
    let s = '';
    while (s.length < chars) s += JA_CLAUSES[Math.floor(next() * JA_CLAUSES.length)];
    return s.slice(0, chars);
}

/** Short words joined by commas, exactly `chars` characters: a run of Latin letters with no piece separator in it. */
function commaList(chars: number, seed: number): string {
    const fillerWords = ['mill', 'lane', 'rain', 'door', 'salt', 'bell', 'moor', 'gate', 'reed', 'yard', 'kiln', 'loft'];
    const next = rng(seed);
    let s = '';
    while (s.length < chars) s += `${fillerWords[Math.floor(next() * fillerWords.length)]},`;
    return s.slice(0, chars);
}

/** Offsets into `quoteWords` joined by `joiner` that fall inside a word: after its first character, in its middle, before its last. */
function offsetsInsideWords(quoteWords: readonly string[], joiner: string): number[] {
    const offsets = new Set<number>();
    let at = 0;
    for (const w of quoteWords) {
        for (const inside of [1, Math.floor(w.length / 2), w.length - 1]) offsets.add(at + inside);
        at += w.length + joiner.length;
    }
    return [...offsets].sort((a, b) => a - b);
}

/**
 * A seeded, unpunctuated Japanese text of `chars` characters with a large vocabulary, so that hardly any four words
 * stand together twice and a shingle lost at a cut is not found again elsewhere: the words are those the segmenter's
 * own dictionary finds in a run of common kanji, each followed by a particle half the time.
 */
function dictionaryJapanese(chars: number, seed: number): string {
    const common = [...'日本人大中小国学生先年月時間上下前後東西南北山川田水火木金土天気電車会社語文字新聞手紙家族友達食物飲料理'];
    const pick = rng(1);
    let probe = '';
    for (let i = 0; i < 100_000; i++) probe += common[Math.floor(pick() * common.length)];
    const vocabulary = [...new Set([...new Intl.Segmenter('und', { granularity: 'word' }).segment(probe)].filter((w) => w.isWordLike && [...w.segment].length >= 2).map((w) => w.segment))];
    expect(vocabulary.length).toBeGreaterThan(200);
    const particles = ['の', 'を', 'に', 'は', 'が', 'で', 'と', 'へ', 'も'];
    const next = rng(seed);
    let s = '';
    while (s.length < chars) s += vocabulary[Math.floor(next() * vocabulary.length)] + (next() < 0.5 ? particles[Math.floor(next() * particles.length)] : '');
    return s.slice(0, chars);
}

/** The shingles of a run of letters read in ONE segmenter call over the whole of it (the reading the hard cut stands in for). */
function wholeRunShingles(run: string): Set<string> {
    const ws = [...new Intl.Segmenter('und', { granularity: 'word' }).segment(normaliseText(run))].filter((s) => s.isWordLike).map((s) => s.segment);
    const out = new Set<string>();
    for (let i = 0; i + SHINGLE_WORDS <= ws.length; i++) {
        const shingle = ws.slice(i, i + SHINGLE_WORDS);
        if (shingle.filter((w) => [...w].length >= 2).length >= SHINGLE_CONTENT_WORDS) out.add(shingle.join(' '));
    }
    return out;
}

afterEach(() => jest.restoreAllMocks());

describe('the egress index segments a text in one pass (interview-1)', () => {
    it('segments each text in one call, never once a token', () => {
        const texts = Array.from({ length: 40 }, (_, i) => japanese(2_000, `第${i}章 `));
        const tokens = texts.reduce((n, t) => n + words(normaliseText(t)).length, 0);
        expect(tokens).toBeGreaterThan(texts.length * 20);
        const counter = countSegmenter();
        buildBookTextIndex(texts);
        expect(counter.calls()).toBeLessThanOrEqual(texts.length);
        counter.restore();
    });

    it('cuts every token exactly as the segmenter cuts it on its own', () => {
        const NO_SPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
        const alone = new Intl.Segmenter('und', { granularity: 'word' });
        const reference = (text: string): string[] =>
            words(groundingForm(normaliseText(percentDecoded(text).replace(/[_\-./?=&#:%@]+/g, ' ')))).flatMap((t) =>
                NO_SPACE.test(t) ? [...alone.segment(t)].filter((s) => s.isWordLike).map((s) => s.segment) : [t],
            );
        const fragments = [
            '丽莎在磨坊里藏了一封信',
            'リサは水車小屋に兄への手紙を隠した',
            'ลิซ่าซ่อนจดหมาย',
            '第1,000円',
            'カタカナabc',
            'abc漢字def',
            "Lisa's mill",
            '1,000',
            ' ',
            '、',
            '。',
            '\n',
            'ok',
            '3.5',
        ];
        const next = rng(34);
        for (let n = 0; n < 200; n++) {
            let text = '';
            const len = 1 + Math.floor(next() * 12);
            for (let i = 0; i < len; i++) text += fragments[Math.floor(next() * fragments.length)];
            expect(egressWords(text)).toEqual(reference(text));
        }
    });
});

describe('a long text is indexed in pieces (interview-1)', () => {
    /** A long text with every character the cut must not disturb: format characters, marks, apostrophes, percent runs, a final sigma, CJK. */
    function trickyText(chars: number, seed: number): string {
        const parts = [
            'royal',
            'falconer',
            'keeps',
            'gyrfalcons',
            'the',
            "queen's",
            'ΟΔΟΣ',
            'a\u200Db',
            'x\uFEFFy',
            'e\u0301',
            '%20',
            '%E3%80%82',
            '%2',
            '5',
            '丽莎在磨坊里',
            'リサは水車小屋',
            ' ',
            ' ',
            ' ',
            '\n',
            '\r\n',
            '\u3000',
            '\u00A0',
            '、',
            '。',
            '！',
            '，',
            '？',
            '-',
            '.',
        ];
        const next = rng(seed);
        let s = '';
        while (s.length < chars) s += parts[Math.floor(next() * parts.length)];
        return s;
    }

    it.each([1, 2, 3])("finds exactly the shingles of the whole text (seed %i)", (seed) => {
        const text = trickyText(4 * INDEX_PIECE_CHARS, seed);
        const counter = countSegmenter();
        const index = buildBookTextIndex([text]);
        // Cut into pieces, each segmented once: the equality below is about pieces, not one pass over the whole.
        expect(counter.calls()).toBeGreaterThanOrEqual(4);
        counter.restore();
        expect(index.incomplete).toBe(false);
        expect([...index.shingles].sort()).toEqual([...textShingles(text)].sort());
    });

    it('finds a quotation the cut falls inside', () => {
        // The quotation straddles INDEX_PIECE_CHARS, where the first piece is cut at the space before it.
        const filler = 'a '.repeat(Math.floor((INDEX_PIECE_CHARS - 12) / 2));
        const text = `${filler}royal falconer keeps gyrfalcons ${'a '.repeat(INDEX_PIECE_CHARS)}`;
        expect(text.indexOf('falconer')).toBeLessThan(INDEX_PIECE_CHARS);
        expect(text.indexOf('gyrfalcons')).toBeGreaterThan(INDEX_PIECE_CHARS);
        const index = buildBookTextIndex([text]);
        expect(outgoingTextRefusal('royal falconer keeps gyrfalcons', index)).toBe('QUOTES_BOOK_TEXT');
    });
});

describe('a run with no separator is cut too (the review of 2026-12-23)', () => {
    // One unpunctuated paragraph of a scene at its bound: `words()` keeps it as one token and no piece separator stands
    // in it, so it was one segmenter call of 400,000 characters, and its words were pushed as one call's arguments,
    // past the most a call may take (RangeError: every research brief on the book answered 500).
    let text = '';
    beforeAll(() => {
        text = dictionaryJapanese(SCENE_TEXT_MAX_CHARS, 7);
    });

    it('indexes it, synchronously and yielding, to exactly its shingles, no segmenter call reading more than a piece', async () => {
        expect(text).toHaveLength(SCENE_TEXT_MAX_CHARS);
        expect([...PIECE_SEPARATORS].some((code) => text.includes(String.fromCharCode(code)))).toBe(false);
        const reference = textShingles(text);
        expect(reference.size).toBeGreaterThan(100_000);

        const counter = countSegmenter();
        const sync = buildBookTextIndex([text]);
        expect(counter.longest()).toBeLessThanOrEqual(INDEX_PIECE_CHARS);
        counter.restore();
        expect(sync.incomplete).toBe(false);
        expect([notIn(sync.shingles, reference), notIn(reference, sync.shingles)]).toEqual([[], []]);

        const yielding = countSegmenter();
        let last = 0;
        const gaps: number[] = [];
        const index = await buildBookTextIndexYielding(['ordinary title', text], async () => {
            gaps.push(yielding.chars() - last);
            last = yielding.chars();
        });
        gaps.push(yielding.chars() - last);
        expect(yielding.longest()).toBeLessThanOrEqual(INDEX_PIECE_CHARS);
        yielding.restore();
        expect(Math.max(...gaps)).toBeLessThanOrEqual(INDEX_YIELD_EVERY_CHARS + INDEX_PIECE_CHARS);
        expect(gaps.length).toBeGreaterThanOrEqual(Math.floor(text.length / (INDEX_YIELD_EVERY_CHARS + INDEX_PIECE_CHARS)));
        const withTitle = new Set([...reference, ...textShingles('ordinary title')]);
        expect([notIn(index.shingles, withTitle), notIn(withTitle, index.shingles)]).toEqual([[], []]);
    });

    it('loses nothing the run read in one segmenter call finds: a word a cut falls inside is read whole around the cut', () => {
        const whole = wholeRunShingles(text);
        expect(whole.size).toBeGreaterThan(100_000);
        expect(notIn(whole, buildBookTextIndex([text]).shingles)).toEqual([]);
    });

    it('finds a quotation that a hard cut falls inside', () => {
        // Four words, so one shingle; the cut is due INDEX_PIECE_CHARS characters into the run, inside its second word.
        const quote = '東京大阪名古屋京都';
        expect(egressWords(quote)).toEqual(['東京', '大阪', '名古屋', '京都']);
        const book = `${unpunctuatedJapanese(INDEX_PIECE_CHARS - 3, 11)}${quote}${unpunctuatedJapanese(2 * HARD_CUT_WINDOW_CHARS, 12)}`;
        expect(book.indexOf(quote)).toBeLessThan(INDEX_PIECE_CHARS);
        expect(book.indexOf(quote) + quote.length).toBeGreaterThan(INDEX_PIECE_CHARS);
        expect(outgoingTextRefusal(quote, buildBookTextIndex([book]))).toBe('QUOTES_BOOK_TEXT');
    });

    // The window is what finds a quotation a hard cut falls inside, so its size is what makes the cut safe: the
    // quotation's shingle is found only when the window holds all of it, whichever of its characters the cut falls
    // before. These quotations are of long words, LITERAL, so shrinking HARD_CUT_WINDOW_CHARS cannot shrink them with
    // it; each is planted so the first hard cut falls inside each of its words in turn (after its first character, in
    // its middle, before its last), the cut inside the first word leaving the shingle reaching most of its length past
    // the cut and the cut inside the last word most of it before.
    const LONG_QUOTATIONS: ReadonlyArray<{
        label: string;
        quoteWords: readonly string[];
        /** What joins the words where they are planted: no piece separator. */
        joiner: string;
        /** `chars` characters of the run before the quotation, ending where a word ends. */
        lead: (chars: number) => string;
        /** The run after it, beginning where a word begins. */
        tail: (chars: number) => string;
    }> = [
        { label: 'words of a comma-joined list', quoteWords: ['apothecary', 'poisoned', 'harbourmaster', 'lighthouse'], joiner: ',', lead: (n) => `${commaList(n - 1, 21)},`, tail: (n) => `,${commaList(n, 22)}` },
        {
            label: 'words of twenty letters and more',
            quoteWords: ['internationalisation', 'counterrevolutionaries', 'incomprehensibilities', 'electroencephalograph'],
            joiner: ',',
            lead: (n) => `${commaList(n - 1, 23)},`,
            tail: (n) => `,${commaList(n, 24)}`,
        },
        {
            label: 'German compound nouns',
            quoteWords: ['Donaudampfschifffahrtsgesellschaft', 'Kraftfahrzeughaftpflichtversicherung', 'Rechtsschutzversicherungsgesellschaften', 'Bundesausbildungsförderungsgesetz'],
            joiner: ',',
            lead: (n) => `${commaList(n - 1, 25)},`,
            tail: (n) => `,${commaList(n, 26)}`,
        },
        {
            label: 'katakana loanwords in an unpunctuated Japanese run',
            quoteWords: ['インターナショナル', 'コミュニケーション', 'テクノロジー', 'エンターテインメント'],
            joiner: '',
            lead: (n) => `${unpunctuatedJapanese(n - 1, 27)}の`,
            tail: (n) => `を${unpunctuatedJapanese(n, 28)}`,
        },
    ];

    it.each(LONG_QUOTATIONS)('finds a quotation of $label wherever a hard cut falls inside it', ({ quoteWords, joiner, lead, tail }) => {
        const quote = quoteWords.join(' ');
        const planted = quoteWords.join(joiner);
        const quoteRead = egressWords(quote);
        expect(quoteRead).toHaveLength(SHINGLE_WORDS);
        const missed: number[] = [];
        for (const offset of offsetsInsideWords(quoteWords, joiner)) {
            // The first hard cut is due INDEX_PIECE_CHARS characters into the run, `offset` characters into the quotation.
            const book = `${lead(INDEX_PIECE_CHARS - offset)}${planted}${tail(2 * HARD_CUT_WINDOW_CHARS)}`;
            expect(book.length).toBeGreaterThanOrEqual(INDEX_PIECE_CHARS + 2 * HARD_CUT_WINDOW_CHARS);
            expect(book.indexOf(planted)).toBe(INDEX_PIECE_CHARS - offset);
            expect([...PIECE_SEPARATORS].some((code) => book.includes(String.fromCharCode(code)))).toBe(false);
            // The book read part by part does not hold the quotation: the cut splits one of its words, so only the
            // window can find it.
            expect(` ${egressWords(book).join(' ')} `.includes(` ${quoteRead.join(' ')} `)).toBe(false);
            if (outgoingTextRefusal(quote, buildBookTextIndex([book])) !== 'QUOTES_BOOK_TEXT') missed.push(offset);
        }
        expect(missed).toEqual([]);
    });

    it('never splits a percent escape, the escapes of one character or a surrogate pair', () => {
        // A percent-encoded run of a long Japanese text: a cut inside one character's escapes would leave a run that is
        // not UTF-8 on each side, read as a space, and every word of both sides gone.
        const han = unpunctuatedJapanese(2 * INDEX_PIECE_CHARS, 13);
        for (const lead of ['', 'x', 'xy', 'xyz', 'wxyz']) {
            const encoded = `${lead}${encodeURIComponent(han)}`;
            expect(egressWords(encoded).join('')).toBe(`${lead}${han}`);
        }
        // Astral letters (CJK Extension B), the cut due on the second half of a pair.
        const astral = `a${'\u{20000}\u{20001}'.repeat(INDEX_PIECE_CHARS)}`;
        expect([...egressWords(astral).join('')].filter((c) => c.codePointAt(0)! >= 0x20000)).toHaveLength(2 * INDEX_PIECE_CHARS);
    });

    it.each([1, 2, 3])('indexes runs with and without separators to exactly their shingles (seed %i)', (seed) => {
        // Runs of every length about the bound, of everything a cut must not disturb, joined by separators.
        const parts = ['royal', 'falconer', "queen's", 'ΟΔΟΣ', 'a\u200Db', 'e\u0301', '%20', '%E3%80%82', '%2', '5', '%25', '丽莎在磨坊里', 'リサは水車小屋', '\u{20000}', '-', '.', 'x1'];
        const separators = [' ', '\n', '\r\n', '\u3000', '、', '。'];
        const next = rng(seed);
        let text = '';
        while (text.length < 6 * INDEX_PIECE_CHARS) {
            const runChars = Math.floor(INDEX_PIECE_CHARS * (0.5 + 2 * next()));
            let run = '';
            while (run.length < runChars) run += parts[Math.floor(next() * parts.length)];
            text += run + separators[Math.floor(next() * separators.length)];
        }
        const index = buildBookTextIndex([text]);
        const reference = textShingles(text);
        expect([notIn(index.shingles, reference), notIn(reference, index.shingles)]).toEqual([[], []]);
    });
});

describe('every piece separator is a gap between words, whatever stands either side (interview-1)', () => {
    /**
     * The sides of a cut: format characters, combining marks, apostrophes and a possessive, percent runs and a lone `%`,
     * a final sigma, CJK and Thai, digits, URL punctuation and nothing at all. The property is the one the cut needs: the
     * words of `a`, the separator and `b` are the words of `a` and then those of `b` (the separator is dropped there).
     */
    const SIDES = [
        '',
        'a',
        'b',
        'x1',
        '3',
        'queen',
        "queen's",
        "'",
        '\u2019',
        's',
        "'s",
        '\u2019s',
        'ΟΔΟΣ',
        'Σ',
        'σa',
        'e',
        '\u0301',
        '\u0301x',
        'e\u0301',
        '\u200D',
        'x\u200D',
        '\u200Dy',
        '\u200C',
        '\uFEFF',
        '\u00AD',
        '\u2060z',
        '%',
        '%E3',
        '%E3%80',
        '%80',
        '%82',
        '80%82',
        '%2',
        '0',
        '%20',
        '+',
        '丽莎',
        '磨坊里',
        'リサ',
        'は',
        'ลิซ่า',
        'ซ่อน',
        '.',
        '-',
        '_',
    ];

    /** The first pair of sides the character joins or changes, or null when it separates them all. */
    function firstPairJoined(code: number): string | null {
        const sep = String.fromCharCode(code);
        for (const a of SIDES) {
            for (const b of SIDES) {
                const whole = egressWords(`${a}${sep}${b}`);
                const cut = [...egressWords(a), ...egressWords(b)];
                if (JSON.stringify(whole) !== JSON.stringify(cut)) return `${JSON.stringify(a)} | ${JSON.stringify(b)}`;
            }
        }
        return null;
    }

    it.each([...PIECE_SEPARATORS].map((code) => [`U+${code.toString(16).toUpperCase().padStart(4, '0')}`, code]))('%s', (_name, code) => {
        expect(firstPairJoined(code)).toBeNull();
    });

    it('sees a character that joins or changes its neighbours: format characters, a mark, apostrophes, `%`', () => {
        for (const code of [0x200d, 0x200c, 0xfeff, 0xad, 0x2060, 0x301, 0x27, 0x2019, 0x25]) {
            expect([code.toString(16), firstPairJoined(code)]).toEqual([code.toString(16), expect.any(String)]);
        }
    });
});

describe('the yielding build (interview-1)', () => {
    it('gives the event loop a turn every INDEX_YIELD_EVERY_CHARS, a Japanese book at a quarter of the bound', async () => {
        // Scenes of 2,000 characters, and one long scene of 400,000 (SCENE_TEXT_MAX_CHARS): one text is no single span
        // either (cut at its separators here; a run with none is cut too, above).
        const texts = [...Array.from({ length: 300 }, (_, i) => japanese(2_000, `${i} `)), japanese(400_000, 'long '), ...Array.from({ length: 50 }, (_, i) => japanese(2_000, `after ${i} `))];
        const total = texts.reduce((n, t) => n + t.length, 0);
        expect(total).toBeGreaterThan(INDEX_TEXT_MAX_CHARS / 4);
        const counter = countSegmenter();
        let last = 0;
        const gaps: number[] = [];
        const index = await buildBookTextIndexYielding(texts, async () => {
            gaps.push(counter.chars() - last);
            last = counter.chars();
        });
        gaps.push(counter.chars() - last);
        counter.restore();
        expect(index.incomplete).toBe(false);
        // The characters segmented between two turns never pass one yield's worth and one piece.
        expect(Math.max(...gaps)).toBeLessThanOrEqual(INDEX_YIELD_EVERY_CHARS + INDEX_PIECE_CHARS);
        expect(gaps.length).toBeGreaterThanOrEqual(Math.floor(total / (INDEX_YIELD_EVERY_CHARS + INDEX_PIECE_CHARS)));
        // The same index as the synchronous build.
        expect([...index.shingles].sort()).toEqual([...buildBookTextIndex(texts).shingles].sort());
    });

    it('says the index is incomplete past the bound, as the synchronous build does, without indexing the text', async () => {
        const counter = countSegmenter();
        const index = await buildBookTextIndexYielding(['水'.repeat(INDEX_TEXT_MAX_CHARS + 1)]);
        expect(index.incomplete).toBe(true);
        expect(counter.calls()).toBe(0);
        counter.restore();
    });

    it('is the build every usecase calls: none calls the synchronous one, which never yields', () => {
        const callers = repoFiles({ under: 'src/app-layer', extensions: ['.ts', '.tsx'] }).filter((f) => /\bbuildBookTextIndex\s*\(/.test(codeOf(fs.readFileSync(f, 'utf8'))));
        expect(callers.map(repoRelative)).toEqual([]);
    });
});
