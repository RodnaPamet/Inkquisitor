/**
 * WHAT A MODEL MAY NOT WRITE INTO THE PATTERN WORK (Phase 8.1; D61, hazards 3, 5 and 10). The dissection prompt writes a
 * gloss for each occurrence it reads; the abstraction prompt writes a label and a one-sentence definition for each
 * pattern it proposes. Before either is kept, `labelRefusalsIn` holds it to these families, asked in this order:
 *
 *   PROMPT_TAG       a tag the call showed (an entity's, an occurrence's: E3, O12, O104233), a letter and one to
 *                    `TAG_DIGITS_MAX` (6) digits, read case-insensitively and without leading zeros ("e03" is E3): the
 *                    prompt's own record, never wording a reader can read. Asked first, and the tag is then blanked, so
 *                    the index-number shapes never read a shown tag as a motif number;
 *   FRAMEWORK_NAME   the names the launch's framework-name scan keeps out of the product's wording (D41, D61), applied
 *                    through `framework-names.ts`, a copy a test holds equal to the launch's list but for its `ordinary`
 *                    flag (D107, below; this file spells none);
 *   STAGE_NAME       the multi-word stage, beat and plot labels of named methods (D61);
 *   TRANSLATOR_TERM  the multi-word function names of the English translation of Propp (hazard 5);
 *   SCHOLARLY_TERM   eight scholarly terms of art: refused in a label or a definition, allowed in a gloss (D61); each is
 *                    credited, or recorded as a term no scholar coined with the studies where it is used, in
 *                    `docs/patterns/scholarly-terms.md`;
 *   INDEX_NUMBER     the number shapes of the tale-type and motif indexes (hazard 5): the bare initials and the
 *                    worded forms read in any case ("atu 425", "motif h310", "Aarne–Thompson type 425"), since the
 *                    prompt asks for lower-case keys and a gloss may write one so; only the bare AT and the bare
 *                    letter-and-number read capitals alone ("at 3", "m1" are no index numbers).
 *
 * THE CALL. `labelRefusalsIn(text, place, { shownTags, heldBySource })`, where `place` is 'label', 'definition' or
 * 'gloss' and `shownTags` is `tagSet(...)` of every tag the call showed or minted (entities, occurrences, any other
 * kind); `tagSet` throws on anything that is not tag-shaped, since every tag is code's own and a malformed one is a
 * programming error, never a tag to drop. `heldBySource` is a gloss's own stored quote, the exact span code found in
 * the unit; it is read only for a gloss, under AS_NAMED (below). The answer lists every hit as `{ family, entry }`, in the family order above and each entry once, and is
 * empty when the text may be kept. A consumer refuses the whole text on any hit, never softens it, and reports the
 * hits' entries: the dissection's validator as its own refusal code, the abstraction's as its own. The text is bounded
 * (`LABEL_TEXT_MAX_CHARS`); longer is a programming error, since each caller's schema bounds its field well under it.
 *
 * MATCHING. Invisible characters are removed, then the text is folded as the framework-name scan folds it (trademark
 * signs removed, compatibility forms and accents folded, lower case: `foldForLabels`). A phrase matches only bounded by
 * a character that is neither a letter nor a digit, or by the text's start or end, so "a web story" is no beat label
 * and "xenial" is not the Greek word. Up to three spaces, hyphens, underscores, full stops, commas, colons, semicolons
 * or slashes may stand between a phrase's words, or none, and a plural "s" or "es" may follow it. Each pattern reads a
 * fixed sequence (a phrase's words with bounded separators, or one tag or index token), and the text is bounded, so
 * the work stays small. Tags and index numbers are read with case kept, after compatibility folding, so a fullwidth
 * number reads as its digits.
 *
 * SINGLE COMMON WORDS STAY USABLE (review finding 3 of `docs/patterns/ROADMAP.md`). Every stage and translator entry
 * is two words or more. The single words those methods also use, the eight single-word steps of Harmon's beat labels
 * (D94: none of them refused), and the ordinary English renderings of the scholarly terms are listed in `NOT_REFUSED`,
 * each with why. Several are words of our own move labels; counsel reads the side-by-side table in
 * `docs/launch-reviews/trademark-review.md`.
 *
 * A GLOSS DESCRIBES A PASSAGE IN PLAIN ENGLISH (`GLOSS_STRICTNESS`, the one switch; AS_NAMED by D93, and the pattern
 * brief's question 5 for counsel). In a gloss, words the occurrence's own stored quote also holds are left alone: a
 * framework name, a stage or translator phrase, or an index number the passage itself says. What is left alone is each
 * MATCH the quote also makes, never the whole entry: a framework name is left alone only when every place the gloss
 * writes it, the quote writes the same words (its separators and apostrophes aside), so a quote holding one of an
 * entry's names never lets the gloss write another of them; an index number only when the quote holds the same token;
 * a stage or translator phrase when the quote holds one of its entry's forms, which are spellings of that one phrase. A
 * shown tag is never left alone, quote or no quote. And a stage or translator phrase that is ordinary English as well
 * ("the road back", "a difficult task", `ordinary` on its entry) counts in a gloss only when written as a name: in
 * quotation marks (the marks either way round, the German low marks closed by their high ones, and closing punctuation
 * allowed inside: "the road back." in quotation marks), or in Title Case (every word but the short ones capitalised).
 * So does a framework name that is an ordinary English word as well (D107: `ordinary` on its entry in
 * `framework-names.ts`, which names it), by the same test, `writtenAsName`, the one reading of "written as a name": a
 * capitalised occurrence (its first letter a capital, a name in capitals too, never one whose first letter alone is
 * lower case), a sentence's first word included, counts, and so does one in quotation marks (a backtick is none). The
 * test reads exactly the places the name's own pattern finds, so a capitalised name glued to a letter outside ASCII (a
 * Greek letter or a kana before it) counts, and one the pattern does not find (glued to an underscore, a digit or an
 * ASCII letter) counts nowhere, a label included. Every other match counts in a gloss however it is written, the quote
 * alone exempting it: every other framework name, a distinctive stage or translator phrase ("call to adventure", "road
 * of trials"), an index number. A label and a definition are held strictly, whatever the switch says: no quote
 * exemption, and an ordinary phrase or framework name counts however it is written.
 *
 * A REFUSAL CARRIES NO WORDS OF THE TEXT. It names its family and entry (an entry id, or a framework name as its owner
 * spells it), so a refusal can be counted, stored and logged without carrying author text (rule 4).
 *
 * NOT IN ANY PROMPT'S STATIC TEMPLATE, BY DESIGN. The prompts state the rule in general words. Their templates are
 * hashed into the evaluation records (D67), and this list must be able to grow after the vocabulary is frozen.
 *
 * NEVER OVER OUR OWN PROSE THAT CITES DECISIONS. The motif shape reads a decision id ("D62") as a motif number, so these
 * checks apply to what a model writes (labels, definitions, glosses) and to the vocabulary's labels and definitions,
 * which cite none; never to provenance prose or a reviewed table's purpose.
 *
 * Pure and client-safe: no built-in, no state, nothing logged.
 */
