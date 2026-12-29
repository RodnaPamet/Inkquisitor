/**
 * D105 (the owner, 2026-12-29): WHERE GROUNDING IS ASKED WITHOUT A POLARITY CHECK, THE FOLD LETS NO NEW FLIPPED
 * NEGATION THROUGH, AND CHANGES NOTHING ELSE FOR REGULAR VERBS. Two validators ask grounding alone: an interview
 * recommendation resting on stored values and answers (issue #102 keeps the strict checks for the summary basis) and a
 * bible fact's thread title. Before the fold (D104) a present-tense sentence over a past-tense irregular verb lost that
 * verb and usually fell under the 70 %, so "Mara forgives Tomas." was refused UNGROUNDED against "Mara never forgave
 * Tomas."; the fold grounds it, and without this check the dropped "never" would now be kept. `polarityFlippedByFold`
 * refuses, sentence by sentence:
 *
 *   - a sentence grounded ONLY through the fold (`groundedOnlyThroughFold`), held to the whole of `polarityKept`, so a
 *     flip on ANOTHER word is refused too ("Kiri finds the key." from "Kiri found no key.": refused UNGROUNDED at
 *     7b001929, at two of three words; kept by the fold's first fix, which judged only the verb);
 *   - any other sentence, on the words met through the fold alone: against every source clause holding such a word
 *     (the per-word rule, which also binds `polarityKept`: a fold-met word whose negating clause loses the best-match
 *     contest was never judged) and against the best-matching clause.
 *
 * A regular verb's flip ("Mara walks home." from "Mara never walked home.") was kept before the fold and is kept after
 * it, and so is an irregular verb flipped in the same form, which grounding met before the fold too; the best-match
 * rule's old limit for a regular word in a losing clause stays, by either function. A double negation reads as negated:
 * its faithful paraphrase, newly grounded through the fold, is refused as before the fold it was refused as ungrounded.
 */
import { validateCandidate, type Candidate, type ValidationContext } from '@/lib/interview/candidates';
import { refKey } from '@/lib/interview/frontier';
import { contentTokens, groundedOnlyThroughFold, groundSentence } from '@/lib/interview/text';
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

/** The share of `sentence`'s content tokens its sources hold, UNFOLDED: grounding as it was before D104 (and at 7b001929). */
const unfoldedCoverage = (sentence: string, sources: readonly string[]): number => {
    const held = new Set(contentTokens(sources.join('\n')));
    const tokens = contentTokens(sentence);
    return tokens.filter((t) => held.has(t)).length / tokens.length;
};

