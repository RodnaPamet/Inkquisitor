/**
 * DOES A PROPOSED SENTENCE KEEP ITS SOURCE'S POLARITY? (Phase 2.H, issue #39
 * item 1.)
 *
 * Grounding (`groundSentence`, 2.2) is lexical: 70 % of a sentence's content
 * words must occur in its sources, and "not" is a stop word. So "she trusts
 * him" grounded on "she does not trust him", and the reverse, an added "not",
 * grounded too. This is the heuristic the validators run beside it: each
 * CLAUSE of the proposed sentence is matched to the source clauses that share
 * the most of its content words, and must agree with one of them on which of
 * the shared words stand under a negation (a negating word earlier in the
 * clause). A clause that shares no content word with
 * any source is left to grounding, which already refuses it.
 *
 * Clauses, not sentences, are compared because one source sentence can hold
 * both polarities ("She does not trust him, but she trusts his sister"; "a
 * custom, not a law"): a proposal of one half must not be refused for the
 * other. The price is a negation split from its verb by a comma ("she does
 * not, in truth, trust him"), which this does not see.
 *
 * A heuristic in validation, not a judge: a negation spelt another way
 * ("she distrusts him", "far from trusting him") is not seen, and a double
 * negation reads as negated. It catches the plain dropped or added "not",
 * which is the mistake a summariser makes.
 *
 * IRREGULAR VERBS MEET THEIR VERB HERE TOO (D104, 2026-12-29). Grounding folds an
 * irregular past or participle onto its verb (`foldIrregular`), so "She tells
 * him." is grounded in "She never told him."; this check must then see "tell"
 * on both sides, or the shared word it judges polarity by is missing and the
 * dropped "never" passes. `polarityKept` folds the token keys of every clause
 * it compares, the sentence's and the sources', privately, on copies.
 * `polarisedTokens` and `negated` are exported unfolded and unchanged: the
 * continuity rules read `polarisedTokens` to build stored propositions, and no
 * stored key moves.
 *
 * A WORD MET THROUGH THE FOLD IS JUDGED ON ITS OWN (D105, 2026-12-29). Matching a
 * clause to its best source clause judges only the words those two share: a word
 * the fold matches in ANOTHER source clause, one that loses the best-match
 * contest, was never judged, so "Mara forgives Tomas and tells Ilse." passed
 * against "Mara never forgave Tomas." beside "Mara told Ilse and Tomas.". So both
 * functions also apply a PER-WORD rule (`flippedThroughFold`), in union with the
 * best-match rule: for a word of the sentence that some source clause meets
 * through the fold (their unfolded tokens differ, "forgives" and "forgave"),
 * every source clause holding the word is read, and when every one of them
 * disagrees with the sentence on whether the word stands under a negation, the
 * polarity is not kept. One clause holding it on the sentence's side is enough.
 * A word no source clause meets through the fold (a regular verb, a noun, an
 * irregular verb in the same form) is never judged by that rule, so the rule
 * changes nothing for a sentence of such words. In `polarityKept` the per-word
 * rule reads evidence and prior together, so a word is kept when any clause
 * holding it, of either, agrees.
 *
 * WHERE ONLY GROUNDING IS ASKED, THE FOLD IS HELD TO ITS NEGATIONS (D105,
 * 2026-12-29). Two validators hold a sentence to grounding and to no polarity
 * check: an interview recommendation resting on stored values and answers alone
 * (issue #102 keeps the strict checks for the summary basis) and a bible fact's
 * thread title. There a flipped negation on a regular verb always passed, and
 * still does. On an irregular verb grounding used to miss the verb, and now
 * meets it, so the fold would let a flipped negation through in two ways, and
 * `polarityFlippedByFold` refuses each, sentence by sentence, as far as the
 * rules below read (the owner's rule is that the fold let no new flipped
 * negation through; the last paragraph names the one case it does not yet meet):
 *
 *   - A sentence grounded ONLY through the fold (`groundedOnlyThroughFold`: under
 *     the 70 % unfolded, over it folded) was refused UNGROUNDED before the fold,
 *     so whatever polarity it changes is new: it is held to the whole of
 *     `polarityKept`, the regular words included, each read as `polarityKept`
 *     reads it ("Kiri finds the key." against "Kiri found no key.", the flip on
 *     "key").
 *   - Any other grounded sentence was grounded before the fold too, and is held
 *     only on the words met through the fold: the per-word rule above, and the
 *     best-match rule judging those words alone ("Mara forgives Tomas." against
 *     "Mara never forgave Tomas." beside "Mara forgives Ilse.": its best match
 *     flips forgive). That also refuses such a flip where the sentence's other
 *     words carried it past the 70 % before the fold ("Mara forgives Tomas for
 *     the fire" against "Mara never forgave Tomas for the fire"), which those
 *     validators kept then: the owner's rule is that the negation change seen
 *     once irregular verbs are matched is refused, wherever the grounding came
 *     from.
 *
 * So a sentence with no irregular verb in another form than its sources' is
 * answered as before: it is never grounded only through the fold, and no word of
 * it is met through the fold. Three readings to know. A double negation reads as
 * negated (above): a faithful paraphrase of one ("Kiri finds the key." from "It
 * is not true that Kiri never found the key."), newly grounded through the fold,
 * is refused as polarity changed, as before the fold it was refused as
 * ungrounded. An irregular verb flipped in the SAME form is not met through the
 * fold, and in a sentence grounded without the fold passes those two validators
 * as it did, unless another source clause meets that word through the fold and
 * disagrees with the sentence too: then the per-word rule refuses it, where
 * before the fold it passed ("Mara forgave Tomas." against "Mara never forgave
 * Tomas." beside "Mara never forgives Ilse."). And the best-match rule's old
 * limit stays for every word the per-word rule does not read: `polarityKept`
 * judges a regular word only against the source clause its clause best matches
 * (a tie agreeing when any tied clause agrees), so a regular verb flipped in a
 * source clause that loses or ties that contest ("Mara thanks Tomas and greets
 * Ilse." against "Mara never thanked Tomas." beside "Mara greeted Ilse and
 * Tomas.") is not seen, by either function. In a sentence grounded only through
 * the fold that is a flipped negation the fold lets through, where before it the
 * sentence was refused UNGROUNDED, in those two validators and in every one
 * that asks `polarityKept`: "Kiri takes and thanks." against "Kiri took the
 * boat." beside "Kiri never thanked Ilse.", or as a thread title on the one quote
 * "Kiri took the boat, but never thanked Ilse.". It is the one case found in
 * which D105's rule is not met.
 */
