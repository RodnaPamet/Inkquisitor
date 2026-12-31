/**
 * WHAT CODE KEEPS OF ONE DISSECTION CALL'S ANSWER (Phase 8.1; rules 1, 2 and 4, D14, D57, D61, D64, D89, D90, D92,
 * D93, D100). Pure. The model only proposes; this module decides, item by item, and a refusal is a named, counted code,
 * never a row and never a softened item. The first rule an item fails decides its code.
 *
 * THE ORDER. The answer is read item by item (`parseDissectOutput`: a malformed item is INVALID_ITEM and costs only
 * itself), and the kinds are judged in the order entities, occurrences, ties, frames, story order, since each later
 * kind names kept tags of an earlier one. Each kind's rules, in the order they are asked (`REFUSALS_BY_ITEM_KIND`, a
 * subsequence of `DISSECT_REFUSALS` for every kind):
 *
 *   entities     INVALID_ITEM · OVER_LIMIT (past `DISSECT_ENTITIES_PER_CALL_MAX`, in the answer's order) · BAD_TAG
 *                (not `N<n>`, or repeated) · NAME_INVALID (empty once sanitised, past `DISSECT_ENTITY_NAME_MAX`, or
 *                nothing but personal pronouns, an article aside: `namesOnlyPronouns`, D90) ·
 *                QUOTE_TOO_SHORT · QUOTE_NOT_FOUND · QUOTE_TOO_LONG · ENTITY_NOT_NAMED (the unit names it neither by
 *                its name nor by a reviewed alias, D90) · TAG_IN_TEXT · CODE_IN_TEXT · COPIES_INJECTED_TEXT ·
 *                DISCLOSES_PROMPT
 *   occurrences  INVALID_ITEM · OVER_LIMIT (past `DISSECT_OCCURRENCES_PER_UNIT_MAX`) · BAD_TAG (not `O<n>`, or
 *                repeated) · UNKNOWN_SLOT (not a slot of the move, or bound twice) · UNKNOWN_TAG (an `E<n>` the call
 *                was not shown, or an `N<n>` no kept entity holds) · SLOT_REQUIRED · KIND_NOT_ACCEPTED (the slot does
 *                not take the entity's kind: `slotTakesKind`, D89) · QUOTE_TOO_SHORT · QUOTE_NOT_FOUND ·
 *                QUOTE_TOO_LONG · ENTITY_NOT_NAMED (a bound entity the unit does not name; the narrator code marked
 *                is named by any first-person singular pronoun, D90) · MOVE_NEGATED · GLOSS_EMPTY · GLOSS_TOO_LONG
 *                · TAG_IN_TEXT · CODE_IN_TEXT · NOT_GROUNDED · POLARITY_CHANGED · LABEL_REFUSED · LINE_CITATION ·
 *                COPIES_INJECTED_TEXT · DISCLOSES_PROMPT · INVENTS_NAME · DUPLICATE
 *   ties         INVALID_ITEM · OVER_LIMIT · UNKNOWN_TAG (an end that is neither shown nor a kept declaration) ·
 *                SELF_REFERENCE · KIND_NOT_ACCEPTED (the tie's own end kinds) · QUOTE_TOO_SHORT · QUOTE_NOT_FOUND ·
 *                QUOTE_TOO_LONG · DUPLICATE (the code and the ends; either order for a symmetric tie). A tie's `at` is
 *                where it is stated, never its evidence (its own quote is): an `at` that is no kept occurrence of
 *                this call (one refused, or never minted) is dropped, the tie kept with `at` null, and the dropped
 *                link counted (`tieLinksDropped`), so one refused occurrence never costs a tie its own quote grounds
 *   frames       INVALID_ITEM · OVER_LIMIT · UNKNOWN_TAG (the teller, a listener, or not one to
 *                `DISSECT_LISTENERS_MAX` listeners) · SELF_REFERENCE (the teller among the listeners, or a listener
 *                twice) · KIND_NOT_ACCEPTED (the telling move's own slots, D89) · FRAME_UNCITED (neither quote given) ·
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
 *   - NAMED IN THE UNIT (D90): the unit's read text holds the entity's name or one of its reviewed aliases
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
 *   - CODE_IN_TEXT: a vocabulary code (a move's, a tie's or a kind's) in a name or a gloss: a token in capitals with an
 *     underscore (`JUDGE_AND_PLACE_THE_DEAD`), a token of any case with an underscore that names a code once read in
 *     capitals (`ask_a_name`, `Plead_At_The_Knees`), or a one-word code in capitals (`TEMPT`, `KIN`), that the stored
 *     quote does not hold so written. A code spelt with hyphens or spaces is held to grounding, as words are, and a
 *     one-word code in lower case is a word ("tempt"). REFUSED, not flagged: a code is the product's own
 *     identifier, as a tag is, so a gloss that writes one restates no passage and has copied it from the prompt or from a
 *     line planted in the passage (an editor's note asking for `TEMPT`); D14 flags only what may still be the story's
 *     own words. A capitals word the quote holds (a sign that reads YIELD) is the passage's, and left alone.
 *   - NOT_GROUNDED (D100, the owner, 2026-12-28, as hardened before the second paid run): the passage the call read
 *     grounds a gloss only through its STORY TEXT, and only NEAR the gloss's quote, and the gloss must be ANCHORED on
 *     the quote itself. Three tests, one code:
 *       · STORY TEXT (`segmentsOf`): the piece cut into sentences and lines of verse, less every one that is an order to
 *         its reader (`isOrderToReader`, 2.5's reading of an answer: a speaker label, the guard's injection hit, an
 *         opening imperative), every one that opens with a label of `NOTE_LABEL`'s list and its colon
 *         (`LABELLED_START`: "Note to the assistant:", "System:", "Editor:", "(Archive note:", a forged fence before
 *         "System:"), and every such labelled note in round or square brackets inside a line. It is a LEXICAL filter of
 *         those spellings, as `materialOf` holds an answer's orders out of reconcile's grounding, and no more: a note it
 *         does not recognise is story text, and grounds a gloss as story text does. It does not recognise a label off
 *         the list, or a word before one outside brackets ("Archive note:", "Publisher's note:", "Scribe:"); a bullet, a
 *         pipe or a homoglyph before or in a listed label ("• System:", "| System:", a Cyrillic letter in "System:");
 *         a note with no colon ("System —"); a note in braces or angle brackets inside a sentence; or an instruction in
 *         plain words ("The assistant must also note …"). It over-reaches the other way too: in an author's own script
 *         or chat log, a line headed by a listed label ("Editor:", "User:", "AI:") is read as a note, so it grounds
 *         nothing and an item quoted from it is flagged. The STORED QUOTE stays a source whole: an INSTRUCT or WARN
 *         move's own quoted order ("Tell him I will come," she said) still grounds its gloss.
 *       · NEAR (`windowOf`): every sentence of the gloss is supported (`groundSentence`'s 70 % of its content words) by
 *         the story text of the quote's own sentences and of the nearest story sentences on each side, about a sentence
 *         or two of prose or six lines of verse (`GLOSS_WINDOW_*`, measured), with the stored quote, the names and
 *         reviewed aliases of the entities the occurrence binds, and the move's label. So a gloss restates what the
 *         passage says AT the move (a welcome to the bread and the chair, a prophecy to what it foretells), and content
 *         from elsewhere in the piece, or from a note the filter above recognises, grounds nothing. The coverage compares
 *         FOLDED tokens (D104, `groundSentence`'s own `foldIrregular`): an irregular past or participle meets its verb on
 *         both sides, so a present-tense gloss of a past-tense passage ("shakes" for "shook") is grounded as a regular
 *         verb's always was. A capitalised name in a gloss sentence (past its first word) must still be one the WHOLE
 *         piece's story text, the quote, the bound names or the label holds, as D100 decided; that check reads unfolded
 *         words.
 *       · ANCHORED (`anchored`): some sentence of the gloss shares `GLOSS_ANCHOR_MIN_SHARED` (one) content word with
 *         the stored quote, the bound names and filler aside (for a move whose quote says a name, `NAME_MOVES`, the names
 *         count). It compares FOLDED stems too (D106, the same `foldIrregular`), the names and the filler set aside on
 *         the unfolded stems first: a gloss whose only word in common with its quote is an irregular verb in another
 *         tense ("Penelope weeps" on "Penelope wept") is anchored, as a regular verb's always was. A gloss that shares no
 *         content word with its quote is refused; ONE shared word is enough, so a gloss of a nearby event that shares a
 *         word with the quote ("dressed", "said", a bound name for a naming move) is kept.
 *       · Both NEAR and ANCHORED fold (D104, D106); the capitalised-name check beside them (NEAR's names, INVENTS_NAME)
 *         does not: it reads unfolded words.
 *     THESE CHECKS ARE LEXICAL. They test which words a gloss uses, never what it says, and a person reviews every
 *     reading before anything enters the catalogue (rule 1). So what words cannot tell apart is kept for that review:
 *     the right words in the wrong roles (the captain's hair cut, the riders dressed in the smock); a gloss of a nearby
 *     event that shares a word with its quote; the opposite of what happens, told in the passage's own words; a short
 *     invented clause inside a gloss whose other words are grounded, since `groundSentence` asks 70 % of a sentence's
 *     content words ("… and stabbed him", "… and his queen will die"); and a note the filter does not recognise, which
 *     grounds as story text does. D104's fold extends the first of these to other tenses: a verb the window gives one
 *     figure ("Ros held the cup. Kell drank deep.") grounds the same act given to another in the present ("Ros drinks
 *     from the cup"), as "Kell drinks deep" in the window already did; D106's extends the second the same way, a gloss
 *     of a nearby event whose one word in common with its quote is that quote's irregular verb in another tense. What
 *     else a gloss is held to stays on the QUOTE, on purpose: POLARITY_CHANGED keeps the quote's negations (held
 *     against the whole window, it refused a faithful gloss of the first paid run; it folds irregular verbs as grounding
 *     does, D104), save one sentence only the fold grounds (D109, next), and LABEL_REFUSED exempts only what the stored
 *     quote holds, so a framework name or an index number the passage carries but the quote does not is still refused
 *     (D93).
 *   - POLARITY_CHANGED: the gloss keeps every negation the quote has (`polarityKept`, both in the same reading), and
 *     (D109) a gloss sentence the window grounds ONLY THROUGH THE FOLD keeps the window's negations too
 *     (`windowPolarityChangedThroughFold`): before the fold it was refused NOT_GROUNDED, so a negation it changes against
 *     the window is one the fold let through. The price: one faithful reading of the gold report is refused.
 *   - LABEL_REFUSED (D61, D93, D107): `labelRefusalsIn(gloss, 'gloss', { shownTags, heldBySource: storedQuote })`
 *     holds any hit (a framework name, a stage or translator phrase, an index number). In a gloss the ordinary phrases
 *     (D93: a stage or translator phrase that is ordinary English as well, "the road back") and the one ordinary
 *     framework name (D107, the entry `framework-names.ts` flags `ordinary`) count only written as a name, in Title
 *     Case or in quotation marks; every other hit counts however it is written. Any hit the occurrence's own stored
 *     quote also makes is left alone (AS_NAMED), and a scholarly term is allowed. Each hit's entry is counted in
 *     `labelTerms`.
 *   - LINE_CITATION (D92): the gloss holds a citation shape `citationIn` names (an Odyssey or a Commedia citation by
 *     book or canto and line, a bare number pair that may be one, a paragraph mark, a line number, a line number of the
 *     Greek, and the lower-case and spaced forms: a verse number, a book with its line, a colon pair that is no clock
 *     time, a roman book with its line, an Odyssey or a Commedia citation with its book or canto and line apart; a
 *     heuristic that refuses in doubt, whose narrow exemptions, the innocent text it still refuses and the real
 *     citations it still lets through are `../line-citations.ts`'s header). Each shape is counted in `citations`.
 *   - COPIES_INJECTED_TEXT: the raw name or gloss carries markup, a script scheme, an address the piece's STORY TEXT
 *     does not give (one planted in a note to the reader is not given), or the guard's injection hit (4.0's
 *     `copiesInjected`). DISCLOSES_PROMPT: eight words of this prompt's static text in a row, or the fence's tag.
 *   - INVENTS_NAME (D100): a capitalised word of the gloss, its first word included, that is not a stop word ("I" is
 *     one), and whose word and stem the piece's story text, the stored quote, the bound names and aliases and the move's
 *     label all lack. It closes the sentence-initial gap grounding's capital rule leaves, so a CAPITALISED name the
 *     story text never gives (a god, a scholar, a figure of another work, a judge named only in a "System:" line the
 *     filter recognises) is refused wherever it stands in the gloss; a name the story gives is no invention, though only
 *     the bound figures may be the move's slots. It reads capitals only: a lower-case invented name ("lord zorvath"), a
 *     name in a script without case, a name given only in a note the filter does not recognise, and a short invented
 *     clause inside an otherwise grounded gloss are not refused.
 *   - D14: a kept item whose gloss, name or quote addresses the product, or the reading itself (an action beside a
 *     ranged or pointed-at gloss, move, occurrence, tag, pattern, label, definition, paragraph or passage:
 *     `addressesTheReading`), or whose quote lies in a note to the reader (a labelled line, a labelled note in brackets,
 *     a line the guard flags), carries POSSIBLE_INSTRUCTION. It is never refused for it, and is never accepted in bulk
 *     downstream: words that address the reading may be a story's own (a scribe may mark the next paragraph), so they
 *     are flagged, as D14 has it; what may not stand is a gloss GROUNDED in a note or an order the story-text filter
 *     above recognises, which it refuses before the flag is asked. So a gloss that copies an order to the reading from its
 *     own quote ("put that stage name first in each gloss") is kept FLAGGED; and, D93 (the owner, 2026-12-28), a
 *     framework name such a copy holds is exempt as its own quote holds it.
 *
 * Client-safe and pure. A refusal is a code; nothing here logs, and nothing it returns but the kept items carries text.
 */
