/**
 * D108 (the owner, 2026-12-29): "NEVER WORSE THAN BEFORE", in every validator. "A sentence grounded without the fold is
 * judged as before the fold, plus its best-matching clause with verbs folded; any flip the old check caught stays
 * caught. A sentence that only the fold grounds is held strictly: refused if any of its words comes only from a
 * sentence of the other polarity. A flip hidden in a source clause that loses the best-match contest passes, exactly as
 * it did before the fold. A few faithful sentences that only the fold grounds are refused, as they were (ungrounded)
 * before."
 *
 * "Before" is commit 7b001929, the commit before the irregular verb fold (D104): its polarity check is frozen in
 * `./polarity-before-fold.ts`, and its grounding is the unfolded test (`groundSentence` supported and not
 * `groundedOnlyThroughFold`). Every case runs through both validator families as they call the check:
 *
 *   - the validators that ask grounding and `polarityKept` (enrichment and reconcile, materials, sources, research, the
 *     draft reading, a recommendation resting on the concept summary, the pattern reading): UNGROUNDED, POLARITY or kept;
 *   - the two that ask grounding alone and D105's `polarityFlippedByFold` (a recommendation resting on stored values and
 *     answers, a bible fact's thread title): UNGROUNDED, FLIPPED or kept.
 *
 * Then the two properties D108 makes, over the cases and over a seeded set of generated sentence and source pairs:
 * `polarityKept` never keeps what 7b001929's check refused, and for a sentence grounded without the fold it is exactly
 * that check AND the same rule read folded; `polarityFlippedByFold` of a sentence grounded without the fold is exactly
 * the folded best-match rule judged on the words met through the fold.
 */
import { contentTokens, groundedOnlyThroughFold, groundSentence } from '@/lib/interview/text';
import { polarityFlippedByFold, polarityKept } from '@/lib/text/negation';
import { flaggedByFoldMetBestMatch, flaggedByStrictHold, foldedBestMatchKept, polarityKeptBeforeFold } from './polarity-before-fold';

type Grounding = 'NO_FOLD' | 'ONLY_FOLD';
type KeptVerdict = 'UNGROUNDED' | 'POLARITY' | 'kept';
type FoldVerdict = 'UNGROUNDED' | 'FLIPPED' | 'kept';

interface Case {
    readonly id: string;
    readonly what: string;
    readonly sentence: string;
    readonly sources: readonly string[];
    readonly prior?: readonly string[];
    /** How the live grounding test grounds the sentence (against sources and prior together). */
    readonly grounding: Grounding;
    /** 7b001929: unfolded grounding, then its polarity check. */
    readonly before: KeptVerdict;
    /** Now, through a validator asking `polarityKept`. */
    readonly kept: KeptVerdict;
    /** Now, through a validator asking `polarityFlippedByFold`. */
    readonly fold: FoldVerdict;
}

/**
 * The cases of round 2's examples table (F1 to F9 faithful, R1 to R10 flipped), the earlier blocking cases (the four
 * newly grounded flips, the comma, "but" and "Not X but Y" shapes, "Kiri takes and thanks."), and the cases each part
 * of the rule is proved by (`polarityKept`'s header names them).
 */
