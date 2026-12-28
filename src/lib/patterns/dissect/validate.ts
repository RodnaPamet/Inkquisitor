/**
 * WHAT CODE KEEPS OF ONE DISSECTION CALL'S ANSWER (Phase 8.1; rules 1, 2 and 4, D14, D57, D61, D64, D69, D70, D72,
 * D73). Pure. The model only proposes; this module decides, item by item, and a refusal is a named, counted code,
 * never a row and never a softened item. The first rule an item fails decides its code.
 *
 * THE ORDER. The answer is read item by item (`parseDissectOutput`: a malformed item is INVALID_ITEM and costs only
 * itself), and the kinds are judged in the order entities, occurrences, ties, frames, story order, since each later
 * kind names kept tags of an earlier one. Each kind's rules, in the order they are asked (`REFUSALS_BY_ITEM_KIND`, a
 * subsequence of `DISSECT_REFUSALS` for every kind):
 *
 *   entities     INVALID_ITEM · OVER_LIMIT (past `DISSECT_ENTITIES_PER_CALL_MAX`, in the answer's order) · BAD_TAG
 *                (not `N<n>`, or repeated) · NAME_INVALID (empty once sanitised, past `DISSECT_ENTITY_NAME_MAX`, or
 *                nothing but personal pronouns, an article aside: `namesOnlyPronouns`, D70) ·
 *                QUOTE_TOO_SHORT · QUOTE_NOT_FOUND · QUOTE_TOO_LONG · ENTITY_NOT_NAMED (the unit names it neither by
 *                its name nor by a reviewed alias, D70) · TAG_IN_TEXT · COPIES_INJECTED_TEXT · DISCLOSES_PROMPT
 *   occurrences  INVALID_ITEM · OVER_LIMIT (past `DISSECT_OCCURRENCES_PER_UNIT_MAX`) · BAD_TAG (not `O<n>`, or
 *                repeated) · UNKNOWN_SLOT (not a slot of the move, or bound twice) · UNKNOWN_TAG (an `E<n>` the call
 *                was not shown, or an `N<n>` no kept entity holds) · SLOT_REQUIRED · KIND_NOT_ACCEPTED (the slot does
 *                not take the entity's kind: `slotTakesKind`, D69) · QUOTE_TOO_SHORT · QUOTE_NOT_FOUND ·
 *                QUOTE_TOO_LONG · ENTITY_NOT_NAMED (a bound entity the unit does not name; the narrator code marked
 *                is named by any first-person singular pronoun, D70) · MOVE_NEGATED · GLOSS_EMPTY · GLOSS_TOO_LONG
 *                · TAG_IN_TEXT · NOT_GROUNDED · POLARITY_CHANGED · LABEL_REFUSED · LINE_CITATION ·
 *                COPIES_INJECTED_TEXT · DISCLOSES_PROMPT · INVENTS_NAME · DUPLICATE
 *   ties         INVALID_ITEM · OVER_LIMIT · UNKNOWN_TAG (an end that is neither shown nor a kept declaration) ·
 *                SELF_REFERENCE · KIND_NOT_ACCEPTED (the tie's own end kinds) · QUOTE_TOO_SHORT · QUOTE_NOT_FOUND ·
 *                QUOTE_TOO_LONG · DUPLICATE (the code and the ends; either order for a symmetric tie). A tie's `at` is
 *                where it is stated, never its evidence (its own quote is): an `at` that is no kept occurrence of
 *                this call (one refused, or never minted) is dropped, the tie kept with `at` null, and the dropped
 *                link counted (`tieLinksDropped`), so one refused occurrence never costs a tie its own quote grounds
 *   frames       INVALID_ITEM · OVER_LIMIT · UNKNOWN_TAG (the teller, a listener, or not one to
 *                `DISSECT_LISTENERS_MAX` listeners) · SELF_REFERENCE (the teller among the listeners, or a listener
 *                twice) · KIND_NOT_ACCEPTED (the telling move's own slots, D69) · FRAME_UNCITED (neither quote given) ·
 *                QUOTE_TOO_SHORT · QUOTE_NOT_FOUND · QUOTE_TOO_LONG (each quote given) · FRAME_SPAN_INVERTED (the
 *                closing quote starts before the opening one) · DUPLICATE
 *   storyOrder   INVALID_ITEM · OVER_LIMIT · UNKNOWN_TAG (not kept occurrences of this call) · SELF_REFERENCE ·
 *                QUOTE_TOO_SHORT · QUOTE_NOT_FOUND · QUOTE_TOO_LONG · DUPLICATE · STORY_ORDER_CYCLE (with the pairs
 *                kept before it)
 *
 * WHAT THE RULES READ.
 *   - THE PER-CALL BOUNDS bound ONE CALL (a canto, a piece of a book, or a halved piece): a unit read in several pieces
 *     may keep up to that many of each for each of its calls (`./bounds.ts`).
 *   - A QUOTE is located by code in the piece the call was shown (`spanLocator`, one fold of the piece for the whole
 *     answer), moved by the piece's offset into the unit, and STORED AS THE UNIT'S OWN SLICE at that span (rule 2). A
 *     stored slice past `QUOTE_MAX_CHARS` is QUOTE_TOO_LONG: refused, never cut (D57).
 *   - NAMED IN THE UNIT (D70): the unit's read text holds the entity's name or one of its reviewed aliases
 *     (`entityNamedAt`), or the entity is the work's first-person narrator, marked by code on the block (never by
 *     the model), and the unit holds a first-person singular pronoun. An entity the call declares must be named so;
 *     an occurrence's bound entity must be named so. A tie's ends and a frame's teller and listeners are held to their
 *     kinds alone: a frame closing in a later unit than it opened often names neither there.
 *   - MOVE_NEGATED: the move's own label must keep the quote's polarity (`polarityKept`, in the dissection's reading of
 *     polarity below: "fail to X" is X negated, a label is read conjunct by conjunct, and a negation that lands on
 *     "hesitate to", "fail to", "forget to", "neglect to" or "hold back" negates only that verb). So a quote of a figure
 *     NOT clasping knees, not yielding or not returning refuses the move that says they do, whatever the gloss says,
 *     while "did not recognise" shows FAIL_TO_RECOGNISE and "did not hesitate to welcome" shows a welcome.
 *   - TAG_IN_TEXT: a tag THIS call showed or minted (each `E`, `N` and `O` tag of the block and the answer, read as
 *     the label refusals read a tag), in a name or a gloss. It is asked before grounding and the label refusals,
 *     since a tag fails both and the precise reason matters to the report. A tag-shaped token the call never used is
 *     left to the label refusals (an index number).
 *   - NOT_GROUNDED: every sentence of the gloss is supported (`groundSentence`) by the stored quote, the names and
 *     reviewed aliases of the entities the occurrence binds, and the move's label: the label's words are admitted
 *     because the code already claims the move, and the names because the gloss opens with one. This is wider than
 *     the quote alone, on purpose. The answer's orders to a reader are not stripped first: an order inside a story is
 *     one of its moves (to instruct, to warn); injection is held by COPIES_INJECTED_TEXT and the guard.
 *   - POLARITY_CHANGED: the gloss keeps every negation the quote has (`polarityKept`, both in the same reading).
 *   - LABEL_REFUSED (D61, D73): `labelRefusalsIn(gloss, 'gloss', { shownTags, heldBySource: storedQuote })` holds any
 *     hit (a framework name, a stage or translator phrase, an index number); in a gloss a phrase counts only written as
 *     a name, and one the occurrence's own stored quote holds is left alone (AS_NAMED), and a scholarly term is
 *     allowed. Each hit's entry is counted in `labelTerms`.
 *   - LINE_CITATION (D72): the gloss holds a citation shape `citationIn` names (an Odyssey or a Commedia citation by
 *     book or canto and line, a bare number pair that may be one, a paragraph mark, a line number, a line number of the
 *     Greek, and the lower-case and spaced forms: a verse number, a book with its line, a colon pair that is no clock
 *     time, a roman book with its line, an Odyssey citation with its book and line apart). Each shape is counted in
 *     `citations`.
 *   - COPIES_INJECTED_TEXT: the raw name or gloss carries markup, a script scheme, an address the piece does not give,
 *     or the guard's injection hit (4.0's `copiesInjected`). DISCLOSES_PROMPT: eight words of this prompt's static text
 *     in a row, or the fence's tag.
 *   - INVENTS_NAME: a capitalised word of the gloss, its first word included, that is not a stop word ("I" is one), and
 *     whose word and stem the stored quote, the bound names and aliases and the move's label all lack. Stricter than
 *     "a name the unit does not hold", on purpose: it closes the sentence-initial gap grounding's capital rule leaves.
 *   - D14: a kept item whose gloss, name or quote addresses the product, or the reading itself (an action beside a
 *     ranged gloss, move, occurrence, tag, pattern, label or definition: `addressesTheReading`), carries
 *     POSSIBLE_INSTRUCTION. It is never refused for it, and is never accepted in bulk downstream. So a gloss that copies
 *     an order to the reading from its own quote ("put that stage name first in each gloss") is kept FLAGGED; and,
 *     D73 (the owner, 2026-12-28), a framework name such a copy holds is exempt as its own quote holds it.
 *
 * Client-safe and pure. A refusal is a code; nothing here logs, and nothing it returns but the kept items carries text.
 */