describe('a sentence grounded only through the fold is held to the whole polarity check', () => {
    /**
     * [sentence, sources, unfolded coverage]: each was refused UNGROUNDED before the fold (at 7b001929, under the 70 %),
     * and keeps its verb's polarity, so the verb alone shows no flip; the flip is on another word, or in another clause.
     */
    const NEWLY_GROUNDED_FLIPS: ReadonlyArray<readonly [string, readonly string[], number]> = [
        ['Kiri finds the key.', ['Kiri found no key.'], 2 / 3],
        ['Kiri takes no boat.', ['Kiri took the boat.'], 2 / 3],
        ['Kiri takes the boat.', ['Kiri took no boat.'], 2 / 3],
        ['Mara walks and tells.', ['Mara never walked, but she told.'], 2 / 3],
    ];

    it.each(NEWLY_GROUNDED_FLIPS)('%s from %s is refused', (sentence, sources, coverage) => {
        // Before the fold: under the 70 %. With it: grounded, and so grounded only through it.
        expect(unfoldedCoverage(sentence, sources)).toBeCloseTo(coverage, 10);
        expect(coverage).toBeLessThan(0.7);
        expect(groundSentence(sentence, sources)).toMatchObject({ supported: true, coverage: 1 });
        expect(groundedOnlyThroughFold(sentence, sources)).toBe(true);
        expect(polarityFlippedByFold(sentence, sources)).toBe(true);
    });

    it('the same sentences keeping their sources’ polarity are kept, newly grounded or not', () => {
        expect(polarityFlippedByFold('Kiri finds the key.', ['Kiri found the key.'])).toBe(false);
        expect(polarityFlippedByFold('Kiri takes no boat.', ['Kiri took no boat.'])).toBe(false);
        expect(polarityFlippedByFold('Mara walks and tells.', ['Mara walked, and she told.'])).toBe(false);
        expect(groundedOnlyThroughFold('Kiri finds the key.', ['Kiri found the key.'])).toBe(true);
    });

    it('groundedOnlyThroughFold is true only where the fold made the difference', () => {
        // Grounded without the fold (three of four words): not only through it.
        expect(groundedOnlyThroughFold('Mara forgives Tomas for the fire.', ['Mara never forgave Tomas for the fire.'])).toBe(false);
        // Ungrounded either way, and a sentence of regular verbs alone (the fold changes nothing).
        expect(groundedOnlyThroughFold('Mara sails to Lisbon with her cousin.', ['Mara never forgave Tomas.'])).toBe(false);
        expect(groundedOnlyThroughFold('Mara walks home.', ['Mara never walked home.'])).toBe(false);
        // A name the sources lack fails both readings alike.
        expect(groundedOnlyThroughFold('Ilse finds the key.', ['Kiri found the key.'])).toBe(false);
    });

    it('a recommendation is judged sentence by sentence: one newly grounded flip strips the whole of it', () => {
        expect(polarityFlippedByFold('Mara walks home. Kiri finds the key.', ['Mara walked home.', 'Kiri found no key.'])).toBe(true);
        expect(polarityFlippedByFold('Mara walks home. Kiri finds the key.', ['Mara walked home.', 'Kiri found the key.'])).toBe(false);
    });

    it('a double negation reads as negated: its faithful paraphrase, newly grounded through the fold, is refused (refused UNGROUNDED before)', () => {
        const sources = ['It is not true that Kiri never found the key.'];
        expect(unfoldedCoverage('Kiri finds the key.', sources)).toBeCloseTo(2 / 3, 10);
        expect(groundedOnlyThroughFold('Kiri finds the key.', sources)).toBe(true);
        expect(polarityFlippedByFold('Kiri finds the key.', sources)).toBe(true);
    });

    it('through both validators: stripped POLARITY_FLIPPED, and refused THREAD_NOT_GROUNDED', () => {
        const EL = 'el-1';
        const ctx: ValidationContext = {
            detail: 3,
            offerRecommended: true,
            elements: new Map([[EL, { elementId: EL, fieldKeys: new Set(['backstory', 'want']), storedText: new Map([['backstory', 'Kiri found no key.']]) }]]),
            assignments: new Map([[refKey({ elementId: EL, fieldKey: 'want' }), null]]),
            challenge: null,
            answerText: new Map(),
        };
        const c: Candidate = {
            elementId: EL,
            targetsFieldKeys: ['want'],
            mode: 'FRONTIER',
            kind: 'OPEN',
            text: 'What does Kiri want now?',
            options: null,
            scaleLabels: null,
            challengeQuote: null,
            recommendedAnswer: 'Kiri finds the key.',
            recommendationBasis: { fieldKeys: ['backstory'], answerIds: [] },
            rationale: null,
            personaKey: null,
        };
        const v = validateCandidate(c, ctx);
        expect(v).toMatchObject({ ok: true, stripped: 'POLARITY_FLIPPED', candidate: { recommendedAnswer: null } });
        const entry = 'Name: Kiri\nKind: Character\nSummary: Kiri found no key. Kiri took the boat.';
        const run = (title: string, quote: string) => validateBibleThreads({ facts: [], threads: [{ kind: 'OPEN_QUESTION', title, quote, paysOff: 0 }] }, { sent: entry, entry, openThreads: [] });
        expect(run('Kiri finds the key', 'Kiri found no key').refusals).toEqual({ THREAD_NOT_GROUNDED: 1 });
        expect(run('Kiri takes no boat', 'Kiri took the boat').refusals).toEqual({ THREAD_NOT_GROUNDED: 1 });
        expect(run('Kiri takes the boat', 'Kiri took the boat').threads.map((t) => t.title)).toEqual(['Kiri takes the boat']);
    });
});

