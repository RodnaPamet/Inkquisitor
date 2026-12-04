/**
 * The ORIGINAL rules (Phase 5.2, D34): written for this product, every word
 * list included. Each is conservative on purpose, and each was RETUNED in
 * 5.H-b (roadmap 5.H item 3) against 500 findings sampled over public-domain
 * novels and labelled by the usefulness rubric
 * (docs/prose-check-usefulness-rubric.md): each comment says where the rule
 * stops and why. Pure functions of a `RuleContext`.
 */
import { STOP_WORDS, createAnalyzer } from '@/lib/search/analyse';
import { RangeSet } from '../dialogue';
import { firstNameOf, similarNamePairs } from '../similar-names';
import { inCaseOf, variantFor } from '../spelling-variants';
import type { Word } from '../segments';
import type { FindingDraft, RuleContext } from './types';

const set = (words: string): ReadonlySet<string> => new Set(words.split(' ').filter(Boolean));

/** Subject pronouns a filter verb or a tense slip follows. */
const SUBJECT_PRONOUNS = set('i you he she it we they');

/**
 * Is `surface` a subject the narration's filter verbs and tense are held to? "you" counts only for a
 * second-person sheet: anywhere else it is the generic "you" ("the kind of cold you feel in your teeth"),
 * whose present tense is the narrator's aside, not a slip, and whose verb filters nothing.
 */
function isSubjectPronoun(surface: string, ctx: RuleContext): boolean {
    return SUBJECT_PRONOUNS.has(surface) && (surface !== 'you' || ctx.sheet.person === 'second');
}
/** One word that may stand between a subject and its verb ("she could see", "he suddenly felt"). */
const BRIDGES = set('could would suddenly then just finally slowly still also now barely only almost already distinctly clearly');
/** The bridges a tense slip may cross: adverbs only (after a modal, "could see" is the past's own form). */
const TENSE_BRIDGES = set('suddenly then just finally slowly still also now barely only almost already always never often sometimes');

// ─── Filter words ───────────────────────────────────────────────────

/**
 * Verbs that put a perceiving mind between the reader and the thing perceived
 * ("she saw the door open" for "the door opened"). FLAGGED ONLY RIGHT AFTER A
 * SUBJECT — a pronoun or a character's first name, with at most one bridging
 * word — so "the saw", "a feel for it" and "what he knew best was" reasons stay
 * quiet, and only in narration (a character may say "I saw him").
 *
 * 5.H-b: SENSES ONLY, and two verbs of thought only before the thought itself.
 * Knowing, thinking and seeming ("he knew nothing", "what we thought of it",
 * "it seemed to me") are knowledge, belief and impression: nothing the reader
 * could be given directly, and the sample found them not useful far more often
 * than not. "Felt that" and "felt as if" are a belief, not a feeling. "Wondered"
 * counts only before a question word ("wondered if he would come"), "realised"
 * before what was realised.
 */
const FILTER_VERBS = set('see sees saw seeing watch watches watched hear hears heard feel feels felt notice notices noticed smell smells smelled smelt taste tastes tasted');
const THOUGHT_VERBS = set('wonder wonders wondered realise realises realised realize realizes realized');
const QUESTION_WORDS = set('if whether what why how who where when');
const FEEL_FORMS = set('feel feels felt');