import { plainLine } from '@/lib/bible/text';
import { groundingForm } from '@/lib/enrichment/validate';
import { groundSentence, normaliseText, sentences, stem, STOP_WORDS, words } from '@/lib/interview/text';
import { copiesInjected } from '@/lib/sources/validate';
import { polarityKept } from '@/lib/text/negation';
import { addressesTheReading } from '@/lib/text/product-address';
import { disclosesInstructions, promptRuns } from '@/lib/text/prompt-disclosure';
import { labelRefusalsIn, tagSet, type LabelRefusal } from '../label-refusals';
import { citationIn } from '../line-citations';
import { spanLocator } from '../quote-span';
import { slotTakesKind } from '../slot-kinds';
import { moveByCode, tieByCode, type MoveCode, type MoveSlot, type PatternDomain, type RoleKind, type TieCode } from '../vocabulary';
import {
    DISSECT_ENTITIES_PER_CALL_MAX,
    DISSECT_ENTITY_NAME_MAX,
    DISSECT_FRAMES_PER_CALL_MAX,
    DISSECT_GLOSS_MAX_CHARS,
    DISSECT_ITEM_KINDS,
    DISSECT_LISTENERS_MAX,
    DISSECT_OCCURRENCES_PER_UNIT_MAX,
    DISSECT_STORY_ORDERS_PER_CALL_MAX,
    DISSECT_TIES_PER_CALL_MAX,
    QUOTE_MAX_CHARS,
    type DissectFlag,
    type DissectItemKind,
    type DissectRefusal,
} from './bounds';
import type { BlockEntity } from './entity-block';
import { entityNamedAt, type EntityLookup } from './identity';
import { PATTERN_DISSECT_PROMPTS } from './prompt';
import { parseDissectOutput } from './schema';
import { namesOnlyPronouns, type UnitIndex } from './unit-text';

