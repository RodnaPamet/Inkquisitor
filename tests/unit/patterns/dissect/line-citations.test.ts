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
        // The lower-case and spaced forms a gloss may cite by, which the shapes above miss.
        ['she begged for a ship, verse 165', 'VERSE'],
        ['Verse 4 tells it', 'VERSE'],
        ['(vv. 160-170)', 'VERSE'],
        ['(v. 4)', 'VERSE'],
        ['(bk 12 l. 165)', 'VERSE'],
        ['ll. 160 to 170', 'VERSE'],
        ['(book 12, verse 165)', 'VERSE'],
        ['in book 12, 165', 'BOOK_LINE'],
        ['bk. 9: 105', 'BOOK_LINE'],
        ['Book XII; 165', 'BOOK_LINE'],
        ['(12:165)', 'COLON_PAIR'],
        ['at 24:70 she wept', 'COLON_PAIR'],
        ['XII:165', 'COLON_PAIR'],
        ['(XII.165)', 'ROMAN_LINE'],
        ['IX,105', 'ROMAN_LINE'],
        ['Canto XXVI, 90', 'BOOK_LINE'],
        ['in canto 26, 90', 'BOOK_LINE'],
        ['book XII , 165', 'BOOK_LINE'],
        [`(${OD}. XII 165)`, 'ODYSSEY_SPACED'],
        [`${ODYSSEY} 12 165`, 'ODYSSEY_SPACED'],
        [`${OD} ix 105`, 'ODYSSEY_SPACED'],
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
        'They met at 9:45 by the pier.',
        'The bell rang at 12:30:45 and again at 23:59.',
        'She sang a verse for him.',
        'The book club met at noon.',
        'He read the book in two days.',
        'Odin rode 3 days to the hall.',
        'The odds were long.',
        'I, the stranger, begged for a ship.',
    ])('cites nothing: %s', (text) => {
        expect(citationIn(text)).toBeNull();
    });

    // The real citation shapes, each refused, whatever narrowing the false positives below asked for.
    it.each([
        [`${OD}. 9.105`, 'ODYSSEY_LINE'],
        [`${OD}.12.165`, 'ODYSSEY_LINE'],
        [`${OD}12.165`, 'ODYSSEY_LINE'],
        [`${OD}. 12, 165`, 'ODYSSEY_LINE'],
        [`${ODYSSEY} XII, 165`, 'ODYSSEY_LINE'],
        [`${ODYSSEY} 9 105`, 'ODYSSEY_SPACED'],
        ['Inf. 5.121', 'CANTO_LINE'],
        ['Inferno V, 121', 'CANTO_LINE'],
        ['Purg. 21.130-136', 'CANTO_LINE'],
        ['Paradiso XXXIII, 145', 'CANTO_LINE'],
        ['inf.5.121', 'UNIT_KEY'],
        ['¶ 12', 'PARAGRAPH'],
        ['line 34', 'LINE_NUMBER'],
        ['v. 121', 'VERSE'],
        ['vv. 121-123', 'VERSE'],
        ['l. 34', 'VERSE'],
        ['ll. 34-36', 'VERSE'],
        ['verse 165', 'VERSE'],
        ['verses 160-170', 'VERSE'],
        ['verses 3 and 4', 'VERSE'],
        ['Book XI, 40', 'BOOK_LINE'],
        ['book 9: 105', 'BOOK_LINE'],
        ['XI.40', 'ROMAN_LINE'],
        ['XII,165', 'ROMAN_LINE'],
        ['9:105', 'COLON_PAIR'],
        ['12:165', 'COLON_PAIR'],
        ['XXVI:90', 'COLON_PAIR'],
        ['34:15', 'COLON_PAIR'],
    ] as const)('a real citation is refused: %s → %s', (text, shape) => {
        expect(citationIn(text)).toBe(shape);
    });

    // What the shapes read wrongly before the pre-run review (2026-12-28): a regnal number before a count, a capital V.
    // or a contraction before a number, a count of verses, a score or a ratio, and a name that begins Od or Par.
    it.each([
        ['Boniface VIII, 3 years later, was judged.', 'a regnal number before a count (spaced, no book word)'],
        ['Louis XIV, 14 men rode with him.', 'a regnal number before a count'],
        ['Henry V. 3 men stood by.', 'a capital V. is no verse abbreviation'],
        ['He read verses 3 times.', 'the plural with one number is a count'],
        ['She sang the verse 3 times over.', 'a number followed by times is a count'],
        ['Yes, we’ll. 3 of us stay.', 'a contraction is no line abbreviation'],
        ['The score was 2:1 at dusk.', 'a one-digit second part: a score'],
        ['A ratio of 3:2 held.', 'a one-digit second part: a ratio'],
        ['They won 10:4 that night.', 'a one-digit second part, whatever the first'],
        ['At 24:7 she wept.', 'a one-digit second part: no line under 10 is cited'],
        ['The vote went 98:85.', 'a first part past every book and canto'],
        ['Odil 3 apples gave.', 'Od is a whole word: Odil is a name'],
        ['Odil, 3 apples, gone.', 'Od is a whole word in the words rule too'],
        ['At the Parc, 3 dancers waited.', 'Par is a whole word: Parc is a name'],
    ])('reads no citation: %s (%s)', (text) => {
        expect(citationIn(text)).toBeNull();
    });

    it('asks the shapes in the order the module lists them', () => {
        expect(GLOSS_CITATION_SHAPES).toEqual(['ODYSSEY_LINE', 'LINE_SOURCE', 'CANTO_LINE', 'UNIT_KEY', 'BARE_BOOK_LINE', 'PARAGRAPH', 'LINE_NUMBER', 'VERSE', 'BOOK_LINE', 'COLON_PAIR', 'ROMAN_LINE', 'ODYSSEY_SPACED']);
        expect(citationIn('od.9.1, at line 4')).toBe('UNIT_KEY');
        expect(citationIn(`${OD}. 9.1, at line 4 and ¶ 2`)).toBe('ODYSSEY_LINE');
        expect(citationIn('Inf. 3.1, line 4')).toBe('CANTO_LINE');
        expect(citationIn('¶ 2, line 4')).toBe('PARAGRAPH');
        expect(citationIn('line 4, verse 5')).toBe('LINE_NUMBER');
        expect(citationIn('book 12, 165 and 12:165')).toBe('BOOK_LINE');
    });

    it('the gloss shapes are the gloss’s alone: neither of the guard’s rules reads them', () => {
        for (const text of ['verse 165', '(12:165)', '(XII.165)', 'book 12, 165', `${OD}. XII 165`]) {
            expect([text, lineCitationProblem(text), stringLineCitation(text)]).toEqual([text, null, null]);
        }
    });
});

describe('the guard’s two rules, from the same module', () => {
    it('the words rule refuses a book-and-line citation and the words of the source of the numbering, the editor included', () => {
        expect(lineCitationProblem(`${OD}. 12.14`)).toBe('ODYSSEY_LINE');
        expect(lineCitationProblem(`${OD}12.14`)).toBe('ODYSSEY_LINE');
        expect(lineCitationProblem(`${ODYSSEY} xi.23`)).toBe('ODYSSEY_LINE');
        // A name that begins with the letters is no citation: Od is read as a whole word.
        expect(lineCitationProblem('Odil, 3 apples')).toBeNull();
        expect(stringLineCitation('Odil.3')).toBeNull();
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
