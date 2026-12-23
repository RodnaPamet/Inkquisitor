/**
 * The counted-work helper (tests/helpers/counted-work.ts) the linear-reader tests stand on: it counts a pattern that
 * rereads a run as quadratic and one that reads it once as linear, it agrees with V8 on every search it counts, it
 * refuses a pattern it cannot count by name, and it stops at its budget.
 */
import { countWork, WorkBudgetExceeded } from '../helpers/counted-work';
import { rng } from '../helpers/random-graph';

const FACTOR = 16;

function growth(make: (n: number) => string, scan: (text: string) => unknown, n: number): number {
    const short = make(n);
    const long = make(FACTOR * n);
    const shortWork = countWork(() => {
        for (let i = 0; i < FACTOR; i += 1) scan(short);
    });
    return countWork(() => void scan(long)) / shortWork;
}

describe('counted work', () => {
    it.each<[string, RegExp, (n: number) => string, number]>([
        ['an unanchored star every start reads to the end', /a*b/, (n) => 'a'.repeat(n), 200],
        ['two runs of blank space side by side', /<\s*\/?\s*x/, (n) => `<${' '.repeat(n)}`, 100],
        ['a run handed back between two stars', /\[[^\]]*\]\([^)\s]*[?&][^)\s]*=/, (n) => `[](${'?'.repeat(n)}`, 100],
    ])('counts %s as quadratic', (_name, re, make, n) => {
        expect(growth(make, (t) => re.test(t), n)).toBeGreaterThan(FACTOR / 2);
    });

    it.each<[string, RegExp, (n: number) => string]>([
        ['a global search for words', /[a-z]+/g, (n) => 'ab '.repeat(n / 3)],
        ['a star the run cannot start again inside', /<\s*(?:\/\s*)?x/, (n) => `<${' '.repeat(n)}`],
    ])('counts %s as linear', (_name, re, make) => {
        expect(growth(make, (t) => [...t.matchAll(new RegExp(re.source, 'g'))], 300)).toBeLessThan(2);
    });

    it('charges what the string built-ins handle, and a re-slice of what was read', () => {
        const text = 'x'.repeat(1_000);
        const once = countWork(() => void text.slice(1));
        const again = countWork(() => {
            for (let i = 0; i < text.length; i += 1) void text.slice(i);
        });
        expect(once).toBe(999);
        expect(again).toBeGreaterThan(400 * once);
    });

    it('agrees with V8 on every search it counts (it throws if not), over a seeded corpus', () => {
        const patterns = [
            /a*?b/,
            /(?:ab|a)c/,
            /(a*)*b/,
            /(?:a|)*b/,
            /x{2,3}?y/,
            /^ab|cd$/m,
            /\bfoo\b/i,
            /(?<!\\)(\\*)\\n/g,
            /(?=ab)a|b(?!a)/,
            /[^\S\n]+x/,
            /\p{L}+\d?/u,
            new RegExp('.+?c', 's'),
            /(?:[^\]!]|!(?!\[))*\]/,
            /[A-Za-z0-9+/]{4,}={0,2}/g,
        ];
        const pieces = ['a', 'b', 'c', 'x', 'y', 'ab', ' ', '\n', '\\', '\\n', ']', '![', '!', 'é', '1', '=', 'FOO', '😀'];
        const next = rng(3);
        let searches = 0;
        for (const re of patterns) {
            for (let k = 0; k < 300; k += 1) {
                let text = '';
                const length = Math.floor(next() * 12);
                for (let i = 0; i < length; i += 1) text += pieces[Math.floor(next() * pieces.length)];
                countWork(() => {
                    const fresh = new RegExp(re.source, re.flags);
                    while (fresh.exec(text) !== null && fresh.global) {
                        searches += 1;
                        if (fresh.lastIndex === 0) break;
                    }
                    searches += 1;
                });
            }
        }
        expect(searches).toBeGreaterThan(4_000);
    });

    it('refuses a pattern it cannot count, by name', () => {
        expect(() => countWork(() => void /(a)\1/.test('aa'))).toThrow(/back-reference/);
        expect(() => countWork(() => void /(?<=a+)b/.test('ab'))).toThrow(/no fixed length/);
    });

    it('stops at its budget', () => {
        expect(() => countWork(() => void /a*b/.test('a'.repeat(5_000)), 1_000)).toThrow(WorkBudgetExceeded);
    });
});
