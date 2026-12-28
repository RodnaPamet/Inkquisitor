/**
 * ONE UNIT READ ONCE (Phase 8.1; D53, D70): the position each scheme reports (a non-blank line, a paragraph from ¶0, a
 * character), whole-word name matching with a leading article dropped and look-alike letters folded, the first-person
 * pronouns D70's narrator mark reads, and a unit's words normalised once however many names are asked.
 */
import * as text from '@/lib/interview/text';
import { FIRST_PERSON_SINGULAR, indexUnit, positionsForWork, type PositionScheme } from '@/lib/patterns/dissect/unit-text';

const LINE: PositionScheme = { kind: 'LINE', first: 1 };
const PARAGRAPH: PositionScheme = { kind: 'PARAGRAPH', first: 0 };
const CHARACTER: PositionScheme = { kind: 'CHARACTER', first: 0 };

describe('the position schemes', () => {
    it('each work places its units its own way', () => {
        expect(positionsForWork({ catalogue: 'ODYSSEY' })).toEqual(PARAGRAPH);
        for (const c of ['INFERNO', 'PURGATORIO', 'PARADISO', 'COMMEDIA'] as const) expect(positionsForWork({ catalogue: c })).toEqual(LINE);
        expect(positionsForWork({ own: true })).toEqual(CHARACTER);
    });

    it('LINE counts non-blank lines only, so the blank line between tercets is not a line, and honours an excerpt\'s first line', () => {
        const verse = 'first line of verse\n  second, indented\nthird line\n\nfourth line\r\n   \r\nfifth line\n';
        const u = indexUnit({ key: 'inf.1', text: verse }, LINE);
        const at = (s: string) => u.positionAt(verse.indexOf(s));
        expect([at('first'), at('second'), at('third'), at('fourth'), at('fifth')]).toEqual([1, 2, 3, 4, 5]);
        // An offset inside a line, and one on the blank line before a tercet, read as the line holding or before it.
        expect(u.positionAt(verse.indexOf('indented') + 3)).toBe(2);
        expect(u.positionAt(verse.indexOf('\n\n') + 1)).toBe(3);
        const excerpt = indexUnit({ key: 'inf.1', text: verse, firstPosition: 100 }, LINE);
        expect(excerpt.positionAt(verse.indexOf('fifth'))).toBe(104);
        expect(excerpt.positions).toEqual({ kind: 'LINE', first: 100 });
    });

    it('PARAGRAPH counts runs of non-blank lines from ¶0, the argument, so a wrapped paragraph is one number', () => {
        const prose = 'The argument of the book.\n\nThe first paragraph, which\nwraps onto a second line.\n\n\nThe second paragraph.\n';
        const u = indexUnit({ key: 'od.9', text: prose }, PARAGRAPH);
        expect(u.positionAt(prose.indexOf('argument'))).toBe(0);
        expect(u.positionAt(prose.indexOf('first paragraph'))).toBe(1);
        expect(u.positionAt(prose.indexOf('wraps onto'))).toBe(1);
        expect(u.positionAt(prose.indexOf('second paragraph'))).toBe(2);
        expect(indexUnit({ key: 'od.9', text: prose, firstPosition: 40 }, PARAGRAPH).positionAt(prose.indexOf('second paragraph'))).toBe(42);
    });

    it('CHARACTER is the offset itself, from the scheme\'s first', () => {
        const u = indexUnit({ key: 'u1', text: 'abcdef' }, CHARACTER);
        expect([u.positionAt(0), u.positionAt(4)]).toEqual([0, 4]);
        expect(indexUnit({ key: 'u1', text: 'abcdef', firstPosition: 10 }, CHARACTER).positionAt(4)).toBe(14);
    });
});

describe('names in the unit', () => {
    const passage = 'And there a Cyclops sat by the fire, while old Ajax watched. The Ajaxes of the next tale are others. Tomas’s boat was drawn up.';
    const u = indexUnit({ key: 'u1', text: passage }, CHARACTER);

    it('whole words only, with a leading article dropped', () => {
        expect(u.holds('the Cyclops')).toBe(true);
        expect(u.holds('Cyclops')).toBe(true);
        expect(u.holds('old Ajax')).toBe(true);
        expect(u.holds('Ajax')).toBe(true);
        expect(u.holds('Ajaxe')).toBe(false);
        expect(u.holds('Cyclo')).toBe(false);
        expect(u.holds('Ajax watched the fire')).toBe(false);
        expect(u.holds('the')).toBe(false);
        expect(u.holds('')).toBe(false);
    });

    it('case, look-alike letters and the possessive fold', () => {
        expect(u.holds('CYCLOPS')).toBe(true);
        // A Cyrillic letter that looks Latin, in the asked name.
        expect(u.holds('\u0410jax')).toBe(true);
        expect(u.holds('Tomas')).toBe(true);
        expect(u.holds("Tomas's boat")).toBe(true);
    });

    it('firstAt gives the word index of the first place, the earliest of several', () => {
        expect(u.firstAt('Cyclops')).toBe(3);
        expect(u.firstAt('Ajax')).toBe(u.firstAt('old Ajax')! + 1);
        expect(u.firstAt('nobody here')).toBeNull();
    });

    it('a unit\'s words are normalised once, however many names are asked', () => {
        const long = 'word '.repeat(5_000);
        const spy = jest.spyOn(text, 'normaliseText');
        try {
            const index = indexUnit({ key: 'u1', text: long }, CHARACTER);
            const afterBuild = spy.mock.calls.length;
            for (let i = 0; i < 50; i++) index.holds(`name number ${i}`);
            const asked = spy.mock.calls.slice(afterBuild).map(([s]) => s.length);
            // One normalisation of the unit, and then only the asked names, each once.
            expect(spy.mock.calls.slice(0, afterBuild).filter(([s]) => s.length >= long.length)).toHaveLength(1);
            expect(asked).toHaveLength(50);
            expect(Math.max(...asked)).toBeLessThan(20);
        } finally {
            spy.mockRestore();
        }
    });
});

describe('the first-person singular pronouns (D70)', () => {
    it('finds the first one, contractions included, and reads no other word as one', () => {
        expect(indexUnit({ key: 'u', text: 'Midway upon the road I found myself.' }, CHARACTER).firstPersonAt).toBe(4);
        expect(indexUnit({ key: 'u', text: 'The guide said: I’m here, follow me.' }, CHARACTER).firstPersonAt).toBe(3);
        expect(indexUnit({ key: 'u', text: 'He told them of his voyage and his men.' }, CHARACTER).firstPersonAt).toBeNull();
        expect(indexUnit({ key: 'u', text: 'Imogen, Iris and Ida met.' }, CHARACTER).firstPersonAt).toBeNull();
        expect([...FIRST_PERSON_SINGULAR].sort()).toEqual(['i', "i'd", "i'll", "i'm", "i've", 'me', 'mine', 'my', 'myself']);
    });
});
