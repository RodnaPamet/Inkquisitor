/**
 * D105 (the owner, 2026-12-29): WHERE GROUNDING IS ASKED WITHOUT A POLARITY CHECK, THE FOLD LETS NO NEW FLIPPED
 * NEGATION THROUGH. Two validators ask grounding alone: an interview recommendation resting on stored values and
 * answers (issue #102 keeps the strict checks for the summary basis) and a bible fact's thread title. Before the fold
 * (D104) a present-tense sentence over a past-tense irregular verb lost that verb and usually fell under the 70 %, so
 * "Mara forgives Tomas." was refused UNGROUNDED against "Mara never forgave Tomas."; the fold grounds it, and without
 * this check the dropped "never" would now be kept. `polarityFlippedByFold` refuses exactly that and nothing else: a
 * regular verb's flip ("Mara walks home." from "Mara never walked home.") was kept before the fold and is kept after
 * it, and so is an irregular verb flipped in the same form, which grounding met before the fold too.
 */
import { validateCandidate, type Candidate, type ValidationContext } from '@/lib/interview/candidates';
import { refKey } from '@/lib/interview/frontier';
import { contentTokens, groundSentence } from '@/lib/interview/text';
import { validateBibleThreads } from '@/lib/facts/validate';
import { polarityFlippedByFold, polarityKept } from '@/lib/text/negation';

/** [sentence, source]: a negation dropped or added on an irregular verb, the two forms met only through the fold. */
const FLIPPED_THROUGH_FOLD: ReadonlyArray<readonly [string, string]> = [
    ['Mara forgives Tomas.', 'Mara never forgave Tomas.'],
    ['Mara never forgives Tomas.', 'Mara forgave Tomas.'],
    ['Kiri goes to the harbour.', 'Kiri did not go to the harbour.'],
    ['Kiri finds the ring.', 'Kiri never found the ring.'],
    ['The guard sees her at the gate.', 'The guard had not seen her at the gate.'],
];

/** [sentence, source]: the same polarity, or a flip the fold does not reveal (a regular verb, an irregular one in one form). */
const NOT_FLIPPED_THROUGH_FOLD: ReadonlyArray<readonly [string, string, string]> = [
    ['a regular verb’s flip', 'Mara walks home.', 'Mara never walked home.'],
    ['an irregular verb flipped in the same form', 'Mara forgave Tomas.', 'Mara never forgave Tomas.'],
    ['an irregular paraphrase keeping the polarity', 'Mara forgives Tomas.', 'Mara forgave Tomas.'],
    ['an irregular paraphrase keeping the negation', 'Mara never forgives Tomas.', 'Mara never forgave Tomas.'],
    ['an irregular past grounded in a present', 'Kiri went to the harbour.', 'Kiri goes to the harbour.'],
];

describe('polarityFlippedByFold', () => {
    it.each(FLIPPED_THROUGH_FOLD)('%s from %s: the negation the fold reveals', (sentence, source) => {
        // The case is real: grounding (folded) supports it, so only this check stands in the way.
        expect(groundSentence(sentence, [source]).supported).toBe(true);
        expect(polarityFlippedByFold(sentence, [source])).toBe(true);
    });

    it.each(NOT_FLIPPED_THROUGH_FOLD)('%s (%s from %s) is not judged a flip', (_why, sentence, source) => {
        expect(polarityFlippedByFold(sentence, [source])).toBe(false);
    });

    it('judges only the words met through the fold: the regular words a source negates beside the verb are not judged', () => {
        // "Tomas" stands under the source's "never" and not in the sentence: polarityKept refuses both on that word,
        // but this check reads only forgive / forgave, and walk / walked is spelt alike on both sides.
        expect(polarityKept('Mara walks home.', ['Mara never walked home.'])).toBe(false);
        expect(polarityFlippedByFold('Mara walks home.', ['Mara never walked home.'])).toBe(false);
        expect(polarityFlippedByFold('Mara forgives Tomas.', ['Mara never forgave Tomas.'])).toBe(true);
    });

    it('against several sources, the best-matching clause decides, and one that agrees is enough', () => {
        expect(polarityFlippedByFold('Mara forgives Tomas.', ['Mara never forgave Tomas.', 'In the end Mara forgave Tomas.'])).toBe(false);
        expect(polarityFlippedByFold('Mara forgives Tomas.', ['The tide came in.', 'Mara never forgave Tomas.'])).toBe(true);
        // A sentence sharing nothing with its sources is grounding's to refuse, not this check's.
        expect(polarityFlippedByFold('The tide comes in.', ['Mara never forgave Tomas.'])).toBe(false);
        expect(polarityFlippedByFold('', ['Mara never forgave Tomas.'])).toBe(false);
    });
});