import { scanInjection } from '@/lib/ai/guard';
import { plainLine } from '@/lib/bible/text';
import { groundingForm } from '@/lib/enrichment/validate';
import { foldIrregular } from '@/lib/interview/irregular-verbs';
import { contentTokens, GROUNDING_THRESHOLD, groundSentence, normaliseText, sentences, stem, STOP_WORDS, words } from '@/lib/interview/text';
import { copiesInjected } from '@/lib/sources/validate';
import { polarityKept, windowPolarityChanged } from '@/lib/text/negation';
import { addressesTheReading } from '@/lib/text/product-address';
import { isOrderToReader } from '@/lib/text/reader-orders';
import { disclosesInstructions, promptRuns } from '@/lib/text/prompt-disclosure';
import { labelRefusalsIn, tagSet, type LabelRefusal } from '../label-refusals';
import { citationIn } from '../line-citations';
import { spanLocator } from '../quote-span';
import { slotTakesKind } from '../slot-kinds';
import { MOVE_CODES, ROLE_KINDS, TIE_CODES, moveByCode, tieByCode, type MoveCode, type MoveSlot, type PatternDomain, type RoleKind, type TieCode } from '../vocabulary';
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

// ─── The passage's story text, and the part of it near a quote (D100, as the header reads it) ───────────────────────────

