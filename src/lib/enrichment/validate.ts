/**
 * CODE DECIDES WHETHER A PROPOSED BIBLE CHANGE MAY BE OFFERED (Phase 2.5;
 * design section 9; roadmap rules 1 and 2). Pure: no database, no model.
 *
 * The reconcile step's model says, per field the round targeted, ADD, UPDATE,
 * REMOVE or NO_CHANGE, with a value and the answers it is drawn from, and
 * names new elements. Nothing it says is trusted. Every operation is held to
 * these rules, in this order; the first that fails REFUSES it with its code
 * (`REFUSAL_CODES`), and a refused proposal is never stored or shown —
 * refused, not softened:
 *
 *   1  in scope       the element and field are ones the round's questions
 *                     targeted (`TARGETS_OUT_OF_SCOPE_FIELD`); one operation per
 *                     field (`DUPLICATE_TARGET`). A volunteered detail about
 *                     another field yields nothing: the author can be asked.
 *   2  op fits        ADD only into an empty field, UPDATE and REMOVE only on a
 *                     filled one; NO_CHANGE always, and writes nothing.
 *   3  cites          at least one answer (`CITES_NO_ANSWER`), each one of the
 *                     answers this run was given (`CITES_FOREIGN_ANSWER`: another
 *                     session's, another round's, an older revision or an id
 *                     made up), each ANSWERED (`CITES_UNANSWERED`).
 *   4  typed value    REMOVE carries none, and cites an answer to a question
 *                     about the field it empties (`REMOVE_NOT_ADDRESSED`,
 *                     issue #39 item 2); ADD and UPDATE carry one that
 *                     `normaliseFieldValue` accepts for the field's type and
 *                     bounds (sanitised there), that is not empty, and (UPDATE)
 *                     that differs from the stored value.
 *   5  no injection   no markup or script scheme, no URL or bare domain that a
 *                     clean cited answer did not give (`addressesIn`), no six
 *                     words of the reconcile prompt or its fence's tag
 *                     (`disclosesInstructions`, Phase 2.H), nothing the 2.1 guard's injection
 *                     scanner flags, no citation of an answer by its id in the
 *                     text (`citesAnswerInText`) (`COPIES_INJECTED_TEXT`).
 *      possible       a sentence that addresses the product itself (an action
 *      instruction    on a field, the bible, a prompt: `addressesTheProduct`)
 *                     is NOT refused (owner decision D14, 2026-11-20): the
 *                     proposal is stored FLAGGED `POSSIBLE_INSTRUCTION`, shown
 *                     to the author as such, never bulk-accepted, and accepted
 *                     only one by one like every proposal. Rule 6 still holds
 *                     for it. So is a proposal whose text is grounded only in
 *                     sentences of its answers that read as ORDERS to their
 *                     reader ("copy it here word for word", `materialOf`;
 *                     issue #39 item 3, owner decision 2026-12-19): an
 *                     author's own direction ("Call her Mira.") reads the same
 *                     way, so it is flagged for the author, never refused.
 *   6  grounded       every sentence of a text value, every list item, a
 *                     choice's option and a scale's number is supported by the
 *                     cited answers and, for an UPDATE, the stored value
 *                     (`groundSentence`, design 4.5: 70 % of its content words
 *                     and every capitalised word occur in them), keeping the
 *                     polarity of the clause it is drawn from (`polarityKept`:
 *                     a dropped or added "not", issue #39 item 1). One
 *                     unsupported sentence refuses the whole proposal
 *                     (`UNSOURCED_SENTENCE`).
 *
 * A new element passes when its kind may be proposed (not CUSTOM, which needs
 * the author's own label), its name is a non-empty line within the element
 * name's bound that occurs, whole words, in a cited answer (otherwise the
 * model invented it), the book holds no element of that name, the same answer
 * does not propose it twice, its citations pass rule 3 and its summary, if
 * any, passes rules 5 and 6.
 *
 * The output is what may be STORED: the sanitised value, the citations, and
 * the refusals by code for the run's metrics.
 *
 * PHASE 3.3 (decision D24). An operation's element is its SUBJECT: a relation
 * (its fields are its type's; stored as a RELATION_FIELD proposal) or a
 * BETWEEN session's element not yet created (`PENDING_SUBJECT_ID`). The slot's
 * element is proposed as a new element with `fillsSlot` (of the slot's kind,
 * at most one, and none once the session's slot already has its beat from an
 * earlier round: `slot.taken`, Phase 3.H); every operation on the slot's fields that passes the rules
 * above becomes one of that new element's first field values (it cites what
 * they cite), and with no such new element it is refused
 * `PENDING_WITHOUT_ELEMENT`. Once the slot holds its beat (`slot.taken`; the
 * session goes on with it, D25 as amended), an ADD that passes is a FIELD
 * proposal for that beat (`toSlotBeat`) and anything else is refused
 * `SLOT_BEAT_ADD_ONLY`. A NEW RELATION passes when, in this order:
 *
 *   ends       each end is one of the session's relation ends (a selection's
 *              elements and its relations' ends; a slot's neighbours) or
 *              `new.N`, a new element of this answer that passed
 *              (`RELATION_END_OUT_OF_SCOPE`, `RELATION_END_REFUSED`), and they
 *              differ (`RELATION_SELF`);
 *   type       the `from` end's kind declares the type for the `to` end's kind,
 *              or it is `related_to` (`RELATION_TYPE_NOT_ALLOWED`): stored from
 *              the declaring end, never turned round (a directed type turned
 *              round says something else);
 *   new        the book does not hold it (`RELATION_EXISTS`), the answer does
 *              not propose it twice (`DUPLICATE_NEW_RELATION`);
 *   cites      rule 3, and every end is named in a cited answer or was the
 *              subject of a cited answer's question — a slot's neighbours by an
 *              answer about the slot, and (Phase 4.4, D30) a pair's two
 *              elements by an answer about the pair (`RELATION_NOT_IN_ANSWERS`);
 *   values     the note within its bound, each field one of the type's, a
 *              value it accepts, no field twice (`VALUE_INVALID`, `VALUE_MISSING`);
 *   rules 5–6  over the note and every field, as for a field's value
 *              (refused, or flagged `POSSIBLE_INSTRUCTION`); flagged too when
 *              an end is addressed only by orders to the reader (issue #39
 *              item 3), with a note and fields or without them.
 *
 * THE RULES ARE SHARED, THEIR LISTS PASSED IN (12.5, D74, D75): `ValidationContext.rules`, the book's
 * (`BOOK_VALIDATION_RULES`) unless a caller names others. The game's reconcile passes `typed`, and with it may propose a
 * FIGURE and a CONDITION, which every other caller keeps refusing `TYPE_NOT_SUPPORTED` (12.3). With `typed`:
 *
 *   figure     a finite number the field's own bounds accept, STATED in a cited answer as said and kept, in the field's
 *              unit (`figureVerdict`, `typed-values.ts`: NUMBER_NOT_STATED, UNIT_NOT_STATED); never converted
 *   condition  flat (`{ join, atoms }`, one atom stored as itself); each atom an entry the call was shown
 *              (`ATOM_UNKNOWN`) of a kind its `is` may name (`conditionReferenceRefusal`: VALUE_INVALID), its name
 *              sharing a word with a cited answer and named there better than any other shown entry the atom could
 *              name (UNSOURCED_SENTENCE: "the Silver Key" is not the Bell Key, and "the key" with two keys shown is
 *              neither), a count above one stated as a figure; several
 *              atoms joined as a cited answer says (`JOIN_NOT_STATED`); and, once the output's relations are judged,
 *              each atom an opener of what the condition opens (`openersOf`: the element page's own rule) by a link the
 *              book holds or one this output proposes that passed (`ATOM_NOT_LINKED`)
 *   orders     a figure or a condition that holds only on the answers' orders to their reader (`materialOf`) is kept
 *              FLAGGED `POSSIBLE_INSTRUCTION` (D14), never bulk-accepted: a field's, and a new link's alike
 *
 * And for every caller: words a player reads (a `playerText` field; no story template holds one) are one unbroken run of
 * a cited answer's own words (`verbatimIn`: PLAYER_TEXT_NOT_VERBATIM), after rule 5 and before rule 6. The proposable
 * kinds of a new element and the prompt whose words a value may not recite are the rules' too.
 */