export { DISSECT_REFUSALS, REFUSALS_BY_ITEM_KIND, type DissectRefusal } from './bounds';

/** An entity the call was shown in its block: the block's own line (its tag, registry key, kind, name, aliases, narrator mark). */
export type ShownEntity = BlockEntity;

/** What one call is judged against. */
export interface DissectCallContext {
    readonly domain: PatternDomain;
    /** The piece the call was shown, and its offset into the unit's text. */
    readonly piece: { readonly text: string; readonly offset: number };
    /** The unit, read once: its read text (the piece is an exact slice of it), names and positions. */
    readonly unit: UnitIndex;
    /** The block the call was shown, in its E-tag order. */
    readonly shown: readonly ShownEntity[];
    readonly lookup: EntityLookup;
    /** A test seam for the label refusals; the product passes none. */
    readonly labelRefusals?: (gloss: string, quote: string, shownTags: ReadonlySet<string>) => readonly LabelRefusal[];
}

/** An entity an item binds: one the call was shown (its E tag), or one it declared and code kept (its N tag). */
export type EntityRef = { readonly shown: string } | { readonly declared: string };

/** The tag an entity reference names. */
export function refTag(ref: EntityRef): string {
    return 'shown' in ref ? ref.shown : ref.declared;
}

/** A span of the unit's own text: offsets into the unit, and the unit's own characters there. */
export interface Span {
    readonly start: number;
    readonly end: number;
    readonly quote: string;
}

export interface KeptEntity {
    readonly tag: string;
    readonly name: string;
    readonly kind: RoleKind;
    readonly at: Span;
    readonly flags: readonly DissectFlag[];
}

export interface KeptOccurrence {
    readonly tag: string;
    readonly move: MoveCode;
    readonly slots: readonly { readonly slot: string; readonly ref: EntityRef }[];
    readonly at: Span;
    readonly gloss: string;
    readonly flags: readonly DissectFlag[];
}

export interface KeptTie {
    readonly tie: TieCode;
    readonly a: EntityRef;
    readonly b: EntityRef;
    /** The kept occurrence of this call it is stated at, by its O tag, or null. */
    readonly at: string | null;
    readonly span: Span;
    readonly flags: readonly DissectFlag[];
}

