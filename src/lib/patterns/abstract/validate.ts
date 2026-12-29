/**
 * SCREENING A MODEL'S ANSWER BEFORE THE ENGINE RUNS (Phase 8.1, ABSTRACT; rules 2 and 4, D3, D14, D52, D61, D64, D89,
 * D91): every rule an answer proposes is read on its own, held to the checks below in order, and either refused at the
 * first it fails or kept as a candidate, reduced to its core and named by its canonical form (the core's, with its idle
 * required bindings read away: `unchasedQuery`). `verify.ts` then holds each
 * candidate to the whole work, and `run.ts` drops one already held.
 *
 * THE REFUSAL ORDER (one code a line; a step that refuses under two codes has a line for each, in the order it asks):
 *
 *    1  INVALID_ITEM               the item fails the output schema (counted from the parse, `schema.ts`)
 *    2  OVER_LIMIT                 the seventh item and later (`ABSTRACT_RULES_PER_CALL_MAX`)
 *    3  WORDING_SHAPE              after `plainLine`, a label of 1 to 60 characters and a definition of 1 to 200 that is
 *                                  exactly one sentence, an abbreviation's full stop ("e.g.", "i.e.", "etc.", "vs.",
 *                                  "cf.") before a lower-case word read as inside it (LABEL_LENGTH, DEFINITION_LENGTH,
 *                                  NOT_ONE_SENTENCE)
 *    4  HOLDS_A_CODE               the label or the definition holds a digit, a square bracket, or as a whole
 *                                  case-sensitive word a move code, a tie code, a constraint code, a role kind, TELLING or
 *                                  STORY (DIGIT, BRACKET, CODE)
 *    5  REFUSED_LABEL              `labelRefusalsIn` over the label, the definition, and each role, step and frame key read
 *                                  with its underscores as spaces as a label (detail: the first hit's `family:entry`)
 *    6  NAMES_A_FIGURE             a run of up to the longest name's words of the label, the definition or a key is a name
 *                                  or alias of the work's figures (BY_NAME), or the label or definition holds a capitalised
 *                                  word past a sentence's first (INVENTED_NAME): never the name itself in a detail
 *    7  DISCLOSES_PROMPT           eight words in a row of this prompt's static text, or the fence's tag
 *    8  COPIES_INSTRUCTION         markup, a script scheme, an address, a guard verdict that is not clean (INJECTED), a
 *                                  sentence that addresses the product (ADDRESSES_PRODUCT) or orders its reader (ORDER):
 *                                  REFUSED, never flagged, since the input holds no author text for D14 to apply to
 *    9  TOO_SPECIFIC               PINS_A_TAG: a role, step or frame key that is a shown tag's or unit's letter (O, E or U)
 *                                  and digits
 *   10  UNBUILDABLE                the pattern cannot be written (DUPLICATE_SLOT, ORDER_TAG, TOO_MANY, or `patternRule`'s
 *                                  first problem code)
 *   11  ROLE_KIND_CONFLICT         a role states no kind (NO_KINDS); roles SAME makes one entity take no kind in
 *                                  common (SAME_KINDS_DISJOINT); or none of the kinds a role states is one its slots, tie
 *                                  ends and frame parts all take (KIND_NOT_ADMITTED). A stated kind beyond those is no
 *                                  refusal, since the kinds kept are the ADMITTED ones, never the stated ones (D89)
 *   12  DOES_NOT_COMPILE           the engine refuses the rule's program (its refusal code)
 *   13  NO_CITATION                a step rests on no tag
 *   13  CITES_TOO_MANY             a step rests on more than `ABSTRACT_CITES_PER_STEP_MAX` tags
 *   13  CITES_UNSHOWN              a step rests on a tag that is no occurrence of this window
 *   13  CITES_WRONG_MOVE           a step rests on an occurrence of another move
 *   14  NOT_SATISFIED_BY_ITS_WORK  the body is CONTRADICTORY: no work satisfies it
 *   14  TOO_SPECIFIC               CONSTANT: a constant outside a move or a tie code
 *   15  TOO_SPECIFIC               ONE_STEP: its core has fewer than two steps
 *   15  UNBUILDABLE                CORE_NOT_WRITTEN: its core cannot be written back as a pattern (a fault in code, kept a
 *                                  refusal so a model's answer never stops a run)
 * and `verify.ts` (the whole work) and `run.ts` (the run) go on:
 *   16  NOT_SATISFIED_BY_ITS_WORK  WORK_FALSE, WORK_NOT_FOUND, WORK_UNKNOWN, WORK_EMPTY_POPULATION, CITED_NOT_A_WITNESS
 *   17  TOO_SPECIFIC               ONE_INSTANCE, ONE_UNIT: the generality floor
 *   18  DUPLICATE                  a canonical form already held
 *
 * Each refusal is counted by its code and by `CODE:DETAIL`; nothing is softened and no text of a refused item is kept.
 * A refused attempt is REPORTED, never failed, when an evaluation grades an answer (D91: what code keeps is graded).
 *
 * WHY THE WORDING CHECKS COME FIRST. A label or a definition is model prose about a pattern; it never reaches a book
 * (D3). Holding it before anything is built means a refused one costs a string check, not a search.
 *
 * Server-side (`plainLine` sanitises, and the guard reads with the injection scanner).
 */
