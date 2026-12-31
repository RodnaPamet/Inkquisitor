/**
 * THE POLARITY CHECK AS IT WAS BEFORE THE FOLD, FROZEN (D108, "never worse than before"). `polarityKeptBeforeFold` is
 * `polarityKept` as commit 7b001929 (the commit before D104's irregular verb fold) wrote it in
 * `src/lib/text/negation.ts`: its negating words, its idioms, its clause cut, its polarised tokens and its best-match
 * rule with the evidence-over-prior reading, copied word for word. It imports only the tokeniser of
 * `src/lib/interview/text.ts` (`contentTokens`, `normaliseText`, `sentences`, `words`), which D104 left unchanged
 * because stored keys are built from it. The D108 tests hold the live check to it: whatever this refuses, the live
 * `polarityKept` refuses too. Never edit it to follow the live module: it is the "before".
 *
 * Beside it, three references the property tests compare the live functions with, each written from D108's words
 * rather than from the live module: the same best-match rule with every key folded (`foldedBestMatchKept`, D108's
 * (b)); the strict hold a sentence only the fold grounds is held to (`flaggedByStrictHold`, D108's (c): the per-word
 * rule and the sentence rule); and the best-match rule judged only on the words met through the fold
 * (`flaggedByFoldMetBestMatch`, the only rule `polarityFlippedByFold` asks of a sentence grounded without the fold).
 */
import { foldIrregular } from '@/lib/interview/irregular-verbs';
import { contentTokens, normaliseText, sentences, words } from '@/lib/interview/text';

/** Words that negate a clause on their own; a contraction ending in n't negates too. */
const NEGATORS: ReadonlySet<string> = new Set(['not', 'no', 'never', 'cannot', 'nor', 'neither', 'nobody', 'none', 'nothing', 'nowhere', 'noone']);

/** Where a sentence is cut into clauses: a comma, colon or semicolon, or a contrasting conjunction. */
const CLAUSE_BREAK = /[;:,]|\s\b(?:but|although|though|whereas|while|yet|however)\b/i;

/** Idioms in which a negating word negates nothing that follows. */
const NON_NEGATING_IDIOMS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
    ['not', new Set(['only', 'just', 'merely', 'simply'])],
    ['no', new Set(['doubt', 'matter', 'wonder'])],
]);