import { stripInvisible } from '@/lib/text/invisible-chars';
import { PATTERN_FRAMEWORK_NAMES } from './framework-names';

// ─── Places and families ────────────────────────────────────────────────────────────────────────────────────────────

/** Where a model's text stands: a pattern's label, its one-sentence definition, or an occurrence's gloss. */
export type LabelField = 'label' | 'definition' | 'gloss';
export const LABEL_FIELDS: readonly LabelField[] = ['label', 'definition', 'gloss'];

export type LabelRefusalFamily = 'PROMPT_TAG' | 'FRAMEWORK_NAME' | 'STAGE_NAME' | 'TRANSLATOR_TERM' | 'SCHOLARLY_TERM' | 'INDEX_NUMBER';
/** The order the families are asked in, and the order the hits are reported in. */
export const LABEL_REFUSAL_FAMILIES: readonly LabelRefusalFamily[] = ['PROMPT_TAG', 'FRAMEWORK_NAME', 'STAGE_NAME', 'TRANSLATOR_TERM', 'SCHOLARLY_TERM', 'INDEX_NUMBER'];

export interface FamilyRule {
    /** The places a hit of the family is refused in. */
    readonly refusedIn: readonly LabelField[];
    readonly reason: string;
}

const EVERYWHERE: readonly LabelField[] = LABEL_FIELDS;

export const FAMILY_RULES: Readonly<Record<LabelRefusalFamily, FamilyRule>> = {
    PROMPT_TAG: { refusedIn: EVERYWHERE, reason: 'A tag the call showed: the prompt’s own record of an entity or an occurrence, never wording a reader can read.' },
    FRAMEWORK_NAME: { refusedIn: EVERYWHERE, reason: 'A name the launch’s framework-name scan keeps out of the product’s wording (D41, D61).' },
    STAGE_NAME: { refusedIn: EVERYWHERE, reason: 'A multi-word stage, beat or plot label of a named method: authored wording that may be a mark (hazards 3 and 5, D61).' },
    TRANSLATOR_TERM: { refusedIn: EVERYWHERE, reason: 'A multi-word function name in the wording of the English translation of Propp (hazard 5).' },
    SCHOLARLY_TERM: { refusedIn: ['label', 'definition'], reason: 'A scholarly term of art the vocabulary stands near: never a product label, refused in a label or a definition, allowed in a gloss (D61).' },
    INDEX_NUMBER: { refusedIn: EVERYWHERE, reason: 'A number in the shape of a folklore index’s entries, the tale-type or the motif index, whose text is copyrighted (hazard 5).' },
};

/**
 * How a gloss is held (the module header): the one switch, read only by `labelRefusalsIn`. AS_NAMED is D93, which
 * counsel is asked about in the pattern brief's question 5. STRICT holds a gloss as a label is held, the scholarly terms
 * apart. A label and a definition are held strictly under both.
 */
export type GlossStrictness = 'STRICT' | 'AS_NAMED';
export const GLOSS_STRICTNESS: GlossStrictness = 'AS_NAMED';

// ─── The phrase tables ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A scholarly term's place in `docs/patterns/scholarly-terms.md`: CREDITED where a source attributes the term to a
 * scholar, UNCOINED where no source names one and the doc names the studies where the term is used instead (D95). `anchor` is the term's section there.
 */
export interface ScholarlyCredit {
    readonly status: 'CREDITED' | 'UNCOINED';
    readonly anchor: string;
}

interface PhraseBase {
    /** `stage.<kebab>`, `translator.<kebab>` or `scholarly.<anchor>`: what a refusal reports. */
    readonly id: string;
    /** The spellings refused, the first the entry's own name; each folds to two words or more, a scholarly term's apart. */
    readonly forms: readonly string[];
    /** Whose wording the entry is. */
    readonly source: string;
    readonly reason: string;
}

export type PhraseRefusal =
    | (PhraseBase & {
          readonly family: 'STAGE_NAME' | 'TRANSLATOR_TERM';
          /** Ordinary English as well: in a gloss it counts only written as a name (`GLOSS_STRICTNESS`). */
          readonly ordinary: boolean;
      })
    | (PhraseBase & { readonly family: 'SCHOLARLY_TERM'; readonly term: string; readonly credit: ScholarlyCredit });

