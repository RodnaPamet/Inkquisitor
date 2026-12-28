/**
 * THE CITATION SHAPES A GLOSS MAY NOT HOLD (Phase 8.1; D53, D72). `citationIn` names the first shape a gloss holds, in
 * the module's order, and nothing in a gloss that cites nothing. The refused words are built from parts here, so this
 * file holds no line the D53 guard's words rule refuses.
 */
import { citationIn, GLOSS_CITATION_SHAPES, lineCitationProblem, stringLineCitation } from '@/lib/patterns/line-citations';

const OD = ['O', 'd'].join('');
const ODYSSEY = ['Odys', 'sey'].join('');
const SOURCE_WORDS = ['Gre', 'ek lines'].join('');
const EDITOR = ['Mur', 'ray'].join('');

describe('citationIn', () => {
    it.each([
        [`as ${OD}. 9.123 says`, 'ODYSSEY_LINE'],
        [`${ODYSSEY} IX, 123`, 'ODYSSEY_LINE'],
        [`counted in ${SOURCE_WORDS}`, 'LINE_SOURCE'],
        ['as Inf. 5.121 has it', 'CANTO_LINE'],
        ['Purgatorio 3, 7', 'CANTO_LINE'],
        ['Par 33:145', 'CANTO_LINE'],
        ['Inferno XXVI.90', 'CANTO_LINE'],
        ['at 9.123 the ship sails', 'BARE_BOOK_LINE'],
        ['Circe warns him at od.12.165 of the Sirens.', 'UNIT_KEY'],
        ['Ciacco speaks at inf.6.52 to Dante.', 'UNIT_KEY'],
        ['The tale at par.33.145 ends.', 'UNIT_KEY'],
        ['as PURG.5.28 has it', 'UNIT_KEY'],
        ['The keys od.9 and inf.3 name units, not lines.', 'UNIT_KEY'],
        ['the tale at ¶ 4', 'PARAGRAPH'],
        ['from line 40', 'LINE_NUMBER'],
        ['Lines 12 to 20', 'LINE_NUMBER'],
    ] as const)('%s → %s', (text, shape) => {
        expect(citationIn(text)).toBe(shape);
    });

    it.each([
        'Odysseus pleads at the knees of Arete.',
        'She lined the path with stones in a long line.',
        'He waited 3.5 hours by the gate.',
        'On a par. 5 boats came back.',
        'The infant slept.',
        `${EDITOR} the smith forged the blade.`,
        'Version 1.2.3 of the map.',
    ])('cites nothing: %s', (text) => {
        expect(citationIn(text)).toBeNull();
    });

    it('asks the shapes in the order the module lists them', () => {
        expect(GLOSS_CITATION_SHAPES).toEqual(['ODYSSEY_LINE', 'LINE_SOURCE', 'CANTO_LINE', 'UNIT_KEY', 'BARE_BOOK_LINE', 'PARAGRAPH', 'LINE_NUMBER']);
        expect(citationIn('od.9.1, at line 4')).toBe('UNIT_KEY');
        expect(citationIn(`${OD}. 9.1, at line 4 and ¶ 2`)).toBe('ODYSSEY_LINE');
        expect(citationIn('Inf. 3.1, line 4')).toBe('CANTO_LINE');
        expect(citationIn('¶ 2, line 4')).toBe('PARAGRAPH');
    });
});

describe('the guard’s two rules, from the same module', () => {
    it('the words rule refuses a book-and-line citation and the words of the source of the numbering, the editor included', () => {
        expect(lineCitationProblem(`${OD}. 12.14`)).toBe('ODYSSEY_LINE');
        expect(lineCitationProblem(`the ${SOURCE_WORDS}`)).toBe('LINE_SOURCE_WORD');
        expect(lineCitationProblem(`${EDITOR}'s text`)).toBe('LINE_SOURCE_WORD');
        expect(lineCitationProblem('od.12.14.song')).toBeNull();
        // The key form stays the strings rule's own exemption in a file; only a gloss refuses it.
        expect(stringLineCitation('od.12.14.song')).toBeNull();
    });

    it('the strings rule refuses a bare pair that may be a book and a line, and lets the plainly other ones through', () => {
        expect(stringLineCitation('9.123')).toEqual({ kind: 'BARE_BOOK_LINE', number: '9.123' });
        for (const plain of ['8.3', '8.1–8.5', '1.2.3', '0.5', '40.2', 'inf.3.1', 'Inf. 5.121']) expect(stringLineCitation(plain)).toBeNull();
    });
});
