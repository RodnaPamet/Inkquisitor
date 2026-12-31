/**
 * The game's reconcile reads a figure, a join and a player's words from the answers by code (12.5,
 * `src/lib/enrichment/typed-values.ts`): never a figure the author hedged, took back or gave in another unit.
 */
import { figuresIn, figureVerdict, joinStated, verbatimIn } from '@/lib/enrichment/typed-values';

describe('figuresIn', () => {
    it('reads digits and words, a hyphenated number and a compound one', () => {
        expect(figuresIn('It takes 12 minutes.').map((f) => [f.value, f.unit, f.hedged])).toEqual([[12, 'minute', false]]);
        expect(figuresIn('Twenty-five seconds.').map((f) => f.value)).toEqual([25]);
        expect(figuresIn('A hundred and twenty metres long.').map((f) => [f.value, f.unit])).toEqual([[120, 'metre']]);
        expect(figuresIn('2.5 seconds').map((f) => f.value)).toEqual([2.5]);
        expect(figuresIn('1,200 coins').map((f) => f.value)).toEqual([1200]);
        expect(figuresIn('Two thousand five hundred points.').map((f) => f.value)).toEqual([2500]);
        expect(figuresIn('Ninety-nine.').map((f) => f.value)).toEqual([99]);
    });

    it('two numbers in words are two figures, never their sum', () => {
        expect(figuresIn('three and four').map((f) => f.value)).toEqual([3, 4]);
        expect(figuresIn('Levels three four.').map((f) => [f.value, f.hedged])).toEqual([
            [3, true],
            [4, true],
        ]);
        expect(figuresIn('five twenty').map((f) => f.value)).toEqual([5, 20]);
        expect(figureVerdict(7, 'count', ['three and four'])).toBe('NUMBER_NOT_STATED');
    });

    it('a hedge before or after, two side by side, and a range are hedged', () => {
        for (const text of ['About three minutes', 'roughly 40 metres', 'five seconds or so', 'twenty-ish minutes', 'three or four minutes', '3-4 seconds', 'three to four minutes', 'up to ten metres', 'Twelve minutes, maybe more.', 'Around forty, I think.', 'Forty, I think.', 'I guess twelve.', 'Thirty seconds, more or less.']) {
            expect([text, figuresIn(text).every((f) => f.hedged)]).toEqual([text, true]);
        }
        expect(figuresIn('at least five keys').map((f) => [f.hedged, f.leastOnly])).toEqual([[true, true]]);
    });

    it('a correction takes back what came before it when a figure follows; a bare “No” takes it back alone', () => {
        expect(figuresIn('Three. No, four.').map((f) => [f.value, f.takenBack])).toEqual([
            [3, true],
            [4, false],
        ]);
        expect(figuresIn('Ten metres, actually twelve.').map((f) => [f.value, f.takenBack])).toEqual([
            [10, true],
            [12, false],
        ]);
        // "No more than five" is a bound, never a correction; "No checkpoints" corrects nothing.
        expect(figuresIn('No more than five.').map((f) => f.takenBack)).toEqual([false]);
        expect(figuresIn('Five lives. No checkpoints.').map((f) => f.takenBack)).toEqual([false]);
        // A bare "No" after a figure takes it back with nothing in its place: "Four. No." states nothing.
        expect(figuresIn('Four. No.').map((f) => f.takenBack)).toEqual([true]);
        expect(figuresIn('Five, no?').map((f) => f.takenBack)).toEqual([true]);
        expect(figuresIn('No. The level has three exits.').map((f) => f.takenBack)).toEqual([false]);
    });

    it('a figure its own clause denies is not stated, and one asked with a question mark is hedged', () => {
        expect(figuresIn('Five, not ten.').map((f) => [f.value, f.hedged])).toEqual([
            [5, false],
            [10, true],
        ]);
        for (const text of ['Never five.', 'It can’t be three.', 'Instead of five.', 'Not twelve.', 'Three?', 'I’m not sure, three?']) {
            expect([text, figuresIn(text).every((f) => f.hedged)]).toEqual([text, true]);
        }
        // A need is no denial: "without three keys" states three.
        expect(figuresIn('You can’t open it without three keys.').map((f) => [f.value, f.hedged])).toEqual([[3, false]]);
        expect(figureVerdict(10, 'count', ['Five, not ten.'])).toBe('NUMBER_NOT_STATED');
        expect(figureVerdict(5, 'count', ['Five, not ten.'])).toBe('STATED');
    });

    it('a minus is the number’s sign, never dropped', () => {
        expect(figuresIn('-5 degrees').map((f) => f.value)).toEqual([-5]);
        expect(figuresIn('minus five points').map((f) => f.value)).toEqual([-5]);
        expect(figuresIn('negative 10').map((f) => f.value)).toEqual([-10]);
        expect(figuresIn('\u22123 seconds').map((f) => f.value)).toEqual([-3]);
        // A dash between two figures is a range, and one after a word is no sign.
        expect(figuresIn('3-4 seconds').map((f) => [f.value, f.hedged])).toEqual([
            [3, true],
            [4, true],
        ]);
        expect(figuresIn('level x-5').map((f) => f.value)).toEqual([5]);
        expect(figureVerdict(5, 'point', ['It costs -5 points.'])).toBe('NUMBER_NOT_STATED');
        expect(figureVerdict(5, 'point', ['Minus five points.'])).toBe('NUMBER_NOT_STATED');
    });
});

