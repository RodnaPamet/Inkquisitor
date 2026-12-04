/**
 * The 5.H-b retune (roadmap 5.H item 3; issue #73 items 1 and 4): each narrowing beside the true finding it must
 * keep. Every case here is a kind of note the usefulness sample (`usefulness.test.ts`) found not useful, so each
 * expectation fails if its retune is undone — and the kept finding beside it fails if a retune is made broader.
 */
import { check, hits } from '../../helpers/prose-checks';
import { speechRanges } from '@/lib/prose-checks/dialogue';
import { similarity } from '@/lib/prose-checks/similar-names';

const third = { check_tense: 'past', check_person: 'third_limited', quote_marks: 'double', tag_punctuation: 'inside' } as const;

describe('filter words: senses, and thought only before the thought', () => {
    it('keeps a perception, and wondering or realising the thing itself', () => {
        expect(hits(check('She saw the door open. He wondered if it would hold. She realised the door was open.', { sheet: third }), 'filter-words')).toEqual(['saw', 'wondered', 'realised']);
    });
    it('leaves knowing, thinking, seeming, a belief that was felt, and wondering at', () => {
        expect(hits(check('He knew nothing. She thought him rude. It seemed late. She felt that he was wrong. He felt as if he could fly. She wondered at the view.', { sheet: third }), 'filter-words')).toEqual([]);
    });
});

describe('tense slips: a slip, not a narrator’s present, a general statement or a passage', () => {
    it('keeps a third-person slip, an action verb after "they", and a slip in an otherwise past paragraph', () => {
        expect(hits(check('She walked in. She sits down. They walk to the river. He was cold and had no coat.', { sheet: third }), 'tense-slip')).toEqual(['sits', 'walk']);
    });
    it('reads nothing in a first-person narration', () => {
        expect(hits(check('I walked in. I sit down. She walks away.', { sheet: { ...third, check_person: 'first' } }), 'tense-slip')).toEqual([]);
    });
    it('leaves the present after a subordinator, and a general statement', () => {
        expect(hits(check('She would wait till they come. It is a truth everyone knew. They say the sea was cold.', { sheet: third }), 'tense-slip')).toEqual([]);
    });
    it('leaves a paragraph written in the present (a letter, a journal)', () => {
        const letter = '<p>She read the letter.</p><p>He has a ship and he is ready. She is well and he does not know. It is late.</p>';
        expect(hits(check(letter, { sheet: third }), 'tense-slip')).toEqual([]);
    });
});

describe('person slips: not in the narrator’s parenthesised aside', () => {
    it('keeps a first-person word in third-person narration, leaves one in parentheses', () => {
        expect(hits(check('She left my house. (As you might guess, I will tell you why.) The door shut.', { sheet: third }), 'person-slip')).toEqual(['my']);
    });
});

describe('intensifiers: never understatement, the adjective "very", an idiom or capitals', () => {
    it('keeps an intensifier before an adjective', () => {
        expect(hits(check('It was very cold. She was quite disconcerted.', { sheet: third }), 'intensifiers')).toEqual(['very', 'quite']);
    });
    it('leaves "not very", "very well", "very little", "the very edge", "quite a", "quite as" and VERY', () => {
        const text = 'It was not very pleasant. Very well, she said nothing. She had very little. It stood on the very edge. He took quite a fancy. It was quite as safe. It had a VERY long nose.';
        expect(hits(check(text, { sheet: third }), 'intensifiers')).toEqual([]);
    });
});

describe('wordy phrases and clichés: circumlocutions and figures, not idiom or the literal', () => {
    it('keeps "in order to", leaves "as to" and "on the other hand"', () => {
        expect(hits(check('She left in order to rest. As to the dog, it slept. On the other hand, the cat woke.', { sheet: third }), 'wordy')).toEqual(['in order to']);
    });
    it('keeps a stock figure, leaves a short prepositional phrase that is usually literal', () => {
        const out = check('He slept like a log. The man dealt him a blow on the nose.', { sheet: third });
        expect(hits(out, 'cliches')).toEqual(['slept like a log']);
    });
});

describe('repeated openers: not an article', () => {
    it('keeps three sentences opening with "He", leaves three with "The"', () => {
        expect(hits(check('He ran. He fell. He rose. The sea rose. The wind fell. The night came.', { sheet: third }), 'repeated-openers')).toEqual(['He']);
    });
});

describe('similar names: a reader hears the vowel', () => {
    it('Pike and Buck do not sound alike; Catherine and Kathryn do', () => {
        expect(similarity('pike', 'buck')).toBeNull();
        expect(similarity('catherine', 'kathryn')).toBe('SOUNDS_ALIKE');
    });
});

describe('spelling variants: never a name', () => {
    it('keeps a word in the other variety, leaves a capitalised name inside a sentence', () => {
        expect(hits(check('They met on Center Street near the center of town.', { sheet: { check_spelling: 'british' } }), 'spelling-variant')).toEqual(['center']);
    });
});

