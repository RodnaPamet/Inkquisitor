/**
 * D105 (the owner, 2026-12-29): WHERE GROUNDING IS ASKED WITHOUT A POLARITY CHECK, THE FOLD LETS NO NEW FLIPPED
 * NEGATION THROUGH, AND CHANGES NOTHING ELSE FOR REGULAR VERBS; and D108 (the owner, 2026-12-29, "never worse than
 * before"), which settles how far. Two validators ask grounding alone: an interview recommendation resting on stored
 * values and answers (issue #102 keeps the strict checks for the summary basis) and a bible fact's thread title. Before
 * the fold (D104) a present-tense sentence over a past-tense irregular verb lost that verb and usually fell under the
 * 70 %, so "Mara forgives Tomas." was refused UNGROUNDED against "Mara never forgave Tomas."; the fold grounds it, and
 * without this check the dropped "never" would now be kept. `polarityFlippedByFold` refuses, sentence by sentence:
 *
 *   - a sentence grounded ONLY through the fold (`groundedOnlyThroughFold`), held to the whole of `polarityKept`: the
 *     best-match rule read before the fold and read folded, so a flip on ANOTHER word is refused too ("Kiri finds the
 *     key." from "Kiri found no key."), and D108's strict hold, the per-word rule (a word met through the fold flipped
 *     against every source clause holding it) and the sentence rule (a word held only by source sentences negated the
 *     other way, each read whole), so a negation a comma or a "but" cuts from its verb is refused too (the last describe
 *     blocks, with the price it pays and the residual it leaves);
 *   - any other sentence, on the words met through the fold alone, against the best-matching clause; D108 took the
 *     per-word rule away here, so a fold-met flip in a source clause that loses the best-match contest is kept, as before
 *     the fold.
 *
 * A regular verb's flip ("Mara walks home." from "Mara never walked home.") was kept before the fold and is kept after
 * it, and so is an irregular verb flipped in the same form, which grounding met before the fold too. A double negation
 * reads as negated: its faithful paraphrase, newly grounded through the fold, is refused as before the fold it was
 * refused as ungrounded. D108's own table, both validator families and its properties are
 * `./polarity-never-worse.test.ts`.
 */
import { validateCandidate, type Candidate, type ValidationContext } from '@/lib/interview/candidates';
import { refKey } from '@/lib/interview/frontier';
import { contentTokens, groundedOnlyThroughFold, groundSentence } from '@/lib/interview/text';
import { validateBibleThreads } from '@/lib/facts/validate';
import { polarityFlippedByFold, polarityKept } from '@/lib/text/negation';
import { foldedBestMatchKept, polarityKeptBeforeFold } from './polarity-before-fold';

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