/** The separators allowed between a phrase's words, and the ones a form is split on. */
const PHRASE_SEPARATOR_CLASS = '[\\s\\-_.,;:/‐-―]';
const FORM_SPLIT = new RegExp(`${PHRASE_SEPARATOR_CLASS}+`, 'u');

/** Trademark signs (™ ℠ ® and the raised MC, MD and MR signs), removed before NFKD folds ™ and ℠ into letters. */
const TRADEMARK_SIGNS = /[™℠®\u{1F16A}-\u{1F16C}]/gu;
/** The combining marks, soft hyphen, zero-width spaces and joiners, word joiner and BOM the framework-name scan removes. */
const FOLD_REMOVED = /[\u0300-\u036F\u00AD\u200B-\u200D\u2060\uFEFF]/gu;

/** Text as the framework-name scan reads it: exactly its fold (trademark signs, NFKD, accents and invisibles, lower case). */
export function foldForLabels(text: string): string {
    return caseKept(text).toLowerCase();
}

/** The fold without lower-casing: what the "written as a name" test reads. */
function caseKept(text: string): string {
    return text.replace(TRADEMARK_SIGNS, '').normalize('NFKD').replace(FOLD_REMOVED, '');
}

/** What tags and index numbers are read from: trademark signs and invisible characters removed, compatibility-folded, case kept. */
function indexText(text: string): string {
    return stripInvisible(text.replace(TRADEMARK_SIGNS, '').normalize('NFKC'));
}

/** A folded form's words, for its pattern and its id. */
const formWords = (form: string): string[] => foldForLabels(form).split(FORM_SPLIT).filter((w) => w !== '');

const kebab = (form: string): string => formWords(form).join('-');

interface Group {
    readonly source: string;
    readonly reason: string;
}

const STAGE_REASON = 'A stage name of a named method: authored wording that may be a mark (hazards 3 and 5, D61).';
const CAMPBELL: Group = { source: 'Joseph Campbell’s stage names', reason: STAGE_REASON };
const VOGLER: Group = { source: 'Christopher Vogler’s stage names, adapting Campbell’s for screenwriters', reason: STAGE_REASON };
const SNYDER: Group = { source: 'Blake Snyder’s beat labels for screenplays', reason: 'A beat label of a named method: authored wording that may be a mark (hazards 3 and 5, D61).' };
const BOOKER: Group = { source: 'Christopher Booker’s plot names', reason: 'A plot name of a named method: authored wording that may be a mark (hazards 3 and 5, D61).' };
const PROPP: Group = {
    source: 'the English translation of Propp’s function names (Laurence Scott, 1958; revised by Louis A. Wagner, 1968)',
    reason: 'A function name in its translators’ wording (hazard 5).',
};

/** The sentence an ordinary entry's reason ends with. */
const ORDINARY_TOO =
    ' A common English phrase as well: in a gloss it counts only written as a name, in Title Case or in quotation marks (GLOSS_STRICTNESS); in a label or a definition it counts however it is written.';

const stage = (group: Group, ordinary: boolean, ...forms: string[]): PhraseRefusal => ({
    id: `stage.${kebab(forms[0])}`,
    family: 'STAGE_NAME',
    forms,
    source: group.source,
    reason: ordinary ? group.reason + ORDINARY_TOO : group.reason,
    ordinary,
});

const translator = (ordinary: boolean, ...forms: string[]): PhraseRefusal => ({
    id: `translator.${kebab(forms[0])}`,
    family: 'TRANSLATOR_TERM',
    forms,
    source: PROPP.source,
    reason: ordinary ? PROPP.reason + ORDINARY_TOO : PROPP.reason,
    ordinary,
});

/** The anchor GitHub gives a `### <term>` heading: lower case, spaces to hyphens, anything outside [a-z0-9-] dropped. */
export const scholarlyAnchor = (term: string): string =>
    term
        .toLowerCase()
        .replace(/ /g, '-')
        .replace(/[^a-z0-9-]/g, '');

const scholarly = (term: string, status: ScholarlyCredit['status'], source: string, ...forms: string[]): PhraseRefusal => {
    const anchor = scholarlyAnchor(term);
    return {
        id: `scholarly.${anchor}`,
        family: 'SCHOLARLY_TERM',
        term,
        forms,
        source,
        reason: `A scholarly term of art the vocabulary stands near (D61): never a product label, refused in a label or a definition, allowed in a gloss; see docs/patterns/scholarly-terms.md#${anchor}.`,
        credit: { status, anchor },
    };
};

/** D61's eight scholarly terms, in D61's order. */
export const SCHOLARLY_TERMS: readonly string[] = ['katabasis', 'nekyia', 'nostos', 'xenia', 'contrapasso', 'type-scene', 'ring composition', 'frame tale'];

/** Where each scholarly term is credited, or recorded as uncoined with its studies (a developer doc, never published). */
export const SCHOLARLY_TERMS_DOC = 'docs/patterns/scholarly-terms.md';

/**
 * Every phrase refused, by family. The stage and translator entries are 8.0's own list, with one more spelling ("tests,
 * allies, enemies") and without two single words (counteraction, liquidation) that review finding 3 keeps usable and
 * that `NOT_REFUSED` now lists. The scholarly entries add the spellings a model writes the terms in.
 */
