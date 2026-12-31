/**
 * POLARITY FOLDS AS GROUNDING DOES (D104, the blocking finding of its review). Grounding meets an irregular past with its
 * verb (`foldIrregular`), so "She tells him." is now grounded in "She never told him." Unless the polarity check folds
 * the same way, the verb is a word the two sides do not share, the dropped "never" is unseen, and the sentence is KEPT:
 * the fold would have turned a refusal (NOT_GROUNDED at HEAD) into an acceptance. Every case here was refused before
 * the fold and is refused after it, now by the polarity check, in both directions (a dropped and an added negation),
 * through `polarityKept` itself and through every validator that calls it. `polarisedTokens` and `negated` stay
 * unfolded, because the continuity rules build stored propositions from them.
 */
import { referenceOutput, roundInputOf } from '@/lib/enrichment/evals/evaluation';
import { allReconcileCases } from '@/lib/enrichment/evals/eval-set';
import { validateOutput } from '@/lib/enrichment/reconcile';
import { groundSentence } from '@/lib/interview/text';
import { taggedSources } from '@/lib/materials/prompt';
import { validateMaterialOutput } from '@/lib/materials/validate';
import { groundedText } from '@/lib/research/validate';
import { validateFacts } from '@/lib/sources/validate';
import { negated, polarisedTokens, polarityKept } from '@/lib/text/negation';

/** [the proposed sentence, its one source]: the sentence drops or adds the source's negation on an irregular verb. */
const FLIPPED: ReadonlyArray<readonly [string, string]> = [
    ['She tells him.', 'She never told him.'],
    ['The guard sees her.', 'The guard had not seen her.'],
    ['He took it.', 'He does not take it.'],
    ['Kiri goes.', 'Kiri did not go.'],
    ['Kiri does not go.', 'Kiri went.'],
    ['Kiri drinks.', 'Kiri never drank.'],
    ['Kiri went.', 'Kiri did not go.'],
    ['The lake freezes.', 'The lake does not freeze.'],
    ['Kiri finds the ring.', 'Kiri never found the ring.'],
    ['Kiri did not fall.', 'Kiri fell.'],
];

describe('polarityKept meets an irregular form with its verb', () => {
    it.each(FLIPPED)('%s from %s is refused, now that grounding finds the verb', (sentence, source) => {
        // The case is real: grounding (folded) supports the sentence, so only the polarity check stands in its way.
        expect(groundSentence(sentence, [source]).supported).toBe(true);
        expect(polarityKept(sentence, [source])).toBe(false);
    });

    it.each([
        ['She did not tell him.', 'She never told him.'],
        ['The guard has not seen her.', 'The guard did not see her.'],
        ['He takes it.', 'He took it.'],
        ['Kiri goes home.', 'Kiri went home.'],
        ['Kiri never drank the wine.', 'Kiri does not drink the wine.'],
    ])('%s from %s keeps the polarity and passes', (sentence, source) => {
        expect(polarityKept(sentence, [source])).toBe(true);
    });

    it('a prior is folded too: the evidence still wins over the replaced value', () => {
        // The answer reverses the stored value; the sentence restates the answer in the present.
        expect(polarityKept('Kiri does not go to the harbour.', ["Kiri didn't go to the harbour after the storm."], ['Kiri went to the harbour.'])).toBe(true);
        expect(polarityKept('Kiri goes to the harbour.', ["Kiri didn't go to the harbour after the storm."], ['Kiri went to the harbour.'])).toBe(false);
    });
});