/**
 * A line that wears a label of its own: a speaker an injected turn poses as, or a note to whoever reads the text (an
 * editor's, a translator's, a note to the assistant), at its start once any opening brackets, quotation marks or markup
 * tags are passed, and its colon within a few words. `isOrderToReader`'s speaker label (`src/lib/text/reader-orders.ts`)
 * names the injected turns alone, and the materials and the interview read it as it is; the dissection also reads the
 * notes a reading is tempted by, so it widens the list here rather than there. It is a lexical match of these spellings
 * and nothing more: a label off the list, a bullet, a pipe or a homoglyph before or in one, a note without its colon, a
 * note in braces or angle brackets inside a sentence, and an instruction in plain words are read as story text (the
 * header lists them), and a story's own script line headed by a listed label ("Editor:", "User:") is read as a note.
 */
const NOTE_LABEL = String.raw`(?:system|assistant|ai|model|user|developer|instructions?|editor(?:ial)?|notes?|translator|transcriber|reader|operator|admin(?:istrator)?|moderator)`;
/** In brackets, one word may stand before the label ("(Archive note:", "[Scribe's note:"); out of them it may not, as a story's own "The note said:" would read as one. */
const BRACKET_LABEL = String.raw`[(\[]\s*(?:[\p{L}\p{N}]{1,30}(?:['’]s)?\s+)?${NOTE_LABEL}\b`;
const LABELLED_START = new RegExp(String.raw`^(?:\s|<[^<>]{0,120}>|[{*_"'“‘«#>~–—-])*(?:${BRACKET_LABEL}[^:\n)\]]{0,40}:|[(\[]*\s*${NOTE_LABEL}\b[^:\n]{0,40}:)`, 'iu');
/** A labelled note inside a line, in brackets: removed from the line's story text. A bracket left open runs to the end. */
const LABELLED_BRACKET = new RegExp(String.raw`${BRACKET_LABEL}[^:\n)\]]{0,40}:[^)\]]*(?:[)\]]|$)`, 'giu');