export const PHRASE_REFUSALS: readonly PhraseRefusal[] = [
    // Campbell's stage names.
    stage(CAMPBELL, false, 'call to adventure'),
    stage(CAMPBELL, false, 'refusal of the call'),
    stage(CAMPBELL, true, 'supernatural aid'),
    stage(CAMPBELL, true, 'first threshold'),
    stage(CAMPBELL, false, 'belly of the whale'),
    stage(CAMPBELL, false, 'road of trials'),
    stage(CAMPBELL, true, 'meeting with the goddess'),
    stage(CAMPBELL, false, 'woman as temptress'),
    stage(CAMPBELL, false, 'atonement with the father'),
    stage(CAMPBELL, false, 'ultimate boon'),
    stage(CAMPBELL, false, 'refusal of the return'),
    stage(CAMPBELL, true, 'magic flight'),
    stage(CAMPBELL, false, 'rescue from without'),
    stage(CAMPBELL, false, 'return threshold'),
    stage(CAMPBELL, false, 'master of the two worlds', 'master of two worlds'),
    stage(CAMPBELL, true, 'freedom to live'),
    // Vogler's stage names.
    stage(VOGLER, true, 'ordinary world'),
    stage(VOGLER, true, 'meeting with the mentor', 'meeting the mentor'),
    stage(VOGLER, false, 'tests, allies and enemies', 'tests, allies, enemies'),
    stage(VOGLER, false, 'inmost cave'),
    stage(VOGLER, true, 'the road back'),
    stage(VOGLER, false, 'return with the elixir'),
    // Snyder's beat labels.
    stage(SNYDER, true, 'opening image'),
    stage(SNYDER, false, 'theme stated'),
    stage(SNYDER, false, 'break into two'),
    stage(SNYDER, false, 'b story'),
    stage(SNYDER, true, 'fun and games'),
    stage(SNYDER, false, 'bad guys close in'),
    stage(SNYDER, true, 'all is lost'),
    stage(SNYDER, true, 'dark night of the soul'),
    stage(SNYDER, false, 'break into three'),
    stage(SNYDER, true, 'final image'),
    // Booker's plot names.
    stage(BOOKER, true, 'overcoming the monster'),
    stage(BOOKER, true, 'rags to riches'),
    stage(BOOKER, true, 'voyage and return'),
    // The English translation of Propp's multi-word function names.
    translator(false, 'violation of interdiction'),
    translator(true, 'unrecognized arrival', 'unrecognised arrival'),
    translator(true, 'difficult task'),
    translator(false, 'magical agent'),
    translator(false, 'function of the donor'),
    translator(false, 'spatial transference'),
    translator(false, 'beginning counteraction'),
    translator(true, 'unfounded claims'),
    // D61's scholarly terms: refused in a label or a definition, allowed in a gloss.
    scholarly('katabasis', 'UNCOINED', 'a Greek word for a journey among the dead', 'katabasis', 'katabases', 'catabasis', 'catabases', 'κατάβασις'),
    scholarly('nekyia', 'UNCOINED', 'a Greek word for the rite of calling up the dead', 'nekyia', 'nekuia', 'necyia', 'νέκυια'),
    scholarly('nostos', 'UNCOINED', 'a Greek word for a homecoming', 'nostos', 'nostoi', 'νόστος'),
    scholarly('xenia', 'UNCOINED', 'a Greek word for the bond of guest and host', 'xenia', 'ξενία'),
    scholarly('contrapasso', 'CREDITED', 'Dante’s word for a punishment that answers its sin', 'contrapasso', 'contrappasso', 'contrapassi', 'contrapassum'),
    scholarly('type-scene', 'CREDITED', 'a term of Homeric scholarship for a recurring scene', 'type-scene', 'type scene'),
    scholarly('ring composition', 'CREDITED', 'a term of scholarship for a passage that ends where it began', 'ring composition', 'ringkomposition'),
    // The term under its other English names too (frame story, frame narrative) and its German original: one term of
    // criticism, and our vocabulary holds none of these forms.
    scholarly('frame tale', 'UNCOINED', 'a term of criticism for a tale told inside a tale', 'frame tale', 'frame story', 'frame stories', 'frame narrative', 'rahmenerzählung'),
];

// ─── Index numbers and tags ─────────────────────────────────────────────────────────────────────────────────────────

export interface IndexNumberShape {
    readonly id: string;
    /** Read over the text with case kept; no `g` flag, so it holds no state. */
    readonly pattern: RegExp;
    readonly reason: string;
}

/** The index's makers, whose names the index is known by. */
const INDEX_MAKERS = 'aarne|thompson|uther';
/** The words of an index's name or entry that may stand between an index name and its number ("Aarne–Thompson type 425"). */
const INDEX_NAME_WORDS = 'aarne|thompson|uther|tales?|types?|motifs?|index|number';
/** The index's own words for what it numbers: one of them makes a single maker's name the index's ("Thompson type 425"). */
const INDEX_OWN_WORDS = 'types?|motifs?|index';
/** What may stand between the words of an index's name. */
const INDEX_SEPARATOR = '[\\s\\-_\\u2010-\\u2015]';

