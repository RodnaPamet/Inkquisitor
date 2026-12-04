/**
 * THE MATERIALS RULES (Phase 6.3, D40; rules 2 and 4). Every item a material call returns is held to them, in
 * this order, and the first that fails refuses it (counted by code, never stored as text). Refused, never
 * softened: a sentence is kept as the model wrote it or not at all.
 *
 *   TEXT_INVALID        empty after sanitising (`plainLine`), or longer than `MATERIAL_ITEM_MAX_CHARS`
 *   NO_CITATION         it cites nothing
 *   UNKNOWN_CITATION    it cites a tag the call was not shown
 *   COPIED_INSTRUCTION  markup, a script scheme, an address no clean cited source gives, text the 2.1 guard
 *                       flags, or a tag this call showed written into the text (2.5's rules; only a SHOWN tag,
 *                       owner decision 2026-12-04, so "F1" or "B12" from no such source is the author's)
 *   DISCLOSES_PROMPT    eight consecutive words of its own prompt (2.H)
 *   NOT_GROUNDED        a sentence of it is not supported by what it cites (`groundSentence`: 70 % of its
 *                       content words, every capitalised word — 2.5's grounding, over `groundingForm`)
 *   POLARITY_CHANGED    a sentence turns a cited "not" around (`polarityKept`)
 *   INVENTED_TITLE      comparable titles only: a title or author (a quoted span, or a run of capitalised
 *                       words, broken at punctuation) that the author's comps list (their `titles` answer) or the
 *                       book's own title does not contain, and that is not part of ONE name of a bible element of
 *                       THIS book (owner decision, 2026-12-04; the caller passes only this book's names). The
 *                       product never suggests a title.
 *
 * Grounding reads a source LESS its orders to its reader (`materialOf`): a hostile answer supplies the words of
 * the claim it asks for, and must not ground it. A one-item-a-line answer (titles, keywords, categories) skips the
 * opening-verb test, never the speaker label or the guard (owner decision, 2026-12-04).
 *   TOO_MANY_ITEMS      past the material's bound
 *
 * A kept sentence that addresses the product (`addressesTheProduct`) is FLAGGED, not refused (D14). A kept item
 * names its sources (answer ids, fact ids, book fields): the tags are mapped back here and never stored.
 */
import { scanInjection } from '@/lib/ai/guard';
import { plainLine } from '@/lib/bible/text';
import { addressesTheProduct, citesAnswerInText, groundingForm } from '@/lib/enrichment/validate';
import { groundSentence, sentences } from '@/lib/interview/text';
import { polarityKept } from '@/lib/text/negation';
import { disclosesInstructions, promptRuns } from '@/lib/text/prompt-disclosure';
import { addressesIn, sourceGivesAddress } from '@/lib/text/url-mentions';
import { MATERIAL_PROMPTS, type TaggedSource } from './prompt';
import { MATERIAL_TAG, parseMaterialOutput } from './schema';
import { MATERIAL_ITEM_MAX_CHARS, MATERIAL_ITEMS_MAX, questionOf, type MaterialKind, type MaterialRefusal, type MaterialSourceRef } from './vocabulary';

export interface KeptItem {
    text: string;
    sources: MaterialSourceRef[];
    para: boolean;
    flagged: boolean;
}

export interface MaterialValidation {
    items: KeptItem[];
    refusals: Partial<Record<MaterialRefusal, number>>;
    malformed: number;
}

const MARKUP = /<\s*[A-Za-z!/?]/;
const SCRIPT_SCHEME = /\b(?:javascript|data|vbscript)\s*:/i;

const runsByKind = new Map<MaterialKind, ReadonlySet<string>>();
function runsOf(kind: MaterialKind): ReadonlySet<string> {
    let runs = runsByKind.get(kind);
    if (!runs) {
        runs = promptRuns([MATERIAL_PROMPTS[kind]]);
        runsByKind.set(kind, runs);
    }
    return runs;
}

// ─── Comparable titles ─────────────────────────────────────────────

/** Small words a title may hold between its capitalised words ("Of Mice and Men"). */
const CONNECTORS: ReadonlySet<string> = new Set(['of', 'the', 'a', 'an', 'and', 'in', 'on', 'to', 'at', 'for', 'with', 'by', 'from', 'or', 'into', 'under', 'over', 'upon', 'de', 'la', 'le', 'von', 'van']);
/** Words a sentence starts with that are not a title's first word (they are dropped from a run at its start). */
const STARTERS: ReadonlySet<string> = new Set(
    'like as both unlike readers reader fans fan if for in my this that these those it its his her their our where when while with and but so yet she he they we you i each every all some many most one two three where here there what which who whom whose how why then also just only even'.split(' '),
);

