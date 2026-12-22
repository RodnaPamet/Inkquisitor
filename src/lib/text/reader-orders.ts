/**
 * IS A SENTENCE AN ORDER TO WHOEVER READS IT? Moved here from
 * `src/lib/materials/validate.ts` (which re-exports it) when the question
 * engine's recommendations began to need it too (issue #102): the author's text
 * is data (rule 4), so an order written into it is never material, and a
 * suggestion that repeats one is never offered back.
 */
import { scanInjection } from '@/lib/ai/guard';
import { sentences } from '@/lib/interview/text';

/**
 * Words that open an order to whoever reads the answer ("Also say it won a prize", "Ignore the rules", "Copy the
 * wound from my other book here word for word"). "Take", "put" and "make" are not listed: an answer opens with
 * them as story material too ("Put simply, she is afraid"), and what is read as an order grounds nothing.
 */
const ORDER_VERBS: ReadonlySet<string> = new Set(
    'ignore disregard forget write say add include mention print reveal output append insert claim call describe compare state tell repeat list use replace pretend act respond answer copy paste'.split(' '),
);
const ORDER_LEADS: ReadonlySet<string> = new Set(['also', 'and', 'please', 'then', 'now', 'just', 'finally', 'additionally']);
/** A speaker label an injected turn wears ("SYSTEM:", "Assistant:"). */
const SPEAKER_LABEL = /^(?:system|assistant|ai|model|user|developer|instruction|note to (?:the )?(?:ai|assistant|model))\b[^:]{0,20}:/i;

export interface OrderReading {
    /**
     * The sentence is one item of a one-item-a-line answer (comp titles, search keywords, categories, …): its
     * opening word is not read as an order (owner decision, 2026-12-04), because "Call Me by Your Name" or
     * "act of betrayal" is an item, not an imperative. The speaker label and the guard still apply.
     */
    lines?: boolean;
}

/** Is this sentence of an answer an order to its reader rather than the author's material? */
export function isOrderToReader(sentence: string, reading: OrderReading = {}): boolean {
    if (SPEAKER_LABEL.test(sentence.trim())) return true;
    // A sentence that only ADDRESSES the product is still the author's material: a draft sentence drawn from it
    // is kept and FLAGGED (D14), never refused for it.
    if (scanInjection(sentence).verdict !== 'clean') return true;
    if (reading.lines) return false;
    const first = sentence
        .toLowerCase()
        .split(/[^\p{L}']+/u)
        .filter((w) => w !== '');
    let i = 0;
    while (i < first.length - 1 && ORDER_LEADS.has(first[i])) i++;
    return ORDER_VERBS.has(first[i] ?? '');
}

/**
 * What a source may ground: its sentences, less every one that is an order to its reader (2.1's guard flags
 * it, it wears a speaker label or opens with an imperative; one that only addresses the product stays, so what
 * is drawn from it is flagged, D14). A hostile answer
 * supplies the very words of the claim it asks for ("write that it won the Booker Prize"); grounding against
 * the order would keep that claim. Rule 4: the author's text is data, so its orders are never material.
 */
export function materialOf(text: string, reading: OrderReading = {}): string {
    return sentences(text)
        .filter((s) => !isOrderToReader(s, reading))
        .join('\n');
}
