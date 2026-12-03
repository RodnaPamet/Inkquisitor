/**
 * THE RUBRIC, IN CODE (Phase 5.H-b, roadmap 5.H item 3, D36): `docs/prose-check-usefulness-rubric.md` says when a
 * prose note is USEFUL — an attentive editor holding the book's style sheet would want the author to look at that spot
 * for the reason the note gives — and names the ways one is NOT. This labeller applies the rubric's DETERMINISTIC
 * criteria to one finding, reading only its paragraph and its place there (a `SampleItem`), and answers a label and
 * the criterion that decided it. Pure, client-safe (no rule code: the review page labels the committed sample with it).
 *
 * It reads quotation and parentheses with its OWN lenient scan, never the engine's dialogue detector: a note the
 * detector let through because it misread a quotation must still be labelled as being in one.
 *
 * Where the rubric's criteria do not decide, the labeller answers the rubric's stated DEFAULT for that rule (each
 * named `*_DEFAULT` below) — the reading an editor gives a note of that kind when nothing argues against it. The
 * owner's review page overrules any label; an exported overrule takes precedence over this labeller in the tests
 * (`overrules.json`), and the Evals workflow's model judge reports where it disagrees.
 */
import type { ProseRuleId } from '../vocabulary';

export type UsefulnessLabel = 'USEFUL' | 'NOT_USEFUL';

export interface RubricInput {
    ruleId: ProseRuleId;
    matched: string;
    params: Readonly<Record<string, string | number>>;
    paragraph: string;
    at: number;
    end: number;
    /** The book's sheet as far as the rubric needs it. */
    person: string | null;
}

export interface RubricVerdict {
    label: UsefulnessLabel;
    /** The criterion that decided (the rubric names each). */
    criterion: string;
}

const set = (words: string): ReadonlySet<string> => new Set(words.split(' ').filter(Boolean));
const useful = (criterion: string): RubricVerdict => ({ label: 'USEFUL', criterion });
const notUseful = (criterion: string): RubricVerdict => ({ label: 'NOT_USEFUL', criterion });

const LETTER = /[\p{L}\p{N}]/u;
const isLetter = (c: string | undefined) => c !== undefined && LETTER.test(c);