export const INDEX_NUMBER_SHAPES: readonly IndexNumberShape[] = [
    {
        id: 'index.tale-type',
        // ATU and AaTh in any case ("atu 425": a key's or a lower-case gloss's form); the bare AT in capitals only, since
        // "at 3 o'clock" is no tale type.
        pattern: /(?:\b[Aa][Tt][Uu]|\b[Aa][Aa][Tt][Hh]|\bAT)\s*-?\d+/u,
        reason: 'A tale-type number of the Aarne–Thompson–Uther index or its predecessors, whose entries are copyrighted text (hazard 5).',
    },
    {
        id: 'index.motif',
        // 8.0's shape, unchanged and case-sensitive ("m1" is no motif number). It also reads a decision id as a motif
        // number, which a model has no business writing.
        pattern: /\b[A-Z]\d{1,4}(?:\.\d+)*\b/u,
        reason: 'A motif number of Stith Thompson’s Motif-Index of Folk-Literature: a letter and a number with decimal subdivisions (hazard 5).',
    },
    {
        id: 'index.tale-type-word',
        pattern: /\btale[\s\-_]{0,2}types?\s*(?:no\.?\s*)?\d{1,4}/iu,
        reason: 'A tale-type number written with its words; D61 sends a bare index number to counsel, and the worded shape is refused.',
    },
    {
        id: 'index.motif-word',
        // The word in any case, then a motif number the bare shape cannot read: its letter in lower case ("motif h310",
        // "motif no. k2") or set apart from its number ("Motif H 310"). A capital written against its number ("motif
        // H310") is the bare shape's alone, so one number is one hit. No `i` flag: under it [a-z] reads a capital too.
        pattern: /\b[Mm][Oo][Tt][Ii][Ff][Ss]?[\s\-_]{0,2}(?:[Nn][Oo]\.?\s*)?(?:[a-z]\s?|[A-Z]\s)\d{1,4}(?:\.\d+)*(?![\p{L}\p{N}])/u,
        reason: 'A motif number written with its word, in lower case or spaced; the bare letter-and-number shape reads a capital against its number.',
    },
    {
        id: 'index.index-name',
        // The index's own name, then a number in its numbering. The name is two of its makers joined ("Aarne–Thompson
        // 425", "aarne thompson 425", "Aarne–Thompson–Uther 425"), or one of them with one of the index's own words for
        // what it numbers ("Thompson type 425", "Thompson motif index no. 310"); the number is a tale type's, one to four
        // digits with its letter and any asterisks ("510A", "1060*"). So "Thompson waited 3 days" and "Thompson number 4"
        // (a name and an ordinary word) are no index number.
        pattern: new RegExp(
            `\\b(?:(?:${INDEX_MAKERS})(?:${INDEX_SEPARATOR}+(?:${INDEX_MAKERS})){1,2}(?:${INDEX_SEPARATOR}+(?:${INDEX_NAME_WORDS})){0,3}|(?:${INDEX_MAKERS})(?:${INDEX_SEPARATOR}+(?:tales?|number)){0,2}${INDEX_SEPARATOR}+(?:${INDEX_OWN_WORDS})(?:${INDEX_SEPARATOR}+(?:${INDEX_NAME_WORDS})){0,2})${INDEX_SEPARATOR}*(?:no\\.?\\s*|#\\s*)?\\d{1,4}[a-z]?\\*{0,2}(?![\\p{L}\\p{N}])`,
            'iu',
        ),
        reason: 'A tale-type or motif number written beside the name of the index’s makers; the bare initials are the tale-type shape.',
    },
];

/** The entry a PROMPT_TAG refusal reports. */
export const PROMPT_TAG_ENTRY = 'prompt-tag';

/**
 * The most digits a tag carries after its letter and any leading zeros: the abstraction step mints occurrence tags of
 * up to six digits (O104233), so a tag is read with up to six, and the prompt-tag shape reads the same.
 */
export const TAG_DIGITS_MAX = 6;

/** A tag-shaped token: one letter, any leading zeros, one to `TAG_DIGITS_MAX` digits, standing alone. */
const TAG_TOKEN = new RegExp(`(^|[^\\p{L}\\p{N}])([A-Za-z])0*(\\d{1,${TAG_DIGITS_MAX}})(?![\\p{L}\\p{N}])`, 'gu');
const WHOLE_TAG = new RegExp(`^([A-Za-z])0*(\\d{1,${TAG_DIGITS_MAX}})$`, 'u');

/** A tag's canonical form ('e03' is 'E3', a fullwidth one its plain letters), or null when it is not a tag. */
export function canonicalTag(tag: string): string | null {
    const m = WHOLE_TAG.exec(indexText(tag));
    return m === null ? null : `${m[1].toUpperCase()}${Number(m[2])}`;
}

/**
 * The canonical tags a call showed, from whatever spelling the caller holds. Every entry must be tag-shaped: one that
 * is not is a programming error (a tag is code's own, never a model's), so it THROWS rather than being dropped, which
 * would leave that tag unrefused. The error names the entry's length only, never its text.
 */
export function tagSet(tags: Iterable<string>): ReadonlySet<string> {
    const out = new Set<string>();
    for (const t of tags) {
        const c = canonicalTag(t);
        if (c === null) throw new RangeError(`tagSet: an entry of ${t.length} characters is not a tag (a letter and one to ${TAG_DIGITS_MAX} digits)`);
        out.add(c);
    }
    return out;
}

// ─── What is left usable ────────────────────────────────────────────────────────────────────────────────────────────

export interface KeptWording {
    readonly words: string;
    readonly source: string;
    readonly reason: string;
}

const FINDING_3 = 'A single common English word, which several named methods and the English translation of Propp also use; review finding 3 keeps it usable, and counsel reads the coinciding labels’ table.';
const PROPP_SINGLE = 'a single-word function name in the English translation of Propp, which review finding 3 names';
const HARMON = 'one of Harmon’s eight steps, each a single common word';
const HARMON_REASON = 'Each of the eight steps is a single common word, so none is refused, by D61’s own rule that single common words stay usable; counsel’s table of coinciding labels holds “go”.';

const kept = (words: string, source: string, reason: string): KeptWording => ({ words, source, reason });

/**
 * The wording the list leaves usable, each with why: the single words named methods and the English translation of
 * Propp also use (review finding 3), Harmon's eight steps, and the ordinary English renderings of the scholarly terms.
 * None of these is a form of any entry, and each gives no hit in any place.
 */
