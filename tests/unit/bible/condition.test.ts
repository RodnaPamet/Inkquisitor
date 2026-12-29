/**
 * What a condition is (12.3, D74): its shapes and bounds, each refused by its own code; what an atom may name; how it reads
 * with the names as they stand; what is broken, unlinked and not decided; and the one text it is stored and compared by.
 * Pure, with the real kind table.
 */
import {
    brokenAtoms,
    canonicalCondition,
    conditionReferenceRefusal,
    conditionSentence,
    notDecided,
    openersOf,
    parseCondition,
    unlinkedAtoms,
    type Condition,
    type ConditionAtom,
} from '@/lib/bible/condition';
import { decodeFieldValue, encodeFieldValue, sameFieldValue } from '@/lib/bible/field-values';

const has = (id: string, atLeast = 1): ConditionAtom => ({ is: 'HAS', id, atLeast });
const NAMES = new Map([
    ['hook', 'Grapple Hook'],
    ['lamp', 'Lamp'],
    ['rope', 'Rope'],
    ['coin', 'Coin'],
    ['heist', 'The Heist'],
    ['quarry', 'Quarry'],
]);
const KINDS = new Map([
    ['hook', 'ABILITY'],
    ['lamp', 'ITEM'],
    ['rope', 'ITEM'],
    ['coin', 'RESOURCE'],
    ['heist', 'QUEST'],
    ['quarry', 'LEVEL'],
]);
const hookOrBoth: Condition = { any: [has('hook'), { all: [has('lamp'), has('rope')] }] };
const reasonOf = (input: unknown) => {
    const r = parseCondition(input);
    return r.ok ? null : r.reason;
};

describe('shapes and bounds', () => {
    it('one entry, a list, and a list within a list are conditions', () => {
        for (const c of [has('lamp'), { all: [has('lamp')] }, hookOrBoth]) expect(reasonOf(c)).toBeNull();
    });

    it.each([
        ['nothing', null],
        ['text', 'the lamp'],
        ['a list of its own', [has('lamp')]],
        ['an empty list', { all: [] }],
        ['both joins at once', { all: [has('lamp')], any: [has('rope')] }],
        ['a join it does not know', { not: [has('lamp')] }],
        ['an entry with a member too many', { ...has('lamp'), name: 'Lamp' }],
        ['an entry with none to say how many', { is: 'HAS', id: 'lamp' }],
        ['none of it', has('lamp', 0)],
        ['half of it', has('lamp', 1.5)],
        ['a question it does not know', { is: 'KNOWS', id: 'lamp', atLeast: 1 }],
    ])('%s is refused CONDITION_SHAPE', (_label, input) => {
        expect(reasonOf(input)).toBe('CONDITION_SHAPE');
    });

    it('three deep is held, four deep is not', () => {
        expect(reasonOf({ all: [{ any: [has('lamp')] }] })).toBeNull();
        expect(reasonOf({ all: [{ any: [{ all: [has('lamp')] }] }] })).toBe('CONDITION_TOO_DEEP');
        // Depth is asked before anything is descended into, so a hostile tree is refused, never walked.
        let deep: unknown = has('lamp');
        for (let i = 0; i < 50_000; i++) deep = { all: [deep] };
        expect(reasonOf(deep)).toBe('CONDITION_TOO_DEEP');
    });

    it('sixteen entries are held, seventeen are not; eight to a list, not nine', () => {
        const list = (n: number, from = 0) => Array.from({ length: n }, (_, i) => has(`e${from + i}`));
        expect(reasonOf({ all: [{ any: list(8) }, { any: list(8, 8) }] })).toBeNull();
        expect(reasonOf({ all: [{ any: list(8) }, { any: list(8, 8) }, has('one-more')] })).toBe('CONDITION_TOO_MANY');
        expect(reasonOf({ all: list(9) })).toBe('CONDITION_TOO_MANY');
    });
});

describe('what an entry in it may be', () => {
    const refusal = (c: Condition, held: Condition[] = []) => conditionReferenceRefusal(c, (id) => KINDS.get(id), held);

    it('had: an item, an ability or a resource; finished: a quest; reached: a level', () => {
        expect(refusal({ all: [has('lamp'), has('hook'), has('coin'), { is: 'DONE', id: 'heist', atLeast: 1 }, { is: 'REACHED', id: 'quarry', atLeast: 1 }] })).toBeNull();
        expect(refusal(has('quarry'))).toBe('CONDITION_KIND');
        expect(refusal({ is: 'DONE', id: 'lamp', atLeast: 1 })).toBe('CONDITION_KIND');
        expect(refusal({ is: 'REACHED', id: 'heist', atLeast: 1 })).toBe('CONDITION_KIND');
    });

    it('several of one only where a player can hold several: a resource or an item, never an ability, a quest or a level', () => {
        expect(refusal({ all: [has('coin', 50), has('lamp', 2)] })).toBeNull();
        expect(refusal(has('hook', 2))).toBe('CONDITION_KIND');
        expect(refusal({ is: 'DONE', id: 'heist', atLeast: 2 })).toBe('CONDITION_KIND');
    });

    it('an entry that is not in the project is unknown, unless the field already held that very part', () => {
        expect(refusal(has('gone'))).toBe('CONDITION_UNKNOWN_ELEMENT');
        expect(refusal({ all: [has('gone'), has('lamp')] }, [has('gone')])).toBeNull();
        expect(refusal(has('gone', 2), [has('gone')])).toBe('CONDITION_UNKNOWN_ELEMENT');
    });
});