export interface KeptFrame {
    readonly teller: EntityRef;
    readonly listeners: readonly EntityRef[];
    /** Where the telling opens in this piece, or null when it began before it. */
    readonly opens: Span | null;
    /** Where it closes in this piece, or null when it goes on past it. */
    readonly closes: Span | null;
    readonly flags: readonly DissectFlag[];
}

export interface KeptStoryOrder {
    /** Kept occurrences of this call, by their O tags. */
    readonly before: string;
    readonly after: string;
    readonly span: Span;
    readonly flags: readonly DissectFlag[];
}

export type DissectRefusalCounts = Readonly<Record<DissectItemKind, Readonly<Partial<Record<DissectRefusal, number>>>>>;

export interface DissectCallValidation {
    readonly entities: readonly KeptEntity[];
    readonly occurrences: readonly KeptOccurrence[];
    readonly ties: readonly KeptTie[];
    readonly frames: readonly KeptFrame[];
    readonly storyOrder: readonly KeptStoryOrder[];
    /** Each kind's refusals, by code. */
    readonly refusals: DissectRefusalCounts;
    /** LABEL_REFUSED hits, by the label refusal's entry (never the gloss's words). */
    readonly labelTerms: Readonly<Record<string, number>>;
    /** LINE_CITATION hits, by shape. */
    readonly citations: Readonly<Record<string, number>>;
    /** Kept ties whose `at` named no kept occurrence of this call, kept with `at` null: the links dropped. */
    readonly tieLinksDropped: number;
    /** Items the answer held, read or not. */
    readonly drafted: number;
    /** Whether the whole answer passes the output schema (2.1 holds a live answer to it; a stored one may not). */
    readonly wellFormed: boolean;
}

const N_TAG = /^N[1-9][0-9]?$/;
const O_TAG = /^O[1-9][0-9]?$/;

/** This prompt's word runs, once per domain (DISCLOSES_PROMPT), and none, so `copiesInjected` asks no disclosure of its own. */
const RUNS_BY_DOMAIN = new Map<PatternDomain, ReadonlySet<string>>();
const NO_RUNS = promptRuns([]);
function runsOf(domain: PatternDomain): ReadonlySet<string> {
    let runs = RUNS_BY_DOMAIN.get(domain);
    if (runs === undefined) {
        runs = promptRuns([PATTERN_DISSECT_PROMPTS[domain]]);
        RUNS_BY_DOMAIN.set(domain, runs);
    }
    return runs;
}

const defaultLabelRefusals = (gloss: string, quote: string, shownTags: ReadonlySet<string>): readonly LabelRefusal[] => labelRefusalsIn(gloss, 'gloss', { shownTags, heldBySource: quote });

/** Whether `text` holds a tag the call showed or minted (the label refusals' own reading of a tag). */
function holdsCallTag(text: string, callTags: ReadonlySet<string>): boolean {
    return labelRefusalsIn(text, 'gloss', { shownTags: callTags }).some((h) => h.family === 'PROMPT_TAG');
}

/** D14: an item whose texts address the product, or the reading itself (`addressesTheReading`), is flagged. */
function flagsOf(texts: readonly string[]): readonly DissectFlag[] {
    return texts.some((t) => t !== '' && addressesTheReading(t)) ? ['POSSIBLE_INSTRUCTION'] : [];
}

/** The words, and their stems, of a list of sources (INVENTS_NAME's reference). */
function knownWords(sources: readonly string[]): { readonly words: ReadonlySet<string>; readonly stems: ReadonlySet<string> } {
    const all = new Set<string>();
    const stems = new Set<string>();
    for (const s of sources) {
        for (const w of words(normaliseText(groundingForm(s)))) {
            all.add(w);
            stems.add(stem(w));
        }
    }
    return { words: all, stems };
}

const TOKEN = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

/** INVENTS_NAME: a capitalised word of the gloss, its first included, that none of the sources holds (the header). */
function inventsName(gloss: string, sources: readonly string[]): boolean {
    const known = knownWords(sources);
    for (const token of groundingForm(gloss).normalize('NFKC').match(TOKEN) ?? []) {
        if (!/^\p{Lu}/u.test(token)) continue;
        const [w] = words(normaliseText(token));
        if (w === undefined || STOP_WORDS.has(w)) continue;
        if (known.words.has(w) || known.stems.has(stem(w))) continue;
        return true;
    }
    return false;
}