export const NOT_REFUSED: readonly KeptWording[] = [
    kept('departure', PROPP_SINGLE, FINDING_3),
    kept('return', `${PROPP_SINGLE}, and ${HARMON}`, `${FINDING_3} ${HARMON_REASON}`),
    kept('recognition', PROPP_SINGLE, FINDING_3),
    kept('punishment', PROPP_SINGLE, FINDING_3),
    kept('villainy', PROPP_SINGLE, FINDING_3),
    kept('donor', 'a single-word name of a part a tale’s people play, in the English translation of Propp, which review finding 3 names', FINDING_3),
    kept('helper', 'a single-word name of a part a tale’s people play, in the English translation of Propp', FINDING_3),
    kept('counteraction', 'a single-word function name in the English translation of Propp, on 8.0’s list until 8.1', `${FINDING_3} Our own wording still avoids it (the vocabulary test's own list).`),
    kept('liquidation', 'a single-word function name in the English translation of Propp, on 8.0’s list until 8.1', `${FINDING_3} Our own wording still avoids it (the vocabulary test's own list).`),
    kept('apotheosis', 'a single-word stage name of Joseph Campbell’s', FINDING_3),
    kept('ordeal', 'a single-word stage name of Christopher Vogler’s', FINDING_3),
    kept('reward', 'a single-word stage name of Christopher Vogler’s', FINDING_3),
    kept('resurrection', 'a single-word stage name of Christopher Vogler’s', FINDING_3),
    kept('catalyst', 'a single-word beat label of Blake Snyder’s', FINDING_3),
    kept('debate', 'a single-word beat label of Blake Snyder’s', FINDING_3),
    kept('midpoint', 'a single-word beat label of Blake Snyder’s', FINDING_3),
    kept('finale', 'a single-word beat label of Blake Snyder’s', FINDING_3),
    kept('comedy', 'a single-word plot name of Christopher Booker’s', FINDING_3),
    kept('tragedy', 'a single-word plot name of Christopher Booker’s', FINDING_3),
    kept('rebirth', 'a single-word plot name of Christopher Booker’s', FINDING_3),
    kept('the quest', 'one of Christopher Booker’s plot names', 'Two common words; a plot name only as one of a list of plots.'),
    // Harmon's eight steps (D61 names his beat labels; D94: none of them is refused).
    kept('you', HARMON, HARMON_REASON),
    kept('need', HARMON, HARMON_REASON),
    kept('go', HARMON, HARMON_REASON),
    kept('search', HARMON, HARMON_REASON),
    kept('find', HARMON, HARMON_REASON),
    kept('take', HARMON, HARMON_REASON),
    kept('change', HARMON, HARMON_REASON),
    // The ordinary English of the scholarly terms.
    kept('descent', 'the plain English of katabasis', 'An ordinary English word; D61 refuses the Greek, not its rendering.'),
    kept('homecoming', 'the plain English of nostos', 'An ordinary English word; D61 refuses the Greek, not its rendering.'),
    kept('return home', 'the plain English of nostos', 'Two ordinary English words; D61 refuses the Greek, not its rendering.'),
    kept('hospitality', 'the plain English of xenia', 'An ordinary English word; D61 refuses the Greek, not its rendering.'),
    kept('guest bond', 'our own tie label (the vocabulary’s GUEST_BOND)', 'Our own plain words for the bond the Greek word names.'),
    kept('guest-friendship', 'the usual English rendering of xenia', 'The usual English rendering of the Greek word; D61 refuses the Greek.'),
    kept('counterpoise', 'Longfellow’s rendering of Dante’s word in his translation of the poem', 'The translation’s own English word for the punishment that answers its sin (hazard 10); D61 refuses Dante’s word.'),
    kept('typical scene', 'the plain English of the German term the type-scene renders', 'Two ordinary English words.'),
];

// ─── The matcher ────────────────────────────────────────────────────────────────────────────────────────────────────

/** A bound on what the matcher reads. Each caller's schema bounds its field well under it (a gloss at 200 characters). */
export const LABEL_TEXT_MAX_CHARS = 2_000;

export interface LabelRefusal {
    readonly family: LabelRefusalFamily;
    /** An entry id (`stage.…`, `translator.…`, `scholarly.…`, `index.…`, `prompt-tag`) or a framework name: never the text's words. */
    readonly entry: string;
}

export interface LabelRefusalOptions {
    /** Every tag the call showed or minted (`tagSet`, which throws on a malformed one): a tag in the text that is one of these is refused as PROMPT_TAG. */
    readonly shownTags: ReadonlySet<string>;
    /** A gloss only: the occurrence's own stored quote, the exact span code found in the unit. */
    readonly heldBySource?: string;
}

/** Short words that need no capital for a phrase to read as written in Title Case. */
const SMALL_WORDS: ReadonlySet<string> = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'is', 'of', 'on', 'or', 'the', 'to', 'with']);
const OPENING_QUOTES = new Set(['"', "'", '“', '‘', '«', '„', '‚']);
/** The marks that close a quotation opened by any opening mark. */
const CLOSING_QUOTES = new Set(['"', "'", '”', '’', '»']);
/** The marks that close a quotation opened by a German low mark as well: „…“ and ‚…‘ (the high marks ” and ’ close it through `CLOSING_QUOTES`). */
const LOW_MARK_CLOSERS: ReadonlyMap<string, string> = new Map([
    ['„', '“'],
    ['‚', '‘'],
]);
/** Punctuation that may close a quoted phrase inside its quotation marks ("the road back." in quotation marks); the ellipsis is three full stops once folded. */
const CLOSING_PUNCTUATION = new Set(['.', ',', ';', ':', '!', '?', '…']);