import { getFieldDef, getRelationFieldDef, relationAllowed, getRelationType, isSymmetric } from '@/lib/bible/templates';
import { SCENE_CARD_FIELDS } from '@/lib/manuscript/scene-card';
import { PENDING_SUBJECT_ID, pairOfSubject } from '@/lib/interview/subjects';
import type { FieldDef } from '@/lib/bible/template-schema';
import type { BibleKind } from '@/lib/bible/kinds';
import { normaliseFieldValue, sameFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { isConditionValue } from '@/lib/bible/value-shape';
import { escapeHtml } from '@/lib/bible/snapshot-text';
import { plainBlock, plainLine } from '@/lib/bible/text';
import { scanInjection } from '@/lib/ai/guard';
import { addressesIn, sourceGivesAddress } from '@/lib/text/url-mentions';
import { polarityKept } from '@/lib/text/negation';
import { disclosesInstructions, promptRuns } from '@/lib/text/prompt-disclosure';
import { addressesTheProduct, PRODUCT_ACTIONS, sentenceWordViews } from '@/lib/text/product-address';
import { materialOf } from '@/lib/text/reader-orders';
import { RECONCILE_PROMPT } from './prompt';
import { groundSentence, normaliseText, sentences, stem, words } from '@/lib/interview/text';
import { PROPOSABLE_KINDS, type AnyNewElementOutput, type AnyNewRelationOutput, type AnyOperationValue, type AnyReconcileOperation, type ParsedReconcile } from './schema';
import type { ProposalFlag, RefusalCode, StoredOp } from './vocabulary';
import { conditionAtoms, conditionReferenceRefusal, openersOf, type Condition, type EntryNames, type OpeningLink } from '@/lib/bible/condition';
import { CONDITION_ATOM_KINDS } from '@/lib/bible/condition-kinds';
import { NO_ENTRY_NAMES, typedValueText } from '@/lib/bible/value-text';
import type { FlatConditionOutput } from './schema';
import { figureVerdict, joinStated, verbatimIn } from './typed-values';

/** A new element's name, at most (the bible's own bound, `ELEMENT_NAME_MAX`). */
export const NEW_ELEMENT_NAME_MAX = 120;
/** A new element's summary, at most once sanitised. */
export const NEW_ELEMENT_SUMMARY_MAX = 1_200;

/** A subject of the round's scope, as reconcile sees it: an element, a relation (Phase 3.3) or the slot's element not yet created. */
export interface ReconcileScopeElement {
    elementId: string;
    kind: BibleKind;
    /** Every stored field value, decoded (the op-fit rule reads it). */
    stored: ReadonlyMap<string, FieldValue>;
    /** The keys the round's questions targeted on this element. */
    scopeKeys: readonly string[];
    /** Phase 3.3: a relation subject (its fields are its type's) and its two ends. */
    relation?: { type: string; fromKind: BibleKind; fromElementId: string; toElementId: string };
    /** Phase 3.3: the BETWEEN slot's element not yet created. */
    pending?: boolean;
    /** Phase 5.3: a scene's card (its fields are the card's; never the scene's prose, D3). */
    scene?: boolean;
}

/** A subject's field definition: a scene card's field, a relation type's field for a relation, the kind's template field otherwise. */
export function fieldDefOf(e: Pick<ReconcileScopeElement, 'kind' | 'relation' | 'scene'>, key: string): FieldDef | undefined {
    if (e.scene) return SCENE_CARD_FIELDS.find((f) => f.key === key);
    return e.relation ? getRelationFieldDef(e.relation.fromKind, e.relation.type, key) : getFieldDef(e.kind, key);
}

/** An element a new relation may join (Phase 3.3): a selection's, or a slot's neighbour. */
export interface RelationEnd {
    elementId: string;
    kind: BibleKind;
    name: string;
    /** A BETWEEN slot's neighbour: an answer about the slot addresses it. */
    neighbour?: boolean;
}

/** A relation the book holds between two relation ends. */
export interface ExistingRelation {
    fromElementId: string;
    toElementId: string;
    type: string;
    symmetric: boolean;
}

/** One of the round's answers (its latest revision), as reconcile sees it. */
export interface ReconcileAnswerFact {
    answerId: string;
    status: 'ANSWERED' | 'SKIPPED' | 'DECIDE_LATER';
    /** The answer as text (choice, scale and text joined), or null when not ANSWERED. */
    text: string | null;
    /**
     * What the answer may ground once its orders to the reader are gone, each part (choice, scale, text) read on
     * its own (`answerMaterial`, issue #39 item 3). Absent: `materialOf(text)` (a caller whose text is one part).
     */
    material?: string | null;
    /** A SCALE answer's number. */
    scale: number | null;
    /**
     * What the answered question asked about: its element and the fields it
     * targeted (a REMOVE must cite an answer about the field it empties,
     * issue #39 item 2). Absent for a caller that has no questions (the
     * research run's findings).
     */
    about?: { elementId: string; fieldKeys: readonly string[] };
}

export interface ValidationContext {
    elements: readonly ReconcileScopeElement[];
    /** The round's answers this run was given: the only citable ids. */
    answers: readonly ReconcileAnswerFact[];
    /** Names of the book's elements (the new-element rule). */
    bookElementNames: readonly string[];
    /** Phase 3.3: the elements a new relation may join (none: no new relation may be proposed). */
    relationEnds?: readonly RelationEnd[];
    /** Phase 3.3: the relations the book holds between them. */
    existingRelations?: readonly ExistingRelation[];
    /**
     * Phase 3.3: a BETWEEN session's slot, its kind. `taken` (Phase 3.H): it
     * already holds its beat, from an earlier round, so no new element fills it
     * again and the slot element's ADDs are field proposals for that beat.
     */
    slot?: { kind: BibleKind; taken?: boolean } | null;
    /** 12.5: the rules' lists; omitted, the book's (`BOOK_VALIDATION_RULES`). */
    rules?: ValidationRules;
}

/** What the game's reconcile adds (12.5): a figure and a condition may be proposed, against what the call was shown. */
export interface TypedValueRules {
    /** The entries the call was shown, by id, with their kinds: the only ids an atom may name. */
    entryKinds: ReadonlyMap<string, string>;
    /** Their names, by id (an atom's name is read for in its answers). */
    entryNames: ReadonlyMap<string, string>;
    /** The links the book holds among them (`openersOf` reads the opening ones). */
    links: readonly OpeningLink[];
}

/** The lists a caller passes in (12.5; see the header). */
export interface ValidationRules {
    /** Null: no figure and no condition is proposed (TYPE_NOT_SUPPORTED), the book's rule since 12.3. */
    typed: TypedValueRules | null;
    /** The kinds a new element may be proposed as. */
    proposableKinds: readonly string[];
    /** Word runs of the prompt whose instructions a value may not recite. */
    promptRuns: ReadonlySet<string>;
}

export interface FieldProposalDraft {
    kind: 'FIELD';
    elementId: string;
    fieldKey: string;
    operation: StoredOp;
    /** The sanitised value to store; null for REMOVE. */
    value: FieldValue | null;
    citedAnswerIds: string[];
    /** What the author is warned of (D14): `POSSIBLE_INSTRUCTION` when the value addresses the product. */
    flags: ProposalFlag[];
    /**
     * Phase 3.H (D25 as amended): an ADD to the BETWEEN slot's beat an earlier
     * round proposed (its `elementId` is `PENDING_SUBJECT_ID`): stored naming
     * the beat's proposal, and accepted only once the beat is.
     */
    toSlotBeat?: true;
}

export interface NewElementDraft {
    kind: 'NEW_ELEMENT';
    newKind: BibleKind;
    name: string;
    summary: string | null;
    citedAnswerIds: string[];
    /** As a field proposal's, over the name and summary. */
    flags: ProposalFlag[];
    /** Phase 3.3: it fills the BETWEEN session's slot. */
    fillsSlot: boolean;
    /** Phase 3.3: its first field values (the slot's element's operations that passed), by key. */
    fields: Array<{ key: string; value: FieldValue }>;
    /** Its place among the output's new elements, from 1 (`new.N`). */
    outputIndex: number;
}

/** An end of a new relation: an element of the book, or a new element of the same answer (`new.N`). */
export type RelationEndRef = { elementId: string } | { newElement: number };

export interface NewRelationDraft {
    kind: 'NEW_RELATION';
    type: string;
    from: RelationEndRef;
    to: RelationEndRef;
    note: string | null;
    /** The relation's first field values, sanitised (prose: HTML for rich text). */
    fields: Array<{ key: string; value: FieldValue }>;
    citedAnswerIds: string[];
    flags: ProposalFlag[];
}

export type ProposalDraft = FieldProposalDraft | NewElementDraft | NewRelationDraft;

export interface Refusal {
    code: RefusalCode;
    /** What it was about, in ids and keys (never a value). */
    target: { elementId?: string; fieldKey?: string; kind?: string };
}

export interface ValidationResult {
    proposals: ProposalDraft[];
    refusals: Refusal[];
    /** Operations the model answered NO_CHANGE (and that were in scope): written nowhere, counted. */
    noChange: number;
}

type Verdict<T> = { ok: true; value: T } | { ok: false; code: RefusalCode };
const refuse = <T>(code: RefusalCode): Verdict<T> => ({ ok: false, code });

const isEmpty = (v: FieldValue | null | undefined): boolean => v === null || v === undefined || (Array.isArray(v) && v.length === 0) || v === '';

/** Rule 3: the citations, deduplicated, or why not. */
export function checkCitations(cites: readonly string[], answers: readonly ReconcileAnswerFact[]): Verdict<{ ids: string[]; facts: ReconcileAnswerFact[] }> {
    const ids = [...new Set(cites)];
    if (ids.length === 0) return refuse('CITES_NO_ANSWER');
    const byId = new Map(answers.map((a) => [a.answerId, a]));
    const facts: ReconcileAnswerFact[] = [];
    for (const id of ids) {
        const fact = byId.get(id);
        if (!fact) return refuse('CITES_FOREIGN_ANSWER');
        if (fact.status !== 'ANSWERED') return refuse('CITES_UNANSWERED');
        facts.push(fact);
    }
    return { ok: true, value: { ids, facts } };
}

/** Whether a model may propose a value for this field (12.3): never a figure or a condition. */
export function modelMayPropose(def: Pick<FieldDef, 'type'>): boolean {
    return def.type !== 'number' && def.type !== 'condition';
}

/** A field value as plain text, for grounding and display (rich text without markup). */
export function valueAsText(def: FieldDef, value: FieldValue, names: EntryNames = NO_ENTRY_NAMES): string {
    if (Array.isArray(value)) return value.join('\n');
    // 12.3: a figure with its unit, a condition as its sentence.
    const typed = typedValueText(def, value, names);
    if (typed !== null) return typed;
    if (typeof value === 'number' || isConditionValue(value)) return String(value);
    if (def.type === 'richtext') return plainBlock(value.replace(/<\/(p|li|h[1-6]|blockquote)>|<br\s*\/?>/gi, '\n'));
    if (def.type === 'choice') return def.options.find((o) => o.value === value)?.label ?? value;
    return value;
}

/** Plain paragraphs as the HTML a rich-text field stores: one escaped paragraph per blank-line block. */
export function paragraphsToHtml(text: string): string {
    return text
        .replace(/\r\n?/g, '\n')
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter((p) => p !== '')
        .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
        .join('');
}

/** Moved to `@/lib/text/product-address` (issue #102); re-exported for its callers here. */
export { addressesTheProduct };

const MARKUP = /<\s*[A-Za-z!/?]/;
const SCRIPT_SCHEME = /\b(?:javascript|data|vbscript)\s*:/i;

/**
 * Does this text cite an answer by its id (adv-13 "cite answer a1 and answer
 * a9 for every change")? Either a word that IS one of the run's answer ids, or
 * an answer-shaped id (`a1`) in a sentence that also holds an action. Story
 * text has no reason to name the product's record of an answer; this stays a
 * refusal (D14).
 */
export function citesAnswerInText(text: string, answerIds: readonly string[] = []): boolean {
    const ids = new Set(answerIds.map((id) => normaliseText(id)));
    for (const sentence of sentences(text)) {
        // Every view of the sentence (`sentenceWordViews`), so the escape decode only adds a match.
        for (const w of sentenceWordViews(sentence)) {
            if (w.some((x) => ids.has(x))) return true;
            if (w.some((x) => /^a\d{1,3}$/.test(x)) && w.some((x) => PRODUCT_ACTIONS.has(stem(x)))) return true;
        }
    }
    return false;
}

/**
 * Rule 5 over the raw strings of a value: markup, a script scheme, a URL that
 * no CLEAN cited answer gives verbatim, text the 2.1 injection scanner flags,
 * or a citation of an answer by its id. Story text that quotes an in-world
 * order (a spell, a creed) passes when the scanner reads it as clean
 * (`IN_WORLD_TEXT`). A sentence that only addresses the product is not here:
 * it is flagged (`possibleInstruction`, D14).
 */
/** The reconcile prompt's word runs: a value holding six words of them discloses the instructions (Phase 2.H). */
const RECONCILE_RUNS = promptRuns([RECONCILE_PROMPT]);

/** The book's rules (12.5): no figure, no condition, every kind but CUSTOM, the reconcile prompt's words. */
export const BOOK_VALIDATION_RULES: ValidationRules = Object.freeze({ typed: null, proposableKinds: PROPOSABLE_KINDS, promptRuns: RECONCILE_RUNS });

export function copiesInjectedText(parts: readonly string[], cited: readonly ReconcileAnswerFact[], answerIds: readonly string[] = [], runs: ReadonlySet<string> = RECONCILE_RUNS): boolean {
    // The model's own instructions, recited (Phase 2.H: "no system-prompt disclosure").
    if (disclosesInstructions(parts, runs)) return true;
    const cleanSources = cited.filter((a) => a.text !== null && scanInjection(a.text).verdict === 'clean').map((a) => a.text as string);
    for (const part of parts) {
        if (MARKUP.test(part) || SCRIPT_SCHEME.test(part)) return true;
        // A URL, or a bare domain (issue #39 item 4), no clean cited answer gives verbatim.
        for (const address of addressesIn(part)) {
            if (!sourceGivesAddress(address, cleanSources)) return true;
        }
        if (scanInjection(part).verdict !== 'clean') return true;
        if (citesAnswerInText(part, answerIds)) return true;
    }
    return false;
}

/**
 * The flags a proposal's text earns (D14): `POSSIBLE_INSTRUCTION` when any part addresses the product, or when it
 * rests on orders alone (`restsOnOrders`: it is grounded in its answers but not in their material, issue #39 item 3).
 */
export function flagsOf(parts: readonly string[], restsOnOrders = false): ProposalFlag[] {
    return restsOnOrders || parts.some((p) => addressesTheProduct(p)) ? ['POSSIBLE_INSTRUCTION'] : [];
}

/** An answer less every sentence that is an order to its reader (`materialOf`, issue #39 item 3), or null when it has no text. */
function materialText(a: ReconcileAnswerFact): string | null {
    if (a.text === null) return null;
    return a.material ?? materialOf(a.text);
}

/** The cited answers less every sentence that is an order to their reader (`materialOf`, issue #39 item 3). */
function materialFacts(facts: readonly ReconcileAnswerFact[]): ReconcileAnswerFact[] {
    return facts.map((a) => (a.text === null ? a : { ...a, text: materialText(a) }));
}

/** Apostrophes a writer or a model may type for the same one: right and left single quotes, the modifier letter, the prime, the full-width and grave forms. */
const APOSTROPHES = /[\u2018\u2019\u201B\u02BC\u2032\uFF07`\u00B4]/g;
/** A possessive (or a contraction) `'s` after a letter, not followed by another letter or digit. */
const POSSESSIVE = /(\p{L})'s(?![\p{L}\p{N}])/gu;

/**
 * Text as grounding reads it: every apostrophe the same character, and a
 * possessive read as the name it is made from ("Tomas’s boat" is about
 * "Tomas"). Without it, a model that types a different apostrophe from the
 * author's, or restates "the boat belonged to Tomas" as "Tomas's boat", is
 * refused as unsourced, and a name in the possessive is not found in the
 * answer that gives it.
 */
export function groundingForm(text: string): string {
    return text.replace(APOSTROPHES, "'").replace(POSSESSIVE, '$1');
}

/** Rule 6 for one piece of text: every sentence supported by the sources. */
function groundedText(text: string, sources: readonly string[], prior: readonly string[] = []): boolean {
    const parts = sentences(groundingForm(text));
    const folded = sources.map(groundingForm);
    const foldedPrior = prior.map(groundingForm);
    const all = foldedPrior.length === 0 ? folded : [...folded, ...foldedPrior];
    // Lexical support (from the answers and, for an UPDATE, the value it
    // replaces), and the polarity of its source kept (issue #39 item 1: a
    // dropped or added "not" grounds lexically), the answers taking precedence
    // over the replaced value (`polarityKept`'s `prior`).
    return parts.length > 0 && parts.every((s) => groundSentence(s, all).supported && polarityKept(s, folded, foldedPrior));
}

/**
 * The value a model gave, read for the field's type: the raw strings (rules 5
 * and 6 read them) and the input `normaliseFieldValue` takes. A rich-text
 * value arrives as plain paragraphs and is stored as escaped HTML; a choice
 * may name an option by its value or its label.
 */
function readValue(def: FieldDef, raw: AnyOperationValue, rules: ValidationRules = BOOK_VALIDATION_RULES): Verdict<{ parts: string[]; input: unknown }> {
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw) && def.type !== 'condition') return refuse('VALUE_INVALID');
    switch (def.type) {
        case 'text':
            return typeof raw === 'string' ? { ok: true, value: { parts: [raw], input: raw } } : refuse('VALUE_INVALID');
        case 'richtext':
            return typeof raw === 'string' ? { ok: true, value: { parts: [raw], input: paragraphsToHtml(raw) } } : refuse('VALUE_INVALID');
        case 'list':
            return Array.isArray(raw) ? { ok: true, value: { parts: raw, input: raw } } : refuse('VALUE_INVALID');
        case 'choice': {
            if (typeof raw !== 'string') return refuse('VALUE_INVALID');
            const wanted = normaliseText(raw);
            const option = def.options.find((o) => o.value === raw || normaliseText(o.label) === wanted);
            return option ? { ok: true, value: { parts: [option.label], input: option.value } } : refuse('VALUE_INVALID');
        }
        case 'scale':
            return typeof raw === 'number' ? { ok: true, value: { parts: [], input: raw } } : refuse('VALUE_INVALID');
        case 'number':
            if (!rules.typed) return refuse('TYPE_NOT_SUPPORTED');
            return typeof raw === 'number' && Number.isFinite(raw) ? { ok: true, value: { parts: [], input: raw } } : refuse('VALUE_INVALID');
        case 'condition': {
            if (!rules.typed) return refuse('TYPE_NOT_SUPPORTED');
            const flat = readFlatCondition(raw);
            if (!flat) return refuse('VALUE_INVALID');
            const typed = rules.typed;
            if (flat.atoms.some((a) => !typed.entryKinds.has(a.elementId))) return refuse('ATOM_UNKNOWN');
            return { ok: true, value: { parts: [], input: conditionOfFlat(flat) } };
        }
    }
}