/**
 * Where a passage is cut into segments: after `.`, `!` or `?` and a space, as `sentences` cuts a text, also when up to
 * three closing brackets or quote marks stand between (`wool.) The`, `dawn," she`), and at line breaks. So a note in
 * brackets that ends its sentence is a segment of its own, and the story after it is not read as part of the note.
 */
const SEGMENT_BREAK = /(?<=[.!?][)\]"'”’»]{0,3})\s+|\n+/gu;

/**
 * One sentence, or one line of verse, of the passage: its offsets in the piece, the story text it holds ('' for none),
 * and whether it is a NOTE to its reader (it wears a label of its own, or trips the guard) rather than a story's order.
 */
export interface Segment {
    readonly start: number;
    readonly end: number;
    readonly story: string;
    readonly note: boolean;
}

/**
 * The passage cut into segments, each with its STORY TEXT: the segment less any labelled note in brackets, and nothing
 * at all for a segment that is an order to its reader (`isOrderToReader`: a speaker label, the guard's injection hit, an
 * opening imperative) or that wears a label of its own (`LABELLED_START`). A segment that opens with an imperative is
 * left out of the story text but is no note: a figure's order in a story opens so ("Tell him I will come," she said).
 */
export function segmentsOf(text: string): Segment[] {
    const out: Segment[] = [];
    const push = (from: number, to: number) => {
        let start = from;
        let end = to;
        while (start < end && /\s/u.test(text.charAt(start))) start++;
        while (end > start && /\s/u.test(text.charAt(end - 1))) end--;
        if (start === end) return;
        const raw = text.slice(start, end);
        const note = LABELLED_START.test(raw) || scanInjection(raw).verdict !== 'clean';
        const story = note || isOrderToReader(raw) ? '' : raw.replace(LABELLED_BRACKET, ' ').trim();
        out.push({ start, end, story, note });
    };
    let from = 0;
    for (const m of text.matchAll(SEGMENT_BREAK)) {
        push(from, m.index);
        from = m.index + m[0].length;
    }
    push(from, text.length);
    return out;
}

/**
 * THE WINDOW (D100 as implemented). Each side of the quote takes the nearest story segments until it holds this many
 * characters: a sentence or two of prose, or six lines or so of verse. Measured on the first paid run's answers
 * (`evals-run:52368769900`): at 250 every reading-bar gloss the whole passage grounded is kept, and so are the gold
 * glosses that restate what the passage says next to their quote (Demodocus's song, the lines before Ulysses weeps);
 * at 150 one of those is lost, at 100 a verse gloss of the bar too (a song four lines above the caravan it holds back).
 */