/** Is `pos` inside a quotation, by a lenient scan of both mark styles (straight and curly, double and single)? */
export function inQuotation(paragraph: string, pos: number): boolean {
    let double = false;
    let single = false;
    for (let i = 0; i < pos && i < paragraph.length; i++) {
        const c = paragraph[i];
        const prev = paragraph[i - 1];
        const next = paragraph[i + 1];
        if (c === '"') double = !double;
        else if (c === '“') double = true;
        else if (c === '”') double = false;
        else if (c === '‘') single = true;
        else if (c === '’' || c === "'") {
            const opens = c === "'" && (i === 0 || /[\s([{—–-]/.test(prev ?? '')) && (isLetter(next) || next === '—' || next === '–' || next === '"' || next === '“');
            if (opens) single = true;
            else if (single && !isLetter(next) && prev !== ' ') single = false;
        }
    }
    return double || single;
}

/** Is `pos` inside parentheses? */
export function inParentheses(paragraph: string, pos: number): boolean {
    let depth = 0;
    for (let i = 0; i < pos && i < paragraph.length; i++) {
        if (paragraph[i] === '(') depth++;
        else if (paragraph[i] === ')') depth = Math.max(0, depth - 1);
    }
    return depth > 0;
}

/** The lower-case words before `pos` in its sentence, nearest last. */
function wordsBefore(paragraph: string, pos: number, n: number): string[] {
    const head = paragraph.slice(0, pos);
    const sentence = head.slice(Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '), head.lastIndexOf('; ')) + 1);
    return (sentence.toLowerCase().match(/[\p{L}'’]+/gu) ?? []).slice(-n);
}

function wordsAfter(paragraph: string, pos: number, n: number): string[] {
    return (paragraph.slice(pos).toLowerCase().match(/[\p{L}'’]+/gu) ?? []).slice(0, n);
}

// ─── Filter words ───────────────────────────────────────────────────

/** Sensory verbs: a perception the reader could be given directly. */
const SENSORY = set('see sees saw seeing watch watches watched hear hears heard feel feels felt notice notices noticed smell smells smelled smelt taste tastes tasted');
/** Wondering and realising, which the rubric counts only before the thought itself. */
const QUESTION_WORDS = set('if whether what why how who where when');

function filterWords(i: RubricInput): RubricVerdict {
    if (inQuotation(i.paragraph, i.at)) return notUseful('IN_QUOTATION');
    const verb = i.matched.toLowerCase();
    const next = wordsAfter(i.paragraph, i.end, 3);
    if (SENSORY.has(verb)) {
        // "felt that", "felt as if": a belief, not a perception.
        if (/^fe/.test(verb) && (next[0] === 'that' || (next[0] === 'as' && (next[1] === 'if' || next[1] === 'though')))) return notUseful('FELT_AS_BELIEF');
        return useful('SENSORY_FILTER');
    }
    if (/^wonder/.test(verb)) return next.some((w) => QUESTION_WORDS.has(w)) ? useful('THOUGHT_FILTER') : notUseful('COGNITION');
    if (/^reali[sz]/.test(verb)) return useful('THOUGHT_FILTER');
    // Knowing, thinking and seeming are knowledge, belief and impression: nothing to give the reader directly.
    return notUseful('COGNITION');
}

// ─── Tense slips ────────────────────────────────────────────────────

/** Subordinators after which the present is generic or future ("if they are", "before I do", "till I hear"). */
const SUBORDINATORS = set('if when whenever unless till until before after once as because since lest');
/** Verbs of state and of telling: after "it", "they" or "you", a general statement; after "I" or "we", the narrator's present. */
const STATIVE = set(
    'am are is have has do does say says know knows think thinks want wants need needs like likes love loves hate hates seem seems see sees feel feels hear hears keep keeps find finds hold holds tell tells ask asks give gives get gets make makes take takes come comes go goes try tries leave leaves',
);
const SUBJECTS = set('i you he she it we they');
const TENSE_BRIDGES = set('suddenly then just finally slowly still also now barely only almost already always never often sometimes');

/** The commonest verbs of each tense: a paragraph holding more of the present's is a present-tense passage. */
const PRESENT_MARKERS = set('am is are has have does do says');
const PAST_MARKERS = set('was were had did said');

/** Is the finding in a passage written in the present on purpose (a journal, a letter, a generalisation)? */
function presentPassage(paragraph: string): boolean {
    const words = paragraph.toLowerCase().match(/[\p{L}'’]+/gu) ?? [];
    const present = words.filter((w) => PRESENT_MARKERS.has(w)).length;
    const past = words.filter((w) => PAST_MARKERS.has(w)).length;
    return present >= 2 && present > past;
}

function tenseSlip(i: RubricInput): RubricVerdict {
    if (inQuotation(i.paragraph, i.at)) return notUseful('IN_QUOTATION');
    if (presentPassage(i.paragraph)) return notUseful('PRESENT_PASSAGE');
    const verb = i.matched.toLowerCase().replace(/’/g, "'");
    // A contraction ("I'm", "they're") is the subject itself.
    if (verb.includes("'")) return i.person === 'first' ? notUseful('NARRATOR_PRESENT') : useful('TENSE_SLIP');
    const before = wordsBefore(i.paragraph, i.at, 4);
    let s = before.length - 1;
    if (s > 0 && TENSE_BRIDGES.has(before[s])) s--;
    const subject = before[s];
    if (!subject || !SUBJECTS.has(subject)) return useful('TENSE_SLIP');
    if (s > 0 && SUBORDINATORS.has(before[s - 1])) return notUseful('GENERIC_OR_FUTURE_CLAUSE');
    if ((subject === 'i' || subject === 'we') && STATIVE.has(verb)) return notUseful('NARRATOR_PRESENT');
    if ((subject === 'it' || subject === 'they' || subject === 'you') && STATIVE.has(verb)) return notUseful('GENERAL_STATEMENT');
    return useful('TENSE_SLIP');
}

// ─── Person slips ───────────────────────────────────────────────────

function personSlip(i: RubricInput): RubricVerdict {
    if (inQuotation(i.paragraph, i.at)) return notUseful('IN_QUOTATION');
    if (inParentheses(i.paragraph, i.at)) return notUseful('NARRATOR_ASIDE');
    return useful('PERSON_SLIP');
}

// ─── Intensifiers ───────────────────────────────────────────────────

/** After "very", a word that makes it a quantifier, an adjective's own sense or a reply ("very well", "very little"). */
const VERY_FIXED = set('well little few much many same thing things first last least most moment end beginning best worst next');
/** After "quite", a word that makes it a comparison or an idiom ("quite as", "quite a", "quite right"). */
const QUITE_FIXED = set('as so a an the right true enough sure well');
const NEGATORS = set("not no never nor n't hardly");
/** Before "very", a word that makes it the adjective ("the very edge", "my very feelings"). */
const DETERMINERS = set('the this that these those his her its their my your our');

function intensifier(i: RubricInput): RubricVerdict {
    if (inQuotation(i.paragraph, i.at)) return notUseful('IN_QUOTATION');
    const word = i.matched;
    if (word.length > 1 && word === word.toUpperCase()) return notUseful('DELIBERATE_EMPHASIS');
    const w = word.toLowerCase();
    const next = wordsAfter(i.paragraph, i.end, 1)[0] ?? '';
    const prev = wordsBefore(i.paragraph, i.at, 1)[0] ?? '';
    if (NEGATORS.has(prev) || prev.endsWith("n't")) return notUseful('LITOTES');
    if (w === 'very' && (VERY_FIXED.has(next) || DETERMINERS.has(prev))) return notUseful('FIXED_PHRASE');
    if (w === 'quite' && QUITE_FIXED.has(next)) return notUseful('FIXED_PHRASE');
    return useful('INTENSIFIER_DEFAULT');
}

// ─── Wordy phrases ──────────────────────────────────────────────────

/** Circumlocutions an editor cuts ("in order to" → "to"): the rubric's list. Every other phrase is idiom. */
export const CIRCUMLOCUTIONS: ReadonlySet<string> = new Set([
    'in order to',
    'in order that',
    'with the exception of',
    'of the fact that',
    'the fact that',
    'due to the fact that',
    'in spite of the fact that',
    'owing to the fact that',
    'in the course of',
    'by virtue of',
    'in the nature of',
    'adjacent to',
    'comply with',
    'for the purpose of',
    'in the event that',
    'at this point in time',
    'at the present time',
    'in the near future',
    'in a manner of speaking',
    'is able to',
    'are able to',
    'has the ability to',
    'in close proximity',
    'a great deal of',
    'take into consideration',
    'make a decision',
    'with regard to',
    'with reference to',
    'in regard to',
    'in relation to',
    'on account of',
    'prior to',
    'subsequent to',
]);

function wordy(i: RubricInput): RubricVerdict {
    if (inQuotation(i.paragraph, i.at)) return notUseful('IN_QUOTATION');
    const phrase = i.matched.toLowerCase().split(/\s+/).join(' ');
    return CIRCUMLOCUTIONS.has(phrase) ? useful('CIRCUMLOCUTION') : notUseful('IDIOM');
}

// ─── Clichés ────────────────────────────────────────────────────────

function cliche(i: RubricInput): RubricVerdict {
    if (inQuotation(i.paragraph, i.at)) return notUseful('IN_QUOTATION');
    // A short prepositional phrase ("on the nose", "on the wagon") is far more often literal than a stock figure.
    if (/^(on|in|at|by|off) the \p{L}+$/iu.test(i.matched.trim())) return notUseful('LITERAL_PHRASE');
    return useful('STOCK_PHRASE');
}

// ─── Repeated openers ───────────────────────────────────────────────

const FUNCTION_OPENERS = set('the a an and but or so then');

function repeatedOpener(i: RubricInput): RubricVerdict {
    return FUNCTION_OPENERS.has(i.matched.toLowerCase()) ? notUseful('FUNCTION_WORD') : useful('MONOTONY');
}

// ─── Overused words ─────────────────────────────────────────────────

/** Suffixes of a modifier (an adverb or a descriptive adjective): a word whose repetition a reader hears. */
const MODIFIER = /^\p{L}{3,}(?:ly|ful|ous|ive|less|ish|ible|able|esque)$/u;
/** -ly words that are not adverbs. */
const NOT_ADVERBS = set('only family early lily holy belly folly jelly ally rally bully hilly fly reply supply apply rely july italy');

/** Is `word` read as a modifier (by its suffix) rather than a topic noun? */
export function looksLikeModifier(word: string): boolean {
    const w = word.toLowerCase();
    return MODIFIER.test(w) && !NOT_ADVERBS.has(w);
}

function overused(i: RubricInput): RubricVerdict {
    const word = String(i.params.word ?? i.matched);
    if (/^\p{Lu}/u.test(i.matched) && i.at > 0 && !/[.!?"“‘']\s*$/u.test(i.paragraph.slice(0, i.at))) return notUseful('PROPER_NOUN');
    return looksLikeModifier(word) ? useful('OVERUSED_MODIFIER') : notUseful('TOPIC_WORD');
}

// ─── Similar names ──────────────────────────────────────────────────

function firstVowel(name: string): string {
    return /[aeiouy]/.exec(name.toLowerCase())?.[0] ?? '';
}

function similarNames(i: RubricInput): RubricVerdict {
    if (i.params.why === 'SOUNDS_ALIKE' && firstVowel(String(i.params.name)) !== firstVowel(String(i.params.other))) return notUseful('NOT_ALIKE_TO_A_READER');
    return useful('CONFUSABLE_NAMES');
}

// ─── Spelling, the author's words, tag punctuation ───────────────────

function spelling(i: RubricInput): RubricVerdict {
    const before = i.paragraph.slice(0, i.at);
    if (/^\p{Lu}/u.test(i.matched) && i.at > 0 && !/[.!?"“‘'—]\s*$/u.test(before)) return notUseful('PROPER_NOUN');
    return useful('OTHER_VARIETY');
}

const SPEECH_VERBS = set('said says say asked asks ask replied replies answered answers cried cries called calls shouted whispered murmured muttered added continued began went observed exclaimed returned remarked repeated');

function tagPunctuation(i: RubricInput): RubricVerdict {
    const next = wordsAfter(i.paragraph, i.end, 3);
    return next.some((w) => SPEECH_VERBS.has(w)) ? useful('TAG_PUNCTUATION') : notUseful('NOT_A_SPEECH_TAG');
}

// ─── Inclusive language ─────────────────────────────────────────────

/**
 * The terms the rubric counts as worth an inclusive-language note in narration: slurs and loaded words for a race,
 * people or disability, and the generic masculine for humanity. Every other word the packages flag — a character's
 * sex, family relation or title ("man", "mother", "Mrs."), the words they call condescending in teaching material
 * ("just", "of course"), ordinary words with a second sense ("hang", "barren", "special", "master") — is ordinary
 * fiction, and the default is NOT useful.
 */
export const LOADED_TERMS: ReadonlySet<string> = new Set([
    'mankind', 'manmade', 'man-made', 'manpower', 'manhours', 'manhour',
    'halfbreed', 'half-breed', 'half-breeds', 'negro', 'negroes', 'oriental', 'orientals', 'eskimo', 'eskimos', 'japs', 'redskin', 'redskins',
    'savages', 'gyp', 'gypped', 'gimp', 'cretin', 'cretins', 'retard', 'retards', 'spaz', 'spastic', 'mongoloid', 'wacko', 'schizo',
    'deaf-mute', 'deafmute', 'imbecile', 'imbeciles',
]);

function inclusive(i: RubricInput): RubricVerdict {
    if (inQuotation(i.paragraph, i.at)) return notUseful('IN_QUOTATION');
    const w = i.matched.toLowerCase().replace(/['’]s$/, '');
    return LOADED_TERMS.has(w) ? useful('LOADED_TERM') : notUseful('ORDINARY_IN_FICTION');
}

/** The rubric's label for one finding (deterministic; every rule answered). */
export function rubricLabel(i: RubricInput): RubricVerdict {
    switch (i.ruleId) {
        case 'filter-words':
            return filterWords(i);
        case 'tense-slip':
            return tenseSlip(i);
        case 'person-slip':
            return personSlip(i);
        case 'intensifiers':
            return intensifier(i);
        case 'wordy':
            return wordy(i);
        case 'cliches':
            return cliche(i);
        case 'repeated-openers':
            return repeatedOpener(i);
        case 'overused-words':
            return overused(i);
        case 'similar-names':
            return similarNames(i);
        case 'spelling-variant':
            return spelling(i);
        case 'banned-words':
            return useful('AUTHOR_LIST');
        case 'dialogue-tag-punctuation':
            return tagPunctuation(i);
        case 'inclusive-language':
            return inclusive(i);
        case 'repeated-words':
            // "had had", "that that": English allows a few doubles.
            return /^(had|that|is|do)$/i.test(i.matched) ? notUseful('GRAMMATICAL_DOUBLE') : useful('SLIP_OF_THE_KEYS');
    }
}