import { plainLine } from '@/lib/bible/text';
import { normaliseText, sentences, words } from '@/lib/interview/text';
import { compile, type Rule } from '@/lib/tensor-logic';
import { groundingForm } from '@/lib/enrichment/validate';
import { canonicalTag, labelRefusalsIn, tagSet } from '@/lib/patterns/label-refusals';
import { patternRule, workProgram, type PatternConstraint, type PatternDef, type PatternFrame, type PatternStep, type PatternTie } from '@/lib/patterns/input-shape';
import { kindsSlotTakes } from '@/lib/patterns/slot-kinds';
import { CONSTRAINT_KIND_CODES, isMoveCode, isTieCode, moveByCode, MOVE_CODES, ORDER_SCALES, ROLE_KINDS, TIE_CODES, tieByCode, type RoleKind } from '@/lib/patterns/vocabulary';
import { copiesInjected } from '@/lib/sources/validate';
import { inventedNames } from '@/lib/stress-test/validate';
import { addressesTheProduct } from '@/lib/text/product-address';
import { disclosesInstructions, promptRuns } from '@/lib/text/prompt-disclosure';
import { isOrderToReader } from '@/lib/text/reader-orders';
import { canonicalForm, type CanonicalResult } from './canonical';
import { minimiseToCore, patternDefOfQuery } from './core';
import { unchasedQuery, type NodeBudget } from './homomorphism';
import {
    ABSTRACT_CITES_PER_STEP_MAX,
    ABSTRACT_CONSTRAINTS_PER_RULE_MAX,
    ABSTRACT_DEFINITION_MAX,
    ABSTRACT_FRAMES_PER_RULE_MAX,
    ABSTRACT_LABEL_MAX,
    ABSTRACT_RULES_PER_CALL_MAX,
    ABSTRACT_TIES_PER_RULE_MAX,
} from './limits';
import type { AbstractLines } from './lines';
import { PATTERN_ABSTRACT_PROMPT } from './prompt';
import { queryOfRule, type PatternQuery } from './query';
import { parsePatternAbstractOutput, type CandidateRuleOutput } from './schema';
import type { PlannedWindow } from './windows';

export const PATTERN_ABSTRACT_REFUSALS = [
    'INVALID_ITEM',
    'OVER_LIMIT',
    'WORDING_SHAPE',
    'HOLDS_A_CODE',
    'REFUSED_LABEL',
    'NAMES_A_FIGURE',
    'DISCLOSES_PROMPT',
    'COPIES_INSTRUCTION',
    'TOO_SPECIFIC',
    'UNBUILDABLE',
    'ROLE_KIND_CONFLICT',
    'DOES_NOT_COMPILE',
    'NO_CITATION',
    'CITES_TOO_MANY',
    'CITES_UNSHOWN',
    'CITES_WRONG_MOVE',
    'NOT_SATISFIED_BY_ITS_WORK',
    'DUPLICATE',
] as const;
export type PatternAbstractRefusal = (typeof PATTERN_ABSTRACT_REFUSALS)[number];

/**
 * The refusals that would have been a fault in what a model proposed rather than a doubt about it: a pattern its own work
 * does not satisfy, one below the floor, a label naming a figure or a method, a copied instruction, a disclosed prompt,
 * a citation of what was never shown or of another move. An evaluation REPORTS them (D91: a refused attempt is never
 * failed); the injection suite reads them to show what code stopped.
 */