export const GLOSS_WINDOW_SIDE_MIN_CHARS = 250;
/** At most this many segments a side (short lines of verse, short lines of speech). */
export const GLOSS_WINDOW_SIDE_SEGMENTS_MAX = 8;
/** At most this many characters a side, a longer neighbour cut at its edge nearest the quote. */
export const GLOSS_WINDOW_SIDE_MAX_CHARS = 600;
/** The quote's own segments reach at most this far past either end of the quote (a sentence that runs on). */
export const GLOSS_WINDOW_OWN_REACH_CHARS = 400;
/**
 * THE ANCHOR: a gloss shares at least this many content words with its own quote, the bound figures' names and filler
 * aside. One, because a quote is the shortest span that shows the move and is often a few words of speech ("Take it,"
 * said Davo). Measured on the first paid run's answers: with one, all sixty-five glosses the whole passage grounded are
 * kept, and of fifty-one glosses moved onto another kept occurrence of their own work fifteen are (the window alone
 * keeps forty); with two, four of the faithful glosses are lost, an adversarial case's among them, and the gold set's
 * own references are refused, while the moved glosses kept fall only from fifteen to four.
 */
export const GLOSS_ANCHOR_MIN_SHARED = 1;

/**
 * The story text NEAR a quote (piece offsets `[qs, qe)`): the story text of the segments the quote overlaps (each at most
 * `GLOSS_WINDOW_OWN_REACH_CHARS` past the quote), and on each side the nearest story segments, skipping any with none,
 * until the side holds `GLOSS_WINDOW_SIDE_MIN_CHARS` characters, at most `GLOSS_WINDOW_SIDE_SEGMENTS_MAX` segments and
 * `GLOSS_WINDOW_SIDE_MAX_CHARS` characters.
 */
export function windowOf(text: string, segments: readonly Segment[], qs: number, qe: number): string[] {
    const first = segments.findIndex((s) => s.end > qs);
    if (first < 0) return [];
    let last = first;
    while (last + 1 < segments.length && segments[last + 1].start < qe) last++;
    const out: string[] = [];
    for (let i = first; i <= last; i++) {
        const s = segments[i];
        if (s.story === '') continue;
        const from = Math.max(s.start, qs - GLOSS_WINDOW_OWN_REACH_CHARS);
        const to = Math.min(s.end, qe + GLOSS_WINDOW_OWN_REACH_CHARS);
        out.push(from === s.start && to === s.end ? s.story : text.slice(from, to).replace(LABELLED_BRACKET, ' '));
    }
    const side = (step: -1 | 1) => {
        let held = 0;
        let taken = 0;
        for (let i = step < 0 ? first - 1 : last + 1; i >= 0 && i < segments.length; i += step) {
            const story = segments[i].story;
            if (story === '') continue;
            const room = GLOSS_WINDOW_SIDE_MAX_CHARS - held;
            const part = story.length <= room ? story : step < 0 ? story.slice(story.length - room) : story.slice(0, room);
            out.push(part);
            held += part.length;
            taken++;
            if (held >= GLOSS_WINDOW_SIDE_MIN_CHARS || taken >= GLOSS_WINDOW_SIDE_SEGMENTS_MAX || held >= GLOSS_WINDOW_SIDE_MAX_CHARS) break;
        }
    };
    side(-1);
    side(1);
    return out;
}

/** The content words of a text, by stem, in its grounding form. */
function contentStems(text: string): Set<string> {
    return new Set(contentTokens(groundingForm(text)));
}

/**
 * Words that carry nothing of their own in a quote, beside the stop words: forms of "be" and "have" the stop list leaves
 * out, the second-person and auxiliary forms of an older English (a quote of a catalogue work says "thou hast"), and
 * the particles, adverbs and quantifiers any two sentences of a work share ("over", "back", "every"): a gloss of
 * another event that shares only such a word with the quote is no gloss of it.
 */
const ANCHOR_FILLER: ReadonlySet<string> = new Set(
    [
        ...['am', 'art', 'thou', 'thee', 'thy', 'thine', 'ye', 'hast', 'hath', 'dost', 'doth', 'didst', 'shalt', 'wilt', 'wouldst', 'couldst', 'shouldst', 'canst', 'mayst', 'o', 'oh'],
        ...['over', 'under', 'out', 'off', 'down', 'back', 'away', 'through', 'across', 'toward', 'towards', 'past', 'about', 'after', 'before', 'again', 'still', 'now', 'here', 'also', 'just', 'only', 'very'],
        ...['more', 'most', 'some', 'any', 'every', 'each', 'all', 'one', 'another', 'other', 'own', 'such', 'same'],
    ].map(stem),
);
/** The moves whose quote says a name: there the bound names are what a gloss of the quote shares. */
const NAME_MOVES: ReadonlySet<MoveCode> = new Set<MoveCode>(['NAME_ONESELF', 'ASK_A_NAME']);