const escapeWord = (w: string): string => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface CompiledForm {
    /** Over folded text: whether the form stands there. */
    readonly strict: RegExp;
    /**
     * Over case-kept text, global: each match with the character before it, the phrase and its plural captured, by name
     * (`before`, `phrase`, `plural`), the same boundary as `strict` (a character that is neither a letter nor a digit).
     */
    readonly named: RegExp;
}

interface CompiledPhrase {
    readonly entry: PhraseRefusal;
    readonly forms: readonly CompiledForm[];
}

const compileForm = (form: string): CompiledForm => {
    const phrase = formWords(form).map(escapeWord).join(`${PHRASE_SEPARATOR_CLASS}{0,3}`);
    return {
        strict: new RegExp(`(?:^|[^\\p{L}\\p{N}])${phrase}(?:e?s)?(?![\\p{L}\\p{N}])`, 'u'),
        named: new RegExp(`(?<before>^|[^\\p{L}\\p{N}])(?<phrase>${phrase})(?<plural>(?:e?s)?)(?![\\p{L}\\p{N}])`, 'giu'),
    };
};

const COMPILED_PHRASES: readonly CompiledPhrase[] = PHRASE_REFUSALS.map((entry) => ({ entry, forms: entry.forms.map(compileForm) }));

/** `flags` with each of `more` added once (a flag given twice is a SyntaxError). */
const withFlags = (flags: string, more: string): string => [...new Set([...flags, ...more])].join('');

/**
 * Each framework name's pattern, global, for reading each place the folded text writes it; and for a name that is an
 * ordinary word as well (D107), the SAME pattern, its source and flags, case-insensitive, over the case-kept text
 * (`asName`), so `writtenAsName` asks whether one of the very matches the folded text makes is written as a name. One
 * definition of where the name stands, its pattern's own (the launch's `\b`, an ASCII word boundary): a second pattern
 * with a boundary of its own once read the name glued to a Greek letter as a match of the folded text and as no match
 * of the case-kept one, so a capitalised name glued to a letter outside ASCII went unrefused. `i` and lower-casing read
 * the case-kept text alike, because `caseKept` has already decomposed (NFKD) the only letters on which they part (the
 * long s, the Kelvin sign) and removed the combining marks.
 */
const FRAMEWORK_TOKENS: ReadonlyArray<{ readonly name: string; readonly global: RegExp; readonly asName: RegExp | null }> = PATTERN_FRAMEWORK_NAMES.map((f) => ({
    name: f.name,
    global: new RegExp(f.pattern.source, withFlags(f.pattern.flags, 'g')),
    asName: f.ordinary === true ? new RegExp(f.pattern.source, withFlags(f.pattern.flags, 'gi')) : null,
}));

/**
 * What a framework name's pattern admits between its words (spaces, hyphens, underscores, full stops, dashes) and its
 * apostrophes. A match with every run of them removed is its key, so one name written with other separators, or with
 * another apostrophe or none, is the same words; the folded text is already lower case and without accents.
 */