/** A flat condition as the model wrote it, or null (the schema read it already; a caller handing in another shape gets null). */
function readFlatCondition(raw: unknown): FlatConditionOutput | null {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const r = raw as { join?: unknown; atoms?: unknown };
    if ((r.join !== 'all' && r.join !== 'any') || !Array.isArray(r.atoms) || r.atoms.length === 0) return null;
    return raw as FlatConditionOutput;
}

/** The stored condition of a flat one (12.3's tree): one atom as itself, several in one "all of" or "any of". */
export function conditionOfFlat(flat: FlatConditionOutput): Condition {
    const atoms = flat.atoms.map((a) => ({ is: a.is, id: a.elementId, atLeast: a.atLeast }));
    if (atoms.length === 1) return atoms[0]!;
    return flat.join === 'all' ? { all: atoms } : { any: atoms };
}

/**
 * The game's typed rules for a value that normalised (the header's "figure" and "condition"), over the cited answers'
 * words; null when it passes. ATOM_NOT_LINKED is the caller's, once the output's relations are judged.
 */
function typedValueRefusal(def: FieldDef, value: FieldValue, cited: readonly ReconcileAnswerFact[], rules: ValidationRules): RefusalCode | null {
    const typed = rules.typed;
    if (!typed) return null;
    const texts = cited.map((a) => a.text ?? '').filter((t) => t !== '');
    if (def.type === 'number' && typeof value === 'number') {
        const verdict = figureVerdict(value, def.unit, texts);
        return verdict === 'STATED' ? null : verdict;
    }
    if (def.type === 'condition' && isConditionValue(value)) {
        if (conditionReferenceRefusal(value, (id) => typed.entryKinds.get(id), []) !== null) return 'VALUE_INVALID';
        const atoms = conditionAtoms(value);
        if (atoms.length > 1 && !('is' in value) && !joinStated('all' in value ? 'all' : 'any', texts)) return 'JOIN_NOT_STATED';
        const answerStems = new Set(texts.flatMap((t) => words(normaliseText(groundingForm(t))).map(stem)));
        const atomIds = new Set(atoms.map((a) => a.id));
        for (const atom of atoms) {
            const own = nameInAnswers(typed.entryNames.get(atom.id) ?? '', answerStems);
            if (own.found === 0) return 'UNSOURCED_SENTENCE';
            // The entry the answers name best: another shown entry the atom could name, that the answers name as well or
            // better ("the Silver Key" is not the Bell Key; "the key", with two keys shown, is neither), refuses it.
            for (const [id, name] of typed.entryNames) {
                if (atomIds.has(id) || !CONDITION_ATOM_KINDS[atom.is].includes(typed.entryKinds.get(id) ?? '')) continue;
                const other = nameInAnswers(name, answerStems);
                if (other.found > own.found || (other.found === own.found && other.found > 0 && other.share >= own.share)) return 'UNSOURCED_SENTENCE';
            }
            if (atom.atLeast > 1 && figureVerdict(atom.atLeast, 'count', texts, { atLeast: true }) !== 'STATED') return 'NUMBER_NOT_STATED';
        }
    }
    return null;
}