describe('how it reads', () => {
    it('one way only, with the names as they stand', () => {
        expect(conditionSentence(hookOrBoth, NAMES)).toBe('Grapple Hook, or both Lamp and Rope');
        expect(conditionSentence(has('lamp'), NAMES)).toBe('Lamp');
        expect(conditionSentence({ all: [has('lamp'), has('rope')] }, NAMES)).toBe('Lamp and Rope');
        expect(conditionSentence(hookOrBoth, new Map(NAMES).set('hook', 'Iron Hook'))).toBe('Iron Hook, or both Lamp and Rope');
        // "a and (b or c)" and "(a and b) or c" never share a sentence.
        const one = conditionSentence({ all: [has('hook'), { any: [has('lamp'), has('rope')] }] }, NAMES);
        const two = conditionSentence({ any: [{ all: [has('hook'), has('lamp')] }, has('rope')] }, NAMES);
        expect(new Set([one, two]).size).toBe(2);
        expect(one).toContain('either Lamp or Rope');
    });

    it('says how many, and what is asked of a quest and a level', () => {
        expect(conditionSentence(has('coin', 50), NAMES)).toContain('50');
        expect(conditionSentence({ is: 'DONE', id: 'heist', atLeast: 1 }, NAMES)).toContain('The Heist');
        expect(conditionSentence({ is: 'REACHED', id: 'quarry', atLeast: 1 }, NAMES)).not.toBe(conditionSentence({ is: 'DONE', id: 'quarry', atLeast: 1 }, NAMES));
    });

    it('an entry that was deleted is said as such, never by its id', () => {
        const names = new Map(NAMES);
        names.delete('lamp');
        expect(conditionSentence(hookOrBoth, names)).toBe('Grapple Hook, or both something that was deleted and Rope');
        // Broken as a whole, though its other branch names what stands: nothing here calls it open.
        expect(brokenAtoms(hookOrBoth, names)).toEqual([has('lamp')]);
        expect(brokenAtoms(hookOrBoth, NAMES)).toEqual([]);
    });
});

describe('beside the links', () => {
    it('reads what opens an entry from either way a link is written, and nothing else as an opener', () => {
        const link = (type: string, fromElementId: string, toElementId: string) => ({ type, fromElementId, toElementId });
        const links = [link('opens', 'hook', 'quarry'), link('opened_by', 'quarry', 'heist'), link('requires', 'quarry', 'lamp'), link('opens', 'quarry', 'rope'), link('related_to', 'coin', 'quarry')];
        expect([...openersOf('quarry', links)].sort()).toEqual(['heist', 'hook', 'lamp']);
    });

    it('names each entry with no link, and says "not decided" only over several links and no condition', () => {
        expect(unlinkedAtoms(hookOrBoth, new Set(['hook'])).map((a) => a.id)).toEqual(['lamp', 'rope']);
        expect(notDecided(null, new Set(['hook', 'lamp']))).toBe(true);
        expect(notDecided(null, new Set(['hook']))).toBe(false);
        expect(notDecided(has('hook'), new Set(['hook', 'lamp']))).toBe(false);
    });
});

describe('the stored text', () => {
    it('is one text whatever order the members came in, and a condition is equal to itself', () => {
        const shuffled = { any: [{ atLeast: 1, is: 'HAS', id: 'hook' }, { all: [{ id: 'lamp', atLeast: 1, is: 'HAS' }, has('rope')] }] } as Condition;
        expect(canonicalCondition(shuffled)).toBe(canonicalCondition(hookOrBoth));
        expect(sameFieldValue(shuffled, hookOrBoth)).toBe(true);
        // The author's order of a list is kept, so it is part of the value.
        expect(sameFieldValue({ all: [has('lamp'), has('rope')] }, { all: [has('rope'), has('lamp')] })).toBe(false);
        expect(decodeFieldValue(encodeFieldValue(hookOrBoth))).toEqual(hookOrBoth);
        expect(encodeFieldValue(decodeFieldValue(encodeFieldValue(shuffled)))).toBe(canonicalCondition(hookOrBoth));
    });
});
