/**
 * THE CITATION SHAPES A GLOSS MAY NOT HOLD (Phase 8.1; D53, D72). `citationIn` names the first shape a gloss holds, in
 * the module's order, and nothing in a gloss that cites nothing. The refused words are built from parts here, so this
 * file holds no line the D53 guard's words rule refuses.
 */
import { citationIn, COUNT_AND_MEASURE_WORDS, GLOSS_CITATION_SHAPES, lineCitationProblem, stringLineCitation } from '@/lib/patterns/line-citations';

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
        // The shapes the review of 2026-12-28 narrowed too far, refused again (the verifier's open item).
        ['XII, 165', 'ROMAN_LINE'],
        ['(XII, 165)', 'ROMAN_LINE'],
        ['XXVI. 90', 'ROMAN_LINE'],
        ['at XXVI. 90 he speaks', 'ROMAN_LINE'],
        // A word that introduces a citation, or names a cantica in English, is no regnal name.
        ['See XII, 165', 'ROMAN_LINE'],
        ['In XII, 165 she sails', 'ROMAN_LINE'],
        ['Purgatory XXVI, 90', 'ROMAN_LINE'],
        // A spaced single letter is a canto or a book, after a cantica's English name always, elsewhere unless a count
        // word follows the number.
        ['Purgatory V, 121', 'ROMAN_LINE'],
        ['Hell X, 90', 'ROMAN_LINE'],
        ['verses 165', 'VERSE'],
        ['verses 160 ff.', 'VERSE'],
        ['verses 160 f.', 'VERSE'],
        ['verses 160f', 'VERSE'],
        ['(verses 165)', 'VERSE'],
        ['In verses 165, she weeps', 'VERSE'],
        ['V. 121', 'VERSE'],
        ['Vv. 160', 'VERSE'],
        ['L. 34', 'VERSE'],
        ['he fell. V. 121 tells it', 'VERSE'],
        // The Commedia's spaced form, the counterpart of the Odyssey's.
        ['Inferno XXVI 90', 'CANTO_SPACED'],
        ['Inf. 26 90', 'CANTO_SPACED'],
        ['Purgatorio 5 121', 'CANTO_SPACED'],
        ['Paradiso 33 145', 'CANTO_SPACED'],
        ['Purg. V 121', 'CANTO_SPACED'],
        ['Inferno xxvi 90', 'CANTO_SPACED'],
        // A numeral written straight after the work's or the cantica's name is the book or the canto, in either case
        // (the 2026-12-28 review: the whole-word rule had let every one of these through, which HEAD refused).
        [`${OD}XII.165`, 'ODYSSEY_LINE'],
        [`${ODYSSEY}XII.165`, 'ODYSSEY_LINE'],
        [`${OD}xii.165`, 'ODYSSEY_LINE'],
        [`${ODYSSEY}xii.165`, 'ODYSSEY_LINE'],
        [`${OD}XII:165`, 'ODYSSEY_LINE'],
        [`${OD}xii, 165`, 'ODYSSEY_LINE'],
        [`${OD}12.165`, 'ODYSSEY_LINE'],
        [`${OD}XII 165`, 'ODYSSEY_SPACED'],
        [`${OD}xii 165`, 'ODYSSEY_SPACED'],
        [`${ODYSSEY}xii 165`, 'ODYSSEY_SPACED'],
        ['InfXXVI.90', 'CANTO_LINE'],
        ['InfernoXXVI.90', 'CANTO_LINE'],
        ['PurgV.121', 'CANTO_LINE'],
        ['ParXXXIII.145', 'CANTO_LINE'],
        ['ParadisoXXXIII, 145', 'CANTO_LINE'],
        ['InfXII:165', 'CANTO_LINE'],
        ['Infxxvi.90', 'CANTO_LINE'],
        ['Purgatoriov.121', 'CANTO_LINE'],
        ['as InfXXVI.90 has it', 'CANTO_LINE'],
        ['Inf26.90', 'CANTO_LINE'],
        ['InfernoXXVI 90', 'CANTO_SPACED'],
        ['InfXXVI 90', 'CANTO_SPACED'],
        ['Paradisoxxxiii 145', 'CANTO_SPACED'],
        // A quoted abbreviation is one: only a letter before the apostrophe makes a contraction.
        ["'vv. 160-170'", 'VERSE'],
        ["'l. 165'", 'VERSE'],
        ["'v. 4'", 'VERSE'],
        ["'Vv. 160", 'VERSE'],
        ["'L. 34", 'VERSE'],
        ['’v. 4', 'VERSE'],
        ["the note 'vv. 160-170' says so", 'VERSE'],
        // A line or verse number with no count or measure word after it.
        ['line 10', 'LINE_NUMBER'],
        ['line 10 of the canto', 'LINE_NUMBER'],
        ['from line 10.', 'LINE_NUMBER'],
        ['V.8', 'VERSE'],
        ['X.5', 'ROMAN_LINE'],
        ['I.40', 'ROMAN_LINE'],
        // A regnal number's shape needs BOTH halves: a name word before the numeral and a count word after the number.
        // A capitalised word with no count after the number exempts nothing (2026-12-28, the verifier's tail).
        ['After XII, 165 the crew starves', 'ROMAN_LINE'],
        ['Homer XII, 165', 'ROMAN_LINE'],
        ['Dante XXVI, 90', 'ROMAN_LINE'],
        ['Then XXVI, 90', 'ROMAN_LINE'],
        ['Thus XXVI. 90 ends.', 'ROMAN_LINE'],
        ['Butler XII, 165 has it', 'ROMAN_LINE'],
        ['Dante V. 121', 'VERSE'],
        ['Homer Vv. 160', 'VERSE'],
        ['Butler L. 34', 'VERSE'],
        // A spaced single letter is a canto or a book unless a count word follows the number.
        ['X, 90', 'ROMAN_LINE'],
        ['Dante V, 121', 'ROMAN_LINE'],
        // After "verse N" or "line N", an adverb, an adjective or a singular noun leaves a citation: the list holds plural
        // count nouns and units only.
        ['in line 64 deep in the wood', 'LINE_NUMBER'],
        ['line 90 long after', 'LINE_NUMBER'],
        ['line 64 more slowly', 'LINE_NUMBER'],
        ['at line 90 time stops', 'LINE_NUMBER'],
        ['see lines 160 over the page', 'LINE_NUMBER'],
        ['verse 31 apart from', 'VERSE'],
        ['in verse 90 high above', 'VERSE'],
        ['the oath returns at verse 165 again', 'VERSE'],
        // The spaced Commedia form with an abbreviation counts only with its full stop.
        ['Par. 5 3 putts', 'CANTO_SPACED'],
        ['Inf. XXVI 90', 'CANTO_SPACED'],
        // A dash or a slash joins a book or a canto to its line as a full stop or a colon does (the pre-run review).
        [`${ODYSSEY} 12/165`, 'ODYSSEY_LINE'],
        [`${ODYSSEY} 12–165`, 'ODYSSEY_LINE'],
        [`${OD}. 12-165`, 'ODYSSEY_LINE'],
        [`${OD}. 12—165`, 'ODYSSEY_LINE'],
        ['Inf. 26–90', 'CANTO_LINE'],
        ['Inf. 26/90', 'CANTO_LINE'],
        ['Purgatorio 5-121', 'CANTO_LINE'],
        ['book 12–165', 'BOOK_LINE'],
        ['canto 26/90', 'BOOK_LINE'],
        // Read folded (NFKC): full-width figures and letters, and the roman numeral characters, are their plain forms.
        [`${ODYSSEY} ${'１２'}.${'１６５'}`, 'ODYSSEY_LINE'],
        ['Inf. ２６.９０', 'CANTO_LINE'],
        ['Ｉｎｆ. 26.90', 'CANTO_LINE'],
        ['Inferno ⅩⅩⅥ.90', 'CANTO_LINE'],
        // A roman line after a roman book or canto: in lower case however spaced, in capitals written straight after.
        ['Inferno XXVI.xc', 'CANTO_LINE'],
        ['Inferno XXVI, xc', 'CANTO_LINE'],
        ['Inferno XXVI.XC', 'CANTO_LINE'],
        ['Purg. V, cxxi', 'CANTO_LINE'],
        [`${OD}. XII.clxv`, 'ODYSSEY_LINE'],
        ['canto XXVI, xc', 'BOOK_LINE'],
    ] as const)('a real citation is refused: %s → %s', (text, shape) => {
        expect(citationIn(text)).toBe(shape);
    });

    // What the shapes read wrongly before the pre-run review (2026-12-28): a regnal number before a count, a capital V.
    // or a contraction before a number, a count of verses, a score or a ratio, and a name that begins Od or Par.
    it.each([
        ['Boniface VIII, 3 years later, was judged.', 'a regnal number before a count (spaced, no book word)'],
        ['Louis XIV, 14 men rode with him.', 'a regnal number before a count'],
        ['Henry V. 3 men stood by.', 'a capital V. after a name is a regnal number, no verse abbreviation'],
        ['He read verses 3 times.', 'the plural with a count word after the number'],
        ['She sang the verse 3 times over.', 'a number followed by times is a count'],
        ['Yes, we’ll. 3 of us stay.', 'a contraction is no line abbreviation'],
        ["Yes, we'll. 3 of us stay.", 'a contraction with a straight apostrophe'],
        ["I'll. 3 of them, then.", 'a contraction after a one-letter word'],
        ['The score was 2:1 at dusk.', 'a one-digit second part: a score'],
        ['A ratio of 3:2 held.', 'a one-digit second part: a ratio'],
        ['They won 10:4 that night.', 'a one-digit second part, whatever the first'],
        ['At 24:7 she wept.', 'a one-digit second part (an accepted miss: a line under 10 is cited too)'],
        ['The vote went 98:85.', 'a first part past every book and canto'],
        ['Odil 3 apples gave.', 'Od is a whole word: Odil is a name'],
        ['Odil, 3 apples, gone.', 'Od is a whole word in the words rule too'],
        ['At the Parc, 3 dancers waited.', 'Par is a whole word: Parc is a name, C no canto'],
        ['Odic, 3 men', 'IC written straight after Od is no numeral'],
        ['ParC, 3 dancers waited.', 'a capital C written straight after Par is no canto'],
        [`${OD}XL.165 shirts`, 'XL written straight after Od is past every book and canto'],
        // A regnal number: a capitalised name word just before the numeral AND a count word just after the number.
        ['Pope Pius IX, 32 years a pope.', 'a regnal number before a count'],
        ['Charles II. 2 men ran.', 'a regnal number before a full stop and a count'],
        ['Samuel L. 3 times laughed.', 'a capital L. after a name, then a count, is an initial'],
        ['Henry V, 3 years on, came back.', 'a single letter after a name, then a count'],
        ['and I, 30 years on, came back.', 'a spaced single letter before a count is a pronoun or a letter'],
        // A count or measure word after "verse N" or "line N" (the closed list: plural count nouns and units).
        ['She had written verse 40 years before.', 'verse, then a count of years'],
        ['It was a verse 3 lines long.', 'verse, then a measure in lines'],
        ['He wrote verses 40 years ago.', 'the plural, then a count of years'],
        ['It was a line 10 miles long.', 'a line, then a measure in miles'],
        ['They stood in line 3 hours.', 'a line, then a count of hours'],
        ['The line 4 men deep held.', 'a line, then a count of men'],
        ['A line 3.5 miles long ran north.', 'a decimal count is read whole'],
        ['The line 2 feet apart held.', 'a line, then a measure in feet'],
        ['It was a line 3 inches long.', 'a line, then a measure in inches'],
        ['It was a line 2 kilometres long.', 'a line, then a measure in kilometres'],
        ['It was a line 5 cm long.', 'a line, then a unit abbreviation'],
        ['She waited in line 5 weeks.', 'a line, then a count of weeks'],
        ['She waited in line 30 seconds.', 'a line, then a count of seconds'],
        ['She had written verse 3 months before.', 'verse, then a count of months'],
        ['She wrote verse 2 decades ago.', 'verse, then a count of decades'],
        // An abbreviated cantica without its full stop is no cantica in the spaced form: golf's par.
        ['It was a Par 4 hole 380 yards long.', 'no full stop after Par'],
        ['Par 3 4 times in a row.', 'no full stop after Par, and a count'],
        ['The Par 4 10th hole was long.', 'no full stop after Par'],
        ['Par 5 3 putts later he won.', 'no full stop after Par'],
        // A roman numeral no book or canto has: a single L, C, D or M is a letter.
        ['See Appendix C.3 for the map.', 'C is past every book and canto'],
        ['Section C.3 holds it.', 'C is past every book and canto'],
        ['Appendix D.4 holds it.', 'D is no book numeral'],
        ['Section C:30 holds it.', 'a colon pair whose roman first part no book has'],
        ['A XL.3 shirt hung there.', 'XL is past every book and canto'],
        // The Commedia's spaced form needs a canto some cantica has and no count after the line.
        ['The Inferno was 9 miles deep.', 'no canto after the cantica'],
        ['She read the Paradiso 3 4 times.', 'a count after the line'],
        ['The Inferno civil 90 fell.', 'a word of numeral letters that is no numeral'],
        ['The Inferno XL 90 burned.', 'a numeral past every canto'],
        // A roman line in capitals after a space is a list of cantos or a sentence's "I"; a word of numeral letters that
        // is no numeral is a word.
        ['Inferno XXVI, XXVII and XXVIII', 'a list of cantos in capitals'],
        ['At Inferno XXVI. I saw the flames.', 'a capital I after a space opens a sentence'],
        ['In book I, did she sail?', 'did is no numeral'],
        ['Inferno XXVI, mid-way', 'mid is no numeral'],
    ])('reads no citation: %s (%s)', (text) => {
        expect(citationIn(text)).toBeNull();
    });

    // THE INNOCENT TEXT STILL REFUSED (the module's header): the shapes refuse in doubt. A colon pair whose first number
    // some book or canto has and whose second has two to four digits reads in a gloss exactly as a book or canto and a
    // line; so does a numeral that is also a letter, written straight before its number; and the other cases below lack
    // the half of an exemption that would say they are no citation. Each stays refused, by design.
    it.each([
        ['the score stood at 30:28', 'COLON_PAIR'],
        ['they won 25:18', 'COLON_PAIR'],
        ['a 1:100 scale model', 'COLON_PAIR'],
        ['a map at 1:250', 'COLON_PAIR'],
        ['odds of 1:1000', 'COLON_PAIR'],
        ['at 24:00', 'COLON_PAIR'],
        ['a V.8 engine', 'VERSE'],
        // The other innocent text the header lists as refused: a regnal number with no word of the list after it, or a
        // lower-case word before it; a plural off the list; a decimal, a dotted time or a section number.
        ['Louis XIV, 14 of his men rode with him.', 'ROMAN_LINE'],
        ['Charles II. 2 dogs ran.', 'ROMAN_LINE'],
        ['Elizabeth I, 1533', 'ROMAN_LINE'],
        ['stage IV, 2 years later', 'ROMAN_LINE'],
        ['chapter IV, 12 pages long', 'ROMAN_LINE'],
        ['See XII, 14 men', 'ROMAN_LINE'],
        ['Purgatory V, 3 years on', 'ROMAN_LINE'],
        ['the line 50 cars long', 'LINE_NUMBER'],
        ['a 12.5 mile walk', 'BARE_BOOK_LINE'],
        ['at 9.30 in the morning', 'BARE_BOOK_LINE'],
        ['Section IV.2', 'ROMAN_LINE'],
        ['a 5 v. 5 game', 'VERSE'],
        ['she read books 3, 4 and 5', 'BOOK_LINE'],
        ['Par 4, 380 yards', 'CANTO_LINE'],
        // A word that runs on from a cantica's abbreviation in letters that are a canto's numeral.
        ['The Infix, 3 letters long', 'CANTO_LINE'],
        // A range joined by a dash or a slash after the work's or a cantica's name, or after "book" or "canto": a gloss
        // cites no book either.
        [`${OD}. 9–12 is a frame`, 'ODYSSEY_LINE'],
        ['she read books 3–5', 'BOOK_LINE'],
        ['a Par 4–5 hole', 'CANTO_LINE'],
        // A word that is a well-formed roman numeral, after a roman canto.
        ['Inferno XXVI, mix', 'CANTO_LINE'],
    ] as const)('stays refused, the accepted limit: %s → %s', (text, shape) => {
        expect(citationIn(text)).toBe(shape);
    });

    // THE ACCEPTED MISSES (the module's header): real citations in shapes the exemptions let through. Held here so the
    // header stays true: narrowing one is welcome, and moves its case to the refused lists and the header with it.
    it.each([
        '1:1',
        'I:1',
        'XXVI:9',
        'at 9:45 she weeps',
        'at 9.1 she weeps',
        'Hell 26, 90',
        'Paradise 33 145',
        `${ODYSSEY}, 9, 105`,
        'inferno xxvi, 90',
        'Inf 26 90',
        'vv 160-170',
        'line no. 165',
        'line 5 words fail him',
        'at line 9 steps away',
        'Henry V. 3 men',
        'canto twenty-six, line ninety',
        '12/165',
        '12–165',
        'XII–165',
        'drove north on I-95',
        'Inferno XXVI, XC',
        `${ODYSSEY} 12, ix`,
    ])('passes, an accepted miss: %s', (text) => {
        expect(citationIn(text)).toBeNull();
    });

    it('the count and measure words are a closed list of plural count nouns and units, each a whole word after the number', () => {
        expect(COUNT_AND_MEASURE_WORDS).toEqual(expect.arrayContaining(['years', 'days', 'hours', 'minutes', 'seconds', 'weeks', 'months', 'lines', 'words', 'pages', 'men', 'women', 'people', 'children', 'miles', 'feet', 'inches', 'yards', 'metres', 'meters', 'kilometres', 'kilometers', 'km', 'steps', 'times']));
        // A plural ends in "s", or is one of the irregular plurals and unit abbreviations named here: no singular, no adverb.
        const unmarked = new Set(['feet', 'men', 'women', 'people', 'children', 'mm', 'cm', 'km']);
        for (const word of COUNT_AND_MEASURE_WORDS) expect([word, word.endsWith('s') || unmarked.has(word)]).toEqual([word, true]);
        // Each word that follows a real line number in prose leaves the citation: adverbs, adjectives and singulars.
        for (const word of ['more', 'over', 'again', 'apart', 'long', 'deep', 'wide', 'high', 'slowly', 'time', 'step', 'word', 'line', 'year', 'day', 'hour', 'man', 'mile', 'foot', 'metre']) {
            expect([word, COUNT_AND_MEASURE_WORDS.includes(word)]).toEqual([word, false]);
            expect([word, citationIn(`line 12 ${word}`)]).toEqual([word, 'LINE_NUMBER']);
            expect([word, citationIn(`verse 12 ${word}`)]).toEqual([word, 'VERSE']);
            expect([word, citationIn(`Homer XII, 12 ${word}`)]).toEqual([word, 'ROMAN_LINE']);
        }
        for (const word of COUNT_AND_MEASURE_WORDS) {
            expect([word, citationIn(`line 12 ${word}`)]).toEqual([word, null]);
            expect([word, citationIn(`verse 12 ${word}`)]).toEqual([word, null]);
            // A word that only begins with one is no count.
            expect([word, citationIn(`line 12 ${word}x`)]).toEqual([word, 'LINE_NUMBER']);
            // It completes a regnal number's shape after a name, and is needed for it.
            expect([word, citationIn(`Louis XIV, 12 ${word}`)]).toEqual([word, null]);
        }
    });

    it('asks the shapes in the order the module lists them', () => {
        expect(GLOSS_CITATION_SHAPES).toEqual(['ODYSSEY_LINE', 'LINE_SOURCE', 'CANTO_LINE', 'UNIT_KEY', 'BARE_BOOK_LINE', 'PARAGRAPH', 'LINE_NUMBER', 'VERSE', 'BOOK_LINE', 'COLON_PAIR', 'ROMAN_LINE', 'ODYSSEY_SPACED', 'CANTO_SPACED']);
        expect(citationIn('od.9.1, at line 4')).toBe('UNIT_KEY');
        expect(citationIn(`${OD}. 9.1, at line 4 and ¶ 2`)).toBe('ODYSSEY_LINE');
        expect(citationIn('Inf. 3.1, line 4')).toBe('CANTO_LINE');
        expect(citationIn('¶ 2, line 4')).toBe('PARAGRAPH');
        expect(citationIn('line 4, verse 5')).toBe('LINE_NUMBER');
        expect(citationIn('book 12, 165 and 12:165')).toBe('BOOK_LINE');
    });

    it('the gloss shapes are the gloss’s alone: neither of the guard’s rules reads them', () => {
        for (const text of ['verse 165', '(12:165)', '(XII.165)', 'book 12, 165', `${OD}. XII 165`, `${OD}. XII.clxv`, `${ODYSSEY} XII, ix`]) {
            expect([text, lineCitationProblem(text), stringLineCitation(text)]).toEqual([text, null, null]);
        }
    });
});

