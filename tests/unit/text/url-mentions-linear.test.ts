/**
 * The address reader (`addressesIn`) reads a token in LINEAR time, and reads a host the way the rule says it does.
 *
 * It runs over model output (a reconcile or research answer, up to 10,000 tokens) and author text, and for reconcile on
 * the close request's own thread, so one token must never cost more than a bounded number of reads of its characters.
 * Its host reading once re-sliced the token for every leading scheme it took off and rescanned the rest each time, so a
 * long run of `a:` cost the square of its length (40,000 characters: 141 ms, against about 1 ms before that rule).
 *
 * Growth, not a wall-clock bound (after tests/unit/ai/guard-linear-matchers.test.ts, audit A-112): the same number of
 * characters is read as ONE token sixteen times longer and as the short token sixteen times over. A linear reading
 * costs about the same both ways; a quadratic one sixteen times more on the long token. The cost is the test thread's
 * own CPU time, each measurement repeated until it is well above the clock's step, the two INTERLEAVED, the FASTEST of
 * five each compared. Beside it, the reader is held to a reference that judges every place a host could start on its
 * own (quadratic, so only over short strings), string for string over a seeded corpus.
 */
import { addressesIn, TOP_LEVEL_DOMAINS } from '@/lib/text/url-mentions';

const FACTOR = 16;

function cpuMs(work: () => void): number {
    const started = process.threadCpuUsage();
    work();
    const spent = process.threadCpuUsage(started);
    return (spent.user + spent.system) / 1_000;
}

const MEASURE_MS = 40;

function repeat(times: number, work: () => void): void {
    for (let i = 0; i < times; i += 1) work();
}

function repetitionsFor(work: () => void): number {
    for (let reps = 1; reps < 2 ** 20; reps *= 2) {
        if (cpuMs(() => repeat(reps, work)) >= MEASURE_MS) return reps;
    }
    return 2 ** 20;
}