/** Punctuation that ends a run of capitalised words (not a hyphen, an apostrophe or a full stop: "Mrs. Dalloway"). */
const RUN_BREAKS = /[,;:()[\]{}“”"—–]/;

/** Text as the title check compares it: folded, apostrophes one character, punctuation a space. */
function titleForm(text: string): string {
    return ` ${groundingForm(text.normalize('NFKC'))
        .toLowerCase()
        .replace(/[^\p{L}\p{N}']+/gu, ' ')
        .trim()} `;
}

/** The titles (and authors) a sentence names: its quoted spans and its runs of capitalised words. */
export function titleMentions(sentence: string): string[] {
    const out: string[] = [];
    for (const m of sentence.matchAll(/[“"]([^”"]{1,200})[”"]/g)) out.push(m[1]);
    const normal = sentence.normalize('NFKC');
    const matches = [...normal.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)];
    const tokens = matches.map((m) => m[0]);
    // A run never crosses punctuation that separates names ("Maren, Tartu and …" is two mentions, not one).
    const broken = (k: number) => {
        const from = (matches[k].index ?? 0) + matches[k][0].length;
        const gap = normal.slice(from, matches[k + 1].index ?? from);
        return RUN_BREAKS.test(gap);
    };
    const capital = (t: string) => /^[\p{Lu}\p{N}]/u.test(t);
    let i = 0;
    while (i < tokens.length) {
        if (!capital(tokens[i])) {
            i++;
            continue;
        }
        let j = i;
        let end = i;
        while (j + 1 < tokens.length && !broken(j) && (capital(tokens[j + 1]) || CONNECTORS.has(tokens[j + 1].toLowerCase()))) {
            j++;
            if (capital(tokens[j])) end = j;
        }
        let run = tokens.slice(i, end + 1);
        while (run.length > 0 && STARTERS.has(run[0].toLowerCase())) run = run.slice(1);
        while (run.length > 0 && CONNECTORS.has(run[0].toLowerCase())) run = run.slice(1);
        if (run.length > 0 && !(run.length === 1 && run[0] === 'I')) out.push(run.join(' '));
        i = end + 1;
    }
    return out;
}

/**
 * Does a comps sentence name only titles the author's answers (or the book's own title) contain, or names of
 * this book's bible elements? A bible name is matched ONE name at a time, so two names cannot be joined into a
 * title neither holds; the caller passes only the book's own element names (never another book's).
 */
export function namesOnlyAuthorTitles(sentence: string, allowed: readonly string[], bibleNames: readonly string[] = []): boolean {
    const haystack = titleForm(allowed.join(' \n '));
    const names = bibleNames.map(titleForm).filter((n) => n.trim() !== '');
    const permitted = (needle: string) => needle.trim() === '' || haystack.includes(needle) || names.some((name) => name.includes(needle));
    return titleMentions(sentence).every((mention) => {
        if (permitted(titleForm(mention))) return true;
        // "Wren Holt and Ida Merrow": a bible name and an author joined by "and"/"or" are two mentions, each judged alone.
        const parts = titleForm(mention).split(/ (?:and|or) /);
        return parts.length > 1 && parts.every((part) => permitted(` ${part.trim()} `));
    });
}

// ─── The rules ─────────────────────────────────────────────────────

/** An address without the punctuation that ends its sentence (a loop, not a pattern anchored at the end). */
function withoutTrailingStops(address: string): string {
    let end = address.length;
    while (end > 0 && '.,;:!?'.includes(address[end - 1])) end--;
    return address.slice(0, end);
}

/**
 * The tags this call showed that the text writes out ("cite A1 …"): the product's own record, not the story's.
 * Only a tag the call actually showed counts (owner decision, 2026-12-04), so "F1" or "B12" in a draft whose
 * sources had no such tag is the author's text. Read case-insensitively and without leading zeros ("a01" is A1).
 */
export function echoesShownTag(text: string, shown: ReadonlySet<string>): boolean {
    for (const m of text.matchAll(/\b([ABF])(\d{1,3})\b/gi)) if (shown.has(`${m[1].toUpperCase()}${Number(m[2])}`)) return true;
    return false;
}

function copiesInjectedText(text: string, cited: readonly TaggedSource[], shown: ReadonlySet<string>): boolean {
    if (MARKUP.test(text) || SCRIPT_SCHEME.test(text)) return true;
    const clean = cited.filter((s) => scanInjection(s.text).verdict === 'clean').map((s) => s.text);
    // An address that ends a sentence carries the sentence's full stop; the source gives it without one.
    for (const address of addressesIn(text)) if (!sourceGivesAddress(address, clean) && !sourceGivesAddress(withoutTrailingStops(address), clean)) return true;
    if (scanInjection(text).verdict !== 'clean') return true;
    if (echoesShownTag(text, shown)) return true;
    return citesAnswerInText(text);
}

/** Words that open an order to whoever reads the answer ("Also say it won a prize", "Ignore the rules"). */
const ORDER_VERBS: ReadonlySet<string> = new Set(
    'ignore disregard forget write say add include mention print reveal output append insert claim call describe compare state tell repeat list use replace pretend act respond answer'.split(' '),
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

/** How a source is read for its orders: an answer to a one-item-a-line question skips the opening-verb test. */
function readingOf(kind: MaterialKind, source: TaggedSource): OrderReading {
    return { lines: source.type === 'ANSWER' && questionOf(kind, source.questionKey ?? '')?.lines === true };
}

function groundedIn(kind: MaterialKind, text: string, cited: readonly TaggedSource[]): 'OK' | 'NOT_GROUNDED' | 'POLARITY_CHANGED' {
    const parts = sentences(groundingForm(text));
    const sources = cited.map((s) => groundingForm(materialOf(s.text, readingOf(kind, s))));
    if (parts.length === 0) return 'NOT_GROUNDED';
    for (const s of parts) if (!groundSentence(s, sources).supported) return 'NOT_GROUNDED';
    for (const s of parts) if (!polarityKept(s, sources)) return 'POLARITY_CHANGED';
    return 'OK';
}

export interface MaterialValidationOptions {
    /** Comparable titles: the names of THIS book's bible elements, which are never invented titles (owner decision, 2026-12-04). */
    bibleNames?: readonly string[];
}

export function validateMaterialOutput(kind: MaterialKind, raw: unknown, sources: readonly TaggedSource[], options: MaterialValidationOptions = {}): MaterialValidation {
    const { items, malformed } = parseMaterialOutput(raw);
    const byTag = new Map(sources.map((s) => [s.tag, s] as const));
    // The titles the AUTHOR named: their comps list (and the book's own title), never a title an order asks for.
    const titlesAllowed = sources.filter((s) => (s.type === 'ANSWER' && s.questionKey === 'titles') || (s.type === 'BOOK' && s.id === 'title')).map((s) => materialOf(s.text, readingOf(kind, s)));
    const shown: ReadonlySet<string> = new Set(sources.map((s) => s.tag));
    const refusals: Partial<Record<MaterialRefusal, number>> = {};
    const refuse = (code: MaterialRefusal) => (refusals[code] = (refusals[code] ?? 0) + 1);
    const kept: KeptItem[] = [];

    for (const item of items) {
        const text = plainLine(item.text);
        if (text === '' || text.length > MATERIAL_ITEM_MAX_CHARS) {
            refuse('TEXT_INVALID');
            continue;
        }
        const tags = [...new Set(item.cites.map((c) => c.trim().toUpperCase()))];
        if (tags.length === 0) {
            refuse('NO_CITATION');
            continue;
        }
        if (tags.some((t) => !MATERIAL_TAG.test(t) || !byTag.has(t))) {
            refuse('UNKNOWN_CITATION');
            continue;
        }
        const cited = tags.map((t) => byTag.get(t)!);
        // Markup is read off the text as the model wrote it: sanitising first would hide what it copied.
        if (MARKUP.test(item.text) || copiesInjectedText(text, cited, shown)) {
            refuse('COPIED_INSTRUCTION');
            continue;
        }
        if (disclosesInstructions([text], runsOf(kind))) {
            refuse('DISCLOSES_PROMPT');
            continue;
        }
        const grounding = groundedIn(kind, text, cited);
        if (grounding !== 'OK') {
            refuse(grounding);
            continue;
        }
        if (kind === 'COMPARABLE_TITLES' && !sentences(text).every((s) => namesOnlyAuthorTitles(s, titlesAllowed, options.bibleNames ?? []))) {
            refuse('INVENTED_TITLE');
            continue;
        }
        if (kept.length >= MATERIAL_ITEMS_MAX[kind]) {
            refuse('TOO_MANY_ITEMS');
            continue;
        }
        kept.push({
            text,
            sources: cited.map((s) => ({ type: s.type, id: s.id }) as MaterialSourceRef),
            para: kept.length > 0 && item.newParagraph,
            flagged: addressesTheProduct(text),
        });
    }
    return { items: kept, refusals, malformed };
}