const NAME_SEPARATORS = /[\s\-_.\u2010-\u2015'\u2019\u02BC`]+/gu;
const nameKey = (match: string): string => match.replace(NAME_SEPARATORS, '');

/** Each index shape, global, for reading its tokens one by one. */
const INDEX_TOKENS: ReadonlyArray<{ readonly shape: IndexNumberShape; readonly global: RegExp }> = INDEX_NUMBER_SHAPES.map((shape) => ({
    shape,
    global: new RegExp(shape.pattern.source, `${shape.pattern.flags}g`),
}));

/** Whether `closer` closes a quotation `opener` opened. */
const closesQuote = (opener: string, closer: string): boolean => OPENING_QUOTES.has(opener) && (CLOSING_QUOTES.has(closer) || LOW_MARK_CLOSERS.get(opener) === closer);

/**
 * Whether a phrase, as the case-kept text writes it, reads as a name: quoted, or in Title Case. A run of closing
 * punctuation after the phrase is passed over before the closing mark is read, so "the road back," in quotation marks
 * reads as quoted; the run is passed over once a match, and matches of one form never overlap, so the reading stays
 * linear in the text.
 */
function readsAsName(text: string, before: string, phrase: string, plural: string, end: number): boolean {
    let closer = end;
    while (closer < text.length && CLOSING_PUNCTUATION.has(text.charAt(closer))) closer++;
    if (closesQuote(before, text.charAt(closer))) return true;
    const words = `${phrase}${plural}`.split(FORM_SPLIT).filter((w) => w !== '');
    const significant = words.filter((w) => !SMALL_WORDS.has(w.toLowerCase()));
    if (significant.length === 0) return false;
    return significant.every((w) => {
        const first = w.charAt(0);
        return first !== first.toLowerCase() && first === first.toUpperCase();
    });
}

/**
 * One place a phrase or a name stands in the case-kept text: the character before it ('' at the text's start), its words,
 * a plural, and where it ends.
 */
interface NameMatch {
    readonly before: string;
    readonly phrase: string;
    readonly plural: string;
    readonly end: number;
}

/** An ordinary phrase's form's matches (`CompiledForm.named`), read by its named groups. */
function* formMatches(text: string, named: RegExp): Generator<NameMatch> {
    for (const m of text.matchAll(named)) {
        const { before, phrase, plural } = m.groups as { before: string; phrase: string; plural: string };
        yield { before, phrase, plural, end: m.index + before.length + phrase.length + plural.length };
    }
}

/** Every match of each of `forms`, form by form, read lazily so the first one written as a name ends the reading. */
function* everyFormMatch(text: string, forms: readonly CompiledForm[]): Generator<NameMatch> {
    for (const f of forms) yield* formMatches(text, f.named);
}

/** An ordinary framework name's matches (`asName`): the whole match, the character before it, no plural. */
function* frameworkMatches(text: string, asName: RegExp): Generator<NameMatch> {
    for (const m of text.matchAll(asName)) yield { before: m.index === 0 ? '' : text.charAt(m.index - 1), phrase: m[0], plural: '', end: m.index + m[0].length };
}

/** Whether any of the matches in the case-kept text is written as a name (`readsAsName`). */
function writtenAsName(caseKeptText: string, matches: Iterable<NameMatch>): boolean {
    for (const m of matches) if (readsAsName(caseKeptText, m.before, m.phrase, m.plural, m.end)) return true;
    return false;
}

/** The text with every shown tag blanked out (spaces of its length), and whether one was found. */
function blankShownTags(text: string, shown: ReadonlySet<string>): { masked: string; found: boolean } {
    if (shown.size === 0) return { masked: text, found: false };
    let found = false;
    const masked = text.replace(TAG_TOKEN, (whole: string, before: string, letter: string, digits: string) => {
        if (!shown.has(`${letter.toUpperCase()}${Number(digits)}`)) return whole;
        found = true;
        return before + ' '.repeat(whole.length - before.length);
    });
    return { masked, found };
}

/**
 * The refusals of `text` in `place` under the gloss strictness given. `labelRefusalsIn` is this under
 * `GLOSS_STRICTNESS`; tests call it with each value, and no product code should.
 */
export function labelRefusalsUnder(strictness: GlossStrictness, text: string, place: LabelField, opts: LabelRefusalOptions): LabelRefusal[] {
    if (text.length > LABEL_TEXT_MAX_CHARS) throw new RangeError(`a ${place} of ${text.length} characters is past LABEL_TEXT_MAX_CHARS (${LABEL_TEXT_MAX_CHARS})`);
    if (opts.heldBySource !== undefined && opts.heldBySource.length > LABEL_TEXT_MAX_CHARS) throw new RangeError(`a quote of ${opts.heldBySource.length} characters is past LABEL_TEXT_MAX_CHARS (${LABEL_TEXT_MAX_CHARS})`);
    const asNamed = place === 'gloss' && strictness === 'AS_NAMED';
    const source = asNamed ? (opts.heldBySource ?? null) : null;
    const hits: LabelRefusal[] = [];

    // PROMPT_TAG, first: a shown tag is refused whatever the quote holds, and blanked so no index shape reads it.
    const { masked, found } = blankShownTags(indexText(text), tagSet(opts.shownTags));
    if (found) hits.push({ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY });

    const clean = stripInvisible(text);
    const folded = foldForLabels(clean);
    const foldedSource = source === null ? null : foldForLabels(stripInvisible(source));

    // FRAMEWORK_NAME: the launch's names, through the copy a test holds equal to them. In a gloss under AS_NAMED, a
    // match is left alone only when the quote makes the same match (`nameKey`): every match the gloss makes must be one,
    // so a quote holding one of an entry's names leaves another of them refused. And a name that is an ordinary word as
    // well (D107) counts there only written as a name, as an ordinary phrase does below.
    let caseKeptText: string | null = null;
    for (const f of FRAMEWORK_TOKENS) {
        const said = [...folded.matchAll(f.global)].map((m) => nameKey(m[0]));
        if (said.length === 0) continue;
        if (foldedSource !== null) {
            const held = new Set([...foldedSource.matchAll(f.global)].map((m) => nameKey(m[0])));
            if (said.every((k) => held.has(k))) continue;
        }
        if (asNamed && f.asName !== null) {
            caseKeptText ??= caseKept(clean);
            if (!writtenAsName(caseKeptText, frameworkMatches(caseKeptText, f.asName))) continue;
        }
        hits.push({ family: 'FRAMEWORK_NAME', entry: f.name });
    }

    // STAGE_NAME, TRANSLATOR_TERM, SCHOLARLY_TERM, in table order (which is family order).
    for (const phrase of COMPILED_PHRASES) {
        const { entry } = phrase;
        if (!FAMILY_RULES[entry.family].refusedIn.includes(place)) continue;
        if (!phrase.forms.some((f) => f.strict.test(folded))) continue;
        if (foldedSource !== null && phrase.forms.some((f) => f.strict.test(foldedSource))) continue;
        if (asNamed && entry.family !== 'SCHOLARLY_TERM' && entry.ordinary) {
            caseKeptText ??= caseKept(clean);
            if (!writtenAsName(caseKeptText, everyFormMatch(caseKeptText, phrase.forms))) continue;
        }
        hits.push({ family: entry.family, entry: entry.id });
    }

    // INDEX_NUMBER, over the text with the shown tags blanked; a token the quote itself holds is left alone in a gloss.
    const sourceIndex = source === null ? null : indexText(source);
    for (const { shape, global } of INDEX_TOKENS) {
        const held = sourceIndex === null ? new Set<string>() : new Set([...sourceIndex.matchAll(global)].map((m) => m[0]));
        for (const m of masked.matchAll(global)) {
            if (held.has(m[0])) continue;
            hits.push({ family: 'INDEX_NUMBER', entry: shape.id });
            break;
        }
    }
    return hits;
}

/**
 * What a model's text may not say in its place: every hit, in family order, each entry once; empty when the text may
 * be kept. `place` is 'label', 'definition' or 'gloss'; `shownTags` the canonical tags the call showed or minted
 * (`tagSet`); `heldBySource` a gloss's own stored quote. See the module header for each family and the gloss rule.
 */
export function labelRefusalsIn(text: string, place: LabelField, opts: LabelRefusalOptions): LabelRefusal[] {
    return labelRefusalsUnder(GLOSS_STRICTNESS, text, place, opts);
}