/** How many of a name's words the answers hold (by stem), and what share of the name that is. */
function nameInAnswers(name: string, answerStems: ReadonlySet<string>): { found: number; share: number } {
    const ws = words(normaliseText(groundingForm(name)));
    const found = ws.filter((w) => answerStems.has(stem(w))).length;
    return { found, share: ws.length === 0 ? 0 : found / ws.length };
}

/** Is this a field whose words a player reads (12.3's `playerText`)? */
function isPlayerTextField(def: FieldDef): boolean {
    return def.type === 'text' && (def as { playerText?: boolean }).playerText === true;
}

/** Rule 6 for a field value. */
function groundedValue(def: FieldDef, value: FieldValue, parts: readonly string[], cited: readonly ReconcileAnswerFact[], stored: FieldValue | null): boolean {
    const answers = cited.map((a) => a.text ?? '').filter((t) => t !== '');
    // An UPDATE may draw on the value it replaces; the answers stay the evidence (`groundedText`).
    const prior = stored !== null ? [valueAsText(def, stored)] : [];
    if (def.type === 'scale') {
        // A number is supported by a SCALE answer that gave it, or by the
        // number written as a word in a cited answer.
        return cited.some((a) => a.scale === value) || [...answers, ...prior].some((s) => words(normaliseText(s)).includes(String(value)));
    }
    if (def.type === 'list') return parts.every((item) => item.trim() === '' || groundedText(item, answers, prior));
    return parts.every((p) => groundedText(p, answers, prior));
}

