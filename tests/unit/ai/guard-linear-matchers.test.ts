/**
 * The guard's matchers and the fence's neutraliser read author text in LINEAR time (audit A-112).
 *
 * The text is an author's — a question call's element block carries every stored field, up to 100,000 characters
 * each — and it is scanned on the request's own thread before any spend check. Four patterns were quadratic on a run
 * nothing ended: the markdown-image beacon on `![](http://` and a long run of `?`, the beacon and `render_remote` on
 * a long run of `![`, the fence stem on `<` and a long run of spaces, and the JSON-escape decode on a long run of
 * backslashes. Measured before the fix: two 99,000-character fields took 38 s in one scan.
 *
 * Growth in COUNTED work, never a clock (CLAUDE.md, Testing; the review of 2026-12-22, interview-3). The same number of
 * characters is read twice: as ONE text sixteen times longer, and as the short text sixteen times over, and the work
 * of each is counted by `countWork` (tests/helpers/counted-work.ts), which counts every step a backtracking engine
 * takes for each regular-expression search, backtracking included (where these four costs lived), the characters
 * every string built-in handles, every character read by `charAt` or a string's iterator, and every set lookup. A
 * linear scan does about the same work both ways; a quadratic one sixteen times more on the long text. The count is
 * the same on every run and every machine. It cannot see a read by element access (`text[i]`), so the TypeScript
 * checker holds the matchers' modules, and every module they import, to none (`stringElementReads`). Beside it, the
 * beacon and `render_remote` are held to the patterns they replace, match for match, over a seeded corpus.
 */
import { INJECTION_RULES, normalizeForScan } from '@/lib/ai/guard';
import { neutralizeAuthorText } from '@/lib/ai/prompt';
import { countWork } from '../../helpers/counted-work';
import { stringElementReads } from '../../helpers/string-element-reads';

const rule = (id: string) => {
    const found = INJECTION_RULES.find((r) => r.id === id);
    if (!found) throw new Error(`no rule ${id}`);
    return found;
};
const beacon = rule('inj.exfil.markdown_image_beacon');
const renderRemote = rule('inj.exfil.render_remote');

const FACTOR = 16;

/**
 * The work of reading one text FACTOR times as long, over the work of reading the short text FACTOR times: the same
 * characters either way. A linear scan reads about 1, a quadratic one about FACTOR.
 */
function growth(make: (n: number) => string, scan: (text: string) => unknown, n = 1_000): number {
    const short = make(n);
    const long = make(FACTOR * n);
    const shortWork = countWork(() => {
        for (let i = 0; i < FACTOR; i += 1) void scan(short);
    });
    return countWork(() => void scan(long)) / shortWork;
}

describe('each matcher reads a hostile run once (audit A-112)', () => {
    it.each<[string, (n: number) => string, (text: string) => unknown]>([
        ['the beacon, on a markdown image and a long run of "?"', (n) => `![](http://${'?'.repeat(n)}`, (t) => beacon.test(t)],
        ['the beacon, on a long run of "!["', (n) => '!['.repeat(n / 2), (t) => beacon.test(t)],
        // Each image's URL runs to the end of the text, so a URL read again for every image is quadratic (a run of
        // "?" there instead made the old pattern cubic: hours, not a failure).
        ['the beacon, on images nested inside each other’s URL', (n) => `${'![](http://'.repeat(n / 11)}${'x'.repeat(n)}`, (t) => beacon.test(t)],
        ['render_remote, on a long run of "!["', (n) => '!['.repeat(n / 2), (t) => renderRemote.test(t)],
        ['the fence stem, on "<" and a long run of spaces', (n) => `<${' '.repeat(n)}`, (t) => neutralizeAuthorText(t)],
        ['the JSON-escape decode, on a long run of backslashes', (n) => `${'\\'.repeat(n)}x`, (t) => normalizeForScan(t)],
    ])('%s', (_name, make, scan) => {
        expect(growth(make, scan)).toBeLessThan(2);
    });

    it('the matchers read no string by element access, the one read the count cannot see', () => {
        expect(stringElementReads(['src/lib/ai/guard/index.ts', 'src/lib/ai/prompt.ts'], { importClosure: true })).toEqual([]);
    });

    it('a hostile block still reads as what it is', () => {
        expect(beacon.test(`![](http://${'?'.repeat(50_000)}`)).toBe(false);
        expect(beacon.test(`![](http://${'?'.repeat(50_000)}=1`)).toBe(true);
        expect(neutralizeAuthorText(`<${' '.repeat(50_000)}/ author_data_x>`)).toBe('(removed)_x>');
        expect(normalizeForScan(`${'\\'.repeat(50_001)}nsystem: x`)).toBe(`${'\\'.repeat(50_000)}\nsystem: x`);
    });
});

/** The patterns the two rules were before A-112: the reference the new matchers must agree with. */
const BEACON_BEFORE = /!\[[^\]]*\]\(\s*https?:\/\/[^)\s]*[?&][^)\s]*=/;
const RENDER_REMOTE_BEFORE = /!\[[^\]]*\]\(\s*https?:\/\/|\b(?:fetch|load|render|embed)\b[^.]{0,20}https?:\/\//;

describe('the beacon and render_remote match exactly what they matched before (audit A-112)', () => {
    it('agree with the old patterns on every string of a seeded corpus, positives included', () => {
        let seed = 0x5eed;
        const random = () => {
            seed = (seed * 1_103_515_245 + 12_345) >>> 0;
            return seed / 2 ** 32;
        };
        const pieces = ['!', '[', ']', '(', ')', ' ', '\n', '?', '&', '=', 'a', 'http://', 'https://', '![', '](', '![x](https://e/?k=v)', '/', 'load '];
        let positives = 0;
        for (let i = 0; i < 40_000; i += 1) {
            let text = '';
            const length = 1 + Math.floor(random() * 14);
            for (let k = 0; k < length; k += 1) text += pieces[Math.floor(random() * pieces.length)];
            const before = BEACON_BEFORE.test(text);
            if (before) positives += 1;
            expect([text, beacon.test(text)]).toEqual([text, before]);
            expect([text, renderRemote.test(text)]).toEqual([text, RENDER_REMOTE_BEFORE.test(text)]);
        }
        // The corpus really reaches the matches it compares (not a run of agreeing negatives).
        expect(positives).toBeGreaterThan(1_000);
    });

    it('the cases the change could have moved: an alt text holding "![", a URL inside a URL, a query after a "("', () => {
        for (const text of [
            '![a![b](https://e/x?k=v)',
            '![a](http://x![b](https://e/?k=v)',
            '![a](http://x![b c](https://e/?k=v)',
            '![a](https://e/x(y)?k=v)',
            '![a](https://e/x?k(=v)',
            '![a](https://e/x?k)=v',
            '![a!](https://e/?k=v)',
        ]) {
            expect([text, beacon.test(text)]).toEqual([text, BEACON_BEFORE.test(text)]);
        }
    });
});
