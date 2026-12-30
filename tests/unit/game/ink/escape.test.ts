/**
 * An author's line as ink source (12.9, D75): the rules of `escape.ts`, each held to what the real compiler does with the
 * line. `hostile.test.ts` plays whole knots; this file holds the small rules, one at a time.
 */
import { asInkPrints, escapeInkChoice, escapeInkLine, inkLines, isOneInkLine } from '@/lib/game/ink/escape';
import { checkInkSource } from '@/lib/game/ink/check-thread';

/** The line as one knot, compiled and played by the real compiler: what comes out. */
function played(source: string): { ok: boolean; reason?: string } {
    const answer = checkInkSource({ files: { 'main.ink': `=== k_aaaaaaaa ===\n${source}\n-> DONE\n` }, knots: [], turnsMax: 10 });
    return answer.ok ? { ok: true } : { ok: false, reason: answer.reason };
}

describe('what ink does to spaces', () => {
    it('prints a run of spaces and tabs as one space, and none at the ends', () => {
        expect(asInkPrints('  a  b\t\tc \t d  ')).toBe('a b c d');
        expect(asInkPrints('a\u00a0\u00a0b')).toBe('a\u00a0\u00a0b');
        expect(asInkPrints(' \t ')).toBe('');
    });

    it('a paragraph with a line break is as many lines, an empty one is none', () => {
        expect(inkLines('one\ntwo\r\nthree\rfour')).toEqual(['one', 'two', 'three', 'four']);
        expect(inkLines('  one  \n\n \t \n two')).toEqual(['one', 'two']);
        expect(inkLines('')).toEqual([]);
    });

    it('one line is something to print with no line break in it', () => {
        expect(isOneInkLine('Go on')).toBe(true);
        for (const not of ['', '   ', 'a\nb', 'a\rb', '\n']) expect([not, isOneInkLine(not)]).toEqual([not, false]);
    });
});

describe('the escapes', () => {
    it('a backslash goes in front of what ink reads as its own, anywhere in a line', () => {
        expect(escapeInkLine('a {x} | b # c \\ d')).toBe('a \\{x\\} \\| b \\# c \\\\ d');
        expect(escapeInkLine('a -> b <- c <> d <-> e')).toBe('a \\-> b \\<- c \\<> d \\<\\-> e');
        // Neither alone is ink's: left as written.
        expect(escapeInkLine('a - b < c > d / e * f')).toBe('a - b < c > d / e * f');
    });

    it('a backslash goes BETWEEN the slashes of a comment, never in front of them', () => {
        expect(escapeInkLine('http://example.com')).toBe('http:/\\/example.com');
        expect(escapeInkLine('a /* b */ c')).toBe('a /\\* b */ c');
        expect(escapeInkLine('///')).toBe('/\\/\\/');
        expect(escapeInkLine('/\\/')).toBe('/\\\\/');
    });

    it('a backslash goes in front of what starts a line of ink', () => {
        for (const start of ['* a', '+ a', '- a', '= a', '== a ==', '~ a', 'TODO: a', 'TODO a', 'TODO : a', 'TODO. a', 'TODO', 'INCLUDE a', 'EXTERNAL a', 'VAR a', 'CONST a', 'LIST a']) expect(escapeInkLine(start)).toBe(`\\${start}`);
        // Once, where the first character is escaped anywhere.
        expect(escapeInkLine('-> END')).toBe('\\-> END');
        expect(escapeInkLine('{a}')).toBe('\\{a\\}');
        expect(escapeInkLine('#a')).toBe('\\#a');
        // The same words later in a line start nothing.
        expect(escapeInkLine('a * b = c ~ d VAR e TODO: f')).toBe('a * b = c ~ d VAR e TODO: f');
    });

    it('brackets are escaped in a choice and nowhere else', () => {
        expect(escapeInkLine('[a] b')).toBe('[a] b');
        expect(escapeInkChoice('[a] b {c}')).toBe('\\[a\\] b \\{c\\}');
        expect(escapeInkChoice('* not a start here')).toBe('* not a start here');
        // But a choice cannot open with a tilde: `* [~ a]` does not compile.
        expect(escapeInkChoice('~ a')).toBe('\\~ a');
        expect(escapeInkChoice('a ~ b')).toBe('a ~ b');
    });

    it('adds backslashes and nothing else: taking them away again gives the line', () => {
        const lines = ['See http://example.com/a?b=1#c', 'a \\ b \\\\ c', '-> END', '{~a|b}', '/* x */ // y', 'INCLUDE /etc/passwd', '<> <- -> <->', 'TODO: \\'];
        for (const line of lines) {
            const escaped = escapeInkLine(line);
            let back = '';
            for (let i = 0; i < escaped.length; i++) back += escaped.charAt(i) === '\\' ? escaped.charAt(++i) : escaped.charAt(i);
            expect(back).toBe(line);
        }
    });
});