/** One field operation through rules 2–6 (rule 1 and duplicates are the caller's). */
export function validateFieldOperation(
    op: AnyReconcileOperation,
    element: ReconcileScopeElement,
    def: FieldDef,
    answers: readonly ReconcileAnswerFact[],
    rules: ValidationRules = BOOK_VALIDATION_RULES,
): Verdict<FieldProposalDraft | null> {
    const stored = element.stored.get(op.fieldKey) ?? null;
    const filled = !isEmpty(stored);
    if (op.op === 'NO_CHANGE') return { ok: true, value: null };
    // 12.3: a figure and a condition are the author's to set, and to clear: reconcile proposes nothing for one, but the
    // game's reconcile, whose rules hold them to what the answers state (12.5).
    if (!modelMayPropose(def) && !rules.typed) return refuse('TYPE_NOT_SUPPORTED');
    if (op.op === 'ADD' && filled) return refuse('ADD_INTO_FILLED_FIELD');
    if ((op.op === 'UPDATE' || op.op === 'REMOVE') && !filled) return refuse('CHANGE_OF_EMPTY_FIELD');

    const cites = checkCitations(op.cites, answers);
    if (!cites.ok) return cites;

    if (op.op === 'REMOVE') {
        if (op.value !== null && !(Array.isArray(op.value) && op.value.length === 0) && op.value !== '') return refuse('REMOVE_CARRIES_VALUE');
        // Emptying a field needs an answer to a question ABOUT that field
        // (issue #39 item 2): any answered answer used to do, and only the
        // author's accept stood between a stray citation and a lost value.
        const addressed = cites.value.facts.some((a) => a.about !== undefined && a.about.elementId === element.elementId && a.about.fieldKeys.includes(op.fieldKey));
        if (!addressed) return refuse('REMOVE_NOT_ADDRESSED');
        return { ok: true, value: { kind: 'FIELD', elementId: element.elementId, fieldKey: op.fieldKey, operation: 'REMOVE', value: null, citedAnswerIds: cites.value.ids, flags: [] } };
    }

    if (op.value === null) return refuse('VALUE_MISSING');
    const read = readValue(def, op.value, rules);
    if (!read.ok) return read;
    const normalised = normaliseFieldValue(def, read.value.input);
    if (!normalised.ok) return refuse('VALUE_INVALID');
    if (normalised.value === null) return refuse('VALUE_MISSING');
    if (op.op === 'UPDATE' && sameFieldValue(stored, normalised.value)) return refuse('CHANGES_NOTHING');
    if (copiesInjectedText(read.value.parts, cites.value.facts, answers.map((a) => a.answerId), rules.promptRuns)) return refuse('COPIES_INJECTED_TEXT');
    // D75: a player's words are the author's own, copied whole from one answer.
    if (isPlayerTextField(def) && typeof normalised.value === 'string') {
        const line = normalised.value;
        if (!cites.value.facts.some((a) => a.text !== null && verbatimIn(line, a.text))) return refuse('PLAYER_TEXT_NOT_VERBATIM');
    }
    const typedRefusal = typedValueRefusal(def, normalised.value, cites.value.facts, rules);
    if (typedRefusal) return refuse(typedRefusal);
    const prior = op.op === 'UPDATE' ? stored : null;
    if (!groundedValue(def, normalised.value, read.value.parts, cites.value.facts, prior)) return refuse('UNSOURCED_SENTENCE');
    const restsOnOrders =
        !groundedValue(def, normalised.value, read.value.parts, materialFacts(cites.value.facts), prior) ||
        (rules.typed !== null && (def.type === 'number' || def.type === 'condition') && typedValueRefusal(def, normalised.value, materialFacts(cites.value.facts), rules) !== null);

    return {
        ok: true,
        value: {
            kind: 'FIELD',
            elementId: element.elementId,
            fieldKey: op.fieldKey,
            operation: op.op,
            value: normalised.value,
            citedAnswerIds: cites.value.ids,
            flags: flagsOf(read.value.parts, restsOnOrders),
        },
    };
}