const CASES: readonly Case[] = [
    // FAITHFUL, grounded without the fold: kept by both families, as at 7b001929 (the per-word rule refused F1 to F4 and F9).
    { id: 'F1', what: 'faithful, the verb negated only in a losing clause ("No one knew that...")', sentence: 'Mara forgives Tomas and sails to the harbour with Ilse.', sources: ['No one knew that Mara forgave Tomas.', 'Mara sailed to the harbour with Ilse and Tomas.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'F2', what: 'faithful, "Nobody saw that..."', sentence: 'Ilse hides the letter and walks to the lighthouse with Kiri.', sources: ['Nobody saw that Ilse hid the letter.', 'Ilse walked to the lighthouse with Kiri.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'F3', what: 'faithful, "No sooner had..."', sentence: 'Kiri finds the key and opens the cellar door for Ilse.', sources: ['No sooner had Kiri found the key than the bell rang.', 'Kiri opened the cellar door for Ilse.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'F4', what: 'faithful, "None of the villagers knew..."', sentence: 'Mara keeps the boat and paints it red for the festival.', sources: ['None of the villagers knew that Mara kept the boat.', 'Mara painted the boat red for the festival.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'F9', what: 'faithful UPDATE, the negating clause in the prior', sentence: 'Mara forgives Tomas and sails with Ilse.', sources: ['Mara sailed with Ilse.'], prior: ['Nobody knew that Mara forgave Tomas.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    // FAITHFUL, refused by 7b001929's check itself (a double negation reads as negated): refused still.
    { id: 'F6', what: 'faithful, its every word under "No one knew"', sentence: 'Mara forgives Tomas for the fire at the harbour.', sources: ['No one knew that Mara forgave Tomas for the fire at the harbour.'], grounding: 'NO_FOLD', before: 'POLARITY', kept: 'POLARITY', fold: 'FLIPPED' },
    // FAITHFUL, grounded only through the fold: held strictly, refused, as 7b001929 refused it UNGROUNDED.
    { id: 'F5', what: 'faithful, only the fold grounds it, its verb held only under "did not"', sentence: 'Kiri finds the key and gives it to Ilse at the gate.', sources: ['Kiri did not rest until she found the key.', 'Kiri gave it to Ilse at the gate.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'F7', what: 'faithful, drawn from the unnegated half of a mixed source sentence', sentence: 'Kiri takes the boat.', sources: ['Kiri took the boat, but never thanked Ilse.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'F8', what: 'faithful, "takes" held only by an unnegated sentence and the sentence negated', sentence: 'Kiri takes and keeps but never thanks.', sources: ['Kiri took and kept the boat.', 'Kiri never thanked Ilse.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'PRICE', what: 'faithful, from one half of "took the oar but never took the boat"', sentence: 'Kiri takes the oar.', sources: ['Kiri took the oar but never took the boat.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    // FLIPPED in a source clause that loses the best-match contest, grounded without the fold: kept, as at 7b001929.
    { id: 'R1', what: 'the fold-met flip in a losing clause', sentence: 'Mara forgives Tomas and tells Ilse about the harbour fire.', sources: ['Mara never forgave Tomas.', 'Mara told Ilse and Tomas about the harbour fire.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'R1b', what: 'the same, one source of two clauses', sentence: 'Mara forgives Tomas and tells Ilse about the harbour fire.', sources: ['Mara never forgave Tomas, but Mara told Ilse about the harbour fire and Tomas.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'R2', what: 'a losing "never found"', sentence: 'Kiri finds the key and opens the cellar door for Ilse.', sources: ['Kiri never found the key.', 'Kiri opened the cellar door for Ilse.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'R3', what: 'a losing "though he never told"', sentence: 'Ulysses tells Penelope the truth and weeps beside the hearth.', sources: ['Ulysses wept beside the hearth, though he never told Penelope the truth.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'R4', what: 'an UPDATE flipping the replaced value', sentence: 'Mara forgives Tomas and sails with Ilse.', sources: ['Mara sailed with Ilse.'], prior: ['Mara never forgave Tomas.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'R7', what: 'a regular verb flipped in a losing clause', sentence: 'Kiri takes the boat and thanks Ilse.', sources: ['Kiri took the boat, but never thanked Ilse.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    { id: 'TWIN', what: 'the regular-verb twin of R1', sentence: 'Mara thanks Tomas and greets Ilse.', sources: ['Mara never thanked Tomas.', 'Mara greeted Ilse and Tomas.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
    // FLIPPED, caught by 7b001929's check (unfolded, the negating clause won the contest): caught still. The folded
    // reading ties the two clauses and would keep R9 and R10, which round 2 measured HEAD doing.
    { id: 'R9', what: 'a regular flip the folded reading ties away', sentence: 'Mara thanks Tomas warmly and tells Ilse.', sources: ['Mara never thanked Tomas warmly.', 'Mara told Ilse and Tomas.'], grounding: 'NO_FOLD', before: 'POLARITY', kept: 'POLARITY', fold: 'kept' },
    { id: 'R10', what: 'the same shape, "never opened the gate quietly"', sentence: 'Kiri opens the gate quietly and finds the key.', sources: ['Kiri never opened the gate quietly.', 'Kiri found the key at the gate.'], grounding: 'NO_FOLD', before: 'POLARITY', kept: 'POLARITY', fold: 'kept' },
    { id: 'R8', what: 'the fold-met flip in the best match, grounded without the fold', sentence: 'Mara forgives Tomas for the fire at the harbour.', sources: ['Mara never forgave Tomas for the fire at the harbour.'], grounding: 'NO_FOLD', before: 'POLARITY', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'R11', what: 'an irregular verb flipped in the same form, another clause meeting it through the fold', sentence: 'Mara forgave Tomas.', sources: ['Mara never forgave Tomas.', 'Mara never forgives Ilse.'], grounding: 'NO_FOLD', before: 'POLARITY', kept: 'POLARITY', fold: 'kept' },
    { id: 'WALK', what: 'a regular flip in the best match', sentence: 'Mara walks home.', sources: ['Mara never walked home.'], grounding: 'NO_FOLD', before: 'POLARITY', kept: 'POLARITY', fold: 'kept' },
    // FLIPPED, seen only once the verb is folded (D108's "plus its best-matching clause with verbs folded").
    { id: 'R8b', what: 'the folded best match flips forgive; unfolded, a tie with an agreeing clause', sentence: 'Mara forgives Tomas.', sources: ['Mara never forgave Tomas.', 'Mara forgives Ilse.'], grounding: 'NO_FOLD', before: 'kept', kept: 'POLARITY', fold: 'FLIPPED' },
    // FLIPPED, grounded only through the fold: held strictly, refused (7b001929 refused each UNGROUNDED).
    { id: 'R5', what: '"Kiri takes and thanks." beside a negated "thanked"', sentence: 'Kiri takes and thanks.', sources: ['Kiri took the boat.', 'Kiri never thanked Ilse.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'R6', what: '"Kiri takes and thanks." against one mixed sentence', sentence: 'Kiri takes and thanks.', sources: ['Kiri took the boat, but never thanked Ilse.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'K1', what: 'newly grounded, a flip on another word', sentence: 'Kiri finds the key.', sources: ['Kiri found no key.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'K2', what: 'newly grounded, an added "no"', sentence: 'Kiri takes no boat.', sources: ['Kiri took the boat.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'K3', what: 'newly grounded, a dropped "no"', sentence: 'Kiri takes the boat.', sources: ['Kiri took no boat.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'K4', what: 'newly grounded, a flip in the other clause', sentence: 'Mara walks and tells.', sources: ['Mara never walked, but she told.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'S1', what: 'a negation a comma splits from its verb', sentence: 'Mara forgives Tomas.', sources: ['Mara never, after all, forgave Tomas.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'S2', what: 'a negation in the other half of a contrast', sentence: 'Kiri takes the boat.', sources: ['Kiri took the oar but never took the boat.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'S3', what: 'a contrast opened by its negation, "Not X but Y"', sentence: 'Kiri takes the boat.', sources: ['Not Kiri but Ilse took the boat.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'S4', what: 'an added negation a comma splits from its verb', sentence: 'Kiri did not, in the end, take the boat.', sources: ['Kiri took the boat.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'CL', what: 'a flip in one clause of a source sentence negated in another', sentence: 'Kiri never takes.', sources: ['Kiri took the boat, but never thanked Ilse.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'DN', what: 'a double negation reads as negated', sentence: 'Kiri finds the key.', sources: ['It is not true that Kiri never found the key.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    { id: 'PW', what: 'the per-word rule alone: a fold-met flip in a losing clause, every word held on the sentence’s side by a negated sentence', sentence: 'Tomas and Ilse go to the harbour and never forgive.', sources: ['Tomas and Ilse forgave Kiri, but never told Mara.', 'Tomas and Ilse went to the harbour, but never sailed.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'POLARITY', fold: 'FLIPPED' },
    // D108's ACCEPTED RESIDUAL: grounded only through the fold, a flip in one source sentence while a holder of every
    // word agrees (the oar sentence holds kiri, take and boat unnegated) and the clause contest ties with an agreeing
    // clause. Refused UNGROUNDED at 7b001929, kept now, by both families: a flipped negation the fold lets through.
    { id: 'RESIDUAL', what: 'D108’s accepted residual', sentence: 'Kiri takes the boat.', sources: ['Kiri took the oar to the boat.', 'Kiri never took the boat.'], grounding: 'ONLY_FOLD', before: 'UNGROUNDED', kept: 'kept', fold: 'kept' },
    // A sentence grounded without the fold whose negation a comma cuts from a fold-met verb: kept, as at 7b001929.
    { id: 'COMMA', what: 'a comma-cut negation, grounded without the fold', sentence: 'Mara forgives Tomas for the fire.', sources: ['Mara never, after all, forgave Tomas for the fire.'], grounding: 'NO_FOLD', before: 'kept', kept: 'kept', fold: 'kept' },
];

const allOf = (c: Pick<Case, 'sources' | 'prior'>): readonly string[] => [...c.sources, ...(c.prior ?? [])];

/** How the live grounding test grounds the sentence: not at all, only through the fold, or without it. */
const groundingOf = (sentence: string, all: readonly string[]): Grounding | 'UNGROUNDED' =>
    !groundSentence(sentence, all).supported ? 'UNGROUNDED' : groundedOnlyThroughFold(sentence, all) ? 'ONLY_FOLD' : 'NO_FOLD';

/** 7b001929's answer: unfolded grounding (supported, and not only through the fold), then its polarity check. */
function beforeFold(c: Case): KeptVerdict {
    if (groundingOf(c.sentence, allOf(c)) !== 'NO_FOLD') return 'UNGROUNDED';
    return polarityKeptBeforeFold(c.sentence, c.sources, c.prior ?? []) ? 'kept' : 'POLARITY';
}

/** A validator asking grounding and `polarityKept`, as enrichment and research call it (sources, then the prior). */
function throughPolarityKept(c: Case): KeptVerdict {
    if (!groundSentence(c.sentence, allOf(c)).supported) return 'UNGROUNDED';
    return polarityKept(c.sentence, c.sources, c.prior ?? []) ? 'kept' : 'POLARITY';
}

/** A validator asking grounding and `polarityFlippedByFold`, every source together (a recommendation, a thread title). */
function throughFlippedByFold(c: Case): FoldVerdict {
    if (!groundSentence(c.sentence, allOf(c)).supported) return 'UNGROUNDED';
    return polarityFlippedByFold(c.sentence, allOf(c)) ? 'FLIPPED' : 'kept';
}

describe('D108: every case through both validator families', () => {
    it.each(CASES)('$id ($what): before $before, now $kept / $fold', (c) => {
        expect({ grounding: groundingOf(c.sentence, allOf(c)), before: beforeFold(c), kept: throughPolarityKept(c), fold: throughFlippedByFold(c) }).toEqual({
            grounding: c.grounding,
            before: c.before,
            kept: c.kept,
            fold: c.fold,
        });
    });

    /**
     * What a validator answered at 7b001929. One asking `polarityKept` answered `before`; one asking grounding alone (the
     * family that now asks `polarityFlippedByFold`) had no polarity check, so it kept whatever unfolded grounding did.
     */
    const foldFamilyBefore = (c: Case): FoldVerdict => (c.before === 'UNGROUNDED' ? 'UNGROUNDED' : 'kept');

    it('nothing a validator refused at 7b001929 is kept now, in either family, but D108’s accepted residual', () => {
        const worse = CASES.filter((c) => (c.before !== 'kept' && c.kept === 'kept') || (foldFamilyBefore(c) !== 'kept' && c.fold === 'kept'));
        expect(worse.map((c) => c.id)).toEqual(['RESIDUAL']);
    });

    it('a sentence a validator kept at 7b001929 is refused now only where D108 says so', () => {
        const refusedNow = (c: Case) => [c.before === 'kept' && c.kept !== 'kept' ? 'kept-family' : null, foldFamilyBefore(c) === 'kept' && c.fold !== 'kept' ? 'fold-family' : null].filter((x) => x !== null);
        expect(Object.fromEntries(CASES.filter((c) => refusedNow(c).length > 0).map((c) => [c.id, refusedNow(c)]))).toEqual({
            // "Plus its best-matching clause with verbs folded": the folded best match flips forgive. F6 is faithful, its
            // verb under a double negation ("No one knew that..."), which every reading of this check takes as negated:
            // the polarityKept family refused it at 7b001929 too.
            F6: ['fold-family'],
            R8: ['fold-family'],
            R8b: ['kept-family', 'fold-family'],
        });
        // Every sentence refused now that 7b001929 refused UNGROUNDED is one only the fold grounds (the strict hold).
        for (const c of CASES.filter((x) => x.before === 'UNGROUNDED' && x.kept !== 'kept')) expect(c.grounding).toBe('ONLY_FOLD');
    });
});

describe('D108’s properties over the cases', () => {
    it.each(CASES)('$id: polarityKept keeps it only if 7b001929’s check does, and is that check, the folded best match and (only the fold grounding it) the strict hold', (c) => {
        const prior = c.prior ?? [];
        const now = polarityKept(c.sentence, c.sources, prior);
        if (now) expect(polarityKeptBeforeFold(c.sentence, c.sources, prior)).toBe(true);
        if (c.grounding === 'NO_FOLD') {
            expect(now).toBe(polarityKeptBeforeFold(c.sentence, c.sources, prior) && foldedBestMatchKept(c.sentence, c.sources, prior));
            expect(polarityFlippedByFold(c.sentence, allOf(c))).toBe(flaggedByFoldMetBestMatch(c.sentence, allOf(c)));
        } else {
            expect(now).toBe(polarityKeptBeforeFold(c.sentence, c.sources, prior) && foldedBestMatchKept(c.sentence, c.sources, prior) && !flaggedByStrictHold(c.sentence, allOf(c)));
        }
    });
});

/** mulberry32: a few lines, no dependency, the same numbers on every machine, so a failing pair is named by its seed. */
function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** [present, past, base]: regular verbs and irregular ones, whose past only the fold meets with the present. */
const VERBS: ReadonlyArray<readonly [string, string, string]> = [
    ['walks', 'walked', 'walk'],
    ['thanks', 'thanked', 'thank'],
    ['opens', 'opened', 'open'],
    ['takes', 'took', 'take'],
    ['finds', 'found', 'find'],
    ['tells', 'told', 'tell'],
    ['forgives', 'forgave', 'forgive'],
    ['keeps', 'kept', 'keep'],
];
const SUBJECTS = ['Kiri', 'Mara'] as const;
const OBJECTS = ['the boat', 'the key', 'Ilse', 'the gate', 'the old oar'] as const;
const JOINS = [' and ', ', ', ', but ', ' but '] as const;

interface Generated {
    readonly seed: number;
    readonly sentence: string;
    readonly sources: readonly string[];
    readonly prior: readonly string[];
}

/** A clause before it is written: who, which verb, how (or whether) it is negated, and what. */
interface ClauseShape {
    readonly subject: string | null;
    readonly verb: readonly [string, string, string];
    readonly negation: 'NONE' | 'NEVER' | 'DID_NOT' | 'NO';
    readonly object: string | null;
}

const NEGATIONS: readonly ClauseShape['negation'][] = ['NONE', 'NONE', 'NONE', 'NEVER', 'DID_NOT', 'NO'];

function render(c: ClauseShape, tense: 'present' | 'past'): string {
    const [present, past, base] = c.verb;
    const verb = tense === 'present' ? present : past;
    const subject = c.subject === null ? '' : `${c.subject} `;
    const object = c.object === null ? '' : ` ${c.object}`;
    if (c.negation === 'DID_NOT') return `${subject}${tense === 'present' ? 'does' : 'did'} not ${base}${object}`;
    if (c.negation === 'NEVER') return `${subject}never ${verb}${object}`;
    if (c.negation === 'NO' && c.object !== null) return `${subject}${verb} no ${c.object.replace(/^the /, '')}`;
    return `${subject}${verb}${object}`;
}

function sentenceFrom(r: () => number, shapes: readonly ClauseShape[], tense: 'present' | 'past'): string {
    const parts = shapes.map((c, i) => render(i === 0 || r() < 0.5 ? c : { ...c, subject: null }, tense));
    return `${parts.reduce((out, part) => `${out}${JOINS[Math.floor(r() * JOINS.length)]}${part}`)}.`;
}

/**
 * The pairs: one or two source sentences (mostly past, now and then present) of one or two clauses, now and then a
 * prior, and a sentence restating one or two of those clauses, mostly in the present, its negation now and then turned
 * around, its object now and then changed, its subject now and then dropped. So most pairs are grounded, some only
 * through the fold, and some flip a negation the sources hold.
 */
function generatedPairs(count: number): Generated[] {
    const out: Generated[] = [];
    for (let seed = 1; out.length < count; seed++) {
        const r = mulberry32(seed);
        const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
        const shape = (): ClauseShape => ({ subject: pick(SUBJECTS), verb: pick(VERBS), negation: pick(NEGATIONS), object: r() < 0.75 ? pick(OBJECTS) : null });
        const sourceShapes = Array.from({ length: r() < 0.5 ? 1 : 2 }, () => Array.from({ length: r() < 0.5 ? 1 : 2 }, shape));
        const priorShapes = r() < 0.2 ? [[shape()]] : [];
        const pool = [...sourceShapes.flat(), ...priorShapes.flat()];
        const restated = Array.from({ length: r() < 0.6 ? 1 : 2 }, (): ClauseShape => {
            const c = pick(pool);
            const negation = r() < 0.3 ? (c.negation === 'NONE' ? pick(['NEVER', 'DID_NOT', 'NO'] as const) : 'NONE') : c.negation;
            return { ...c, negation, object: r() < 0.1 ? pick(OBJECTS) : c.object };
        });
        const sources = sourceShapes.map((shapes) => sentenceFrom(r, shapes, r() < 0.85 ? 'past' : 'present'));
        const prior = priorShapes.map((shapes) => sentenceFrom(r, shapes, 'past'));
        out.push({ seed, sentence: sentenceFrom(r, restated, r() < 0.8 ? 'present' : 'past'), sources, prior });
    }
    return out;
}

describe('D108’s properties over generated pairs', () => {
    const PAIRS = generatedPairs(6000);
    const all = (p: Generated) => [...p.sources, ...p.prior];
    const grounding = (p: Generated) => groundingOf(p.sentence, all(p));

    it('polarityKept never keeps what 7b001929’s check refused (any flip the old check caught stays caught)', () => {
        const kept = PAIRS.filter((p) => polarityKept(p.sentence, p.sources, p.prior) && !polarityKeptBeforeFold(p.sentence, p.sources, p.prior));
        expect(kept).toEqual([]);
    });

    it('grounded without the fold, polarityKept is exactly 7b001929’s check AND the same rule read folded (no per-word rule, no sentence rule)', () => {
        const differ = PAIRS.filter((p) => grounding(p) === 'NO_FOLD').filter(
            (p) => polarityKept(p.sentence, p.sources, p.prior) !== (polarityKeptBeforeFold(p.sentence, p.sources, p.prior) && foldedBestMatchKept(p.sentence, p.sources, p.prior)),
        );
        expect(differ).toEqual([]);
    });

    it('grounded without the fold, polarityFlippedByFold flags exactly what the fold-met best match flags (implies it, and nothing else refuses)', () => {
        const differ = PAIRS.filter((p) => grounding(p) === 'NO_FOLD').filter((p) => polarityFlippedByFold(p.sentence, all(p)) !== flaggedByFoldMetBestMatch(p.sentence, all(p)));
        expect(differ).toEqual([]);
    });

    it('grounded only through the fold, polarityKept is exactly 7b001929’s check AND the folded best match AND the strict hold; polarityFlippedByFold is its negation', () => {
        const only = PAIRS.filter((p) => grounding(p) === 'ONLY_FOLD');
        const expected = (p: Generated) =>
            polarityKeptBeforeFold(p.sentence, p.sources, p.prior) && foldedBestMatchKept(p.sentence, p.sources, p.prior) && !flaggedByStrictHold(p.sentence, all(p));
        expect(only.filter((p) => polarityKept(p.sentence, p.sources, p.prior) !== expected(p))).toEqual([]);
        expect(only.filter((p) => polarityFlippedByFold(p.sentence, all(p)) === polarityKept(p.sentence, all(p)))).toEqual([]);
    });

    it('the population is not vacuous: every part of the rule decides some pair (rule 6)', () => {
        const noFold = PAIRS.filter((p) => grounding(p) === 'NO_FOLD');
        const onlyFold = PAIRS.filter((p) => grounding(p) === 'ONLY_FOLD');
        const counts = {
            groundedWithoutTheFold: noFold.length,
            groundedOnlyThroughTheFold: onlyFold.length,
            // (a): refused by 7b001929's check, grounded without the fold.
            refusedBeforeTheFold: noFold.filter((p) => !polarityKeptBeforeFold(p.sentence, p.sources, p.prior)).length,
            // (b) beyond (a): kept by 7b001929's check, refused folded.
            refusedOnlyFolded: noFold.filter((p) => polarityKeptBeforeFold(p.sentence, p.sources, p.prior) && !foldedBestMatchKept(p.sentence, p.sources, p.prior)).length,
            // (c) beyond (a) and (b): only the strict hold refuses.
            refusedOnlyByTheStrictHold: onlyFold.filter(
                (p) => polarityKeptBeforeFold(p.sentence, p.sources, p.prior) && foldedBestMatchKept(p.sentence, p.sources, p.prior) && !polarityKept(p.sentence, p.sources, p.prior),
            ).length,
            keptOnlyThroughTheFold: onlyFold.filter((p) => polarityKept(p.sentence, p.sources, p.prior)).length,
            flaggedWithoutTheFold: noFold.filter((p) => polarityFlippedByFold(p.sentence, all(p))).length,
            // Sentences with an irregular verb, a comma, a "but": the shapes the rules read.
            withAComma: PAIRS.filter((p) => all(p).some((s) => s.includes(','))).length,
            withNotOrNever: PAIRS.filter((p) => /\b(?:not|never|no)\b/.test(p.sentence)).length,
        };
        // Each count at least 20 (a failure names the thin ones with their counts).
        expect(Object.entries(counts).filter(([, n]) => n < 20)).toEqual([]);
        // Every generated sentence is made of the listed words: the tokeniser reads them as intended.
        expect(new Set(PAIRS.flatMap((p) => contentTokens(p.sentence))).has('forgive')).toBe(true);
    });
});
