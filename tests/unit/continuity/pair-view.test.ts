/** What a reader is told about a pair (reasoning roadmap I4.1, KC2): its times, whether they settle it, and why it was paired. */
import { PAIR_WORDS_MAX, pairWhy, storyMoments, timeDoubtOf } from '@/lib/continuity/pair-view';
import { CLOCK_ELEMENTS_MAX } from '@/lib/continuity/vocabulary';

const PLACED = [
    { id: 'b1', kind: 'PLOT_BEAT', name: 'The wedding', orderRank: 'a' },
    { id: 'b2', kind: 'PLOT_BEAT', name: 'The flood', orderRank: 'b' },
    { id: 'e1', kind: 'TIMELINE_EVENT', name: 'The siege', orderRank: 'a' },
    { id: 'x', kind: 'PLOT_BEAT', name: 'Not placed', orderRank: null },
];
const at = (storyTimeFrom: string | null, ownerElementId: string | null = null, storyTimeTo: string | null = null) => ({ storyTimeFrom, storyTimeTo, ownerElementId });

describe('when a fact holds', () => {
    const { momentOf } = storyMoments(PLACED);
    it('is its stated time, and its place in its own order: the entry it was read from, or the one its time names', () => {
        expect(momentOf(at(null, 'b2'))).toEqual({ storyTimeFrom: null, storyTimeTo: null, at: { elementId: 'b2', elementName: 'The flood', order: 'PLOT_BEAT', position: 2 } });
        expect(momentOf(at('the siege')).at).toEqual({ elementId: 'e1', elementName: 'The siege', order: 'TIMELINE_EVENT', position: 1 });
        expect(momentOf(at('midsummer'))).toEqual({ storyTimeFrom: 'midsummer', storyTimeTo: null, at: null });
        expect(momentOf(at(null, 'x')).at).toBeNull();
    });
    it('knows no place in a book with more placed entries than the check’s own clock reads', () => {
        const many = Array.from({ length: CLOCK_ELEMENTS_MAX + 1 }, (_, i) => ({ id: `b${i}`, kind: 'PLOT_BEAT', name: `Beat ${i}`, orderRank: `r${i}` }));
        expect(storyMoments(many).momentOf(at(null, 'b1')).at).toBeNull();
    });
});

it.each([
    ['neither says', at(null), at(' '), 'NO_TIME'],
    ['one says', at('midsummer'), at(null), 'ONE_TIME'],
    ['one is placed, the other says nothing', at(null, 'b1'), at(null), 'ONE_TIME'],
    ['a beat and an event', at(null, 'b1'), at(null, 'e1'), 'NOT_COMPARABLE'],
    ['a beat and a time no entry names', at(null, 'b1'), at('midsummer'), 'NOT_COMPARABLE'],
    ['two different stated times', at('midsummer'), at('the thaw'), 'NOT_COMPARABLE'],
    ['the same stated time', at('Midsummer'), at('midsummer'), null],
    ['two beats, the same or not', at(null, 'b1'), at(null, 'b2'), null],
] as const)('the times of a pair where %s', (_name, a, b, doubt) => {
    const { clock } = storyMoments(PLACED);
    expect([timeDoubtOf(a, b, clock), timeDoubtOf(b, a, clock)]).toEqual([doubt, doubt]);
});

describe('why a pair was read together', () => {
    const fact = (predicate: string, statement: string, subjectName = 'Ada Locke') => ({ predicate, statement, subjectName });
    it('is what each says of its subject, and the words both use, never the subject’s own name', () => {
        expect(pairWhy(fact('EVENT', 'Ada throws the brass keys into the sea.'), fact('POSSESSION', 'Ada hides the Brass key in the well.'))).toEqual({ predicates: ['EVENT', 'POSSESSION'], words: ['brass', 'keys'] });
    });
    it('reads any language as it is written', () => {
        expect(pairWhy(fact('EVENT', 'Ада хвърля медния ключ в морето.', 'Ада'), fact('POSSESSION', 'Ада крие медния ключ в кладенеца.', 'Ада')).words).toEqual(['медния', 'ключ', 'в']);
    });
    it('names no more than its bound, and none when nothing is shared', () => {
        const words = 'amber bronze copper dusk ember frost gale'.split(' ').join(' ');
        expect(pairWhy(fact('OTHER', words), fact('OTHER', words)).words).toHaveLength(PAIR_WORDS_MAX);
        expect(pairWhy(fact('AGE', 'Ada is thirty.'), fact('AGE', 'Ada turned forty.')).words).toEqual([]);
    });
});