describe('figureVerdict', () => {
    it('“About three, maybe four” states neither; “Three. No, four.” states four alone', () => {
        expect(figureVerdict(3, 'minute', ['About three, maybe four.'])).toBe('NUMBER_NOT_STATED');
        expect(figureVerdict(4, 'minute', ['About three, maybe four.'])).toBe('NUMBER_NOT_STATED');
        expect(figureVerdict(4, 'minute', ['Three. No, four.'])).toBe('STATED');
        expect(figureVerdict(3, 'minute', ['Three. No, four.'])).toBe('NUMBER_NOT_STATED');
    });

    it('“Half a minute” for seconds is refused whichever figure is proposed', () => {
        expect(figureVerdict(30, 'second', ['Half a minute.'])).toBe('UNIT_NOT_STATED');
        expect(figureVerdict(0.5, 'second', ['Half a minute.'])).toBe('UNIT_NOT_STATED');
        // Centimetres are no unit a field keeps: thirty of them is no figure in metres.
        expect(figureVerdict(30, 'metre', ['Thirty centimetres.'])).toBe('UNIT_NOT_STATED');
        expect(figureVerdict(30, 'metre', ['Thirty metres.'])).toBe('STATED');
    });

    it('a bare figure counts for the field it was asked about; "at least" only for a condition’s count', () => {
        expect(figureVerdict(12, 'minute', ['Twelve.'])).toBe('STATED');
        expect(figureVerdict(5, 'count', ['You need at least five.'])).toBe('NUMBER_NOT_STATED');
        expect(figureVerdict(5, 'count', ['You need at least five.'], { atLeast: true })).toBe('STATED');
    });
});

describe('joinStated', () => {
    it('either / any / whichever is any; both / all / every is all; a plain or and and decide only alone', () => {
        expect(joinStated('any', ['Either the hook or the double jump.'])).toBe(true);
        expect(joinStated('all', ['Either the hook or the double jump.'])).toBe(false);
        expect(joinStated('all', ['You need both.'])).toBe(true);
        expect(joinStated('any', ['You need both.'])).toBe(false);
        expect(joinStated('any', ['The hook or the jump.'])).toBe(true);
        expect(joinStated('all', ['The hook and the jump.'])).toBe(true);
        expect(joinStated('all', ['The hook.'])).toBe(false);
        // Both weak words: neither join is said, whichever the model picked.
        expect(joinStated('all', ['The hook or the jump, and then the door opens.'])).toBe(false);
        expect(joinStated('any', ['The hook or the jump, and then the door opens.'])).toBe(false);
    });

    it('a strong word the answer denies says nothing of its side', () => {
        const both = ['You need the key and the hook; without any of them it stays shut.'];
        expect(joinStated('all', both)).toBe(true);
        expect(joinStated('any', both)).toBe(false);
        expect(joinStated('any', ['You don’t need all of them: any one will do.'])).toBe(true);
        expect(joinStated('all', ['You don’t need all of them: any one will do.'])).toBe(false);
        expect(joinStated('any', ['Not either of them alone.'])).toBe(false);
    });
});

describe('verbatimIn', () => {
    it('the very words, case kept, at a word’s edges, quotation marks aside', () => {
        expect(verbatimIn('Gull Cliffs, Low Tide', 'It says “Gull Cliffs, Low Tide”.')).toBe(true);
        expect(verbatimIn('Gull Cliffs, Low Tide.', 'It says "Gull Cliffs, Low Tide"')).toBe(true);
        expect(verbatimIn('gull cliffs', 'It says Gull Cliffs.')).toBe(false);
        expect(verbatimIn('Cliff', 'It says Gull Cliffs.')).toBe(false);
        expect(verbatimIn('Don’t Look Down', 'The sign reads ‘Don’t Look Down’.')).toBe(true);
        expect(verbatimIn('', 'anything')).toBe(false);
    });

    it('a line the author only hedged, asked about or would not give yet is not theirs (owner, 2026-12-31)', () => {
        expect(verbatimIn('Ember', 'I have not decided; maybe something like Ember.')).toBe(false);
        expect(verbatimIn('Ember', 'Ember, perhaps.')).toBe(false);
        expect(verbatimIn('Ember', 'Ember? I am not sure.')).toBe(false);
        expect(verbatimIn('Ember', 'Should it be Ember?')).toBe(false);
        expect(verbatimIn('name', 'I do not want to name it yet.')).toBe(false);
        expect(verbatimIn('The Vault', 'Call it The Vault for now.')).toBe(false);
        expect(verbatimIn('Ember', 'I don’t want Ember.')).toBe(false);
        // another sentence's hedge is not this one's, and a hedge or a question mark in the line itself is the line's
        expect(verbatimIn('Ember', 'Maybe I will change the rest. The lantern is called Ember.')).toBe(true);
        expect(verbatimIn('Maybe Tomorrow', 'The shop sign says "Maybe Tomorrow".')).toBe(true);
        expect(verbatimIn('Who Goes There?', 'The guard asks "Who Goes There?"')).toBe(true);
        expect(verbatimIn('Ember', 'MAYBE Ember')).toBe(false);
    });

    it('the hedge read is counted once over the answer, however often the line appears', () => {
        const many = `${'Ember, '.repeat(20_000)}maybe.`;
        expect(verbatimIn('Ember', many)).toBe(false);
        expect(verbatimIn('Ember', `${'Ember. '.repeat(20_000)}`)).toBe(true);
    });

    it('a long run of quotation marks or of stops is read through, the marks dropped on both sides alike', () => {
        const run = '’'.repeat(20_000);
        expect(verbatimIn(`a${run}b`, `x a${run}b`)).toBe(true);
        expect(verbatimIn(`a${run}b`, 'x ab')).toBe(true);
        expect(verbatimIn('.'.repeat(20_000), 'nothing')).toBe(false);
    });
});