import { foldIrregular } from '@/lib/interview/irregular-verbs';
import { contentTokens, groundedOnlyThroughFold, normaliseText, sentences, words } from '@/lib/interview/text';

/** Words that negate a clause on their own; a contraction ending in n't negates too. */
const NEGATORS: ReadonlySet<string> = new Set(['not', 'no', 'never', 'cannot', 'nor', 'neither', 'nobody', 'none', 'nothing', 'nowhere', 'noone']);

/**
 * Where a sentence is cut into clauses: a comma, colon or semicolon, or a
 * contrasting conjunction. Commas too, because a contrastive negation hangs
 * off its own phrase ("It was the autumn, not the spring: October 1961";
 * "only in the kitchen chapters, not at the wedding"): the phrase it negates
 * is not the one a proposal restates.
 */
const CLAUSE_BREAK = /[;:,]|\s\b(?:but|although|though|whereas|while|yet|however)\b/i;

/**
 * Idioms in which a negating word negates nothing that follows: "not only
 * brave but kind" says she IS brave, "there is no doubt she loves him" that
 * she does. Read as negations they refused the faithful "She is brave." and
 * "She loves him." The negating word, then the word after it.
 */
const NON_NEGATING_IDIOMS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
    ['not', new Set(['only', 'just', 'merely', 'simply'])],
    ['no', new Set(['doubt', 'matter', 'wonder'])],
]);