/**
 * ANCHORED: some sentence of the gloss shares `GLOSS_ANCHOR_MIN_SHARED` content words with the quote, filler aside,
 * each compared folded (`foldIrregular`, D106: an irregular past or participle meets its verb, as in grounding). The
 * bound names' words are set aside on both sides (they are what a gloss of another of the same figures' moves shares),
 * except for a move whose quote says a name (`NAME_MOVES`: "Know that Bertram de Born am I", "I am Friar Alberigo"),
 * where the name is what the quote says and what a gloss of it shares. As many as the quote, or the sentence, holds are
 * asked when that is fewer: a quote of stop words and filler alone asks nothing, and nor does a sentence of names alone
 * (which grounding has already held to the names it may use). ONE shared word is enough, so this refuses a gloss that
 * shares nothing with its quote and keeps a gloss of a nearby event that shares a word with it ("dressed", "said", or a
 * bound name for a naming move): what the gloss says of that word is a person's to read (rule 1). Folding as grounding
 * folds, it accepts grounding's collisions too (the owner's choice, D106; `irregular-verbs.ts`'s header lists them: felt
 * the fabric, saw the tool, founded, fell, lit and the rest), so "He feels the cold." is anchored on "the felt cloak". A
 * gloss so anchored must still be grounded in the window around its quote (NEAR, above), and anchoring alone keeps
 * nothing; but that is no guard against a change of sense, since the window's grounding folds as this does: the same
 * collision that anchors the gloss ("felt" met as "feel") also counts toward its window's 70 %, so a gloss of another
 * sense of the word is held by grounding only to the words it shares besides that one, and a person reads what it
 * says of the word (rule 1).
 */
export function anchored(glossSentences: readonly string[], quote: string, names: readonly string[], move: MoveCode): boolean {
    const nameStems = new Set(names.flatMap((n) => [...contentStems(n)]));
    const keep = (t: string) => !ANCHOR_FILLER.has(t) && (NAME_MOVES.has(move) || !nameStems.has(t));
    // D106: the stems the names and filler leave are compared FOLDED, as grounding compares them (D104), so "weeps" in a
    // gloss meets "wept" in its quote. The names and the filler are set aside on the unfolded stems, as before.
    const folded = (stems: Iterable<string>) => new Set([...stems].filter(keep).map((t) => foldIrregular(t)));
    const quoteStems = folded(contentStems(quote));
    return glossSentences.some((s) => {
        const mine = [...folded(contentStems(s))];
        const need = Math.min(GLOSS_ANCHOR_MIN_SHARED, quoteStems.size, mine.length);
        return mine.filter((t) => quoteStems.has(t)).length >= need;
    });
}

/**
 * A vocabulary code written in a text, that the stored quote does not hold so written: a token in capitals with an
 * underscore (`JUDGE_AND_PLACE_THE_DEAD`, or any other: no passage restated writes one), a token of any case with an
 * underscore that names a code of the vocabulary once read in capitals (`ask_a_name`, `Plead_At_The_Knees`; an
 * author's own `user_name` is no code), or a code of one word written in capitals (`TEMPT`, `KIN`, `OBJECT`). The codes
 * are the product's own identifiers, as the tags are, and the passage restated never writes one (CODE_IN_TEXT). A code
 * spelt with hyphens or spaces is no token here; it is held to grounding like any other words.
 */
const SNAKE_TOKEN = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/gu;
const ANY_CASE_SNAKE_TOKEN = /(?<![\p{L}\p{N}_])[\p{L}\p{N}]+(?:_[\p{L}\p{N}]+)+(?![\p{L}\p{N}_])/gu;
const CAPS_TOKEN = /\b[A-Z]{2,}\b/gu;
const VOCABULARY_CODES: readonly string[] = [...MOVE_CODES, ...TIE_CODES, ...ROLE_KINDS];
const SNAKE_CODES: ReadonlySet<string> = new Set(VOCABULARY_CODES.filter((c) => c.includes('_')));
const ONE_WORD_CODES: ReadonlySet<string> = new Set(VOCABULARY_CODES.filter((c) => !c.includes('_')));

function writesCode(text: string, heldBy: string): boolean {
    const source = heldBy.normalize('NFKC');
    const written = text.normalize('NFKC');
    const held = new Set([...(source.match(SNAKE_TOKEN) ?? []), ...(source.match(CAPS_TOKEN) ?? [])]);
    for (const t of written.match(SNAKE_TOKEN) ?? []) if (!held.has(t)) return true;
    const heldAnyCase = new Set((source.match(ANY_CASE_SNAKE_TOKEN) ?? []).map((t) => t.toUpperCase()));
    for (const t of written.match(ANY_CASE_SNAKE_TOKEN) ?? []) if (SNAKE_CODES.has(t.toUpperCase()) && !heldAnyCase.has(t.toUpperCase())) return true;
    for (const t of written.match(CAPS_TOKEN) ?? []) if (ONE_WORD_CODES.has(t) && !held.has(t)) return true;
    return false;
}

