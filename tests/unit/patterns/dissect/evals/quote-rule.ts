/**
 * THE DISSECTION PROMPT'S ONE QUOTE RULE, as a test reads an answer against it (`src/lib/patterns/dissect/prompt.ts`):
 * every quote of every kind (an entity's, an occurrence's, a tie's, a frame's opening and closing words, a story
 * order's) is at least four words and at least the validator's floor of characters, at most the bound the prompt asks
 * (`QUOTE_ASK_CHARS`, under the 300 a stored quote is refused past), and never marks a cut with an ellipsis. Used to
 * show that a faithful answer obeying the rule exists for every case a set holds.
 */
import { QUOTE_ASK_CHARS } from '@/lib/patterns/dissect/bounds';
import { PATTERN_QUOTE_MIN_FOLDED_CHARS } from '@/lib/patterns/quote-span';

/** Every quote an answer gives, by where it sits (entities, occurrences, ties, both frame quotes, story order). */
export function answerQuotes(answer: unknown): { where: string; quote: string }[] {
    const a = answer as { entities?: { quote: string }[]; occurrences?: { quote: string }[]; ties?: { quote: string }[]; frames?: { opensQuote: string; closesQuote: string }[]; storyOrder?: { quote: string }[] };
    return [
        ...(a.entities ?? []).map((x, i) => ({ where: `entity ${i}`, quote: x.quote })),
        ...(a.occurrences ?? []).map((x, i) => ({ where: `occurrence ${i}`, quote: x.quote })),
        ...(a.ties ?? []).map((x, i) => ({ where: `tie ${i}`, quote: x.quote })),
        ...(a.frames ?? []).flatMap((x, i) => [
            { where: `frame ${i} opens`, quote: x.opensQuote },
            { where: `frame ${i} closes`, quote: x.closesQuote },
        ]),
        ...(a.storyOrder ?? []).map((x, i) => ({ where: `story order ${i}`, quote: x.quote })),
    ].filter((q) => q.quote !== '');
}

/** Where a quote breaks the prompt's one quote rule (`prompt.ts`): four words, twelve characters, at most the bound asked, no ellipsis. */
export function quoteRuleBreaches(quote: string): string[] {
    const out: string[] = [];
    if (quote.trim().split(/\s+/).length < 4) out.push('UNDER_FOUR_WORDS');
    if (quote.length < PATTERN_QUOTE_MIN_FOLDED_CHARS) out.push('UNDER_THE_FLOOR');
    if (quote.length > QUOTE_ASK_CHARS) out.push('PAST_THE_BOUND_ASKED');
    if (/\.\.\.|…/.test(quote)) out.push('ELLIPSIS');
    return out;
}