describe('a word met through the fold is judged against every source clause holding it, not only the best match', () => {
    // The best match is the clause sharing the most words ("told Ilse and Tomas", four), and agrees; the clause that
    // flips forgive ("never forgave Tomas", three) loses that contest, so the best-match rule alone never judged it.
    const SENTENCE = 'Mara forgives Tomas and tells Ilse.';
    const TWO_SOURCES = ['Mara never forgave Tomas.', 'Mara told Ilse and Tomas.'];
    const TWO_CLAUSES = ['Mara never forgave Tomas, but Mara told Ilse and Tomas.'];

    it('polarityKept: refused against two sources, and against one source of two clauses', () => {
        expect(polarityKept(SENTENCE, TWO_SOURCES)).toBe(false);
        expect(polarityKept(SENTENCE, TWO_CLAUSES)).toBe(false);
        // One clause holding the word on the sentence's side is enough.
        expect(polarityKept(SENTENCE, [...TWO_SOURCES, 'Later Mara forgave Tomas.'])).toBe(true);
        // In polarityKept the rule reads evidence and prior together: a prior clause agreeing keeps the word.
        expect(polarityKept(SENTENCE, TWO_SOURCES, ['Mara forgives her brother Tomas.'])).toBe(true);
    });

    it('polarityFlippedByFold: refused against both, where the sentence was grounded before the fold too (the per-word rule alone)', () => {
        // Longer, so three-quarters of its words are met unfolded: it is not grounded only through the fold, and its best
        // match ("told Ilse about the harbour fire and Tomas", seven words) agrees on the one fold-met word it shares.
        const sentence = 'Mara forgives Tomas and tells Ilse about the harbour fire.';
        const twoSources = ['Mara never forgave Tomas.', 'Mara told Ilse about the harbour fire and Tomas.'];
        const twoClauses = ['Mara never forgave Tomas, but Mara told Ilse about the harbour fire and Tomas.'];
        for (const sources of [twoSources, twoClauses]) {
            expect(unfoldedCoverage(sentence, sources)).toBeCloseTo(0.75, 10);
            expect(groundedOnlyThroughFold(sentence, sources)).toBe(false);
            expect(polarityFlippedByFold(sentence, sources)).toBe(true);
            expect(polarityKept(sentence, sources)).toBe(false);
        }
        // The shorter sentence, grounded only through the fold, is refused too (by the whole polarity check).
        expect(polarityFlippedByFold(SENTENCE, TWO_SOURCES)).toBe(true);
        expect(polarityFlippedByFold(SENTENCE, TWO_CLAUSES)).toBe(true);
    });

    it('the best-match rule is kept beside it: a fold-met flip against the best match is refused though another clause agrees', () => {
        // forgive is held by both sources; the second ("forgives Ilse", the same form) agrees, so the per-word rule keeps
        // the word, but the best match ("never forgave Tomas", three words) flips it.
        expect(polarityFlippedByFold('Mara forgives Tomas.', ['Mara never forgave Tomas.', 'Mara forgives Ilse.'])).toBe(true);
        expect(groundedOnlyThroughFold('Mara forgives Tomas.', ['Mara never forgave Tomas.', 'Mara forgives Ilse.'])).toBe(false);
    });

    it('the regular-verb twins are answered as before: the flip in a losing clause is not seen, by either function (the old best-match limit)', () => {
        const twin = 'Mara thanks Tomas and greets Ilse.';
        const longTwin = 'Mara thanks Tomas and warns Ilse about the harbour fire.';
        for (const [sentence, sources] of [
            [twin, ['Mara never thanked Tomas.', 'Mara greeted Ilse and Tomas.']],
            [twin, ['Mara never thanked Tomas, but Mara greeted Ilse and Tomas.']],
            [longTwin, ['Mara never thanked Tomas.', 'Mara warned Ilse about the harbour fire and Tomas.']],
            [longTwin, ['Mara never thanked Tomas, but Mara warned Ilse about the harbour fire and Tomas.']],
        ] as const) {
            expect(groundSentence(sentence, sources).supported).toBe(true);
            expect(groundedOnlyThroughFold(sentence, sources)).toBe(false);
            expect(polarityKept(sentence, sources)).toBe(true);
            expect(polarityFlippedByFold(sentence, sources)).toBe(false);
        }
        // The regular flip in the BEST-matching clause is still seen by polarityKept, as it always was.
        expect(polarityKept('Mara thanks Tomas.', ['Mara never thanked Tomas.'])).toBe(false);
    });
});