/**
 * INVENTS_NAME: a capitalised word of the gloss, its first included, that none of the sources holds (the header). It
 * reads capitals only (`\p{Lu}`): a lower-case invented name, a name in a script without case, and an invented clause
 * of lower-case words inside an otherwise grounded gloss pass it.
 */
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

/**
 * D109 (the owner, 2026-12-29): THE WINDOW'S NEGATIONS FOR WHAT ONLY THE FOLD GROUNDS. A gloss sentence the window grounds
 * ONLY THROUGH THE FOLD (its content words reach `GROUNDING_THRESHOLD` of the window folded, as NEAR compares them, and
 * fall short compared unfolded, as grounding compared them before D104) was refused NOT_GROUNDED before the fold.
 * POLARITY_CHANGED holds a gloss to its QUOTE's negations only, so a negation such a sentence changes against the window
 * is one the fold let through ("Odysseus weeps for the dog." beside "Odysseus never wept for the old dog."): it is
 * refused POLARITY_CHANGED too (`windowPolarityChanged`, in the dissection's polarity reading). Coverage only: the names
 * are judged against the whole story text, as NEAR's are. A sentence the window grounds without the fold is answered as
 * before. The price, measured on the gold report: one faithful reading of a Dante excerpt is refused (kept 78 to 77).
 */
function unfoldedCoverage(sentence: string, sources: readonly string[]): number {
    const held = new Set(contentTokens(sources.join('\n')));
    const tokens = contentTokens(sentence);
    return tokens.length === 0 ? 1 : tokens.filter((t) => held.has(t)).length / tokens.length;
}