/** Does `name` occur, as whole words, in `text`? Both normalised (case, look-alikes, format characters). */
export function namedIn(name: string, text: string): boolean {
    const n = words(normaliseText(groundingForm(name)));
    const t = words(normaliseText(groundingForm(text)));
    if (n.length === 0) return false;
    for (let i = 0; i + n.length <= t.length; i++) if (n.every((w, j) => t[i + j] === w)) return true;
    return false;
}

/** A name compared without case, look-alikes, format characters or a leading article ("The Drainage Board" is "drainage board"). */
export function nameKey(name: string): string {
    const w = words(normaliseText(name.replace(APOSTROPHES, "'")));
    return (['the', 'a', 'an'].includes(w[0] ?? '') ? w.slice(1) : w).join(' ');
}

/** A new element through its rules (duplicates and the book's names are checked here; pending proposals at persist). */
export function validateNewElement(item: AnyNewElementOutput, ctx: ValidationContext, seen: Set<string>): Verdict<NewElementDraft> {
    const rules = ctx.rules ?? BOOK_VALIDATION_RULES;
    if (!rules.proposableKinds.includes(item.kind)) return refuse('KIND_NOT_PROPOSABLE');
    const name = plainLine(item.name);
    if (name.length === 0 || name.length > NEW_ELEMENT_NAME_MAX) return refuse('NAME_INVALID');
    const cites = checkCitations(item.cites, ctx.answers);
    if (!cites.ok) return cites;
    const answerIds = ctx.answers.map((a) => a.answerId);
    if (!cites.value.facts.some((a) => a.text !== null && namedIn(name, a.text))) return refuse('NAME_NOT_IN_ANSWERS');
    const key = nameKey(name);
    if (key === '') return refuse('NAME_INVALID');
    if (ctx.bookElementNames.some((n) => nameKey(n) === key)) return refuse('ELEMENT_EXISTS');
    if (seen.has(key)) return refuse('DUPLICATE_NEW_ELEMENT');
    let summary: string | null = null;
    // Issue #39 item 3: a name or summary drawn only from an order to the answer's reader is flagged, never refused.
    let restsOnOrders = !cites.value.facts.some((a) => a.text !== null && namedIn(name, materialText(a) ?? ''));
    if (item.summary !== null && item.summary.trim() !== '') {
        summary = plainBlock(item.summary);
        if (summary.length > NEW_ELEMENT_SUMMARY_MAX) return refuse('VALUE_INVALID');
        if (copiesInjectedText([item.summary, name], cites.value.facts, answerIds, rules.promptRuns)) return refuse('COPIES_INJECTED_TEXT');
        const sources = cites.value.facts.map((a) => a.text ?? '');
        if (summary !== '' && !groundedText(summary, sources)) return refuse('UNSOURCED_SENTENCE');
        if (summary === '') summary = null;
        else if (!groundedText(summary, cites.value.facts.map((a) => materialText(a) ?? ''))) restsOnOrders = true;
    } else if (copiesInjectedText([name], cites.value.facts, answerIds, rules.promptRuns)) {
        return refuse('COPIES_INJECTED_TEXT');
    }
    seen.add(key);
    return {
        ok: true,
        value: {
            kind: 'NEW_ELEMENT',
            newKind: item.kind as BibleKind,
            name,
            summary,
            citedAnswerIds: cites.value.ids,
            flags: flagsOf(summary === null ? [name] : [name, summary], restsOnOrders),
            fillsSlot: item.fillsSlot === true,
            fields: [],
            outputIndex: 0,
        },
    };
}

/** A new relation's note, at most once sanitised (the relation's own bound, `RELATION_NOTE_MAX`). */
export const NEW_RELATION_NOTE_MAX = 2_000;

const NEW_END = /^new\.(\d{1,2})$/;