describe('in a sentence only the fold grounds, a word met through the fold is judged against every source clause holding it (D108’s strict hold)', () => {
    // The best match is the clause sharing the most words ("told Ilse and Tomas", four), and agrees; the clause that
    // flips forgive ("never forgave Tomas", three) loses that contest, so the best-match rule alone never judged it. The
    // sentence is grounded only through the fold (three of five words unfolded), so the per-word rule is asked.
    const SENTENCE = 'Mara forgives Tomas and tells Ilse.';
    const TWO_SOURCES = ['Mara never forgave Tomas.', 'Mara told Ilse and Tomas.'];
    const TWO_CLAUSES = ['Mara never forgave Tomas, but Mara told Ilse and Tomas.'];

    it('polarityKept: refused against two sources, and against one source of two clauses', () => {
        expect(polarityKept(SENTENCE, TWO_SOURCES)).toBe(false);
        expect(polarityKept(SENTENCE, TWO_CLAUSES)).toBe(false);
        expect(groundedOnlyThroughFold(SENTENCE, TWO_SOURCES)).toBe(true);
        // One clause holding the word on the sentence's side is enough.
        expect(polarityKept(SENTENCE, [...TWO_SOURCES, 'Later Mara forgave Tomas.'])).toBe(true);
        // With a prior holding "forgives", the sentence is grounded without the fold (four of five words, against
        // evidence and prior together): the strict hold is not asked, and the best-match rule, both readings, keeps it.
        expect(groundedOnlyThroughFold(SENTENCE, [...TWO_SOURCES, 'Mara forgives her brother Tomas.'])).toBe(false);
        expect(polarityKept(SENTENCE, TWO_SOURCES, ['Mara forgives her brother Tomas.'])).toBe(true);
    });

    it('D108: a sentence grounded WITHOUT the fold is not asked the per-word rule: the flip in the losing clause is kept, as at 7b001929', () => {
        // Longer, so three-quarters of its words are met unfolded: it was grounded before the fold, and 7b001929's check
        // kept it (its best match, "told Ilse about the harbour fire and Tomas", agrees). "A flip hidden in a source
        // clause that loses the best-match contest passes, exactly as it did before the fold." D105's per-word rule
        // refused it here, through both functions; D108 took that away for every sentence the fold does not alone ground.
        const sentence = 'Mara forgives Tomas and tells Ilse about the harbour fire.';
        const twoSources = ['Mara never forgave Tomas.', 'Mara told Ilse about the harbour fire and Tomas.'];
        const twoClauses = ['Mara never forgave Tomas, but Mara told Ilse about the harbour fire and Tomas.'];
        for (const sources of [twoSources, twoClauses]) {
            expect(unfoldedCoverage(sentence, sources)).toBeCloseTo(0.75, 10);
            expect(groundedOnlyThroughFold(sentence, sources)).toBe(false);
            expect(polarityKeptBeforeFold(sentence, sources)).toBe(true);
            expect(polarityFlippedByFold(sentence, sources)).toBe(false);
            expect(polarityKept(sentence, sources)).toBe(true);
        }
        // The shorter sentence, grounded only through the fold, is refused (by the strict hold).
        expect(polarityFlippedByFold(SENTENCE, TWO_SOURCES)).toBe(true);
        expect(polarityFlippedByFold(SENTENCE, TWO_CLAUSES)).toBe(true);
    });

    it('the best-match rule is kept beside it: a fold-met flip against the best match is refused though another clause agrees', () => {
        // forgive is held by both sources; the second ("forgives Ilse", the same form) agrees, but the best match ("never
        // forgave Tomas", three words) flips it. Grounded without the fold, so the best match alone decides.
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

/**
 * THE SENTENCE-LEVEL RULE (D105, round 2). `polarityKept` cuts each sentence into clauses at commas, colons and
 * contrasting conjunctions, so in a sentence grounded only through the fold a negation cut from its verb, one in the
 * other half of a contrast, and a flip in a source clause that loses or ties the best-match contest all passed: each
 * was refused UNGROUNDED at 7b001929 (its unfolded coverage under the 70 %), and the fold let it through. The sentence
 * rule reads each source sentence whole (`negated`), and refuses a sentence one of whose words only source sentences
 * negated the other way hold. Each shape is held here through `polarityFlippedByFold` and through both validators, with
 * a twin that keeps its source's polarity and is kept.
 */
describe('a sentence grounded only through the fold is held to the sentence-level rule too', () => {
    /** [shape, refused sentence, its sources, the twin keeping the sources' polarity, the twin's sources]. */
    const SHAPES: ReadonlyArray<readonly [string, string, readonly string[], string, readonly string[]]> = [
        ['a negation a comma splits from its verb', 'Mara forgives Tomas.', ['Mara never, after all, forgave Tomas.'], 'Mara forgives Tomas.', ['Mara, after all, forgave Tomas.']],
        ['a negation in the other half of a contrast', 'Kiri takes the boat.', ['Kiri took the oar but never took the boat.'], 'Kiri takes the boat.', ['Kiri took the oar and then took the boat.']],
        ['a contrast opened by its negation', 'Kiri takes the boat.', ['Not Kiri but Ilse took the boat.'], 'Not Kiri but Ilse takes the boat.', ['Not Kiri but Ilse took the boat.']],
        ['an added negation a comma splits from its verb', 'Kiri did not, in the end, take the boat.', ['Kiri took the boat.'], 'Kiri, in the end, takes the boat.', ['Kiri took the boat.']],
        ['a flip in a source sentence that ties the best-match contest', 'Kiri takes and thanks.', ['Kiri took the boat.', 'Kiri never thanked Ilse.'], 'Kiri takes and thanks.', ['Kiri took the boat.', 'Kiri thanked Ilse.']],
        ['a flip in the other clause of one source sentence', 'Kiri takes and thanks.', ['Kiri took the boat, but never thanked Ilse.'], 'Kiri takes and thanks.', ['Kiri took the boat, and thanked Ilse.']],
    ];

    it.each(SHAPES)('%s: refused (it was refused UNGROUNDED at 7b001929), its twin kept', (_shape, sentence, sources, twin, twinSources) => {
        // Before the fold: under the 70 %, so refused UNGROUNDED. With it: grounded, and only through it.
        expect(unfoldedCoverage(sentence, sources)).toBeLessThan(0.7);
        expect(groundedOnlyThroughFold(sentence, sources)).toBe(true);
        // The best-match rule read folded keeps it (the gap the sentence rule closes); since D108 polarityKept asks the
        // strict hold of a sentence only the fold grounds, so it refuses it too, and so does every validator calling it.
        expect(foldedBestMatchKept(sentence, sources)).toBe(true);
        expect(polarityKept(sentence, sources)).toBe(false);
        expect(polarityFlippedByFold(sentence, sources)).toBe(true);
        // The twin keeps its sources' polarity and is grounded: kept.
        expect(groundSentence(twin, twinSources).supported).toBe(true);
        expect(polarityFlippedByFold(twin, twinSources)).toBe(false);
    });

    it('the brief’s own added-negation case is refused by grounding, before this check (at 7b001929 and now)', () => {
        // "never" is a content word the source does not hold, so 3 of 5 words, folded, are found: UNGROUNDED either way.
        expect(groundSentence('Kiri never, in the end, takes the boat.', ['Kiri took the boat.']).coverage).toBeCloseTo(0.6, 10);
        expect(unfoldedCoverage('Kiri never, in the end, takes the boat.', ['Kiri took the boat.'])).toBeCloseTo(0.4, 10);
    });

    it('the clause rule still sees what the sentence rule cannot: a flip in one clause of a source sentence negated in another', () => {
        // Both read negated whole, so the sentence rule agrees; the clause holding "take" is not negated.
        const sources = ['Kiri took the boat, but never thanked Ilse.'];
        expect(groundedOnlyThroughFold('Kiri never takes.', sources)).toBe(true);
        expect(polarityKept('Kiri never takes.', sources)).toBe(false);
        expect(polarityFlippedByFold('Kiri never takes.', sources)).toBe(true);
    });

    it('THE PRICE: a faithful sentence drawn from one half of a mixed source sentence is refused, as 7b001929 refused it UNGROUNDED', () => {
        const sources = ['Kiri took the oar but never took the boat.'];
        // 7b001929 refused it as ungrounded (two of three words, "took" not met as "take"): nothing kept before is lost.
        expect(unfoldedCoverage('Kiri takes the oar.', sources)).toBeCloseTo(2 / 3, 10);
        expect(groundedOnlyThroughFold('Kiri takes the oar.', sources)).toBe(true);
        // True of the source, but its source sentence reads negated whole: the sentence rule refuses it, in polarityKept
        // too since D108 (the best-match rule, folded, keeps it).
        expect(foldedBestMatchKept('Kiri takes the oar.', sources)).toBe(true);
        expect(polarityKept('Kiri takes the oar.', sources)).toBe(false);
        expect(polarityFlippedByFold('Kiri takes the oar.', sources)).toBe(true);
    });

    it('a sentence grounded without the fold is never asked the sentence rule (the regular-verb answer is unchanged)', () => {
        // Grounded at 3 of 4 words without the fold, so 7b001929 kept it, and so does this (negation.ts's header, the
        // comma-cut negation in a sentence grounded without the fold).
        expect(groundedOnlyThroughFold('Mara forgives Tomas for the fire.', ['Mara never, after all, forgave Tomas for the fire.'])).toBe(false);
        expect(polarityFlippedByFold('Mara forgives Tomas for the fire.', ['Mara never, after all, forgave Tomas for the fire.'])).toBe(false);
        expect(polarityFlippedByFold('Mara walks home.', ['Mara never, after all, walked home.'])).toBe(false);
    });

    describe('through both validators', () => {
        const EL = 'el-1';
        const recommend = (rec: string, stored: string) => {
            const ctx: ValidationContext = {
                detail: 3,
                offerRecommended: true,
                elements: new Map([[EL, { elementId: EL, fieldKeys: new Set(['backstory', 'want']), storedText: new Map([['backstory', stored]]) }]]),
                assignments: new Map([[refKey({ elementId: EL, fieldKey: 'want' }), null]]),
                challenge: null,
                answerText: new Map(),
            };
            const c: Candidate = {
                elementId: EL,
                targetsFieldKeys: ['want'],
                mode: 'FRONTIER',
                kind: 'OPEN',
                text: 'What does she want now?',
                options: null,
                scaleLabels: null,
                challengeQuote: null,
                recommendedAnswer: rec,
                recommendationBasis: { fieldKeys: ['backstory'], answerIds: [] },
                rationale: null,
                personaKey: null,
            };
            const v = validateCandidate(c, ctx);
            if (!v.ok) throw new Error(`dropped: ${v.reason}`);
            return v.stripped;
        };
        const title = (t: string, quote: string) => {
            const entry = `Name: Kiri\nKind: Character\nSummary: ${quote}.`;
            const v = validateBibleThreads({ facts: [], threads: [{ kind: 'OPEN_QUESTION', title: t, quote, paysOff: 0 }] }, { sent: entry, entry, openThreads: [] });
            return v.threads.length === 1 ? 'KEPT' : Object.keys(v.refusals).join(',');
        };
        const unstop = (s: string) => s.replace(/[.]$/, '');

        it.each(SHAPES)('%s: the recommendation is stripped POLARITY_FLIPPED and the title refused THREAD_NOT_GROUNDED; the twin is kept by both', (_shape, sentence, sources, twin, twinSources) => {
            expect(recommend(sentence, sources.join(' '))).toBe('POLARITY_FLIPPED');
            expect(recommend(twin, twinSources.join(' '))).toBeNull();
            // A title is held to one quote: the sources as one span of the entry.
            expect(title(unstop(sentence), unstop(sources.join(' ')))).toBe('THREAD_NOT_GROUNDED');
            expect(title(unstop(twin), unstop(twinSources.join(' ')))).toBe('KEPT');
        });

        it('the price, through both: stripped and refused, as at 7b001929 (UNGROUNDED there)', () => {
            expect(recommend('Kiri takes the oar.', 'Kiri took the oar but never took the boat.')).toBe('POLARITY_FLIPPED');
            expect(title('Kiri takes the oar', 'Kiri took the oar but never took the boat')).toBe('THREAD_NOT_GROUNDED');
        });
    });
});

/**
 * WHAT THE RULES STILL LET THROUGH (negation.ts's header), pinned at their current answer: a change that closes one fails
 * here, and the header is then rewritten with it. Nothing here is a behaviour to keep, but the first is D108's accepted
 * residual.
 */
describe('the gaps negation.ts names, as they stand', () => {
    it('D108’s accepted residual: grounded only through the fold, a holder of every word agrees and the clause contest ties (refused UNGROUNDED at 7b001929, kept now by both functions)', () => {
        const sources = ['Kiri took the oar to the boat.', 'Kiri never took the boat.'];
        expect(unfoldedCoverage('Kiri takes the boat.', sources)).toBeCloseTo(2 / 3, 10);
        expect(groundedOnlyThroughFold('Kiri takes the boat.', sources)).toBe(true);
        expect(polarityKept('Kiri takes the boat.', sources)).toBe(true);
        expect(polarityFlippedByFold('Kiri takes the boat.', sources)).toBe(false);
    });

    it('closed by D108: a validator asking polarityKept is held to the check before the fold and to the strict hold, so the tied contest no longer keeps "Kiri takes and thanks."', () => {
        const sources = ['Kiri took the boat.', 'Kiri never thanked Ilse.'];
        // Unfolded, "took" is not "take": the clause holding "thank" is the one best match, and refuses (as 7b001929 did).
        // Folded, the two clauses tie and one agrees; the check before the fold still refuses, and so does the strict hold.
        expect(polarityKeptBeforeFold('Kiri takes and thanks.', sources)).toBe(false);
        expect(foldedBestMatchKept('Kiri takes and thanks.', sources)).toBe(true);
        expect(polarityKept('Kiri takes and thanks.', sources)).toBe(false);
        expect(polarityFlippedByFold('Kiri takes and thanks.', sources)).toBe(true);
    });
});