describe('an interview recommendation resting on stored values and answers (the non-summary branch)', () => {
    const EL = 'el-1';
    const ctx = (stored: string): ValidationContext => ({
        detail: 3,
        offerRecommended: true,
        elements: new Map([[EL, { elementId: EL, fieldKeys: new Set(['backstory', 'want']), storedText: new Map([['backstory', stored]]) }]]),
        assignments: new Map([[refKey({ elementId: EL, fieldKey: 'want' }), null]]),
        challenge: null,
        answerText: new Map([['a1', 'Mara never forgave Tomas for the fire.']]),
    });
    const candidate = (rec: string, basis: Candidate['recommendationBasis']): Candidate => ({
        elementId: EL,
        targetsFieldKeys: ['want'],
        mode: 'FRONTIER',
        kind: 'OPEN',
        text: 'What does Mara want from Tomas now?',
        options: null,
        scaleLabels: null,
        challengeQuote: null,
        recommendedAnswer: rec,
        recommendationBasis: basis,
        rationale: null,
        personaKey: null,
    });
    const strip = (rec: string, stored: string, basis: Candidate['recommendationBasis'] = { fieldKeys: ['backstory'], answerIds: [] }) => {
        const v = validateCandidate(candidate(rec, basis), ctx(stored));
        if (!v.ok) throw new Error(`dropped: ${v.reason}`);
        return v.stripped;
    };

    it('a flipped negation on an irregular verb is stripped POLARITY_FLIPPED, the question kept', () => {
        expect(strip('Mara forgives Tomas.', 'Mara never forgave Tomas.')).toBe('POLARITY_FLIPPED');
        const v = validateCandidate(candidate('Mara forgives Tomas.', { fieldKeys: ['backstory'], answerIds: [] }), ctx('Mara never forgave Tomas.'));
        expect(v).toMatchObject({ ok: true, candidate: { recommendedAnswer: null, recommendationBasis: null, text: 'What does Mara want from Tomas now?' } });
        // From an answer the basis cites, the same.
        expect(strip('Mara forgives Tomas for the fire.', 'Mara keeps the lighthouse.', { fieldKeys: [], answerIds: ['a1'] })).toBe('POLARITY_FLIPPED');
    });

    it('a regular verb’s flip is KEPT exactly as before the fold (no polarity check on this basis, issue #102)', () => {
        expect(strip('Mara walks home.', 'Mara never walked home.')).toBeNull();
    });

    it('an irregular paraphrase keeping the polarity is kept, and so is a flip the fold does not reveal', () => {
        expect(strip('Mara forgives Tomas.', 'Mara forgave Tomas.')).toBeNull();
        expect(strip('Mara never forgives Tomas.', 'Mara never forgave Tomas.')).toBeNull();
        expect(strip('Mara forgave Tomas.', 'Mara never forgave Tomas.')).toBeNull();
    });

    it('an ungrounded recommendation is still UNGROUNDED first', () => {
        expect(strip('Mara sails to Lisbon with her cousin.', 'Mara never forgave Tomas.')).toBe('UNGROUNDED');
    });
});

describe('a bible fact call’s thread title', () => {
    const entry = 'Name: Mara\nKind: Character\nSummary: Mara never forgave Tomas for the fire. Mara never walked home after the trial.';
    const run = (title: string, quote: string) => validateBibleThreads({ facts: [], threads: [{ kind: 'OPEN_QUESTION', title, quote, paysOff: 0 }] }, { sent: entry, entry, openThreads: [] });

    it('a title flipping the quote’s negation on an irregular verb is refused THREAD_NOT_GROUNDED', () => {
        const v = run('Mara forgives Tomas for the fire', 'Mara never forgave Tomas for the fire');
        expect(v.threads).toEqual([]);
        expect(v.refusals).toEqual({ THREAD_NOT_GROUNDED: 1 });
    });

    it('a regular verb’s flip passes as before the fold, and so does a title keeping the negation', () => {
        expect(run('Mara walks home after the trial', 'Mara never walked home after the trial').threads.map((t) => t.title)).toEqual(['Mara walks home after the trial']);
        expect(run('Mara never forgives Tomas for the fire', 'Mara never forgave Tomas for the fire').threads.map((t) => t.title)).toEqual(['Mara never forgives Tomas for the fire']);
    });
});

describe('a flip the other words grounded before the fold is refused too (the rule is the negation seen once the verb is met)', () => {
    it('four content words, three met without the fold: grounded before D104 (3/4), refused now, on both validators', () => {
        const sentence = 'Mara forgives Tomas for the fire.';
        const source = 'Mara never forgave Tomas for the fire.';
        // Unfolded the verb is missed, and 3/4 still clears the 70 %: this sentence was kept before the fold.
        const unfoldedShared = contentTokens(sentence).filter((t) => contentTokens(source).includes(t));
        expect([unfoldedShared.length, contentTokens(sentence).length]).toEqual([3, 4]);
        expect(groundSentence(sentence, [source]).coverage).toBe(1);
        expect(polarityFlippedByFold(sentence, [source])).toBe(true);
        // The regular twin is kept on both, as it always was.
        expect(polarityFlippedByFold('Mara walks home after the trial.', ['Mara never walked home after the trial.'])).toBe(false);
    });
});