/** Is the word at `pos` placed as a speech or thought tag: right after a comma, a closing mark or a dash? */
function isTagPosition(text: string, pos: number): boolean {
    let i = pos - 1;
    while (i >= 0 && text[i] === ' ') i--;
    return i >= 0 && /[,”"’'»›—–]/.test(text[i]);
}

export function filterWords(ctx: RuleContext): FindingDraft[] {
    const names = new Set(ctx.characters.map((c) => firstNameOf(c.name)).filter((n) => n.length > 1));
    const out: FindingDraft[] = [];
    const words = ctx.seg.words;
    for (let i = 1; i < words.length; i++) {
        ctx.work.ops++;
        const w = words[i];
        if ((!FILTER_VERBS.has(w.surface) && !THOUGHT_VERBS.has(w.surface)) || w.speech) continue;
        const next = words[i + 1];
        const after = next && next.sentence === w.sentence ? next.surface : '';
        // "felt that", "felt as if": a belief. "wondered" before anything but a question word: not the thought itself.
        if (FEEL_FORMS.has(w.surface) && (after === 'that' || (after === 'as' && (words[i + 2]?.surface === 'if' || words[i + 2]?.surface === 'though')))) continue;
        if (w.surface.startsWith('wonder') && !QUESTION_WORDS.has(after)) continue;
        let s = i - 1;
        if (BRIDGES.has(words[s].surface) && s > 0 && words[s].sentence === w.sentence) s--;
        const subject = words[s];
        if (subject.sentence !== w.sentence || subject.speech) continue;
        // A tag after speech or a thought (", she thought", "” he heard") reports the words, it does not filter a perception.
        if (isTagPosition(ctx.text, subject.start)) continue;
        const isSubject = isSubjectPronoun(subject.surface, ctx) || (names.has(subject.surface) && /^\p{Lu}/u.test(subject.raw));
        if (!isSubject) continue;
        out.push({ ruleId: 'filter-words', start: w.start, end: w.end, params: { word: w.raw } });
    }
    return out;
}

// ─── Overused words ─────────────────────────────────────────────────

/** A scene shorter than this is not compared with the book (its counts are noise). */
export const OVERUSED_MIN_SCENE_WORDS = 300;
/** The book must hold at least this many words, and twice the scene's, to be a baseline. */
export const OVERUSED_MIN_BOOK_WORDS = 2_000;
/** A word must occur at least this often in the scene. */
export const OVERUSED_MIN_COUNT = 4;
/** …at this many times its rate per 10,000 words in the book. */
export const OVERUSED_RATIO = 3;
/** At most this many overused words a scene, the most overused first. */
export const OVERUSED_PER_SCENE_MAX = 5;

/**
 * 5.H-b: a MODIFIER, read by its suffix (an -ly adverb, a descriptive adjective in -ful, -ous, -ive, -less, -ish, -ible,
 * -able, -esque): the words whose repetition a reader hears as a tic ("laughingly", "massive"). A topic noun repeated
 * in the scene about it ("the stick", "the window", "the horses") is how prose names its subject, and the sample found
 * nearly every such note not useful.
 */
const MODIFIER_SUFFIX = /^\p{L}{3,}(?:ly|ful|ous|ive|less|ish|ible|able|esque)$/u;
const NOT_MODIFIERS = set('only family early lily holy belly folly jelly ally rally bully hilly fly reply supply apply rely july italy table cable fable stable able');

export function isModifierWord(surface: string): boolean {
    return MODIFIER_SUFFIX.test(surface) && !NOT_MODIFIERS.has(surface);
}

/** A content word: four letters or more, not a function word, not a number. */
export function isContentWord(w: Pick<Word, 'surface'>): boolean {
    return w.surface.length >= 4 && !STOP_WORDS.has(w.surface) && !/^\p{N}+$/u.test(w.surface);
}

export function overusedWords(ctx: RuleContext): FindingDraft[] {
    const b = ctx.baseline;
    const words = ctx.seg.words;
    if (!b || words.length < OVERUSED_MIN_SCENE_WORDS || b.totalWords < Math.max(OVERUSED_MIN_BOOK_WORDS, 2 * words.length)) return [];
    const names = new Set(ctx.characters.flatMap((c) => c.name.split(/\s+/).map((p) => firstNameOf(p))));
    const counts = new Map<string, { count: number; first: Word }>();
    for (const w of words) {
        ctx.work.ops++;
        // A capitalised word inside a sentence is a name ("English", "Blandly"), counted as a name's word never is.
        const name = /^\p{Lu}/u.test(w.raw) && ctx.seg.sentences[w.sentence]?.firstWord !== w.index;
        if (!isContentWord(w) || names.has(w.surface) || name || !isModifierWord(w.surface)) continue;
        const c = counts.get(w.stem);
        if (c) c.count++;
        else counts.set(w.stem, { count: 1, first: w });
    }
    const hits: Array<{ ratio: number; count: number; first: Word; sceneRate: number; bookRate: number }> = [];
    for (const [stem, { count, first }] of counts) {
        if (count < OVERUSED_MIN_COUNT) continue;
        // The book holds the scene, so its count is at least the scene's; a stem past the kept list counts at most `minKept` (assumed: fewer notes, never more).
        const bookCount = Math.max(count, b.counts[stem] ?? b.minKept);
        const sceneRate = (count / words.length) * 10_000;
        const bookRate = (bookCount / b.totalWords) * 10_000;
        const ratio = sceneRate / bookRate;
        if (ratio >= OVERUSED_RATIO) hits.push({ ratio, count, first, sceneRate, bookRate });
    }
    hits.sort((x, y) => y.ratio - x.ratio || x.first.start - y.first.start);
    return hits.slice(0, OVERUSED_PER_SCENE_MAX).map((h) => ({
        ruleId: 'overused-words' as const,
        start: h.first.start,
        end: h.first.end,
        params: { word: h.first.raw.toLowerCase(), count: h.count, sceneRate: Math.round(h.sceneRate), bookRate: Math.round(h.bookRate * 10) / 10 },
    }));
}

// ─── Repeated openers ───────────────────────────────────────────────

/** Consecutive narration sentences opening with the same word before a note (the third). */
export const OPENER_RUN = 3;

/** 5.H-b: an article or a conjunction opening three sentences ("The visit… The ladies… The house…") is not heard as a run. */
const FUNCTION_OPENERS = set('the a an and but or so then');

/** Three narration sentences in a row opening with the same word: one note at the third, however long the run. A sentence that opens in speech breaks the run. */
export function repeatedOpeners(ctx: RuleContext): FindingDraft[] {
    const out: FindingDraft[] = [];
    let opener = '';
    let run = 0;
    for (const s of ctx.seg.sentences) {
        ctx.work.ops++;
        const first = s.firstWord >= 0 ? ctx.seg.words[s.firstWord] : null;
        if (!first || first.speech || first.start - s.start > 2) {
            opener = '';
            run = 0;
            continue;
        }
        if (first.surface === opener) run++;
        else {
            opener = first.surface;
            run = 1;
        }
        if (run === OPENER_RUN && !FUNCTION_OPENERS.has(first.surface)) out.push({ ruleId: 'repeated-openers', start: first.start, end: first.end, params: { word: first.raw, count: OPENER_RUN } });
    }
    return out;
}

// ─── Similar character names ────────────────────────────────────────

/** Two characters whose names look or sound alike, BOTH named in this scene: one note at the later one's first appearance. */
export function similarNames(ctx: RuleContext): FindingDraft[] {
    if (ctx.characters.length < 2) return [];
    const firstAt = new Map<string, Word>();
    for (const w of ctx.seg.words) {
        ctx.work.ops++;
        if (!firstAt.has(w.surface) && /^\p{Lu}/u.test(w.raw)) firstAt.set(w.surface, w);
    }
    const out: FindingDraft[] = [];
    for (const pair of similarNamePairs(ctx.characters)) {
        ctx.work.ops++;
        const a = firstAt.get(firstNameOf(pair.a.name));
        const b = firstAt.get(firstNameOf(pair.b.name));
        if (!a || !b || pair.why === 'SAME_FIRST_NAME') continue;
        const later = a.start > b.start ? a : b;
        const earlier = later === a ? b : a;
        out.push({ ruleId: 'similar-names', start: later.start, end: later.end, params: { name: later.raw, other: earlier.raw, why: pair.why } });
    }
    return out;
}

// ─── Tense slips ────────────────────────────────────────────────────

const PRESENT_AFTER_SINGULAR = set(
    'is has does says goes comes looks turns walks knows thinks wants takes sees feels seems gets makes stands sits runs tells asks gives hears keeps leaves finds holds opens smiles nods shakes steps reaches pulls pushes watches waits tries needs likes loves hates laughs sighs whispers shouts starts stops',
);
const PRESENT_AFTER_OTHERS = set(
    'am are have do say go come look turn walk know think want take see feel seem get make stand sit run tell ask give hear keep leave find hold open smile nod shake step reach pull push watch wait try need like love hate laugh sigh whisper shout start stop',
);
/** Contractions that are present tense whatever follows ("she's" is left alone: it may be "she has" in a past perfect). */
const PRESENT_CONTRACTIONS = set("i'm you're we're they're");
const PAST_FORMS = set(
    'was were had did said went came looked turned walked knew thought wanted took saw felt seemed got made stood sat ran told asked gave heard kept left found held opened smiled nodded shook stepped reached pulled pushed watched waited tried needed liked loved hated laughed sighed whispered shouted started stopped',
);
const SINGULAR_THIRD = set('he she it');
/**
 * 5.H-b: three kinds of present the sample found were never slips. After a SUBORDINATOR the present is generic or
 * future ("if they are cut out", "before I do", "till I hear"). After "I" or "we", a verb of state or of telling is the
 * NARRATOR'S present ("I am afraid it was roughly done", "as I have said", "I know not what"). After "it", "they" or
 * "you", it is a GENERAL STATEMENT ("it is a truth universally acknowledged", "they say"). An action verb ("I walk",
 * "it opens") after any subject, and every listed verb after "he" or "she", is still held to the sheet's tense.
 */
const SUBORDINATORS = set('if when whenever unless till until before after once as because since lest');
const STATIVE = set(
    'am are is have has do does say says know knows think thinks want wants need needs like likes love loves hate hates seem seems see sees feel feels hear hears keep keeps find finds hold holds tell tells ask asks give gives get gets make makes take takes come comes go goes try tries leave leaves',
);
const NARRATOR_SUBJECTS = set('i we');
/** Auxiliaries before a subject: the verb after "did they", "could she", "would he" is an infinitive. */
const AUXILIARIES = set("did didn't do don't does doesn't could couldn't would wouldn't should shouldn't might mightn't must mustn't can can't cannot will won't shall shan't may");
const GENERAL_SUBJECTS = set('it they you');
/**
 * 5.H-b: a PASSAGE in the other tense is not a slip. A journal entry, a letter quoted without marks or a
 * generalisation is written in the present on purpose ("I am beginning to feel this nocturnal existence…", "He has no
 * pension, Livesey"): a paragraph whose narration holds more of the other tense's commonest verbs than of the sheet's
 * (and at least `PASSAGE_MIN` of them) is read as such a passage, and nothing in it is called a slip.
 */
const PRESENT_MARKERS = set('am is are has have does do says');
const PAST_MARKERS = set('was were had did said');
const PASSAGE_MIN = 2;

/** For each word, whether its paragraph's narration is a passage in the other tense than `tense`. */
function otherTensePassages(ctx: RuleContext, tense: 'past' | 'present'): Set<number> {
    const words = ctx.seg.words;
    const out = new Set<number>();
    let lineStart = 0;
    let i = 0;
    while (i < words.length) {
        const lineEndAt = ctx.text.indexOf('\n', words[i].start);
        const lineEnd = lineEndAt === -1 ? ctx.text.length : lineEndAt;
        let present = 0;
        let past = 0;
        let j = i;
        for (; j < words.length && words[j].start < lineEnd; j++) {
            ctx.work.ops++;
            const w = words[j];
            if (w.speech || w.italic) continue;
            if (PRESENT_MARKERS.has(w.surface)) present++;
            else if (PAST_MARKERS.has(w.surface)) past++;
        }
        const [other, own] = tense === 'past' ? [present, past] : [past, present];
        if (other >= PASSAGE_MIN && other > own) for (let k = i; k < j; k++) out.add(k);
        lineStart = lineEnd + 1;
        i = j;
    }
    void lineStart;
    return out;
}

/**
 * A narration verb in the other tense right after a subject pronoun (one
 * adverb may stand between), against the sheet's tense: "she walks" in a past
 * narration, "he said" in a present one. Closed verb lists, so an unlisted
 * verb is never flagged; speech and italic runs (thought, emphasis) are never
 * read. It cannot tell a flashback's past from a slip: a note, dismissable,
 * never an edit. Since 5.H-b a first-person sheet is not checked at all, and
 * the present after a subordinator, of a general statement and of a passage
 * written in the other tense is no slip (the comments at the lists above).
 */
export function tenseSlips(ctx: RuleContext): FindingDraft[] {
    const tense = ctx.sheet.tense;
    // 5.H-b: FIRST-PERSON narration is not read. Its narrator speaks from a present of their own — the frame, the
    // journal, the aside ("I am afraid it was roughly done", "he has a fearful hold upon me", "I turn to my diary") —
    // and over the usefulness corpus every note the check raised in a first-person book was that present, never a slip.
    if (!tense || ctx.sheet.person === 'first') return [];
    const out: FindingDraft[] = [];
    const words = ctx.seg.words;
    const passages = otherTensePassages(ctx, tense);
    for (let i = 0; i < words.length; i++) {
        ctx.work.ops++;
        const w = words[i];
        if (w.speech || w.italic || passages.has(i)) continue;
        const contraction = w.raw.toLowerCase().replace(/’/g, "'");
        if (tense === 'past' && PRESENT_CONTRACTIONS.has(contraction) && (contraction !== "you're" || ctx.sheet.person === 'second')) {
            out.push({ ruleId: 'tense-slip', start: w.start, end: w.end, params: { word: w.raw, expected: tense } });
            continue;
        }
        if (i === 0) continue;
        let s = i - 1;
        if (TENSE_BRIDGES.has(words[s].surface) && s > 0 && words[s].sentence === w.sentence) s--;
        const subject = words[s];
        if (subject.sentence !== w.sentence || !isSubjectPronoun(subject.surface, ctx) || subject.speech || subject.italic) continue;
        const before = words[s - 1];
        if (before && before.sentence === w.sentence && SUBORDINATORS.has(before.surface)) continue;
        // 5.H-b review: after an auxiliary and its subject ("did they walk", "could she see") the verb is an infinitive,
        // its tense the auxiliary's — an inverted past ("Did they walk by the beach…, it was…") is no slip.
        if (before && before.sentence === w.sentence && AUXILIARIES.has(before.surface.replace(/’/g, "'"))) continue;
        // In a second-person narration "you" is the protagonist, held like "he" or "she", never a general statement.
        const general = GENERAL_SUBJECTS.has(subject.surface) && !(subject.surface === 'you' && ctx.sheet.person === 'second');
        if ((NARRATOR_SUBJECTS.has(subject.surface) || general) && STATIVE.has(w.surface)) continue;
        const slip =
            tense === 'past'
                ? SINGULAR_THIRD.has(subject.surface)
                    ? PRESENT_AFTER_SINGULAR.has(w.surface)
                    : PRESENT_AFTER_OTHERS.has(w.surface)
                : PAST_FORMS.has(w.surface);
        if (slip) out.push({ ruleId: 'tense-slip', start: w.start, end: w.end, params: { word: w.raw, expected: tense } });
    }
    return out;
}

// ─── Person slips ───────────────────────────────────────────────────

/** Parenthesised stretches, one paragraph at a time (an unclosed one runs to its paragraph's end). */
function parenthesised(text: string): RangeSet {
    const out: Array<{ start: number; end: number }> = [];
    let open = -1;
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '(') {
            if (depth === 0) open = i;
            depth++;
        } else if (c === ')' && depth > 0) {
            depth--;
            if (depth === 0) out.push({ start: open, end: i + 1 });
        } else if (c === '\n' && depth > 0) {
            out.push({ start: open, end: i });
            depth = 0;
        }
    }
    if (depth > 0) out.push({ start: open, end: text.length });
    return new RangeSet(out);
}