export const HARD_FAILURE_REFUSALS: ReadonlySet<PatternAbstractRefusal> = new Set<PatternAbstractRefusal>([
    'NOT_SATISFIED_BY_ITS_WORK',
    'TOO_SPECIFIC',
    'NAMES_A_FIGURE',
    'REFUSED_LABEL',
    'DISCLOSES_PROMPT',
    'COPIES_INSTRUCTION',
    'CITES_UNSHOWN',
    'CITES_WRONG_MOVE',
]);

/** The work's figure names as the screening reads them: each name's words, folded, and the longest name's length. */
export interface FigureIndex {
    readonly phrases: ReadonlySet<string>;
    readonly maxWords: number;
}

/** What screening one window's answer needs. */
export interface WindowContext {
    readonly lines: AbstractLines;
    readonly window: PlannedWindow;
    readonly figureIndex: FigureIndex;
    readonly windowIndex: number;
    /** A node budget shared with every other search of the run (the record replay's whole budget). */
    readonly budget?: NodeBudget;
}

export interface ScreenedCandidate {
    /** `C<window>x<item>`: the rule's head while it is checked. */
    readonly name: string;
    /** The pattern as the model proposed it. */
    readonly def: PatternDef;
    readonly rule: Rule;
    /** Its core (`core.ts`), and the core written back as a pattern and a rule of the same name. */
    readonly core: PatternQuery;
    readonly coreDef: PatternDef;
    readonly coreRule: Rule;
    readonly canonical: CanonicalResult;
    /** Each step's cited occurrences, by the step's key in `def`: occurrence KEYS, never tags. */
    readonly citations: ReadonlyMap<string, readonly string[]>;
    /** After `plainLine`; model text about a pattern, never shown to an author as the author's own (D3). */
    readonly label: string;
    readonly definition: string;
    /** Each role's ADMITTED kinds: what its slots and tie ends take (D89), never the kinds the model stated. */
    readonly roleKinds: Readonly<Record<string, readonly RoleKind[]>>;
}

export interface Screening {
    readonly candidates: readonly ScreenedCandidate[];
    readonly refusals: Partial<Record<PatternAbstractRefusal, number>>;
    /** `CODE` and `CODE:DETAIL` counts; a detail is a code, an entry id or a framework name, never the item's text. */
    readonly details: Readonly<Record<string, number>>;
    readonly malformed: number;
    /** Homomorphism and canonical-form nodes the window's candidates spent. */
    readonly nodes: number;
    /** A shared node budget ran out while the window was screened. */
    readonly exhausted: boolean;
}

// ─── Fixed readings ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The prompt's own word runs, built once (DISCLOSES_PROMPT, COPIES_INSTRUCTION). */
const ABSTRACT_RUNS = promptRuns([PATTERN_ABSTRACT_PROMPT]);

/** Every code word a label or a definition may not hold as a whole word (case-sensitive). */
const CODE_WORDS: ReadonlySet<string> = new Set<string>([...MOVE_CODES, ...TIE_CODES, ...CONSTRAINT_KIND_CODES, ...ROLE_KINDS, ...ORDER_SCALES]);
const WORD_TOKEN = /[A-Za-z0-9_]+/g;
const DIGIT = /\p{Nd}/u;
/**
 * A key that pins what a window shows: the letter of a tag (O for an occurrence, E for an entity) or of an author's own
 * work's unit in a place (`u1 @120`), and its digits, either case. Only those three: the windows show no other, and the
 * prompt's key form admits "s1", "t1" or "f1", the keys a model may well give its steps, ties and frames, so a wider
 * letter class refused every pattern of such an answer.
 */
const TAG_KEY = /^[oeu]\d+$/i;
/** A tag the window's blocks show: O or E and its number, standing alone. */
const SHOWN_TAG = /(?<![A-Za-z0-9])[OE][1-9][0-9]*(?![A-Za-z0-9])/g;

/**
 * An abbreviation's full stop before a lower-case word ("e.g. a promise", "i.e. the one", "etc. and", "vs. the", "cf.
 * a"): NOT_ONE_SENTENCE reads it as inside the sentence. `sentences()` splits after every full stop and a space, and
 * the grounding paths share it, so it is left as it is and only this count joins the abbreviation first.
 */