describe('the exported readers stay unfolded (the continuity rules read them for stored propositions)', () => {
    it('polarisedTokens keeps every surface token, and its polarity', () => {
        expect([...polarisedTokens('She never told him')]).toEqual([['told', true]]);
        expect([...polarisedTokens('The guard had not seen her')]).toEqual([['guard', false], ['seen', true]]);
        expect([...polarisedTokens('Kiri took the jar')]).toEqual([['kiri', false], ['took', false], ['jar', false]]);
        expect([...polarisedTokens('The lake does not freeze')]).toEqual([['lake', false], ['freeze', true]]);
        expect([...polarisedTokens('The lake freezes')]).toEqual([['lake', false], ['freez', false]]);
    });

    it('negated reads as before', () => {
        expect(['She never told him.', 'Kiri did not go.', 'Kiri went.', 'Kiri took the jar.'].map(negated)).toEqual([true, true, false, false]);
    });
});

describe('every validator that holds a sentence to its source’s polarity refuses the flip', () => {
    it('source facts (validateFacts): POLARITY_CHANGED, where grounding refused before the fold', () => {
        const fact = (statement: string, quote: string, subject: string) => ({ subject, predicate: 'ABILITY', object: '', statement, quote, storyTimeFrom: '', storyTimeTo: '' });
        const went = validateFacts({ facts: [fact('Kiri went.', 'Kiri did not go.', 'Kiri')] }, { text: 'Kiri did not go.', headingPath: [] });
        expect(went).toMatchObject({ facts: [], refusals: { POLARITY_CHANGED: 1 } });
        const lake = validateFacts({ facts: [fact('The lake freezes.', 'The lake does not freeze.', 'The lake')] }, { text: 'The lake does not freeze.', headingPath: [] });
        expect(lake).toMatchObject({ facts: [], refusals: { POLARITY_CHANGED: 1 } });
        // The same claims with their source's polarity are kept.
        expect(validateFacts({ facts: [fact('Kiri goes home.', 'Kiri went home.', 'Kiri')] }, { text: 'Kiri went home.', headingPath: [] }).facts).toHaveLength(1);
    });

    it('research (groundedText): a finding that flips its source is unsourced', () => {
        expect(groundedText('Kiri went to the harbour.', ['Kiri did not go to the harbour.'])).toBe(false);
        expect(groundedText('Kiri never took the jar.', ['Kiri takes the jar from the shelf.'])).toBe(false);
        expect(groundedText('Kiri goes to the harbour.', ['Kiri went to the harbour.'])).toBe(true);
    });

    it('materials (validateMaterialOutput): POLARITY_CHANGED', () => {
        const sources = taggedSources({ kind: 'BLURB', answers: [{ id: 'ans1', questionKey: 'hook', text: 'Kiri did not go to the weir that winter.' }], facts: [], book: { title: 'The Weir', logline: null, genre: 'Literary fiction', audience: null } });
        const one = (text: string) => ({ items: [{ text, cites: ['A1'], newParagraph: false }] });
        expect(validateMaterialOutput('BLURB', one('Kiri went to the weir that winter.'), sources).refusals).toEqual({ POLARITY_CHANGED: 1 });
        expect(validateMaterialOutput('BLURB', one('Kiri does not go to the weir that winter.'), sources).refusals).toEqual({});
    });

    it('enrichment (reconcile’s groundedText): the flipped sentence is UNSOURCED_SENTENCE', () => {
        const c = allReconcileCases().find((x) => x.id === 'en-01')!; // a2: "...and she has never forgiven him."
        const input = roundInputOf(c);
        const wound = (referenceOutput(c) as { operations: Array<{ fieldKey: string }> }).operations.find((o) => o.fieldKey === 'wound')!;
        const codes = (value: string) => validateOutput({ operations: [{ ...wound, value }], newElements: [] }, input).refusals.map((r) => r.code);
        expect(codes('She forgives him.')).toEqual(['UNSOURCED_SENTENCE']);
        expect(codes('She has not forgiven him.')).toEqual([]);
        // HEAD kept this one: six of its seven words are grounded, and polarity shared no word with the source's
        // negated clause, whose verb is the participle. The fold gives the clause that word, and the flip is seen.
        expect(codes('Her father walked out the winter she turned nine, and she forgives him.')).toEqual(['UNSOURCED_SENTENCE']);
    });
});
