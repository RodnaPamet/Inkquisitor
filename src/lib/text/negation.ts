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
 * NEVER WORSE THAN BEFORE (D108, 2026-12-29; it replaces D105's first rules).
 * "Before" is the check as it stood at 7b001929, the commit before the fold, and
 * `polarityKept` is now the AND of three parts:
 *
 *   (a) THE CHECK AS IT WAS: the best-match rule over clauses read unfolded,
 *       every key its own token (`unfoldedPolarity`). Any flip it refused is
 *       refused still, whatever the fold grounds or ties ("Mara thanks Tomas
 *       warmly and tells Ilse." against "Mara never thanked Tomas warmly." beside
 *       "Mara told Ilse and Tomas.": folded, the two clauses tie and one agrees;
 *       unfolded, the negating clause is the one best match).
 *   (b) THE SAME RULE READ FOLDED (`foldedPolarity`): an irregular past meets its
 *       verb, so a dropped "never" on it is seen in the best-matching clause
 *       ("She tells him." against "She never told him.").
 *   (c) THE STRICT HOLD, asked only of a sentence grounded ONLY through the fold
 *       (`groundedOnlyThroughFold`, refused UNGROUNDED before the fold, so
 *       whatever it keeps is new): the PER-WORD rule (`flippedThroughFold`: a word
 *       some source clause meets through the fold, "forgives" against "forgave",
 *       flipped against every source clause holding it) and the SENTENCE rule
 *       (`flippedAgainstEverySourceSentence`: a folded content token held only by
 *       source sentences negated the other way, each sentence read whole, so no
 *       comma, colon or "but" hides its negation: "Mara forgives Tomas." against
 *       "Mara never, after all, forgave Tomas."; "Kiri takes the boat." against
 *       "Not Kiri but Ilse took the boat."; "Kiri takes and thanks." against "Kiri
 *       took the boat." beside "Kiri never thanked Ilse."). Prior and evidence
 *       are read together there: a word is kept when any holder agrees.
 *
 * A sentence grounded without the fold is never asked (c), so no faithful
 * sentence the check kept before is refused by it ("Mara forgives Tomas and sails
 * to the harbour with Ilse." against "No one knew that Mara forgave Tomas." beside
 * "Mara sailed to the harbour with Ilse and Tomas." is kept). It is refused only
 * where (a) refused it or where (b), its best match read folded, sees a flip.
 *
 * WHERE ONLY GROUNDING IS ASKED (D105, as D108 restates it). Two validators hold
 * a sentence to grounding and to no polarity check: an interview recommendation
 * resting on stored values and answers alone (issue #102 keeps the strict checks
 * for the summary basis) and a bible fact's thread title. A flipped negation on a
 * regular verb always passed them, and still does. `polarityFlippedByFold` asks,
 * sentence by sentence:
 *
 *   - of a sentence grounded only through the fold: the whole of `polarityKept`,
 *     (c) included. Every sentence it refuses was refused UNGROUNDED before.
 *   - of any other grounded sentence: only the best-match rule read folded and
 *     judged on the words the sentence and its best-matching source clause meet
 *     THROUGH THE FOLD ("Mara forgives Tomas for the fire." against "Mara never
 *     forgave Tomas for the fire."). Those validators kept that sentence before,
 *     with no polarity check at all: the owner's rule is that the negation change
 *     seen once irregular verbs are matched is refused, wherever the grounding
 *     came from.
 *
 * A sentence with no token the fold maps (its accepted collisions included,
 * `irregular-verbs.ts`) in another form than its sources' is never grounded only
 * through the fold and meets no word through it, so both functions answer it as
 * before the fold. A double negation reads as negated, by every rule: a faithful
 * paraphrase of one is refused (newly grounded, as polarity changed; grounded
 * without the fold, by the two validators above where its verb is met through the
 * fold, "Mara forgives Tomas for the fire at the harbour." from "No one knew that
 * Mara forgave Tomas for the fire at the harbour.").
 *
 * WHAT THE RULES STILL LET THROUGH (each found and tested in
 * `tests/unit/text/polarity-never-worse.test.ts`):
 *
 *   - D108'S ACCEPTED RESIDUAL. In a sentence grounded only through the fold, a
 *     flip in one source sentence when each word of the sentence is also held, on
 *     the sentence's side, by another source sentence and the best match ties or
 *     agrees: "Kiri takes the boat." against "Kiri took the oar to the boat."
 *     beside "Kiri never took the boat.". Refused UNGROUNDED before the fold,
 *     kept now, by every validator: a flipped negation the fold lets through.
 *   - In a sentence grounded without the fold, a flip in a source clause that
 *     loses or ties the best-match contest, on a regular word or one met through
 *     the fold ("Mara forgives Tomas and tells Ilse about the harbour fire."
 *     against "Mara never forgave Tomas." beside "Mara told Ilse and Tomas about
 *     the harbour fire."), and a negation a comma or a contrasting conjunction
 *     cuts from its word ("Mara forgives Tomas for the fire." against "Mara never,
 *     after all, forgave Tomas for the fire."). Kept before the fold too, by
 *     every validator: D108 keeps them as they were.
 *   - A negation spelt another way, in any sentence (above).
 *
 * And the price of the strict hold: a faithful sentence only the fold grounds is
 * refused when one of its words is held only by sentences of the other polarity
 * ("Kiri takes the oar." from "Kiri took the oar but never took the boat."; "Kiri
 * takes the boat." from "Kiri took the boat, but never thanked Ilse."), as before
 * the fold it was refused as ungrounded.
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
 * A clause's polarised tokens in one of the two readings the check makes (D108): `under` is each key's polarity and
 * `from` the token `polarisedTokens` read it from. Read AS BEFORE THE FOLD (`unfoldedPolarity`), every key is its own
 * token; read FOLDED (`foldedPolarity`, D104), each key is folded as grounding folds it, and where two tokens of one
 * clause fold to one key the first keeps its polarity and is its `from`, as `polarisedTokens` keeps a repeated token's
 * first. Copies: the map `polarisedTokens` returns is not touched. For `polarityKept` and `polarityFlippedByFold` alone.
 */
interface ReadClause {
    readonly under: ReadonlyMap<string, boolean>;
    readonly from: ReadonlyMap<string, string>;
}

/** One of the two readings of a clause's polarised tokens. */
type Reading = (polarised: ReadonlyMap<string, boolean>) => ReadClause;

/** A clause as the check read it before the fold (7b001929, D108's first reading): every key its own token. */
const unfoldedPolarity: Reading = (polarised) => ({ under: polarised, from: new Map([...polarised.keys()].map((token) => [token, token])) });

/** A clause with each key folded (`foldIrregular`, D104): the one place this module folds. */
function foldedPolarity(polarised: ReadonlyMap<string, boolean>): ReadClause {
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

/** The clauses of `text`, polarised, in one reading. */
function readClauses(text: string, reading: Reading): ReadClause[] {
    return clauses(text).map((c) => reading(polarisedTokens(c)));
}

/** Which shared words a match is judged on: every one, or only those met through the fold. */
type Judged = (key: string, mine: ReadClause, src: ReadClause) => boolean;
const EVERY_SHARED_WORD: Judged = () => true;
/** The two clauses meet on this word only through the fold, an irregular form against another form of its verb. */
const MET_THROUGH_FOLD: Judged = (key, mine, src) => mine.from.get(key) !== src.from.get(key);

/**
 * The source clauses sharing the most content words with `mine`, and whether one of them agrees on the polarity of
 * every shared word `judged` names.
 */
function bestMatch(mine: ReadClause, sourceClauses: readonly ReadClause[], judged: Judged = EVERY_SHARED_WORD): { shared: number; agrees: boolean } {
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
 * THE BEST-MATCH RULE (2.H), in one reading: each clause of `text` agrees with a best-matching source clause (the one
 * sharing the most content words; of several tied, any one) on whether each shared word stands under a negation.
 *
 * `prior` is what the sentence REPLACES (an UPDATE's stored value): grounding may draw on it, but the answers are the
 * evidence for the change. A clause that restates mostly an evidence clause (shares at least half its content words with
 * one) keeps THAT clause's polarity, even where the stored value said the opposite: "Mara does not trust her brother
 * Tomas" from the answer "Mara doesn't trust Tomas" over the stored "Mara trusts her brother Tomas" is the correction the
 * answer asked for, and the stored clause, sharing more words, used to refuse it. Any other clause is judged against the
 * best match among evidence and prior together; with no prior nothing changes. Read before the fold
 * (`unfoldedPolarity`), this is 7b001929's `polarityKept`, word for word.
 */
function keptByBestMatch(text: string, sources: readonly string[], prior: readonly string[], reading: Reading): boolean {
    const evidence = sources.flatMap((s) => readClauses(s, reading));
    const everything = prior.length === 0 ? evidence : [...evidence, ...prior.flatMap((p) => readClauses(p, reading))];
    for (const mine of readClauses(text, reading)) {
        if (mine.under.size === 0) continue;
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
 * THE PER-WORD RULE (D105; one half of D108's strict hold): some word of `mine` that a source clause meets THROUGH THE
 * FOLD stands, in `mine`, on the other side of a negation from EVERY source clause holding it. A word no source clause
 * meets through the fold is never judged here, nor is a word one holder agrees on, whatever the others say.
 */
function flippedThroughFold(mine: ReadClause, sourceClauses: readonly ReadClause[]): boolean {
    for (const [key, negatedHere] of mine.under) {
        const holders = sourceClauses.filter((src) => src.under.has(key));
        if (!holders.some((src) => MET_THROUGH_FOLD(key, mine, src))) continue;
        if (holders.every((src) => src.under.get(key) !== negatedHere)) return true;
    }
    return false;
}

/**
 * A source SENTENCE as the sentence rule reads it: whether it holds a negating word anywhere (`negated`, which no comma,
 * colon or contrasting conjunction cuts), and its content tokens, each folded as grounding folds them.
 */
interface SourceSentence {
    readonly negated: boolean;
    readonly tokens: ReadonlySet<string>;
}

/**
 * A sentence's content tokens, folded: the tokens grounding compares, but for the negating words themselves, which
 * `polarisedTokens` reads as negations rather than words. A negating word is held only by a negated sentence and, written
 * in the sentence, makes it negated, so leaving it out changes no answer.
 */
const foldedTokens = (text: string): ReadonlySet<string> => new Set(foldedPolarity(polarisedTokens(text)).under.keys());

function sourceSentences(sources: readonly string[]): SourceSentence[] {
    return sources.flatMap((s) => sentences(s)).map((s) => ({ negated: negated(s), tokens: foldedTokens(s) }));
}

/**
 * THE SENTENCE RULE (D105; the other half of D108's strict hold): some folded content token of `sentence` is held by
 * one or more source sentences, and EVERY sentence holding it stands on the other side of a negation from `sentence`,
 * each read whole (`negated`). One holder of the sentence's own polarity keeps the token, and a token no source sentence
 * holds is grounding's to judge, not this rule's. Read whole, so a negation a comma or a "but" splits from its verb is
 * seen ("Mara never, after all, forgave Tomas."), where the clause rules do not see it.
 */
function flippedAgainstEverySourceSentence(sentence: string, holders: readonly SourceSentence[]): boolean {
    const negatedHere = negated(sentence);
    for (const token of foldedTokens(sentence)) {
        const holding = holders.filter((h) => h.tokens.has(token));
        if (holding.length > 0 && holding.every((h) => h.negated !== negatedHere)) return true;
    }
    return false;
}

/**
 * D108's STRICT HOLD, for one sentence grounded only through the fold: true when it flips by the per-word rule
 * (`flippedThroughFold`, over every clause of `sources`) or by the sentence rule (`flippedAgainstEverySourceSentence`,
 * over every sentence of `sources`). `sources` is evidence and prior together: a word is kept when any holder, of
 * either, agrees.
 */
function flippedUnderStrictHold(sentence: string, sources: readonly string[]): boolean {
    const sourceClauses = sources.flatMap((s) => readClauses(s, foldedPolarity));
    if (readClauses(sentence, foldedPolarity).some((mine) => flippedThroughFold(mine, sourceClauses))) return true;
    return flippedAgainstEverySourceSentence(sentence, sourceSentences(sources));
}

/**
 * Does `sentence` keep the polarity of `sources` (and `prior`, what it replaces)? D108 ("never worse than before"): ALL of
 *
 *   (a) THE CHECK AS IT WAS BEFORE THE FOLD: the best-match rule (`keptByBestMatch`) read before the fold, every key its
 *       own token. This is 7b001929's `polarityKept`, so every flip it refused is refused still, whatever the fold
 *       grounds or matches: "Mara thanks Tomas warmly and tells Ilse." against "Mara never thanked Tomas warmly." beside
 *       "Mara told Ilse and Tomas." (the folded reading ties the two clauses, and one agrees);
 *   (b) THE SAME RULE READ FOLDED (`foldedPolarity`, D104): an irregular past meets its verb as it does in grounding, so
 *       a dropped "never" on it is seen in the best-matching clause ("She tells him." against "She never told him.";
 *       "Mara forgives Tomas." against "Mara never forgave Tomas." beside "Mara forgives Ilse.");
 *   (c) for each sentence grounded ONLY through the fold (`groundedOnlyThroughFold` over `sources` and `prior` together:
 *       refused UNGROUNDED before the fold), THE STRICT HOLD (`flippedUnderStrictHold`): no word met through the fold
 *       flipped against every source clause holding it (the per-word rule), and no folded content token held only by
 *       source sentences negated the other way, each read whole (the sentence rule). A sentence grounded without the
 *       fold is not asked (c), so no faithful sentence 7b001929 kept is refused by it.
 *
 * What it does NOT see, each kept as before the fold: a flip in a source clause that loses or ties the best-match
 * contest, in a sentence grounded without the fold ("Mara forgives Tomas and tells Ilse about the harbour fire."
 * against "Mara never forgave Tomas." beside "Mara told Ilse about the harbour fire and Tomas."); a negation a comma or
 * a contrasting conjunction cuts from its word, in the same sentences; a negation spelt another way. And in a sentence
 * grounded only through the fold, a flip in one source sentence when every word is also held, on the sentence's side,
 * by another and the clause contest ties or agrees (the module header's accepted residual).
 */
export function polarityKept(sentence: string, sources: readonly string[], prior: readonly string[] = []): boolean {
    if (!keptByBestMatch(sentence, sources, prior, unfoldedPolarity)) return false;
    if (!keptByBestMatch(sentence, sources, prior, foldedPolarity)) return false;
    const all = prior.length === 0 ? sources : [...sources, ...prior];
    return sentences(sentence).every((s) => !groundedOnlyThroughFold(s, all) || !flippedUnderStrictHold(s, all));
}

/**
 * D105 and D108: does the irregular verb fold let a flipped negation of `text` through a validator that asks grounding
 * and NO polarity check (an interview recommendation resting on stored values and answers, a bible fact's thread title)?
 * Sentence by sentence:
 *
 *   - grounded only through the fold (`groundedOnlyThroughFold`: refused UNGROUNDED before the fold, so whatever it
 *     keeps is new): true unless `polarityKept(sentence, sources)` holds, all three of its parts, the strict hold
 *     included. Every sentence this refuses was refused before the fold, as ungrounded;
 *   - grounded without the fold (those validators kept it before the fold, flipped or not): true only when a clause's
 *     best-matching source clause disagrees on a word the two meet ONLY THROUGH THE FOLD ("forgives" and "forgave"),
 *     the other shared words not judged: "Mara forgives Tomas for the fire." against "Mara never forgave Tomas for the
 *     fire.". A regular verb's flip is kept as it always was ("Mara walks home." against "Mara never walked home."),
 *     and so is a fold-met flip in a source clause that loses the best-match contest ("Mara forgives Tomas and tells
 *     Ilse about the harbour fire." against "Mara never forgave Tomas." beside "Mara told Ilse about the harbour fire
 *     and Tomas."), as before the fold.
 *
 * A sentence with no token the fold maps (its accepted collisions included, `irregular-verbs.ts`) in another form than
 * its sources' is never in the first case and has no word met through the fold, so it reads false: those validators
 * answer it exactly as before the fold.
 */
export function polarityFlippedByFold(text: string, sources: readonly string[]): boolean {
    const evidence = sources.flatMap((s) => readClauses(s, foldedPolarity));
    for (const sentence of sentences(text)) {
        if (groundedOnlyThroughFold(sentence, sources)) {
            if (!polarityKept(sentence, sources)) return true;
            continue;
        }
        for (const mine of readClauses(sentence, foldedPolarity)) {
            if (mine.under.size === 0) continue;
            const match = bestMatch(mine, evidence, MET_THROUGH_FOLD);
            if (match.shared > 0 && !match.agrees) return true;
        }
    }
    return false;
}

/**
 * D109 (the pattern reading's window). Does `sentence`, which its window grounds ONLY THROUGH THE FOLD (the caller
 * decides that, by coverage alone, as NEAR compares the window), change a negation the window holds? The reading holds a
 * gloss to its QUOTE's negations (POLARITY_CHANGED), so a negation such a sentence changes against the rest of the window
 * is one the fold let through: before the fold it was refused NOT_GROUNDED. True when `polarityKept` refuses it against
 * the window, or when some folded content token of it is held only by window parts negated the other way (the sentence
 * rule, each window sentence cut also at its semicolons, where the dissection's polarity reading closes an idiom; one
 * agreeing part keeps the token). The window is given in the dissection's polarity reading.
 */
export function windowPolarityChanged(sentence: string, window: readonly string[]): boolean {
    if (!polarityKept(sentence, window)) return true;
    const parts = window
        .flatMap((w) => sentences(w))
        .flatMap((s) => s.split(';'))
        .map((s) => s.trim())
        .filter((s) => s !== '');
    return flippedAgainstEverySourceSentence(sentence, sourceSentences(parts));
}