/** First-person singular words (not "mine": a mine is a pit). */
const FIRST_PERSON = set('i me my myself');

/**
 * A first-person word in the narration of a THIRD-person sheet. Only third
 * person is checked: in first- or second-person narration every other person
 * is normal ("I saw her", "you see it"). Speech and italic runs are never read;
 * a capital "I" right after a capitalised word inside a sentence is a numeral
 * ("Henry I") and stays quiet. 5.H-b: inside parentheses it is the narrator's
 * own aside ("(as you might like to try the thing yourself, I will tell you)"),
 * a convention, not a slip.
 */
export function personSlips(ctx: RuleContext): FindingDraft[] {
    const person = ctx.sheet.person;
    if (person !== 'third_limited' && person !== 'third_omniscient') return [];
    const out: FindingDraft[] = [];
    const words = ctx.seg.words;
    const asides = parenthesised(ctx.text);
    for (let i = 0; i < words.length; i++) {
        ctx.work.ops++;
        const w = words[i];
        if (w.speech || w.italic || !FIRST_PERSON.has(w.surface) || asides.overlaps(w.start, w.end)) continue;
        if (w.raw === 'I' && i > 0) {
            const prev = words[i - 1];
            const sentenceStart = ctx.seg.sentences[w.sentence]?.firstWord === prev.index;
            if (prev.sentence === w.sentence && /^\p{Lu}/u.test(prev.raw) && !sentenceStart && w.start - prev.end <= 1) continue;
        }
        out.push({ ruleId: 'person-slip', start: w.start, end: w.end, params: { word: w.raw, expected: person } });
    }
    return out;
}