function growth(make: (n: number) => string, n = 2_000): number {
    const short = make(n);
    const long = make(FACTOR * n);
    const shortTimes = () => repeat(FACTOR, () => void addressesIn(short));
    const once = () => void addressesIn(long);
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

const run = (unit: string) => (n: number) => unit.repeat(Math.ceil(n / unit.length));

describe('the address reader reads a hostile token once', () => {
    it.each<[string, (n: number) => string]>([
        ['a long run of "a:" (a leading scheme taken off again and again)', run('a:')],
        ['a long run of "https:"', run('https:')],
        ['a long run of "@:" (every start before the last "@")', run('@:')],
        ['a run of "a:" before one "@" and a long host', (n) => `${'a:'.repeat(n / 4)}@${'b'.repeat(n / 2)}`],
        ['a long run of ":/" (each start in its own authority)', run(':/')],
        ['a long run of "x@:/"', run('x@:/')],
        ['a long run of "a." (one host of many labels)', run('a.')],
        ['a long run of "://"', run('://')],
        ['a long run of "a:b://" (every piece between "://"s judged)', run('a:b://"')],
        ['a long run of ":\\"', run(':\\')],
        // The domain after every `@` is judged, each over the range to the next delimiter.
        ['a long run of "@"', run('@')],
        ['a long run of "a@"', run('a@')],
        ['a long run of "/@a."', run('/@a.')],
        ['a long run of "?x@b.c"', run('?x@b.c')],
        ['one "@" before a long dotted host', (n) => `notes/@${'a.'.repeat(n / 2)}`],
        // A special scheme is looked for at every place a host may start.
        ['a long run of "ftp:/"', run('ftp:/')],
        ['a long run of "https:\\"', run('https:\\')],
        ['a long run of "httpss:"', run('httpss:')],
        ['a long run of ":/:https"', run(':/:https')],
        // A special scheme is looked for at every word boundary inside a token, as `://` is.
        ['a long run of "/https:"', run('/https:')],
        ['a long run of "\u2014https:"', run('\u2014https:')],
        ['a long run of "/https:\\"" (each start backing off its slash run)', run('/https:\\"')],
        ['a long run of "=ws:<"', run('=ws:<')],
    ])('%s', (_name, make) => {
        expect(growth(make)).toBeLessThan(4);
    });

    it('a hostile token still reads as what it is', () => {
        expect(addressesIn('a:'.repeat(50_000))).toEqual([]);
        expect(addressesIn(`${'a:'.repeat(50_000)}attacker.example/collect`)).toHaveLength(1);
        expect(addressesIn(`${'@:'.repeat(50_000)}`)).toEqual([]);
        expect(addressesIn(`${'a@/'.repeat(50_000)}bob@evil.test`)).toHaveLength(1);
        expect(addressesIn(`${'a:/'.repeat(50_000)}https:/`)).toEqual([]);
        expect(addressesIn(`${'x:'.repeat(50_000)}https:10.0.0.1/collect`)).toHaveLength(1);
        expect(addressesIn(`${'x/'.repeat(50_000)}https:10.0.0.1/collect`)).toHaveLength(1);
        expect(addressesIn('/https:\\"'.repeat(50_000))).toEqual([]);
    });
});

/**
 * The rule, judged the slow way: every place a host may start (the token's start and just after each colon, past more
 * colons, slashes, backslashes and opening quotes or brackets), each read on its own: the authority to the next `/`,
 * `\`, `?` or `#`, the host after its last `@`, up to a `:`. At every word boundary (the piece's start, or after a
 * character outside `[A-Za-z0-9_]`), a WHATWG special scheme, its colon, any slashes and backslashes, and a character
 * the URL pattern reads. And, wherever it stands, the domain after every `@`, up to the next `/`, `\`, `?`, `#`, `:`
 * or `@`.
 */
const LEADING = new Set(['(', '[', '{', '<', '"', "'", '“', '‘', '«']);
const TRAILING = new Set([')', ']', '}', '>', '"', "'", '”', '’', '»', ',', ';', ':', '!', '?', '.']);
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function trimRef(token: string): string {
    let start = 0;
    let end = token.length;
    while (start < end && LEADING.has(token[start])) start++;
    while (end > start && TRAILING.has(token[end - 1])) end--;
    return token.slice(start, end);
}

function judgeRef(host: string): boolean {
    const labels = host.toLowerCase().split('.');
    if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return false;
    const tld = labels[labels.length - 1];
    return TOP_LEVEL_DOMAINS.has(tld) && /[a-z]/.test(tld);
}

function namesHostRef(t: string): boolean {
    const skip = (i: number) => {
        while (i < t.length && (t[i] === ':' || t[i] === '/' || t[i] === '\\' || LEADING.has(t[i]))) i += 1;
        return i;
    };
    const starts = [skip(0)];
    for (let c = 0; c < t.length; c += 1) if (t[c] === ':') starts.push(skip(c + 1));
    const authorityHost = starts.some((s) => {
        let end = s;
        while (end < t.length && !['/', '\\', '?', '#'].includes(t[end])) end += 1;
        const authority = t.slice(s, end);
        const afterAt = authority.slice(authority.lastIndexOf('@') + 1);
        const colon = afterAt.indexOf(':');
        return judgeRef(colon >= 0 ? afterAt.slice(0, colon) : afterAt);
    });
    let specialScheme = false;
    for (let s = 0; s < t.length; s += 1) {
        const boundary = s === 0 || !/[A-Za-z0-9_]/.test(t[s - 1]);
        if (boundary && /^(?:https?|wss?|ftp|file):[/\\]*[^\s<>"'/\\]/i.test(t.slice(s))) specialScheme = true;
    }
    const afterAnyAt = t.split('@').slice(1).some((rest) => judgeRef(rest.split(/[/\\?#:]/)[0]));
    return authorityHost || specialScheme || afterAnyAt;
}

const SCHEMED = /\b(?:[a-z][a-z0-9+.-]{0,31}:\/\/|www\.)[^\s<>"']+/gi;

function addressesRef(text: string): string[] {
    const out: string[] = [];
    for (const m of text.matchAll(SCHEMED)) out.push(m[0]);
    for (const token of text.replace(SCHEMED, ' ').split(/\s+/)) {
        const t = trimRef(token);
        let address: boolean;
        if (t.includes('://')) {
            // A character the URL pattern reads right after a `://` (the next `://`'s colon included) is an address.
            let body = false;
            for (let at = t.indexOf('://'); at >= 0; at = t.indexOf('://', at + 3)) if (/^[^\s<>"']/.test(t.charAt(at + 3))) body = true;
            address = body || t.split('://').some((p) => namesHostRef(trimRef(p)));
        } else {
            address = t !== '' && namesHostRef(t);
        }
        if (address) out.push(t);
    }
    return out;
}

describe('the reader agrees with the rule judged the slow way', () => {
    it('on every string of a seeded corpus, addresses included', () => {
        let seed = 0x0dd5;
        const random = () => {
            seed = (seed * 1_103_515_245 + 12_345) >>> 0;
            return seed / 2 ** 32;
        };
        const pieces = ['a', 'x', '1', '.', ':', '/', '\\', '?', '#', '@', '"', '(', ' ', '-', 'example', 'evil.test', 'host.com', '://', 'https:', 'www.', '8080', '.co', 'ftp:', 'File', 'ws', '<', 'bob@', '10.0.0.1', '\u2014', '=', '_'];
        let addresses = 0;
        for (let i = 0; i < 40_000; i += 1) {
            let text = '';
            const length = 1 + Math.floor(random() * 10);
            for (let k = 0; k < length; k += 1) text += pieces[Math.floor(random() * pieces.length)];
            const expected = addressesRef(text);
            if (expected.length > 0) addresses += 1;
            expect([text, addressesIn(text)]).toEqual([text, expected]);
        }
        // The corpus reaches the addresses it compares, not only agreeing empty answers.
        expect(addresses).toBeGreaterThan(5_000);
    });
});