describe('speech-tag commas: a tag holds a speech verb (issue #73 item 2: a capitalised tag is not read)', () => {
    it('flags "Fine", she said under an inside sheet, and leaves "Fine", I said (the sample held no such case, so no widening)', () => {
        const out = check('<p>"Fine", she said.</p><p>"Fine", I said.</p><p>"Fine", Wren said.</p>', { sheet: third });
        expect(hits(out, 'dialogue-tag-punctuation')).toEqual(['",']);
    });
    it('leaves a quoted label with no speech verb after it', () => {
        expect(hits(check('<p>The jar read "Orange Marmalade", but it was empty.</p>', { sheet: third }), 'dialogue-tag-punctuation')).toEqual([]);
    });
});

describe('the inclusive-language check (issue #73 item 1): slurs and loaded terms only', () => {
    it('never flags a relation, a sex, a title or a word the packages call condescending', () => {
        const out = check('Her husband and his wife waited. The man was just tired. Mrs. Reed was simply late, of course.', { alex: true, sheet: third });
        expect(hits(out, 'inclusive-language')).toEqual([]);
    });
    it('still flags a slur in narration', () => {
        expect(hits(check('The eskimo spoke.', { alex: true, sheet: third }), 'inclusive-language')).toEqual(['eskimo']);
    });
});

describe('the dialogue detector, 5.H-b', () => {
    const speech = (text: string, style: Parameters<typeof speechRanges>[1]) => speechRanges(text, style).map((r) => text.slice(r.start, r.end));
    it('a straight single mark opens before a dash or a double mark', () => {
        expect(speech("'—so long as I get there,' she said.", 'single')).toEqual(["'—so long as I get there,'"]);
        expect(speech(`'"Miss Alice! Come here," the nurse says,' she said.`, 'single')).toEqual([`'"Miss Alice! Come here," the nurse says,'`]);
    });
    it('a single-mark book reads double marks as quotation too', () => {
        expect(speech('She sang "Twinkle, twinkle, little bat" and stopped.', 'single')).toEqual(['"Twinkle, twinkle, little bat"']);
    });
    it('a paragraph that closes speech it never opened is speech to that mark', () => {
        expect(speech("Oh dear, what nonsense I'm talking!' she cried.", 'single')).toEqual(["Oh dear, what nonsense I'm talking!'"]);
        // An apostrophe inside a word is no orphan close.
        expect(speech("It's the dogs' bowl, and she left.", 'single')).toEqual([]);
    });
});

describe('the 5.H-b review: two misreads the held-out text found (tests/fixtures/prose-corpus/held-out/)', () => {
    it('a speech that opens on an elided word ("\'\'Tis") is speech: its "I" is no person slip', () => {
        const sheet = { check_person: 'third_limited', quote_marks: 'single' } as const;
        expect(hits(check("<p>''Tis the voice of the Lobster; I heard him declare.</p>", { sheet }), 'person-slip')).toEqual([]);
        const text = "''Tis the voice,' she said.";
        expect(speechRanges(text, 'single').map((r) => text.slice(r.start, r.end))).toEqual(["''Tis the voice,'"]);
        // Narration is still read: the same words with no opening mark.
        expect(hits(check('<p>Then I heard him declare it.</p>', { sheet }), 'person-slip')).toEqual(['I']);
    });
    it('the verb after an auxiliary and its subject is an infinitive ("Did they walk"), never a present slip', () => {
        expect(hits(check('Did they walk by the beach, it was with care. Could she see it, she waited.', { sheet: third }), 'tense-slip')).toEqual([]);
        expect(hits(check('She walked in. They walk to the river.', { sheet: third }), 'tense-slip')).toEqual(['walk']);
    });
});

describe('opt-in rules (the 5.H-b review): off until turned on, the others on until turned off', () => {
    it('shows an opt-in rule only once it is on, and the inclusive-language check only with its switch', async () => {
        const { proseRuleShown, OPT_IN_RULE_IDS } = await import('@/lib/prose-checks/vocabulary');
        expect([...OPT_IN_RULE_IDS].sort()).toEqual(['cliches', 'filter-words', 'wordy']);
        const none = { alexEnabled: false, rulesOff: [], rulesOn: [] };
        expect(proseRuleShown('filter-words', none)).toBe(false);
        expect(proseRuleShown('filter-words', { ...none, rulesOn: ['filter-words'] })).toBe(true);
        expect(proseRuleShown('intensifiers', none)).toBe(true);
        expect(proseRuleShown('intensifiers', { ...none, rulesOff: ['intensifiers'] })).toBe(false);
        expect(proseRuleShown('inclusive-language', none)).toBe(false);
        expect(proseRuleShown('inclusive-language', { ...none, alexEnabled: true })).toBe(true);
    });
});