describe('the guard’s two rules, from the same module', () => {
    it('the words rule refuses a book-and-line citation and the words of the source of the numbering, the editor included', () => {
        expect(lineCitationProblem(`${OD}. 12.14`)).toBe('ODYSSEY_LINE');
        expect(lineCitationProblem(`${OD}12.14`)).toBe('ODYSSEY_LINE');
        expect(lineCitationProblem(`${ODYSSEY} xi.23`)).toBe('ODYSSEY_LINE');
        // A numeral written straight after the name is the book, of either case, in the words rule and the strings rule alike.
        expect(lineCitationProblem(`${OD}XII.165`)).toBe('ODYSSEY_LINE');
        expect(stringLineCitation(`${OD}XII.165`)).toEqual({ kind: 'ODYSSEY_LINE' });
        expect(lineCitationProblem(`${OD}xii.165`)).toBe('ODYSSEY_LINE');
        expect(stringLineCitation(`${ODYSSEY}xii, 165`)).toEqual({ kind: 'ODYSSEY_LINE' });
        expect(lineCitationProblem(`${OD}12.165`)).toBe('ODYSSEY_LINE');
        // A name that begins with the letters is no citation: Od is read as a whole word.
        expect(lineCitationProblem('Odil, 3 apples')).toBeNull();
        expect(stringLineCitation('Odil.3')).toBeNull();
        expect(lineCitationProblem(`the ${SOURCE_WORDS}`)).toBe('LINE_SOURCE_WORD');
        expect(lineCitationProblem(`${EDITOR}'s text`)).toBe('LINE_SOURCE_WORD');
        expect(lineCitationProblem('od.12.14.song')).toBeNull();
        // The key form stays the strings rule's own exemption in a file; only a gloss refuses it.
        expect(stringLineCitation('od.12.14.song')).toBeNull();
    });

    it('both rules read a dash or a slash before a line no book has, and leave a range of books alone; both read the text folded', () => {
        for (const text of [`${ODYSSEY} 12/165`, `${ODYSSEY} 12–165`, `${OD}. 12-165`, `${OD}. 9—105`, `${ODYSSEY} ${'１２'}.${'１６５'}`, `${OD}. １２, 165`]) {
            expect([text, lineCitationProblem(text), stringLineCitation(text)]).toEqual([text, 'ODYSSEY_LINE', { kind: 'ODYSSEY_LINE' }]);
        }
        // A dash or a slash before a line some book has is a range of books in a file ("Od. 9–12 is a frame"): an
        // accepted miss there, refused in a gloss.
        for (const text of [`${OD}. 9–12 is a frame`, `${ODYSSEY} 10–12 and 24`, `${ODYSSEY} 12/14`, `${OD}. 1–24`]) {
            expect([text, lineCitationProblem(text), stringLineCitation(text), citationIn(text)]).toEqual([text, null, null, 'ODYSSEY_LINE']);
        }
    });

    it('the strings rule refuses a bare pair that may be a book and a line, and lets the plainly other ones through', () => {
        expect(stringLineCitation('9.123')).toEqual({ kind: 'BARE_BOOK_LINE', number: '9.123' });
        for (const plain of ['8.3', '8.1–8.5', '1.2.3', '0.5', '40.2', 'inf.3.1', 'Inf. 5.121']) expect(stringLineCitation(plain)).toBeNull();
    });
});