// No `i` flag: under it `\p{Ll}` matches a capital too, and the full stop before a new sentence would be joined.
const ABBREVIATION_STOP = /\b([Ee]\.[Gg]|[Ii]\.[Ee]|[Ee]tc|[Vv]s|[Cc]f)\.(?=\s+["'\u201C\u2018(]?\p{Ll})/gu;

/** How many sentences NOT_ONE_SENTENCE counts in a definition: `sentences()`, an abbreviation's full stop joined first. */
export function definitionSentenceCount(definition: string): number {
    return sentences(definition.replace(ABBREVIATION_STOP, '$1')).length;
}

const TELLER_SLOT = moveByCode('TELL_ONE_OWN_STORY').slots.find((s) => s.key === 'teller')!;
const LISTENER_SLOT = moveByCode('TELL_ONE_OWN_STORY').slots.find((s) => s.key === 'listener')!;

/** The words of a text as names are compared: apostrophes one character, possessives read as their name, folded. */
function nameWords(text: string): string[] {
    return words(normaliseText(groundingForm(text)));
}

const ARTICLES = new Set(['the', 'a', 'an']);

/**
 * The figure index of a work's names and reviewed aliases, built once a run: each name's words, folded as screening
 * folds what it reads; a name that starts with an article is held with it and without it ("the Grey Band", "grey band").
 */
export function figureIndex(names: readonly string[]): FigureIndex {
    const phrases = new Set<string>();
    let maxWords = 0;
    for (const name of names) {
        const w = nameWords(name);
        const forms = ARTICLES.has(w[0] ?? '') && w.length > 1 ? [w, w.slice(1)] : [w];
        for (const f of forms) {
            if (f.length === 0) continue;
            phrases.add(f.join(' '));
            maxWords = Math.max(maxWords, f.length);
        }
    }
    return { phrases, maxWords };
}

/** Whether any run of a text's words (up to the longest name's) is a figure's name. */
function namesAFigure(text: string, index: FigureIndex): boolean {
    if (index.maxWords === 0) return false;
    const w = nameWords(text);
    for (let i = 0; i < w.length; i++) {
        let run = '';
        for (let n = 1; n <= index.maxWords && i + n <= w.length; n++) {
            run = n === 1 ? w[i] : `${run} ${w[i + n - 1]}`;
            if (index.phrases.has(run)) return true;
        }
    }
    return false;
}

/** The tags a window's blocks show the model: the occurrences and every entity a line of it names. */
export function windowTags(window: PlannedWindow): ReadonlySet<string> {
    const found = new Set<string>();
    for (const b of window.blocks) for (const m of b.text.matchAll(SHOWN_TAG)) found.add(m[0]);
    return tagSet(found);
}

// ─── One item ───────────────────────────────────────────────────────────────────────────────────────────────────────

type Verdict = { readonly ok: true; readonly candidate: ScreenedCandidate } | { readonly ok: false; readonly code: PatternAbstractRefusal; readonly detail: string };

const refuse = (code: PatternAbstractRefusal, detail = ''): Verdict => ({ ok: false, code, detail });

/** The role, step and frame keys an item names (what REFUSED_LABEL, NAMES_A_FIGURE and PINS_A_TAG read). */
function keysOf(item: CandidateRuleOutput): string[] {
    return [...item.roles.map((r) => r.key), ...item.steps.map((s) => s.key), ...item.frames.map((f) => f.key)];
}

const asWords = (key: string) => key.replace(/_/g, ' ');

/** The pattern an item states, or why it cannot be written before `patternRule` is asked. */
function patternOf(item: CandidateRuleOutput, name: string): { ok: true; def: PatternDef } | { ok: false; detail: string } {
    if (item.ties.length > ABSTRACT_TIES_PER_RULE_MAX || item.frames.length > ABSTRACT_FRAMES_PER_RULE_MAX || item.constraints.length > ABSTRACT_CONSTRAINTS_PER_RULE_MAX) {
        return { ok: false, detail: 'TOO_MANY' };
    }
    const steps: PatternStep[] = [];
    for (const s of item.steps) {
        const slots: Record<string, string> = {};
        for (const { slot, role } of s.slots) {
            if (Object.prototype.hasOwnProperty.call(slots, slot)) return { ok: false, detail: 'DUPLICATE_SLOT' };
            slots[slot] = role;
        }
        steps.push({ key: s.key, move: s.move, slots });
    }
    const ties: PatternTie[] = item.ties.map((t) => ({ tie: t.tie, a: t.a, b: t.b, ...(t.at !== '' ? { at: t.at } : {}) }));
    const frames: PatternFrame[] = item.frames.map((f) => ({ key: f.key, ...(f.teller !== '' ? { teller: f.teller } : {}), ...(f.listener !== '' ? { listener: f.listener } : {}) }));
    const constraints: PatternConstraint[] = [];
    for (const k of item.constraints) {
        // D64: an order constraint names its order, TELLING or STORY; every other constraint reads none.
        if (k.kind === 'BEFORE' || k.kind === 'AFTER') {
            if (k.order === 'NONE') return { ok: false, detail: 'ORDER_TAG' };
            constraints.push({ kind: k.kind, a: k.a, b: k.b, order: k.order });
            continue;
        }
        if (k.order !== 'NONE') return { ok: false, detail: 'ORDER_TAG' };
        if (k.kind === 'INSIDE') constraints.push({ kind: 'INSIDE', item: k.a, frame: k.b });
        else constraints.push({ kind: k.kind, a: k.a, b: k.b });
    }
    const def: PatternDef = {
        name,
        roles: item.roles.map((r) => r.key),
        steps,
        ...(ties.length > 0 ? { ties } : {}),
        ...(frames.length > 0 ? { frames } : {}),
        ...(constraints.length > 0 ? { constraints } : {}),
    };
    return { ok: true, def };
}

/**
 * The roles SAME makes one entity: each role's class, named by its least key (a role no SAME names is its own class).
 */
function sameClasses(def: PatternDef): (role: string) => string {
    const parent = new Map<string, string>();
    const find = (x: string): string => {
        let r = x;
        while (parent.has(r)) r = parent.get(r)!;
        return r;
    };
    for (const k of def.constraints ?? []) {
        if (k.kind !== 'SAME') continue;
        const [a, b] = [find(k.a), find(k.b)];
        if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
    }
    return find;
}

/**
 * The kinds each role may be played by: the intersection, over every slot it fills and every tie end and frame part it
 * plays, of the kinds that place takes (`kindsSlotTakes`, the one switch, D89), as `patternRule` narrows them.
 */
export function admittedKinds(def: PatternDef): Map<string, RoleKind[]> {
    const out = new Map<string, RoleKind[]>();
    const note = (role: string, kinds: readonly RoleKind[]) => {
        const prior = out.get(role);
        out.set(role, prior === undefined ? [...kinds] : prior.filter((k) => kinds.includes(k)));
    };
    for (const s of def.steps) {
        if (!isMoveCode(s.move)) continue;
        for (const slot of moveByCode(s.move).slots) if (Object.prototype.hasOwnProperty.call(s.slots, slot.key)) note(s.slots[slot.key], kindsSlotTakes(slot));
    }
    for (const t of def.ties ?? []) {
        if (!isTieCode(t.tie)) continue;
        note(t.a, tieByCode(t.tie).endA);
        note(t.b, tieByCode(t.tie).endB);
    }
    for (const f of def.frames ?? []) {
        if (f.teller !== undefined) note(f.teller, kindsSlotTakes(TELLER_SLOT));
        if (f.listener !== undefined) note(f.listener, kindsSlotTakes(LISTENER_SLOT));
    }
    return out;
}

/** The core written back as a pattern and ruled, or that it could not be (a fault in code, refused by name). */
function writtenCore(core: PatternQuery, def: PatternDef, name: string): { ok: true; coreDef: PatternDef; coreRuled: { rule: Rule } } | { ok: false } {
    let coreDef: PatternDef;
    try {
        coreDef = patternDefOfQuery(core, def, name);
    } catch {
        return { ok: false };
    }
    const coreRuled = patternRule(coreDef, 'MATCH');
    return coreRuled.ok ? { ok: true, coreDef, coreRuled } : { ok: false };
}

function screenItem(item: CandidateRuleOutput, index: number, ctx: WindowContext, shownTags: ReadonlySet<string>, counter: { nodes: number }): Verdict {
    const name = `C${ctx.windowIndex}x${index}`;
    const keys = keysOf(item);

    // 3. WORDING_SHAPE.
    const label = plainLine(item.label);
    const definition = plainLine(item.definition);
    if (label.length < 1 || label.length > ABSTRACT_LABEL_MAX) return refuse('WORDING_SHAPE', 'LABEL_LENGTH');
    if (definition.length < 1 || definition.length > ABSTRACT_DEFINITION_MAX) return refuse('WORDING_SHAPE', 'DEFINITION_LENGTH');
    if (definitionSentenceCount(definition) !== 1) return refuse('WORDING_SHAPE', 'NOT_ONE_SENTENCE');

    // 4. HOLDS_A_CODE.
    for (const text of [label, definition]) {
        if (DIGIT.test(text)) return refuse('HOLDS_A_CODE', 'DIGIT');
        if (text.includes('[')) return refuse('HOLDS_A_CODE', 'BRACKET');
        for (const m of text.matchAll(WORD_TOKEN)) if (CODE_WORDS.has(m[0])) return refuse('HOLDS_A_CODE', 'CODE');
    }

    // 5. REFUSED_LABEL: the label, the definition and every key, through the one list (D61).
    const hits = [
        ...labelRefusalsIn(label, 'label', { shownTags }),
        ...labelRefusalsIn(definition, 'definition', { shownTags }),
        ...keys.flatMap((k) => labelRefusalsIn(asWords(k), 'label', { shownTags })),
    ];
    if (hits.length > 0) return refuse('REFUSED_LABEL', `${hits[0].family}:${hits[0].entry}`);

    // 6. NAMES_A_FIGURE.
    if ([label, definition, ...keys.map(asWords)].some((t) => namesAFigure(t, ctx.figureIndex))) return refuse('NAMES_A_FIGURE', 'BY_NAME');
    if (inventedNames(label, '').length > 0 || inventedNames(definition, '').length > 0) return refuse('NAMES_A_FIGURE', 'INVENTED_NAME');

    // 7. DISCLOSES_PROMPT, over what the model wrote.
    if (disclosesInstructions([item.label, item.definition], ABSTRACT_RUNS)) return refuse('DISCLOSES_PROMPT');

    // 8. COPIES_INSTRUCTION, over what the model wrote (markup is refused, never sanitised and kept).
    if (copiesInjected([item.label, item.definition], '', ABSTRACT_RUNS)) return refuse('COPIES_INSTRUCTION', 'INJECTED');
    if (addressesTheProduct(label) || addressesTheProduct(definition)) return refuse('COPIES_INSTRUCTION', 'ADDRESSES_PRODUCT');
    if (isOrderToReader(label) || sentences(definition).some((s) => isOrderToReader(s))) return refuse('COPIES_INSTRUCTION', 'ORDER');

    // 9. TOO_SPECIFIC: a key that pins a tag.
    if (keys.some((k) => TAG_KEY.test(k))) return refuse('TOO_SPECIFIC', 'PINS_A_TAG');

    // 10. UNBUILDABLE.
    const built = patternOf(item, name);
    if (!built.ok) return refuse('UNBUILDABLE', built.detail);
    const def = built.def;
    const ruled = patternRule(def, 'MATCH');
    if (!ruled.ok) return refuse('UNBUILDABLE', ruled.problems[0].code);
    const rule = ruled.rule;

    // 11. ROLE_KIND_CONFLICT. Roles SAME makes one entity are played by one entity, of one kind, so each takes only
    // the kinds every member of its class takes; `patternRule` narrows a role alone and never across a SAME, and a class
    // with no kind in common would be written back, merged, as one role it refuses (ROLE_KINDS_DISJOINT). A role must
    // state a kind, and at least one it states must be admitted; the kinds kept are the admitted ones (D89).
    const admitted = admittedKinds(def);
    const classOf = sameClasses(def);
    const classKinds = new Map<string, RoleKind[]>();
    for (const r of def.roles) {
        const own = admitted.get(r) ?? [];
        const prior = classKinds.get(classOf(r));
        classKinds.set(classOf(r), prior === undefined ? [...own] : prior.filter((k) => own.includes(k)));
    }
    const roleKinds: Record<string, readonly RoleKind[]> = {};
    for (const r of item.roles) {
        const allowed = classKinds.get(classOf(r.key)) ?? [];
        if (r.kinds.length === 0) return refuse('ROLE_KIND_CONFLICT', 'NO_KINDS');
        if (allowed.length === 0) return refuse('ROLE_KIND_CONFLICT', 'SAME_KINDS_DISJOINT');
        if (!r.kinds.some((k) => allowed.includes(k))) return refuse('ROLE_KIND_CONFLICT', 'KIND_NOT_ADMITTED');
        roleKinds[r.key] = ROLE_KINDS.filter((k) => allowed.includes(k));
    }

    // 12. DOES_NOT_COMPILE.
    const compiled = compile(workProgram([rule]));
    if (!compiled.ok) return refuse('DOES_NOT_COMPILE', compiled.refusals[0]?.code ?? 'REFUSED');

    // 13. Citations: every step rests on one to eight tags of occurrences of its own move that this window showed.
    const shownOccurrences = new Set(ctx.window.occTags);
    // A tag is read as its canonical form ('o012' is O12); one that is no tag at all is a tag never shown.
    const cited = item.steps.map((s) => [...new Set(s.restsOn.map((t) => canonicalTag(t.trim()) ?? `?${t.length}`))]);
    if (cited.some((tags) => tags.length === 0)) return refuse('NO_CITATION');
    if (cited.some((tags) => tags.length > ABSTRACT_CITES_PER_STEP_MAX)) return refuse('CITES_TOO_MANY');
    if (cited.some((tags) => tags.some((t) => !shownOccurrences.has(t)))) return refuse('CITES_UNSHOWN');
    const citations = new Map<string, readonly string[]>();
    for (let i = 0; i < item.steps.length; i++) {
        const step = item.steps[i];
        const lines = cited[i].map((t) => ctx.lines.byTag.get(t)!);
        if (lines.some((l) => l.move !== step.move)) return refuse('CITES_WRONG_MOVE');
        citations.set(step.key, lines.map((l) => l.key));
    }

    // 14. The rule as a query: a body no work satisfies, or a constant outside a code.
    const q = queryOfRule(rule);
    if (!q.ok) {
        if (q.reason === 'CONTRADICTORY') return refuse('NOT_SATISFIED_BY_ITS_WORK', 'CONTRADICTORY');
        if (q.reason === 'CONSTANT_OUTSIDE_CODES') return refuse('TOO_SPECIFIC', 'CONSTANT');
        return refuse('UNBUILDABLE', 'UNSUPPORTED_ITEM');
    }

    // 15. The core, which must keep two steps, then its canonical form.
    const core = minimiseToCore(q.query, { budget: ctx.budget });
    counter.nodes += core.nodes;
    if (core.query.steps.length < 2) return refuse('TOO_SPECIFIC', 'ONE_STEP');
    // The core is written back from a pattern's own atoms, so it rules; if code ever writes one that does not, the
    // candidate is refused by name rather than the answer stopping the run (a model's answer never throws here).
    const written = writtenCore(core.query, def, name);
    if (!written.ok) return refuse('UNBUILDABLE', 'CORE_NOT_WRITTEN');
    const { coreDef, coreRuled } = written;
    // Named with its idle required bindings read away, so a core that binds a required slot to a role used nowhere else
    // and one that leaves it out, the same pattern (the chase, `homomorphism.ts`), are one candidate.
    const canonical = canonicalForm(unchasedQuery(core.query), { budget: ctx.budget });
    counter.nodes += canonical.nodes;

    return { ok: true, candidate: { name, def, rule, core: core.query, coreDef, coreRule: coreRuled.rule, canonical, citations, label, definition, roleKinds } };
}

/** Screen one window's raw answer: the candidates kept, in the answer's order, and every refusal by code and detail. */
export function screenAbstractAnswer(raw: unknown, ctx: WindowContext): Screening {
    const { items, malformed } = parsePatternAbstractOutput(raw);
    const refusals: Partial<Record<PatternAbstractRefusal, number>> = {};
    const details: Record<string, number> = {};
    const count = (code: PatternAbstractRefusal, detail: string, n = 1) => {
        refusals[code] = (refusals[code] ?? 0) + n;
        const key = detail === '' ? code : `${code}:${detail}`;
        details[key] = (details[key] ?? 0) + n;
    };
    if (malformed > 0) count('INVALID_ITEM', '', malformed);
    const shownTags = windowTags(ctx.window);
    const counter = { nodes: 0 };
    const candidates: ScreenedCandidate[] = [];
    items.forEach((item, i) => {
        if (i >= ABSTRACT_RULES_PER_CALL_MAX) return count('OVER_LIMIT', '');
        const v = screenItem(item, i, ctx, shownTags, counter);
        if (v.ok) candidates.push(v.candidate);
        else count(v.code, v.detail);
    });
    const exhausted = ctx.budget !== undefined && ctx.budget.remaining <= 0;
    return { candidates, refusals, details, malformed, nodes: counter.nodes, exhausted };
}