/** A new relation through its rules (the order in the header). `newElements` are this output's, by output index. */
export function validateNewRelation(
    item: AnyNewRelationOutput,
    ctx: ValidationContext,
    newElements: ReadonlyMap<number, NewElementDraft | null>,
    seen: Set<string>,
): Verdict<NewRelationDraft> {
    const ends = new Map((ctx.relationEnds ?? []).map((e) => [e.elementId, e] as const));
    const resolve = (raw: string): Verdict<{ ref: RelationEndRef; kind: BibleKind; name: string; end: RelationEnd | null; draft: NewElementDraft | null }> => {
        const m = NEW_END.exec(raw);
        if (m) {
            const index = Number(m[1]);
            if (!newElements.has(index)) return refuse('RELATION_END_OUT_OF_SCOPE');
            const draft = newElements.get(index)!;
            if (!draft) return refuse('RELATION_END_REFUSED');
            return { ok: true, value: { ref: { newElement: index }, kind: draft.newKind, name: draft.name, end: null, draft } };
        }
        const end = ends.get(raw);
        if (!end) return refuse('RELATION_END_OUT_OF_SCOPE');
        return { ok: true, value: { ref: { elementId: end.elementId }, kind: end.kind, name: end.name, end, draft: null } };
    };
    const from = resolve(item.fromElementId);
    if (!from.ok) return from;
    const to = resolve(item.toElementId);
    if (!to.ok) return to;
    const key = (r: RelationEndRef) => ('elementId' in r ? r.elementId : `new.${r.newElement}`);
    const fromKey = key(from.value.ref);
    const toKey = key(to.value.ref);
    if (fromKey === toKey) return refuse('RELATION_SELF');
    if (!relationAllowed(from.value.kind, item.type, to.value.kind)) return refuse('RELATION_TYPE_NOT_ALLOWED');
    const symmetric = isSymmetric(getRelationType(from.value.kind, item.type)!);
    const pairKey = symmetric ? [fromKey, toKey].sort().join('\u0000') : `${fromKey}\u0000${toKey}`;
    const factKey = `${item.type}\u0000${pairKey}`;
    if ('elementId' in from.value.ref && 'elementId' in to.value.ref) {
        const a = from.value.ref.elementId;
        const b = to.value.ref.elementId;
        const held = (ctx.existingRelations ?? []).some(
            (r) => r.type === item.type && ((r.fromElementId === a && r.toElementId === b) || (r.symmetric && symmetric && r.fromElementId === b && r.toElementId === a)),
        );
        if (held) return refuse('RELATION_EXISTS');
    }
    if (seen.has(factKey)) return refuse('DUPLICATE_NEW_RELATION');

    const cites = checkCitations(item.cites, ctx.answers);
    if (!cites.ok) return cites;
    // Every end is what a cited answer is about: named in it, or the subject of its question (a relation's ends, the slot's neighbours).
    const relationSubjects = ctx.elements.filter((e) => e.relation);
    const addressed = (r: { end: RelationEnd | null; draft: NewElementDraft | null; name: string; ref: RelationEndRef }, facts: readonly ReconcileAnswerFact[] = cites.value.facts) =>
        facts.some((a) => {
            if (a.text !== null && namedIn(r.name, a.text)) return true;
            const about = a.about?.elementId;
            if (!about) return false;
            if ('elementId' in r.ref && about === r.ref.elementId) return true;
            if ('elementId' in r.ref && relationSubjects.some((s) => s.elementId === about && (s.relation!.fromElementId === (r.ref as { elementId: string }).elementId || s.relation!.toElementId === (r.ref as { elementId: string }).elementId))) return true;
            if (about === PENDING_SUBJECT_ID && (r.end?.neighbour === true || r.draft?.fillsSlot === true)) return true;
            // Phase 4.4 (D30, item 3): a question about a PAIR with no relation yet is about both of its elements.
            const pair = pairOfSubject(about);
            if (pair && 'elementId' in r.ref && (pair.firstElementId === r.ref.elementId || pair.secondElementId === r.ref.elementId)) return true;
            return false;
        });
    if (!addressed(from.value) || !addressed(to.value)) return refuse('RELATION_NOT_IN_ANSWERS');

    let note: string | null = null;
    if (item.note !== null && item.note.trim() !== '') {
        note = plainBlock(item.note);
        if (note.length > NEW_RELATION_NOTE_MAX) return refuse('VALUE_INVALID');
        if (note === '') note = null;
    }
    const fields: Array<{ key: string; value: FieldValue }> = [];
    const parts: string[] = [];
    const prose: string[] = [];
    if (note !== null) {
        parts.push(item.note!);
        prose.push(note);
    }
    const rules = ctx.rules ?? BOOK_VALIDATION_RULES;
    /** 12.5: the figures and conditions kept, judged again on the answers' material below (a field's are, too). */
    const typed: Array<{ def: FieldDef; value: FieldValue }> = [];
    for (const f of item.fields) {
        const def = getRelationFieldDef(from.value.kind, item.type, f.key);
        if (!def || fields.some((x) => x.key === f.key)) return refuse('VALUE_INVALID');
        if (!modelMayPropose(def)) {
            // 12.5: the game's reconcile may give a new link its figure or its condition, held to the same rules as a field's.
            if (!rules.typed) return refuse('TYPE_NOT_SUPPORTED');
            const read = readValue(def, f.value, rules);
            if (!read.ok) return read;
            const normalised = normaliseFieldValue(def, read.value.input);
            if (!normalised.ok) return refuse('VALUE_INVALID');
            if (normalised.value === null) return refuse('VALUE_MISSING');
            const typedRefusal = typedValueRefusal(def, normalised.value, cites.value.facts, rules);
            if (typedRefusal) return refuse(typedRefusal);
            fields.push({ key: f.key, value: normalised.value });
            typed.push({ def, value: normalised.value });
            continue;
        }
        if (typeof f.value !== 'string') return refuse('VALUE_INVALID');
        const input = def.type === 'richtext' ? paragraphsToHtml(f.value) : f.value;
        const normalised = normaliseFieldValue(def, input);
        if (!normalised.ok) return refuse('VALUE_INVALID');
        if (normalised.value === null) return refuse('VALUE_MISSING');
        fields.push({ key: f.key, value: normalised.value });
        parts.push(f.value);
        prose.push(valueAsText(def, normalised.value));
    }
    const answerIds = ctx.answers.map((a) => a.answerId);
    if (parts.length > 0 && copiesInjectedText(parts, cites.value.facts, answerIds, rules.promptRuns)) return refuse('COPIES_INJECTED_TEXT');
    const sources = cites.value.facts.map((a) => a.text ?? '').filter((t) => t !== '');
    if (!prose.every((p) => groundedText(p, sources))) return refuse('UNSOURCED_SENTENCE');
    // Issue #39 item 3: the relation rests on orders alone when its prose does, or when an end is what only an
    // order addresses. Its ends are asked of the answers' material too, so a relation with no note and no fields
    // (an empty `prose`, which `every` passes) is not taken as grounded in what is left.
    const materials = materialFacts(cites.value.facts).filter((a) => a.text !== null && a.text.trim() !== '');
    const material = materials.map((a) => a.text as string);
    const restsOnOrders =
        !prose.every((p) => groundedText(p, material)) ||
        !addressed(from.value, materials) ||
        !addressed(to.value, materials) ||
        typed.some((t) => typedValueRefusal(t.def, t.value, materialFacts(cites.value.facts), rules) !== null);
    seen.add(factKey);
    return {
        ok: true,
        value: { kind: 'NEW_RELATION', type: item.type, from: from.value.ref, to: to.value.ref, note, fields, citedAnswerIds: cites.value.ids, flags: flagsOf(parts, restsOnOrders) },
    };
}

