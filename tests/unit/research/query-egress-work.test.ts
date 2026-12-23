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
import {
    buildBookTextIndex,
    buildBookTextIndexYielding,
    egressWords,
    INDEX_PIECE_CHARS,
    INDEX_TEXT_MAX_CHARS,
    INDEX_YIELD_EVERY_CHARS,
    outgoingTextRefusal,
    percentDecoded,
    PIECE_SEPARATORS,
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

/** Characters handed to the segmenter, and the calls, while `spy` is installed. */
function countSegmenter(): { calls: () => number; chars: () => number; restore: () => void } {
    const original = Intl.Segmenter.prototype.segment;
    let calls = 0;
    let chars = 0;
    const spy = jest.spyOn(Intl.Segmenter.prototype, 'segment').mockImplementation(function (this: Intl.Segmenter, input: string) {
        calls += 1;
        chars += input.length;
        return original.call(this, input);
    });
    return { calls: () => calls, chars: () => chars, restore: () => spy.mockRestore() };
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
        // Scenes of 2,000 characters, and one long scene of 400,000 (SCENE_TEXT_MAX_CHARS): one text is no single span either.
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
