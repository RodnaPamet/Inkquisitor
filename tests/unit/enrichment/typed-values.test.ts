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

    it('a correction takes back what came before it, and only when a figure follows', () => {
        expect(figuresIn('Three. No, four.').map((f) => [f.value, f.takenBack])).toEqual([
            [3, true],
            [4, false],
        ]);
        expect(figuresIn('Ten metres, actually twelve.').map((f) => [f.value, f.takenBack])).toEqual([
            [10, true],
            [12, false],
        ]);
        // "No more than five" is a bound, never a correction; a trailing "no" takes nothing back.
        expect(figuresIn('No more than five.').map((f) => f.takenBack)).toEqual([false]);
        expect(figuresIn('Four. No.').map((f) => f.takenBack)).toEqual([false]);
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

    it('a long run of quotation marks or of stops is read through, the marks dropped on both sides alike', () => {
        const run = '’'.repeat(20_000);
        expect(verbatimIn(`a${run}b`, `x a${run}b`)).toBe(true);
        expect(verbatimIn(`a${run}b`, 'x ab')).toBe(true);
        expect(verbatimIn('.'.repeat(20_000), 'nothing')).toBe(false);
    });
});