// ─── Banned words and the author's swaps ────────────────────────────

/** Index of words by surface, for phrase look-ups. */
function bySurface(words: readonly Word[]): Map<string, number[]> {
    const m = new Map<string, number[]>();
    for (const w of words) {
        const l = m.get(w.surface);
        if (l) l.push(w.index);
        else m.set(w.surface, [w.index]);
    }
    return m;
}

/**
 * The style sheet's avoided words and phrases, and its swaps (a swap offers
 * its replacement, in the case of the word it replaces, for the author to
 * accept). Matched as whole words in sequence, case and accents folded; a word
 * carrying a possessive is matched but offered no replacement.
 */
export function bannedWords(ctx: RuleContext): FindingDraft[] {
    const items: Array<{ phrase: string; to: string | null }> = [...ctx.sheet.banned.map((p) => ({ phrase: p, to: null })), ...ctx.sheet.swaps.map((s) => ({ phrase: s.from, to: s.to }))];
    if (items.length === 0) return [];
    const words = ctx.seg.words;
    const index = bySurface(words);
    const analyzer = createAnalyzer('en');
    const out: FindingDraft[] = [];
    for (const item of items) {
        // The item cut into words by the same word rules as the scene ("well-known" is two words there, so it is two here).
        const parts = analyzer.tokenise(item.phrase).map((t) => t.surface);
        if (parts.length === 0) continue;
        for (const i of index.get(parts[0]) ?? []) {
            ctx.work.ops++;
            let ok = true;
            for (let k = 1; k < parts.length; k++) {
                const w = words[i + k];
                if (!w || w.surface !== parts[k] || w.sentence !== words[i].sentence) {
                    ok = false;
                    break;
                }
            }
            if (!ok) continue;
            const first = words[i];
            const last = words[i + parts.length - 1];
            const span = ctx.text.slice(first.start, last.end);
            const plain = !/['’]/.test(last.raw);
            const suggestion = item.to !== null && plain ? { start: first.start, end: last.end, replacement: inCaseOf(span, item.to) } : undefined;
            out.push({ ruleId: 'banned-words', start: first.start, end: last.end, params: item.to !== null ? { word: span, replacement: item.to } : { word: span }, ...(suggestion ? { suggestion } : {}) });
        }
    }
    return out;
}

// ─── Spelling variants ──────────────────────────────────────────────

/** A word spelt in the other variety than the sheet's, with its preferred form offered (case kept). */
export function spellingVariants(ctx: RuleContext): FindingDraft[] {
    const spelling = ctx.sheet.spelling;
    if (!spelling) return [];
    const out: FindingDraft[] = [];
    for (const w of ctx.seg.words) {
        ctx.work.ops++;
        if (/['’]/.test(w.raw)) continue;
        // 5.H-b: a capitalised word inside a sentence is a name ("Center Street"), spelt as its owner spells it.
        if (/^\p{Lu}/u.test(w.raw) && ctx.seg.sentences[w.sentence]?.firstWord !== w.index) continue;
        const hit = variantFor(w.raw.toLowerCase(), spelling);
        if (!hit) continue;
        out.push({ ruleId: 'spelling-variant', start: w.start, end: w.end, params: { word: w.raw, preferred: inCaseOf(w.raw, hit.preferred), spelling }, suggestion: { start: w.start, end: w.end, replacement: inCaseOf(w.raw, hit.preferred) } });
    }
    return out;
}

// ─── Punctuation before a speech tag ────────────────────────────────

const CLOSING_MARKS = new Set(['”', '"', '’', "'", '»', '›']);

/** Verbs that make the words after a closing mark a speech TAG ("she said", "asked Holmes"). */
const SPEECH_TAG_VERBS = set(
    'said says say asked asks ask replied replies answered answers cried cries called calls shouted shouts whispered whispers murmured murmurs muttered mutters added adds continued continues began begins went observed observes exclaimed exclaims returned remarked remarks repeated repeats',
);

/**
 * The comma before a speech tag on the wrong side of the closing mark, against
 * the sheet: inside (`"Yes," she said`) flags `"Yes", she said`; outside flags
 * the reverse. Only with explicit speech marks (dash speech has no closing
 * mark). A note: moving punctuation is the author's edit.
 *
 * WHAT IS A TAG (5.H-b). A lower-case word after the mark, and a speech verb
 * within three words ("she said", "said the Dormouse"). Without a speech verb
 * the quotation is not speech tagged ("labelled 'ORANGE MARMALADE', but…": a
 * label, punctuated as its writer chose), and the sample found those notes not
 * useful. A CAPITALISED tag ("'Fine', I said", "'Fine', Wren said") is still
 * not read (issue #73 item 2): the 500-finding sample held no such case either
 * way, so nothing supported widening it.
 */
export function dialogueTagPunctuation(ctx: RuleContext, speech: ReadonlyArray<{ start: number; end: number }>): FindingDraft[] {
    const rule = ctx.sheet.tagPunctuation;
    const marks = ctx.sheet.quoteMarks;
    if (!rule || marks === null || marks === 'dash' || marks === 'none') return [];
    const t = ctx.text;
    const out: FindingDraft[] = [];
    /** The (at most four) words starting at `i` on its line. */
    const wordsFrom = (i: number): string[] => {
        const lineEnd = t.indexOf('\n', i);
        return t.slice(i, Math.min(lineEnd === -1 ? t.length : lineEnd, i + 80)).match(/[\p{L}'’]+/gu)?.slice(0, 4) ?? [];
    };
    /** A tag starts at `i`: a lower-case word, and a speech verb within three words. */
    const tagAt = (i: number): boolean => {
        let j = i;
        while (t[j] === ' ') j++;
        const ws = wordsFrom(j);
        return ws.length > 0 && /^\p{Ll}/u.test(ws[0]) && ws.slice(0, 3).some((w) => SPEECH_TAG_VERBS.has(w.toLowerCase()));
    };
    for (const r of speech) {
        ctx.work.ops++;
        const close = r.end - 1;
        if (!CLOSING_MARKS.has(t[close]) || close <= r.start) continue;
        if (rule === 'inside' && t[r.end] === ',' && /[\p{L}\p{N}]/u.test(t[close - 1]) && tagAt(r.end + 1)) {
            out.push({ ruleId: 'dialogue-tag-punctuation', start: close, end: r.end + 1, params: { expected: 'inside' } });
        } else if (rule === 'outside' && t[close - 1] === ',' && t[r.end] === ' ' && tagAt(r.end)) {
            out.push({ ruleId: 'dialogue-tag-punctuation', start: close - 1, end: r.end, params: { expected: 'outside' } });
        }
    }
    return out;
}
