/**
 * The address reader (`addressesIn`) reads a token in LINEAR time, and reads a host the way the rule says it does.
 *
 * It runs over model output (a reconcile or research answer, up to 10,000 tokens) and author text, and for reconcile on
 * the close request's own thread, so one token must never cost more than a bounded number of reads of its characters.
 * Its host reading once re-sliced the token for every leading scheme it took off and rescanned the rest each time, so a
 * long run of `a:` cost the square of its length (40,000 characters: 141 ms, against about 1 ms before that rule).
 *
 * Growth in COUNTED work, never a clock (CLAUDE.md, Testing; the review of 2026-12-22, interview-3): the same number
 * of characters is read as ONE token sixteen times longer and as the short token sixteen times over, and the work of
 * each is counted by `countWork` (tests/helpers/counted-work.ts: every step of every regular-expression search, the
 * characters every string built-in handles, every character read by `charAt` or a string's iterator, every set
 * lookup). A linear reading does about the same work both ways; a quadratic one sixteen times more on the long token.
 * The count is the same on every run and every machine.
 *
 * The count sees a character read only through a call, so the reader reads every character with `charAt`, and the
 * TypeScript checker holds its module to no element access on a string (`stringElementReads`), the one read the count
 * could not see. Two mutants of the real source show the pair sees the shape it exists for: the authority scan made to
 * start again from every start after a colon (the sharing the reader's own docblock promises, taken away with its
 * answers unchanged) counts as quadratic, and the same mutant reading by element access is refused by the checker.
 * The first is judged by the work it does BEYOND the real reader's on the same input, which grows by `FACTOR` when
 * that extra work is quadratic: the linear work both share cancels, so a change to the reader that keeps it linear
 * (another pass over the token, a `trim()`) moves neither the mutant's margin nor the ratchet's (the review of
 * 2026-12-23: its plain growth at 200 characters, diluted by that shared work, sat at 8.09 against a bar of 8).
 * Beside them, the reader is held to a reference that judges every place a host could start on its own (quadratic, so
 * only over short strings), string for string over a seeded corpus.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { addressesIn, TOP_LEVEL_DOMAINS } from '@/lib/text/url-mentions';
import { countWork, WorkBudgetExceeded } from '../../helpers/counted-work';
import { stringElementReads } from '../../helpers/string-element-reads';

const FACTOR = 16;
/** A linear reader does about the same work on the long token as on the short one sixteen times over: below this. */
const LINEAR_BAR = 2;

type Reader = (text: string) => string[];

/** The work `reader` does on the short token sixteen times over, and on the token sixteen times longer. */
function works(make: (n: number) => string, n: number, reader: Reader): { short: number; long: number } {
    const short = make(n);
    const long = make(FACTOR * n);
    return {
        short: countWork(() => {
            for (let i = 0; i < FACTOR; i += 1) void reader(short);
        }),
        long: countWork(() => void reader(long)),
    };
}

function growth(make: (n: number) => string, n = 1_000, reader: Reader = addressesIn): number {
    const { short, long } = works(make, n, reader);
    return long / short;
}

/**
 * How the work `reader` does beyond the real reader's, on the same tokens, grows: `FACTOR` for extra work that is
 * quadratic in the token, 1 for extra work that is linear. The work both do cancels, so this reads the mutated part
 * alone, however much linear work the rest of the reader does.
 */
function excessGrowth(make: (n: number) => string, n: number, reader: Reader): number {
    const mutant = works(make, n, reader);
    const real = works(make, n, addressesIn);
    expect(mutant.short).toBeGreaterThan(real.short);
    return (mutant.long - real.long) / (mutant.short - real.short);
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
        expect(growth(make)).toBeLessThan(LINEAR_BAR);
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

const READER_MODULE = 'src/lib/text/url-mentions.ts';
const READER_SOURCE = readFileSync(path.join(__dirname, '..', '..', '..', READER_MODULE), 'utf8');

/** The reader's source with `from` replaced by `to`, exactly once (a mutant that no longer applies fails loudly). */
function mutate(source: string, from: string, to: string): string {
    expect(source.split(from)).toHaveLength(2);
    return source.replace(from, to);
}

/** A reader compiled from `source` in this test's own realm, so the counts see its calls as they see the real one's. */
function readerFrom(source: string): Reader {
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const exported: { addressesIn?: Reader } = {};
    new Function('exports', outputText)(exported);
    if (typeof exported.addressesIn !== 'function') throw new Error('the compiled reader exports no addressesIn');
    return exported.addressesIn;
}

/** The authority scan, started again from every start after a colon: the answers are the reader's, the cost is not. */
const UNSHARED_SCAN = ['        if (start >= authorityEnd) {', '        if (start >= authorityEnd || true) {'] as const;

describe('what the counts can see in the reader', () => {
    it('the reader reads no string by element access, the one read the count cannot see', () => {
        expect(stringElementReads([READER_MODULE], { importClosure: true })).toEqual([]);
    });

    it('the authority scan made to start again from every start counts as quadratic, with every answer unchanged', () => {
        const unshared = readerFrom(mutate(READER_SOURCE, ...UNSHARED_SCAN));
        for (const text of ['a:b.com', 'x:y:z.example/p', 'u@a:b@c.test', 'a:'.repeat(20), `${'a:'.repeat(30)}attacker.example/collect`]) {
            expect(unshared(text)).toEqual(addressesIn(text));
        }
        for (const make of [run('a:'), run('https:'), run('httpss:'), run('\u2014https:'), run('=ws:<')]) {
            expect(growth(make, 200)).toBeLessThan(LINEAR_BAR);
            let rate: number;
            let excess: number;
            try {
                rate = growth(make, 200, unshared);
                excess = excessGrowth(make, 200, unshared);
            } catch (error) {
                if (!(error instanceof WorkBudgetExceeded)) throw error;
                rate = Infinity;
                excess = Infinity;
            }
            // The ratchet's own bar refuses it, even measured here at a fifth of the ratchet's length, where the
            // quadratic part is smaller beside the linear work…
            expect(rate).toBeGreaterThanOrEqual(LINEAR_BAR);
            // …and what it does beyond the reader grows as the square: about FACTOR, far from a linear excess's 1.
            expect(excess).toBeGreaterThan(FACTOR / 2);
        }
    });

    it('the same mutant reading by element access is refused by the checker', () => {
        const byElement = mutate(mutate(READER_SOURCE, ...UNSHARED_SCAN), 'endsAuthority(t.charAt(authorityEnd))', 'endsAuthority(t[authorityEnd])');
        expect(stringElementReads(['src/lib/text/url-mentions.mutant.ts'], { virtualFiles: { 'src/lib/text/url-mentions.mutant.ts': byElement } })).toEqual([
            expect.objectContaining({ file: 'src/lib/text/url-mentions.mutant.ts', text: 't[authorityEnd]', receiver: 'string' }),
        ]);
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