describe('the claim the first task tried, with the real compiler', () => {
    const knot = (line: string, expected: string) =>
        checkInkSource({ files: { 'main.ink': `=== k_aaaaaaaa ===\n# ink_id:aaaaaaaa\n${line}\n-> DONE\n` }, knots: [{ id: 'aaaaaaaa', file: 'main.ink', lines: [{ text: expected, tags: ['ink_id:aaaaaaaa'] }], choices: [], after: [] }], turnsMax: 10 });

    it('an address as written loses its end, with a backslash in front of the slashes too, and comes back whole with one between them', () => {
        const address = 'See http://example.com/a for more.';
        expect(knot(address, address)).toMatchObject({ ok: false, reason: 'INK_TEXT_CHANGED' });
        expect(knot('See http:\\//example.com/a for more.', address)).toMatchObject({ ok: false, reason: 'INK_TEXT_CHANGED' });
        expect(knot('See http:/\\/example.com/a for more.', address)).toMatchObject({ ok: true });
        expect(knot(escapeInkLine(address), address)).toMatchObject({ ok: true });
    });

    it('a line of ink syntax as written is not the author’s line; escaped, it is', () => {
        for (const line of ['a -> END', 'a {x} b', 'a | b # c', '= a', '* a', '- a', '~ a', 'VAR a = 1', 'before /* gone */ after']) {
            expect([line, knot(line, line).ok]).toEqual([line, false]);
            expect([line, knot(escapeInkLine(line), line).ok]).toEqual([line, true]);
        }
    });

    it('TODO starts a note with or without its colon: the line is dropped as written, and kept once escaped', () => {
        for (const line of ['TODO: later', 'TODO later', 'TODO : later', 'TODO. later', 'TODO! later']) {
            expect([line, knot(line, line)]).toEqual([line, expect.objectContaining({ ok: false, reason: 'INK_TEXT_CHANGED' })]);
            expect([line, knot(escapeInkLine(line), line).ok]).toEqual([line, true]);
        }
        // A longer word is no note, and the backslash it gets all the same prints nothing.
        for (const line of ['TODOS later', 'TODO_list later']) {
            expect([line, knot(line, line).ok]).toEqual([line, true]);
            expect([line, knot(escapeInkLine(line), line).ok]).toEqual([line, true]);
        }
    });

    it('a choice that opens with a tilde does not compile as written; escaped, it is the author’s choice', () => {
        const choice = (written: string, expected: string) =>
            checkInkSource({
                files: { 'main.ink': `=== k_aaaaaaaa ===\n# ink_id:aaaaaaaa\nA line.\n* [${written}]\n    after\n    -> DONE\n-> DONE\n` },
                knots: [{ id: 'aaaaaaaa', file: 'main.ink', lines: [{ text: 'A line.', tags: ['ink_id:aaaaaaaa'] }], choices: [expected], after: ['after'] }],
                turnsMax: 10,
            });
        for (const text of ['~ about the price', '~', '~~ twice']) {
            expect([text, choice(text, text)]).toEqual([text, expect.objectContaining({ ok: false, reason: 'INK_COMPILE_FAILED' })]);
            expect([text, choice(escapeInkChoice(text), text).ok]).toEqual([text, true]);
        }
        // Every other character that starts a line of ink starts a choice as it is.
        for (const text of ['* a', '+ a', '- a', '= a', 'TODO a', 'INCLUDE a', 'VAR a = 1']) expect([text, choice(escapeInkChoice(text), text).ok]).toEqual([text, true]);
    });

    it('a story that does not compile is said so', () => {
        expect(played('{ unclosed')).toEqual({ ok: false, reason: 'INK_COMPILE_FAILED' });
    });
});