function isNegator(w: string): boolean {
    return NEGATORS.has(w) || /n['’]t$/.test(w);
}

function negatesAt(ws: readonly string[], i: number): boolean {
    if (!isNegator(ws[i])) return false;
    const next = ws[i + 1];
    return !(next !== undefined && NON_NEGATING_IDIOMS.get(ws[i])?.has(next));
}

/** The clauses of a text, as 7b001929 cut them. */
export function clausesBeforeFold(text: string): string[] {
    return sentences(text)
        .flatMap((s) => s.split(CLAUSE_BREAK))
        .map((c) => c.trim())
        .filter((c) => c !== '');
}

/** A clause's content tokens, each marked negated when a negating word comes before it, as 7b001929 read them. */
export function polarisedTokensBeforeFold(clause: string): Map<string, boolean> {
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

function bestMatch(mine: ReadonlyMap<string, boolean>, sourceClauses: ReadonlyArray<ReadonlyMap<string, boolean>>): { shared: number; agrees: boolean } {
    let best = 0;
    let agrees = false;
    for (const src of sourceClauses) {
        const shared = [...mine.keys()].filter((t) => src.has(t));
        if (shared.length === 0 || shared.length < best) continue;
        const same = shared.every((t) => src.get(t) === mine.get(t));
        agrees = shared.length > best ? same : agrees || same;
        best = shared.length;
    }
    return { shared: best, agrees };
}

/** 7b001929's rule, its clause maps read through `read` (the identity there; folded for D108's (b)). */
function keptBy(read: (polarised: Map<string, boolean>) => Map<string, boolean>, sentence: string, sources: readonly string[], prior: readonly string[]): boolean {
    const clauseMap = (c: string) => read(polarisedTokensBeforeFold(c));
    const evidence = sources.flatMap(clausesBeforeFold).map(clauseMap);
    const everything = prior.length === 0 ? evidence : [...evidence, ...prior.flatMap(clausesBeforeFold).map(clauseMap)];
    for (const clause of clausesBeforeFold(sentence)) {
        const mine = clauseMap(clause);
        if (mine.size === 0) continue;
        const fromEvidence = bestMatch(mine, evidence);
        if (fromEvidence.shared * 2 >= mine.size) {
            if (!fromEvidence.agrees) return false;
            continue;
        }
        const overall = bestMatch(mine, everything);
        if (overall.shared > 0 && !overall.agrees) return false;
    }
    return true;
}

/** `polarityKept` at 7b001929, the commit before the fold. */
export function polarityKeptBeforeFold(sentence: string, sources: readonly string[], prior: readonly string[] = []): boolean {
    return keptBy((m) => m, sentence, sources, prior);
}

/** A clause map with every key folded; where two tokens fold to one key, the first keeps its polarity. */
function folded(polarised: Map<string, boolean>): Map<string, boolean> {
    const out = new Map<string, boolean>();
    for (const [token, under] of polarised) if (!out.has(foldIrregular(token))) out.set(foldIrregular(token), under);
    return out;
}

/** D108's (b): the same best-match rule, every key of every clause folded as grounding folds it. */
export function foldedBestMatchKept(sentence: string, sources: readonly string[], prior: readonly string[] = []): boolean {
    return keptBy(folded, sentence, sources, prior);
}

/** A clause's (or a sentence's) polarised tokens with every key folded, and the token each key was read from. */
function foldedWithFrom(text: string): { under: Map<string, boolean>; from: Map<string, string> } {
    const under = new Map<string, boolean>();
    const from = new Map<string, string>();
    for (const [token, neg] of polarisedTokensBeforeFold(text)) {
        const key = foldIrregular(token);
        if (under.has(key)) continue;
        under.set(key, neg);
        from.set(key, token);
    }
    return { under, from };
}

/** Whether a sentence holds a negating word anywhere, no clause cut. */
function negatedWhole(sentence: string): boolean {
    const ws = words(normaliseText(sentence));
    return ws.some((_, i) => negatesAt(ws, i));
}

/**
 * D108's (c), the strict hold, for one sentence grounded only through the fold, against `sources` (evidence and prior
 * together): it FLIPS when (per-word) a word of one of its clauses that some source clause meets through the fold (the
 * two unfolded tokens differ) stands on the other side of a negation from every source clause holding it, or when
 * (sentence) a folded content token of it is held by one or more source sentences, every one of them negated the other
 * way, each sentence read whole.
 */
export function flaggedByStrictHold(sentence: string, sources: readonly string[]): boolean {
    const sourceClauses = sources.flatMap(clausesBeforeFold).map(foldedWithFrom);
    for (const mine of clausesBeforeFold(sentence).map(foldedWithFrom)) {
        for (const [key, neg] of mine.under) {
            const holders = sourceClauses.filter((src) => src.under.has(key));
            if (holders.some((src) => src.from.get(key) !== mine.from.get(key)) && holders.every((src) => src.under.get(key) !== neg)) return true;
        }
    }
    const own = negatedWhole(sentence);
    const sourceSentences = sources.flatMap(sentences).map((s) => ({ negated: negatedWhole(s), tokens: new Set(foldedWithFrom(s).under.keys()) }));
    for (const token of foldedWithFrom(sentence).under.keys()) {
        const holding = sourceSentences.filter((h) => h.tokens.has(token));
        if (holding.length > 0 && holding.every((h) => h.negated !== own)) return true;
    }
    return false;
}

/**
 * The rule `polarityFlippedByFold` asks of a sentence grounded without the fold (D108): some clause's best-matching
 * source clause, every key folded, disagrees on a word the two meet ONLY through the fold (the two unfolded tokens
 * differ); its other shared words are not judged, and of tied clauses one agreeing is enough.
 */
export function flaggedByFoldMetBestMatch(text: string, sources: readonly string[]): boolean {
    const evidence = sources.flatMap(clausesBeforeFold).map(foldedWithFrom);
    for (const clause of clausesBeforeFold(text)) {
        const mine = foldedWithFrom(clause);
        let best = 0;
        let agrees = false;
        for (const src of evidence) {
            const shared = [...mine.under.keys()].filter((k) => src.under.has(k));
            if (shared.length === 0 || shared.length < best) continue;
            const same = shared.filter((k) => mine.from.get(k) !== src.from.get(k)).every((k) => src.under.get(k) === mine.under.get(k));
            agrees = shared.length > best ? same : agrees || same;
            best = shared.length;
        }
        if (best > 0 && !agrees) return true;
    }
    return false;
}