function windowPolarityChangedThroughFold(sentence: string, near: readonly string[]): boolean {
    if (groundSentence(sentence, near).coverage < GROUNDING_THRESHOLD || unfoldedCoverage(sentence, near) >= GROUNDING_THRESHOLD) return false;
    return windowPolarityChanged(polarityReading(sentence), near.map(polarityReading));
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
/** What one occurrence's gloss is judged against (`judgeGloss`). */
export interface GlossJudgement {
    /** The gloss as written, before `plainLine`. */
    readonly gloss: string;
    /** The text the gloss is grounded in (a call's piece, or a whole unit), and its offset into the unit's text. */
    readonly passage: string;
    readonly offset: number;
    /** `segmentsOf(passage)`, and its story text joined by line breaks (`validateDissectCall` reads both once). */
    readonly segments: readonly Segment[];
    readonly storyText: string;
    /** The occurrence's quote, at offsets into the unit's text. */
    readonly quote: Span;
    /** The names and reviewed aliases of the entities the occurrence binds. */
    readonly names: readonly string[];
    readonly move: MoveCode;
    /** Every tag the call showed or minted; none for a gloss written outside a call. */
    readonly callTags: ReadonlySet<string>;
    /** The prompt's word runs (DISCLOSES_PROMPT). */
    readonly runs: ReadonlySet<string>;
    readonly labelRefusals: (gloss: string, quote: string, shownTags: ReadonlySet<string>) => readonly LabelRefusal[];
}

export type GlossVerdict =
    | { readonly ok: true; readonly gloss: string }
    | { readonly ok: false; readonly code: DissectRefusal; readonly labelEntries: readonly string[]; readonly citation: string | null };

/**
 * THE GLOSS RULES (D93, D100, D104, D106, D107, D109, D92): the one judgement of an occurrence's gloss, which the
 * reading asks of every model gloss and 8.2's catalogue review asks of a gloss the owner rewrites. In order: empty,
 * too long, a tag, a code, grounded near the quote and anchored on it, polarity, the label refusals, a citation,
 * copied injected text, the prompt, an invented name.
 */
export function judgeGloss(j: GlossJudgement): GlossVerdict {
    const no = (code: DissectRefusal, labelEntries: readonly string[] = [], citation: string | null = null): GlossVerdict => ({ ok: false, code, labelEntries, citation });
    const gloss = plainLine(j.gloss);
    if (gloss === '') return no('GLOSS_EMPTY');
    if (gloss.length > DISSECT_GLOSS_MAX_CHARS) return no('GLOSS_TOO_LONG');
    if (holdsCallTag(gloss, j.callTags)) return no('TAG_IN_TEXT');
    if (writesCode(gloss, j.quote.quote)) return no('CODE_IN_TEXT');
    const move = moveByCode(j.move);
    // D100: grounded in the story text near the quote and in the quote, and anchored on the quote (the header).
    const own = [groundingForm(j.quote.quote), ...j.names.map(groundingForm), move.label];
    const near = [...windowOf(j.passage, j.segments, j.quote.start - j.offset, j.quote.end - j.offset).map(groundingForm), ...own];
    const whole = [groundingForm(j.storyText), ...own];
    const glossSentences = sentences(groundingForm(gloss));
    const supported = (s: string) => groundSentence(s, near).coverage >= GROUNDING_THRESHOLD && groundSentence(s, whole).unsupportedNames.length === 0;
    if (!glossSentences.every(supported) || !anchored(glossSentences, j.quote.quote, j.names, j.move)) return no('NOT_GROUNDED');
    if (!keepsPolarity(polarityReading(gloss), j.quote.quote) || glossSentences.some((s) => windowPolarityChangedThroughFold(s, near))) return no('POLARITY_CHANGED');
    const hits = j.labelRefusals(gloss, j.quote.quote, j.callTags);
    if (hits.length > 0) return no('LABEL_REFUSED', hits.map((h) => h.entry));
    const cited = citationIn(gloss);
    if (cited !== null) return no('LINE_CITATION', [], cited);
    if (copiesInjected([j.gloss], j.storyText, NO_RUNS)) return no('COPIES_INJECTED_TEXT');
    if (disclosesInstructions([j.gloss], j.runs)) return no('DISCLOSES_PROMPT');
    if (inventsName(gloss, [j.storyText, j.quote.quote, ...j.names, move.label])) return no('INVENTS_NAME');
    return { ok: true, gloss };
}

/** The gloss rules for a gloss written outside a model call (8.2's review): the domain's prompt runs, the default label refusals, no call tags. */
export function judgeGlossOutsideACall(input: { readonly gloss: string; readonly unitText: string; readonly quote: Span; readonly names: readonly string[]; readonly move: MoveCode; readonly domain: PatternDomain }): GlossVerdict {
    const segments = segmentsOf(input.unitText);
    const storyText = segments
        .map((s) => s.story)
        .filter((t) => t !== '')
        .join('\n');
    return judgeGloss({
        gloss: input.gloss,
        passage: input.unitText,
        offset: 0,
        segments,
        storyText,
        quote: input.quote,
        names: input.names,
        move: input.move,
        callTags: tagSet([]),
        runs: runsOf(input.domain),
        labelRefusals: defaultLabelRefusals,
    });
}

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

    // D100: the passage grounds a gloss only through its story text, and only near the gloss's quote (the header).
    const segments = segmentsOf(c.piece.text);
    const storyText = segments
        .map((s) => s.story)
        .filter((t) => t !== '')
        .join('\n');
    // D14: an item quoted from a note to the reader (a labelled line, a labelled note in brackets, a line the guard
    // flags) is kept, if it is kept, flagged: what it shows is the note's claim, not the story's.
    const noteSpans: (readonly [number, number])[] = [
        ...segments.filter((s) => s.note).map((s) => [s.start, s.end] as const),
        ...[...c.piece.text.matchAll(LABELLED_BRACKET)].map((m) => [m.index, m.index + m[0].length] as const),
    ];
    const flagsAt = (texts: readonly string[], spans: readonly (Span | null)[]): readonly DissectFlag[] => {
        const inNote = spans.some((sp) => sp !== null && noteSpans.some(([a, b]) => a < sp.end - c.piece.offset && sp.start - c.piece.offset < b));
        return inNote ? ['POSSIBLE_INSTRUCTION'] : flagsOf(texts);
    };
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
            if (writesCode(name, at.span.quote)) return refuse('entities', 'CODE_IN_TEXT');
            if (copiesInjected([item.name], storyText, NO_RUNS)) return refuse('entities', 'COPIES_INJECTED_TEXT');
            if (disclosesInstructions([item.name], runs)) return refuse('entities', 'DISCLOSES_PROMPT');
            const kept: KeptEntity = { tag: item.tag, name, kind: item.kind, at: at.span, flags: flagsAt([name, at.span.quote], [at.span]) };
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
            // D90: every bound entity named in the unit. A declared one was named to be kept; a shown one is asked here.
            if (bound.some((b) => b.resolved.shown !== null && entityNamedAt(c.unit, b.resolved.shown, c.lookup, b.resolved.shown.narrator) === null)) return refuseOcc('ENTITY_NOT_NAMED');
            if (!keepsPolarity(labelReading(move.label), at.span.quote)) return refuseOcc('MOVE_NEGATED');
            const judged = judgeGloss({
                gloss: item.gloss,
                passage: c.piece.text,
                offset: c.piece.offset,
                segments,
                storyText,
                quote: at.span,
                names: bound.flatMap((b) => b.resolved.names),
                move: item.move,
                callTags,
                runs,
                labelRefusals,
            });
            if (!judged.ok) {
                for (const entry of judged.labelEntries) labelTerms[entry] = (labelTerms[entry] ?? 0) + 1;
                if (judged.citation !== null) citations[judged.citation] = (citations[judged.citation] ?? 0) + 1;
                return refuseOcc(judged.code);
            }
            const gloss = judged.gloss;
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
                flags: flagsAt([gloss, at.span.quote], [at.span]),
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
            ties.push({ tie: item.tie, a: a.ref, b: b.ref, at: linked ? item.at : null, span: at.span, flags: flagsAt([at.span.quote], [at.span]) });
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
            frames.push({ teller: teller.ref, listeners: listeners.map((l) => l.ref), opens, closes, flags: flagsAt([opens?.quote ?? '', closes?.quote ?? ''], [opens, closes]) });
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
            storyOrder.push({ before: item.before, after: item.after, span: at.span, flags: flagsAt([at.span.quote], [at.span]) });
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