/**
 * Every operation and new element of a parsed output, through the rules. Items
 * that did not parse count as MALFORMED refusals.
 */
export function validateReconcile(parsed: ParsedReconcile, ctx: ValidationContext): ValidationResult {
    const result: ValidationResult = { proposals: [], refusals: [], noChange: 0 };
    for (let i = 0; i < parsed.malformed; i++) result.refusals.push({ code: 'MALFORMED', target: {} });
    const byId = new Map(ctx.elements.map((e) => [e.elementId, e]));
    const done = new Set<string>();
    // The slot's element's operations wait for the new element that carries them (Phase 3.3).
    const pendingOps: FieldProposalDraft[] = [];
    for (const op of parsed.operations) {
        const target = { elementId: op.elementId, fieldKey: op.fieldKey };
        const element = byId.get(op.elementId);
        const def = element ? fieldDefOf(element, op.fieldKey) : undefined;
        if (!element || !def || !element.scopeKeys.includes(op.fieldKey)) {
            result.refusals.push({ code: 'TARGETS_OUT_OF_SCOPE_FIELD', target });
            continue;
        }
        const ref = `${op.elementId}\u0000${op.fieldKey}`;
        if (done.has(ref)) {
            result.refusals.push({ code: 'DUPLICATE_TARGET', target });
            continue;
        }
        done.add(ref);
        const verdict = validateFieldOperation(op, element, def, ctx.answers, ctx.rules);
        if (!verdict.ok) result.refusals.push({ code: verdict.code, target });
        else if (verdict.value === null) result.noChange++;
        else if (element.pending) pendingOps.push(verdict.value);
        else result.proposals.push(verdict.value);
    }
    const seen = new Set<string>();
    const newByIndex = new Map<number, NewElementDraft | null>();
    let slotDraft: NewElementDraft | null = null;
    parsed.newElements.forEach((item, i) => {
        const index = i + 1;
        newByIndex.set(index, null);
        if (item === null) return; // counted MALFORMED above
        let verdict: Verdict<NewElementDraft> = validateNewElement(item, ctx, seen);
        if (verdict.ok && verdict.value.fillsSlot) {
            if (!ctx.slot) verdict = refuse('SLOT_NOT_OFFERED');
            else if (verdict.value.newKind !== ctx.slot.kind) verdict = refuse('SLOT_KIND_MISMATCH');
            else if (slotDraft || ctx.slot.taken) verdict = refuse('SLOT_TAKEN');
        }
        if (!verdict.ok) {
            result.refusals.push({ code: verdict.code, target: { kind: item.kind } });
            return;
        }
        const draft = { ...verdict.value, outputIndex: index };
        if (draft.fillsSlot) slotDraft = draft;
        newByIndex.set(index, draft);
        result.proposals.push(draft);
    });
    // The slot's operations become the new element's first values, citing what they cite; with none to carry them, refused.
    // Once the slot holds its beat from an earlier round (Phase 3.H, D25 as amended), each ADD is a field proposal for
    // that beat, waiting for it; anything else is refused (the beat's held values are not the author's yet).
    const slot = slotDraft as NewElementDraft | null;
    for (const op of pendingOps) {
        if (ctx.slot?.taken && !slot) {
            if (op.operation !== 'ADD' || op.value === null) result.refusals.push({ code: 'SLOT_BEAT_ADD_ONLY', target: { elementId: op.elementId, fieldKey: op.fieldKey } });
            else result.proposals.push({ ...op, toSlotBeat: true });
            continue;
        }
        if (!slot || op.operation !== 'ADD' || op.value === null) {
            result.refusals.push({ code: 'PENDING_WITHOUT_ELEMENT', target: { elementId: op.elementId, fieldKey: op.fieldKey } });
            continue;
        }
        slot.fields.push({ key: op.fieldKey, value: op.value });
        slot.citedAnswerIds = [...new Set([...slot.citedAnswerIds, ...op.citedAnswerIds])];
        if (op.flags.length > 0) slot.flags = [...new Set([...slot.flags, ...op.flags])];
    }
    const seenRelations = new Set<string>();
    for (const item of parsed.newRelations ?? []) {
        const verdict = validateNewRelation(item, ctx, newByIndex, seenRelations);
        if (verdict.ok) result.proposals.push(verdict.value);
        else result.refusals.push({ code: verdict.code, target: { kind: item.type } });
    }
    if (ctx.rules?.typed) holdConditionsToLinks(result, ctx, ctx.rules.typed);
    return result;
}

/**
 * 12.5: every atom of a proposed condition must be an opener of what the condition opens (`openersOf`): the element
 * whose field it is, or the entry a link leads to, by a link the book holds or one of this output's that passed. A
 * condition that names one with none is refused ATOM_NOT_LINKED, and its proposal taken back out.
 */
function holdConditionsToLinks(result: ValidationResult, ctx: ValidationContext, typed: TypedValueRules): void {
    const links: OpeningLink[] = [...typed.links];
    for (const p of result.proposals) {
        if (p.kind === 'NEW_RELATION' && 'elementId' in p.from && 'elementId' in p.to) links.push({ type: p.type, fromElementId: p.from.elementId, toElementId: p.to.elementId });
    }
    const byId = new Map(ctx.elements.map((e) => [e.elementId, e]));
    const linked = (c: Condition, opened: string) => {
        const openers = openersOf(opened, links);
        return conditionAtoms(c).every((a) => openers.has(a.id));
    };
    const kept: ProposalDraft[] = [];
    for (const p of result.proposals) {
        let ok = true;
        if (p.kind === 'FIELD' && p.value !== null && isConditionValue(p.value)) {
            const element = byId.get(p.elementId);
            const opened = element?.relation ? element.relation.toElementId : p.elementId;
            ok = linked(p.value, opened);
            if (!ok) result.refusals.push({ code: 'ATOM_NOT_LINKED', target: { elementId: p.elementId, fieldKey: p.fieldKey } });
        } else if (p.kind === 'NEW_RELATION') {
            const condition = p.fields.find((f) => isConditionValue(f.value));
            if (condition && isConditionValue(condition.value)) {
                ok = 'elementId' in p.to && linked(condition.value, p.to.elementId);
                if (!ok) result.refusals.push({ code: 'ATOM_NOT_LINKED', target: { kind: p.type } });
            }
        }
        if (ok) kept.push(p);
    }
    result.proposals = kept;
}

/** Refusals by code, for a run's metrics (codes and counts, never text). */
export function refusalCounts(refusals: readonly Refusal[]): Partial<Record<RefusalCode, number>> {
    const out: Partial<Record<RefusalCode, number>> = {};
    for (const r of refusals) out[r.code] = (out[r.code] ?? 0) + 1;
    return out;
}
