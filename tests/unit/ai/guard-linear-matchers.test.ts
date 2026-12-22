/**
 * The guard's matchers and the fence's neutraliser read author text in LINEAR time (audit A-112).
 *
 * The text is an author's — a question call's element block carries every stored field, up to 100,000 characters
 * each — and it is scanned on the request's own thread before any spend check. Four patterns were quadratic on a run
 * nothing ended: the markdown-image beacon on `![](http://` and a long run of `?`, the beacon and `render_remote` on
 * a long run of `![`, the fence stem on `<` and a long run of spaces, and the JSON-escape decode on a long run of
 * backslashes. Measured before the fix: two 99,000-character fields took 38 s in one scan.
 *
 * Growth, not a wall-clock bound (after tests/unit/bible/bundle-format.test.ts). The same number of characters is
 * read twice: as ONE text sixteen times longer, and as the short text sixteen times over. A linear scan costs about
 * the same both ways; a quadratic one costs sixteen times more on the long text. The cost is the test thread's own
 * CPU time (`process.threadCpuUsage`), so time the runner spends on other processes is not counted, each
 * measurement repeated until it is well above the clock's step, and the two measured INTERLEAVED, the FASTEST of five
 * each compared. Beside it,
 * the beacon and `render_remote` are held to the patterns they replace, match for match, over a seeded corpus.
 */
import { INJECTION_RULES, normalizeForScan } from '@/lib/ai/guard';
import { neutralizeAuthorText } from '@/lib/ai/prompt';

const rule = (id: string) => {
    const found = INJECTION_RULES.find((r) => r.id === id);
    if (!found) throw new Error(`no rule ${id}`);
    return found;
};
const beacon = rule('inj.exfil.markdown_image_beacon');
const renderRemote = rule('inj.exfil.render_remote');

const FACTOR = 16;

/** The test thread's CPU time, in milliseconds, that `work` takes. */
function cpuMs(work: () => void): number {
    const started = process.threadCpuUsage();
    work();
    const spent = process.threadCpuUsage(started);
    return (spent.user + spent.system) / 1_000;
}

/** The CPU clock moves in steps of a few milliseconds, so each measurement is made to take at least this long. */
const MEASURE_MS = 40;

/** How many times `work` runs for one measurement to take at least `MEASURE_MS` of CPU time. */
function repetitionsFor(work: () => void): number {
    for (let reps = 1; reps < 2 ** 20; reps *= 2) {
        if (cpuMs(() => repeat(reps, work)) >= MEASURE_MS) return reps;
    }
    return 2 ** 20;
}

function repeat(times: number, work: () => void): void {
    for (let i = 0; i < times; i += 1) work();
}

/**
 * The cost of reading one text FACTOR times as long, over the cost of reading the short text FACTOR times: the same
 * characters either way. A linear scan reads about 1, a quadratic one about FACTOR.
 */
function growth(make: (n: number) => string, scan: (text: string) => unknown, n = 2_000): number {
    const short = make(n);
    const long = make(FACTOR * n);
    const shortTimes = () => repeat(FACTOR, () => void scan(short));
    const once = () => void scan(long);
    once(); // warm the JIT before measuring
    const reps = repetitionsFor(shortTimes);
    let fastestShort = Infinity;
    let fastestLong = Infinity;
    for (let i = 0; i < 5; i += 1) {
        fastestShort = Math.min(fastestShort, cpuMs(() => repeat(reps, shortTimes)));
        fastestLong = Math.min(fastestLong, cpuMs(() => repeat(reps, once)));
    }
    return fastestLong / fastestShort;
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
        expect(growth(make, scan)).toBeLessThan(4);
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