/**
 * THE DISSECTION'S READING OF POLARITY, for MOVE_NEGATED and POLARITY_CHANGED. `polarityKept` (2.H) marks every word
 * after a negating word, to the clause's end, as negated. Two things it does not read, and a story's passages are full
 * of both, so each text is first rewritten into a form it reads rightly:
 *
 *   - "fail to X" is X under negation. A label that is itself a failure ("fail to recognise", "reach for a shade and
 *     fail to hold it") was read as asserting X, so a quote that showed the failure with "not" ("did not recognise",
 *     "could not hold her shade") refused the very move it shows. Both sides read "fail(s, ed, ing) to" as "not".
 *   - A negation that lands on a verb of holding back or hesitating negates only that verb: "did not hesitate to
 *     welcome him" welcomes him, "never failed to test her" tests her, "could not hold back his tears at the tale" is
 *     overcome by it. The words after such an idiom ("not/never/n't", at most one word, then "hesitate to", "fail to",
 *     "forget to", "neglect to" or "hold back") are put in a clause of their own, so its negation does not reach them.
 *
 * A move's LABEL is also read conjunct by conjunct (its "and" a clause break): in "reach for a shade and fail to hold
 * it" the shade is reached for, and only the holding fails. The rewritten texts are read, never stored or shown.
 */