/** True when a normalised word negates on its own. */
function isNegator(w: string): boolean {
    return NEGATORS.has(w) || /n['’]t$/.test(w);
}

/** True when the word at `i` negates what follows it (a negator, not opening one of the idioms above). */
function negatesAt(ws: readonly string[], i: number): boolean {
    if (!isNegator(ws[i])) return false;
    const next = ws[i + 1];
    return !(next !== undefined && NON_NEGATING_IDIOMS.get(ws[i])?.has(next));
}

/** True when the clause holds a negating word. */
export function negated(clause: string): boolean {
    const ws = words(normaliseText(clause));
    return ws.some((_, i) => negatesAt(ws, i));
}

/** The clauses of a text: its sentences, each cut at its joints. */
export function clauses(text: string): string[] {
    return sentences(text)
        .flatMap((s) => s.split(CLAUSE_BREAK))
        .map((c) => c.trim())
        .filter((c) => c !== '');
}

/**
 * A clause's content tokens, each marked NEGATED when a negating word comes
 * before it in the clause: "Ilse does not keep the lighthouse" negates
 * keep and lighthouse, not Ilse; "people could not see their hands" negates
 * neither "dust" nor "darkness" earlier in the same clause.
 */
export function polarisedTokens(clause: string): Map<string, boolean> {
    const out = new Map<string, boolean>();
    let under = false;
    const ws = words(normaliseText(clause));
    for (const [i, w] of ws.entries()) {
        if (isNegator(w)) {
            if (negatesAt(ws, i)) under = true;
            continue;
        }
        for (const t of contentTokens(w)) if (!out.has(t)) out.set(t, under);
    }
    return out;
}

/**
 * A clause's polarised tokens with each key folded (`foldIrregular`, D104): `under` is each key's polarity and `from`
 * the unfolded token it was read from. A copy: the map `polarisedTokens` returns is not touched. Where two tokens of
 * one clause fold to one key, the first keeps its polarity and is its `from`, as `polarisedTokens` keeps a repeated
 * token's first. For `polarityKept` and `polarityFlippedByFold` alone.
 */
interface FoldedClause {
    readonly under: ReadonlyMap<string, boolean>;
    readonly from: ReadonlyMap<string, string>;
}

function foldedPolarity(polarised: ReadonlyMap<string, boolean>): FoldedClause {
    const under = new Map<string, boolean>();
    const from = new Map<string, string>();
    for (const [token, negatedHere] of polarised) {
        const key = foldIrregular(token);
        if (under.has(key)) continue;
        under.set(key, negatedHere);
        from.set(key, token);
    }
    return { under, from };
}

/** The clauses of `text`, polarised and folded. */
function foldedClauses(text: string): FoldedClause[] {
    return clauses(text).map((c) => foldedPolarity(polarisedTokens(c)));
}

/** Which shared words a match is judged on: every one (`polarityKept`), or only those met through the fold. */
type Judged = (key: string, mine: FoldedClause, src: FoldedClause) => boolean;
const EVERY_SHARED_WORD: Judged = () => true;
/** D105: the two clauses meet on this word only through the fold, an irregular form against another form of its verb. */
const MET_THROUGH_FOLD: Judged = (key, mine, src) => mine.from.get(key) !== src.from.get(key);

/**
 * The source clauses sharing the most content words with `mine`, and whether one of them agrees on the polarity of
 * every shared word `judged` names.
 */
function bestMatch(mine: FoldedClause, sourceClauses: readonly FoldedClause[], judged: Judged = EVERY_SHARED_WORD): { shared: number; agrees: boolean } {
    let best = 0;
    let agrees = false;
    for (const src of sourceClauses) {
        const shared = [...mine.under.keys()].filter((t) => src.under.has(t));
        if (shared.length === 0 || shared.length < best) continue;
        const same = shared.filter((t) => judged(t, mine, src)).every((t) => src.under.get(t) === mine.under.get(t));
        agrees = shared.length > best ? same : agrees || same;
        best = shared.length;
    }
    return { shared: best, agrees };
}

/**
 * THE PER-WORD RULE (D105; the module header): some word of `mine` that a source clause meets THROUGH THE FOLD stands,
 * in `mine`, on the other side of a negation from EVERY source clause holding it. A word no source clause meets through
 * the fold is never judged here, nor is a word one holder agrees on, whatever the others say.
 */
function flippedThroughFold(mine: FoldedClause, sourceClauses: readonly FoldedClause[]): boolean {
    for (const [key, negatedHere] of mine.under) {
        const holders = sourceClauses.filter((src) => src.under.has(key));
        if (!holders.some((src) => MET_THROUGH_FOLD(key, mine, src))) continue;
        if (holders.every((src) => src.under.get(key) !== negatedHere)) return true;
    }
    return false;
}

/**
 * Each clause of `sentence` agrees with a best-matching source clause (the
 * one sharing the most content words) on whether each shared word is under a
 * negation, and no word of it met through the fold is flipped against every
 * source clause holding it (the per-word rule, `flippedThroughFold`).
 *
 * `prior` is what the sentence REPLACES (an UPDATE's stored value): grounding
 * may draw on it, but the answers are the evidence for the change. A clause
 * that restates mostly an evidence clause (shares at least half its content
 * words with one) keeps THAT clause's polarity, even where the stored value
 * said the opposite: "Mara does not trust her brother Tomas" from the answer
 * "Mara doesn't trust Tomas" over the stored "Mara trusts her brother Tomas"
 * is the correction the answer asked for, and the stored clause, sharing more
 * words, used to refuse it. Any other clause is judged against the best match
 * among evidence and prior together, as before; with no prior nothing changes.
 * The per-word rule reads evidence and prior together: a word met through the
 * fold is kept when any clause holding it, of either, agrees. Every clause's
 * token keys are folded (`foldedClauses`, D104) before they are compared, so an
 * irregular past meets its verb as it does in grounding. A regular word is still
 * judged only against the best-matching clause (the module header's old limit).
 */
export function polarityKept(sentence: string, sources: readonly string[], prior: readonly string[] = []): boolean {
    const evidence = sources.flatMap((s) => foldedClauses(s));
    const everything = prior.length === 0 ? evidence : [...evidence, ...prior.flatMap((p) => foldedClauses(p))];
    for (const mine of foldedClauses(sentence)) {
        if (mine.under.size === 0) continue;
        if (flippedThroughFold(mine, everything)) return false;
        const fromEvidence = bestMatch(mine, evidence);
        if (fromEvidence.shared * 2 >= mine.under.size) {
            if (!fromEvidence.agrees) return false;
            continue;
        }
        const overall = bestMatch(mine, everything);
        if (overall.shared > 0 && !overall.agrees) return false;
    }
    return true;
}

/**
 * D105: does the irregular verb fold let a flipped negation of `text` through a validator that asks grounding and no
 * polarity check (the module header)? Sentence by sentence:
 *
 *   - grounded only through the fold (`groundedOnlyThroughFold`, refused UNGROUNDED before D104): true when
 *     `polarityKept(sentence, sources)` is false, on any word it judges, regular or not (a regular word against the
 *     best-matching source clause only);
 *   - otherwise: true when a word the sentence and a source clause meet ONLY THROUGH THE FOLD ("forgives" and "forgave")
 *     is flipped against every source clause holding it (the per-word rule), or against the best-matching source
 *     clause, judged on such words alone ("Mara forgives Tomas" against "Mara never forgave Tomas").
 *
 * A word no source clause meets through the fold is never judged in the second case, and a sentence with no irregular
 * verb in another form than its sources' is never in the first, so such a sentence reads false and those validators
 * answer it as before the fold (a regular verb's flip, "Mara walks home" against "Mara never walked home", passes them
 * as it always did); so does an irregular verb repeated in the same form, unless another source clause meets it through
 * the fold (the per-word rule). The owner's rule (D105) is that the fold let no new flipped negation through them and
 * change nothing else for regular verbs; the module header names the one case found in which the first half is not met
 * (a regular word flipped in a source clause its clause does not best match, in a sentence grounded only through the
 * fold).
 */
export function polarityFlippedByFold(text: string, sources: readonly string[]): boolean {
    const evidence = sources.flatMap((s) => foldedClauses(s));
    for (const sentence of sentences(text)) {
        if (groundedOnlyThroughFold(sentence, sources)) {
            if (!polarityKept(sentence, sources)) return true;
            continue;
        }
        for (const mine of foldedClauses(sentence)) {
            if (mine.under.size === 0) continue;
            if (flippedThroughFold(mine, evidence)) return true;
            const match = bestMatch(mine, evidence, MET_THROUGH_FOLD);
            if (match.shared > 0 && !match.agrees) return true;
        }
    }
    return false;
}