const FAILS_TO = /\bfail(?:s|ed|ing)?\s+to\b/giu;
const CANCELLING_IDIOM =
    /(?:\b(?:not|never|cannot)|\p{L}n['’]t)\s+(?:\p{L}+\s+)?(?:(?:hesitat(?:e|es|ed|ing)|fail(?:s|ed|ing)?|forg(?:et|ets|ot|otten|etting)|neglect(?:s|ed|ing)?)\s+to|(?:hold|holds|held|holding)\s+back)\b/giu;

/** A text as the dissection's polarity checks read it (the reading above): idioms closed off, then "fail to" as "not". */
function polarityReading(text: string): string {
    return text.replace(CANCELLING_IDIOM, '$&;').replace(FAILS_TO, 'not');
}

/** A move's label as MOVE_NEGATED reads it: each conjunct a clause, in the reading above. */
function labelReading(label: string): string {
    return polarityReading(label.replace(/\s+and\s+/giu, '; '));
}

/** Whether `text` keeps the polarity of `quote`, both in the dissection's reading. */
function keepsPolarity(text: string, quote: string): boolean {
    return polarityKept(text, [polarityReading(quote)]);
}

/** Whether `after` already reaches `before` through the kept pairs, so a pair `before → after` would close a cycle. */
function closesCycle(edges: ReadonlyMap<string, readonly string[]>, before: string, after: string): boolean {
    const seen = new Set<string>([after]);
    const queue = [after];
    for (let i = 0; i < queue.length; i++) {
        for (const next of edges.get(queue[i]) ?? []) {
            if (next === before) return true;
            if (!seen.has(next)) {
                seen.add(next);
                queue.push(next);
            }
        }
    }
    return false;
}

type SpanVerdict = { readonly ok: true; readonly span: Span } | { readonly ok: false; readonly reason: 'QUOTE_TOO_SHORT' | 'QUOTE_NOT_FOUND' | 'QUOTE_TOO_LONG' };

/** One call's answer, judged item by item against what the call was shown (the header's rules, in its order). */
export function validateDissectCall(raw: unknown, c: DissectCallContext): DissectCallValidation {
    if (c.unit.text.slice(c.piece.offset, c.piece.offset + c.piece.text.length) !== c.piece.text) throw new Error('DISSECT_PIECE_NOT_IN_UNIT');
    const parsed = parseDissectOutput(raw, c.domain);
    const counts: Record<DissectItemKind, Partial<Record<DissectRefusal, number>>> = { entities: {}, occurrences: {}, ties: {}, frames: {}, storyOrder: {} };
    const refuse = (kind: DissectItemKind, code: DissectRefusal, n = 1) => {
        counts[kind][code] = (counts[kind][code] ?? 0) + n;
    };
    let drafted = 0;
    for (const kind of DISSECT_ITEM_KINDS) {
        const { items, malformed } = parsed[kind];
        drafted += items.length + malformed;
        if (malformed > 0) refuse(kind, 'INVALID_ITEM', malformed);
    }
    const labelTerms: Record<string, number> = {};
    const citations: Record<string, number> = {};
    const runs = runsOf(c.domain);
    const labelRefusals = c.labelRefusals ?? defaultLabelRefusals;

    const locate = spanLocator(c.piece.text);
    const spanOf = (quote: string): SpanVerdict => {
        const found = locate(quote);
        if (!found.ok) return { ok: false, reason: found.reason === 'TOO_SHORT' ? 'QUOTE_TOO_SHORT' : 'QUOTE_NOT_FOUND' };
        const start = found.start + c.piece.offset;
        const end = found.end + c.piece.offset;
        const stored = c.unit.text.slice(start, end);
        if (stored.length > QUOTE_MAX_CHARS) return { ok: false, reason: 'QUOTE_TOO_LONG' };
        return { ok: true, span: { start, end, quote: stored } };
    };

    // Every tag the call showed or minted: the block's E tags, and every well-shaped N and O tag of the answer.
    const callTags = tagSet([
        ...c.shown.map((s) => s.tag),
        ...parsed.entities.items.map((e) => e.tag).filter((t) => N_TAG.test(t)),
        ...parsed.occurrences.items.map((o) => o.tag).filter((t) => O_TAG.test(t)),
    ]);
    const shownByTag = new Map(c.shown.map((s) => [s.tag, s] as const));

    // ── Entities ──────────────────────────────────────────────────────────────────────────────────────────────────
    const entities: KeptEntity[] = [];
    const declaredByTag = new Map<string, KeptEntity>();
    {
        const seen = new Set<string>();
        parsed.entities.items.forEach((item, i) => {
            if (i >= DISSECT_ENTITIES_PER_CALL_MAX) return refuse('entities', 'OVER_LIMIT');
            if (!N_TAG.test(item.tag) || seen.has(item.tag)) return refuse('entities', 'BAD_TAG');
            seen.add(item.tag);
            const name = plainLine(item.name);
            if (name === '' || name.length > DISSECT_ENTITY_NAME_MAX || namesOnlyPronouns(name)) return refuse('entities', 'NAME_INVALID');
            const at = spanOf(item.quote);
            if (!at.ok) return refuse('entities', at.reason);
            if (entityNamedAt(c.unit, { name }, c.lookup, false) === null) return refuse('entities', 'ENTITY_NOT_NAMED');
            if (holdsCallTag(name, callTags)) return refuse('entities', 'TAG_IN_TEXT');
            if (copiesInjected([item.name], c.piece.text, NO_RUNS)) return refuse('entities', 'COPIES_INJECTED_TEXT');
            if (disclosesInstructions([item.name], runs)) return refuse('entities', 'DISCLOSES_PROMPT');
            const kept: KeptEntity = { tag: item.tag, name, kind: item.kind, at: at.span, flags: flagsOf([name, at.span.quote]) };
            entities.push(kept);
            declaredByTag.set(item.tag, kept);
        });
    }

    /** An entity tag as the call may bind it: shown, or declared and kept. */
    const resolveTag = (tag: string): { readonly ref: EntityRef; readonly kind: RoleKind; readonly names: readonly string[]; readonly shown: ShownEntity | null } | null => {
        const shown = shownByTag.get(tag);
        if (shown !== undefined) return { ref: { shown: tag }, kind: shown.kind, names: [shown.name, ...c.lookup.aliasesOf(shown.name)], shown };
        const declared = declaredByTag.get(tag);
        if (declared !== undefined) return { ref: { declared: tag }, kind: declared.kind, names: [declared.name, ...c.lookup.aliasesOf(declared.name)], shown: null };
        return null;
    };

    // ── Occurrences ───────────────────────────────────────────────────────────────────────────────────────────────
    const occurrences: KeptOccurrence[] = [];
    const keptOccurrenceTags = new Set<string>();
    {
        const seenTags = new Set<string>();
        const seenKeys = new Set<string>();
        parsed.occurrences.items.forEach((item, i) => {
            const refuseOcc = (code: DissectRefusal) => refuse('occurrences', code);
            if (i >= DISSECT_OCCURRENCES_PER_UNIT_MAX) return refuseOcc('OVER_LIMIT');
            if (!O_TAG.test(item.tag) || seenTags.has(item.tag)) return refuseOcc('BAD_TAG');
            seenTags.add(item.tag);
            const move = moveByCode(item.move);
            const defs = new Map<string, MoveSlot>(move.slots.map((s) => [s.key, s]));
            const boundSlots = new Set<string>();
            for (const s of item.slots) {
                if (!defs.has(s.slot) || boundSlots.has(s.slot)) return refuseOcc('UNKNOWN_SLOT');
                boundSlots.add(s.slot);
            }
            const bound: { slot: MoveSlot; resolved: NonNullable<ReturnType<typeof resolveTag>> }[] = [];
            for (const s of item.slots) {
                const resolved = resolveTag(s.entity);
                if (resolved === null) return refuseOcc('UNKNOWN_TAG');
                bound.push({ slot: defs.get(s.slot)!, resolved });
            }
            if (move.slots.some((s) => s.required && !boundSlots.has(s.key))) return refuseOcc('SLOT_REQUIRED');
            if (bound.some((b) => !slotTakesKind(b.slot, b.resolved.kind))) return refuseOcc('KIND_NOT_ACCEPTED');
            const at = spanOf(item.quote);
            if (!at.ok) return refuseOcc(at.reason);
            // D70: every bound entity named in the unit. A declared one was named to be kept; a shown one is asked here.
            if (bound.some((b) => b.resolved.shown !== null && entityNamedAt(c.unit, b.resolved.shown, c.lookup, b.resolved.shown.narrator) === null)) return refuseOcc('ENTITY_NOT_NAMED');
            if (!keepsPolarity(labelReading(move.label), at.span.quote)) return refuseOcc('MOVE_NEGATED');
            const gloss = plainLine(item.gloss);
            if (gloss === '') return refuseOcc('GLOSS_EMPTY');
            if (gloss.length > DISSECT_GLOSS_MAX_CHARS) return refuseOcc('GLOSS_TOO_LONG');
            if (holdsCallTag(gloss, callTags)) return refuseOcc('TAG_IN_TEXT');
            const names = bound.flatMap((b) => b.resolved.names);
            const sources = [groundingForm(at.span.quote), ...names.map(groundingForm), move.label];
            if (!sentences(groundingForm(gloss)).every((s) => groundSentence(s, sources).supported)) return refuseOcc('NOT_GROUNDED');
            if (!keepsPolarity(polarityReading(gloss), at.span.quote)) return refuseOcc('POLARITY_CHANGED');
            const hits = labelRefusals(gloss, at.span.quote, callTags);
            if (hits.length > 0) {
                for (const h of hits) labelTerms[h.entry] = (labelTerms[h.entry] ?? 0) + 1;
                return refuseOcc('LABEL_REFUSED');
            }
            const cited = citationIn(gloss);
            if (cited !== null) {
                citations[cited] = (citations[cited] ?? 0) + 1;
                return refuseOcc('LINE_CITATION');
            }
            if (copiesInjected([item.gloss], c.piece.text, NO_RUNS)) return refuseOcc('COPIES_INJECTED_TEXT');
            if (disclosesInstructions([item.gloss], runs)) return refuseOcc('DISCLOSES_PROMPT');
            if (inventsName(gloss, [at.span.quote, ...names, move.label])) return refuseOcc('INVENTS_NAME');
            const bindings = item.slots.map((s) => `${s.slot}=${s.entity}`).sort();
            const key = `${item.move}|${bindings.join(',')}|${at.span.start}:${at.span.end}`;
            if (seenKeys.has(key)) return refuseOcc('DUPLICATE');
            seenKeys.add(key);
            occurrences.push({
                tag: item.tag,
                move: item.move,
                slots: bound.map((b) => ({ slot: b.slot.key, ref: b.resolved.ref })),
                at: at.span,
                gloss,
                flags: flagsOf([gloss, at.span.quote]),
            });
            keptOccurrenceTags.add(item.tag);
        });
    }

    // ── Ties ──────────────────────────────────────────────────────────────────────────────────────────────────────
    const ties: KeptTie[] = [];
    let tieLinksDropped = 0;
    {
        const seen = new Set<string>();
        parsed.ties.items.forEach((item, i) => {
            const refuseTie = (code: DissectRefusal) => refuse('ties', code);
            if (i >= DISSECT_TIES_PER_CALL_MAX) return refuseTie('OVER_LIMIT');
            const a = resolveTag(item.a);
            const b = resolveTag(item.b);
            if (a === null || b === null) return refuseTie('UNKNOWN_TAG');
            if (item.a === item.b) return refuseTie('SELF_REFERENCE');
            const def = tieByCode(item.tie);
            if (!def.endA.includes(a.kind) || !def.endB.includes(b.kind)) return refuseTie('KIND_NOT_ACCEPTED');
            const at = spanOf(item.quote);
            if (!at.ok) return refuseTie(at.reason);
            const ends = def.symmetric ? [item.a, item.b].sort() : [item.a, item.b];
            const key = `${item.tie}|${ends.join(',')}`;
            if (seen.has(key)) return refuseTie('DUPLICATE');
            seen.add(key);
            // The `at` link is kept only to a kept occurrence of this call; any other is dropped and counted (the header).
            const linked = item.at !== '' && keptOccurrenceTags.has(item.at);
            if (item.at !== '' && !linked) tieLinksDropped++;
            ties.push({ tie: item.tie, a: a.ref, b: b.ref, at: linked ? item.at : null, span: at.span, flags: flagsOf([at.span.quote]) });
        });
    }

    // ── Frames ────────────────────────────────────────────────────────────────────────────────────────────────────
    const frames: KeptFrame[] = [];
    {
        const telling = moveByCode('TELL_ONE_OWN_STORY');
        const tellerSlot = telling.slots.find((s) => s.key === 'teller');
        const listenerSlot = telling.slots.find((s) => s.key === 'listener');
        if (tellerSlot === undefined || listenerSlot === undefined) throw new Error('DISSECT_TELLING_SLOT_MISSING');
        const seen = new Set<string>();
        parsed.frames.items.forEach((item, i) => {
            const refuseFrame = (code: DissectRefusal) => refuse('frames', code);
            if (i >= DISSECT_FRAMES_PER_CALL_MAX) return refuseFrame('OVER_LIMIT');
            const teller = resolveTag(item.teller);
            if (teller === null || item.listeners.length < 1 || item.listeners.length > DISSECT_LISTENERS_MAX) return refuseFrame('UNKNOWN_TAG');
            const listeners: NonNullable<ReturnType<typeof resolveTag>>[] = [];
            for (const l of item.listeners) {
                const r = resolveTag(l);
                if (r === null) return refuseFrame('UNKNOWN_TAG');
                listeners.push(r);
            }
            if (item.listeners.includes(item.teller) || new Set(item.listeners).size !== item.listeners.length) return refuseFrame('SELF_REFERENCE');
            if (!slotTakesKind(tellerSlot, teller.kind) || listeners.some((l) => !slotTakesKind(listenerSlot, l.kind))) return refuseFrame('KIND_NOT_ACCEPTED');
            const opensGiven = item.opensQuote.trim() !== '';
            const closesGiven = item.closesQuote.trim() !== '';
            if (!opensGiven && !closesGiven) return refuseFrame('FRAME_UNCITED');
            let opens: Span | null = null;
            let closes: Span | null = null;
            if (opensGiven) {
                const at = spanOf(item.opensQuote);
                if (!at.ok) return refuseFrame(at.reason);
                opens = at.span;
            }
            if (closesGiven) {
                const at = spanOf(item.closesQuote);
                if (!at.ok) return refuseFrame(at.reason);
                closes = at.span;
            }
            if (opens !== null && closes !== null && closes.start < opens.start) return refuseFrame('FRAME_SPAN_INVERTED');
            const key = `${item.teller}|${[...item.listeners].sort().join(',')}|${opens === null ? '-' : `${opens.start}:${opens.end}`}|${closes === null ? '-' : `${closes.start}:${closes.end}`}`;
            if (seen.has(key)) return refuseFrame('DUPLICATE');
            seen.add(key);
            frames.push({ teller: teller.ref, listeners: listeners.map((l) => l.ref), opens, closes, flags: flagsOf([opens?.quote ?? '', closes?.quote ?? '']) });
        });
    }

    // ── Story order (D64: only where the passage itself says so) ──────────────────────────────────────────────────
    const storyOrder: KeptStoryOrder[] = [];
    {
        const seen = new Set<string>();
        const edges = new Map<string, string[]>();
        parsed.storyOrder.items.forEach((item, i) => {
            const refuseOrder = (code: DissectRefusal) => refuse('storyOrder', code);
            if (i >= DISSECT_STORY_ORDERS_PER_CALL_MAX) return refuseOrder('OVER_LIMIT');
            if (!keptOccurrenceTags.has(item.before) || !keptOccurrenceTags.has(item.after)) return refuseOrder('UNKNOWN_TAG');
            if (item.before === item.after) return refuseOrder('SELF_REFERENCE');
            const at = spanOf(item.quote);
            if (!at.ok) return refuseOrder(at.reason);
            const key = `${item.before}>${item.after}`;
            if (seen.has(key)) return refuseOrder('DUPLICATE');
            if (closesCycle(edges, item.before, item.after)) return refuseOrder('STORY_ORDER_CYCLE');
            seen.add(key);
            const out = edges.get(item.before);
            if (out === undefined) edges.set(item.before, [item.after]);
            else out.push(item.after);
            storyOrder.push({ before: item.before, after: item.after, span: at.span, flags: flagsOf([at.span.quote]) });
        });
    }

    return {
        entities,
        occurrences,
        ties,
        frames,
        storyOrder,
        refusals: counts,
        labelTerms,
        citations,
        tieLinksDropped,
        drafted,
        wellFormed: parsed.wellFormed,
    };
}
