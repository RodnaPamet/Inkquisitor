/**
 * The PORTED rules (Phase 5.2, D34): checks run by MIT-licensed packages,
 * credited in NOTICE, each narrowed for fiction. Server-only — the packages
 * load only in the worker (and the unit tests), never in a browser bundle.
 *
 *   write-good (btford)       intensifiers (its "weasel" check, kept only for
 *                             the intensifiers in `INTENSIFIERS`, each offered a
 *                             deletion), wordy phrases ("too wordy", MULTI-word
 *                             phrases only: its single words — "however",
 *                             "purchase", "depart" — are ordinary fiction),
 *                             clichés
 *   retext (wooorm)           repeated words ("the the"), offered the deletion
 *                             of the repeat, through retext-english's parser
 *   alex's rules (wooorm)     the inclusive-language check: retext-equality and
 *                             retext-profanities, the two retext plugins the
 *                             alex package is built from. The alex package
 *                             itself is a command-line wrapper whose own
 *                             dependencies fail the audit gate (moderate, its
 *                             CLI's glob and minimatch); its rules are these
 *                             two plugins, run with alex's profanity filter at
 *                             "likely" only. OFF by default, NARRATION only
 *                             (D34 item 2), and since 5.H-b it keeps only the
 *                             slurs and loaded terms in `LOADED_TERMS` (never a
 *                             pronoun, a relation such as "wife" or "husband",
 *                             or a title: in fiction those are characters).
 *
 * None of them ever offers wording of its own: an alternative a package lists
 * is not shown (D34 item 4 allows only deletions, the author's own swaps and
 * spelling variants).
 */
import { retext } from 'retext';
import retextEnglish from 'retext-english';
import retextEquality from 'retext-equality';
import retextProfanities from 'retext-profanities';
import retextRepeatedWords from 'retext-repeated-words';
import writeGood from 'write-good';
import type { Word } from '../segments';
import type { DraftSuggestion, FindingDraft, RuleContext } from './types';

const set = (words: string): ReadonlySet<string> => new Set(words.split(' ').filter(Boolean));

/** The intensifiers kept from write-good's weasel words: words that only turn a following word up. */
export const INTENSIFIERS = set('very extremely quite fairly completely exceedingly remarkably');

/**
 * 5.H-b: where an intensifier is not one. After a negation it is understatement ("not very pleasant", "never quite
 * knew"); after a determiner "very" is the adjective ("the very edge", "my very feelings"); before a quantifier or in a
 * reply it is idiom ("very little", "very well", "very much as we had left him"); "quite" before a comparison or an
 * article is "quite as safe", "quite a crowd"; written in capitals it is the author's own emphasis.
 */
const NEGATORS = set("not no never nor hardly");
const DETERMINERS = set('the this that these those his her its their my your our');
const VERY_IDIOMS = set('well little few much many same thing things first last least most moment end beginning best worst next');
const QUITE_IDIOMS = set('as so a an the right true enough sure well');

function intensifierIsIdiom(ctx: RuleContext, w: Word): boolean {
    if (w.raw.length > 1 && w.raw === w.raw.toUpperCase()) return true;
    const prev = ctx.seg.words[w.index - 1];
    const next = ctx.seg.words[w.index + 1];
    const prevWord = prev && prev.sentence === w.sentence ? prev.surface : '';
    const nextWord = next && next.sentence === w.sentence ? next.surface : '';
    if (NEGATORS.has(prevWord) || /n['’]t$/.test(prevWord)) return true;
    if (w.surface === 'very' && (DETERMINERS.has(prevWord) || VERY_IDIOMS.has(nextWord))) return true;
    if (w.surface === 'quite' && QUITE_IDIOMS.has(nextWord)) return true;
    return false;
}

/**
 * Multi-word phrases of write-good's wordy list that are ordinary narration ("It was dark."). 5.H-b: the idioms the
 * usefulness sample found flagged and not useful — "as to", "as yet", "of late", "in the midst of", "on the other
 * hand"… — are ordinary prose too: a novel's register, not a circumlocution an editor cuts.
 */
const WORDY_ALLOWED: ReadonlySet<string> = new Set([
    'it is',
    'it was',
    'all of',
    'in between',
    'in addition',
    'outside of',
    'not many',
    'not often',
    'not unless',
    'the month of',
    'as to',
    'as yet',
    'of late',
    'in the midst of',
    'that which',
    'on the contrary',
    'on the other hand',
    'a number of',
    'similar to',
    'for the most part',
    'in need of',
    'in the event of',
    'there is',
    'there are',
    'some of',
    'each of',
    'one of',
]);

function wordyAllowed(phrase: string): boolean {
    return WORDY_ALLOWED.has(phrase.toLowerCase().split(/\s+/).join(' '));
}

/** The first word starting at or after `pos`, by binary search over the words. */
function wordAt(words: readonly Word[], pos: number): Word | null {
    let lo = 0;
    let hi = words.length - 1;
    let found: Word | null = null;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (words[mid].start >= pos) {
            found = words[mid];
            hi = mid - 1;
        } else lo = mid + 1;
    }
    return found;
}

/** The deletion of an intensifier and the space after it, re-capitalising the next word when the intensifier opened a sentence. */
function intensifierDeletion(ctx: RuleContext, w: Word): DraftSuggestion | undefined {
    const next = ctx.seg.words[w.index + 1];
    const between = next ? ctx.text.slice(w.end, next.start) : '';
    if (!next || next.sentence !== w.sentence || between.length === 0 || between.trim() !== '' || !/^\p{L}/u.test(next.raw)) return undefined;
    const opensSentence = ctx.seg.sentences[w.sentence]?.firstWord === w.index;
    if (opensSentence && /^\p{Lu}/u.test(w.raw)) {
        return { start: w.start, end: next.start + 1, replacement: next.raw.charAt(0).toUpperCase() };
    }
    return { start: w.start, end: next.start, replacement: '' };
}

/** A cliché of three words, a preposition, "the" and a noun: read literally far more often than as a figure. */
const LITERAL_PRONE = /^(?:on|in|at|by|off) the [\p{L}-]+$/iu;

export function writeGoodRules(ctx: RuleContext): FindingDraft[] {
    const t = ctx.text;
    const out: FindingDraft[] = [];
    for (const m of writeGood(t, { passive: false, illusion: false, so: false, thereIs: false, weasel: true, adverb: false, tooWordy: false, cliches: false, eprime: false })) {
        ctx.work.ops++;
        const w = wordAt(ctx.seg.words, m.index);
        if (!w || w.start !== m.index || !INTENSIFIERS.has(w.surface) || intensifierIsIdiom(ctx, w)) continue;
        const suggestion = intensifierDeletion(ctx, w);
        out.push({ ruleId: 'intensifiers', start: w.start, end: w.end, params: { word: w.raw }, ...(suggestion ? { suggestion } : {}) });
    }
    for (const m of writeGood(t, { passive: false, illusion: false, so: false, thereIs: false, weasel: false, adverb: false, tooWordy: true, cliches: false, eprime: false })) {
        ctx.work.ops++;
        const phrase = t.slice(m.index, m.index + m.offset);
        if (!/\s/.test(phrase) || wordyAllowed(phrase)) continue;
        out.push({ ruleId: 'wordy', start: m.index, end: m.index + m.offset, params: { phrase } });
    }
    for (const m of writeGood(t, { passive: false, illusion: false, so: false, thereIs: false, weasel: false, adverb: false, tooWordy: false, cliches: true, eprime: false })) {
        ctx.work.ops++;
        // 5.H-b: a short prepositional phrase ("on the nose", "on the wagon", "on the spot") is far more often literal
        // than a stock figure ("a frightful blow on the nose").
        if (LITERAL_PRONE.test(t.slice(m.index, m.index + m.offset))) continue;
        out.push({ ruleId: 'cliches', start: m.index, end: m.index + m.offset, params: { phrase: t.slice(m.index, m.index + m.offset) } });
    }
    return out;
}

/**
 * 5.H-b (roadmap 5.H item 3; issue #73 item 1): what the inclusive-language check keeps. In fiction the packages'
 * findings were almost all ordinary words — a character's sex, relation or title ("man", "mother", "wife", "husband",
 * "Mrs."), the words retext-equality calls condescending in teaching material ("just", "of course"), and words with a
 * second sense ("hang", "barren", "special", "master") — and the usefulness sample found none of those useful. So a
 * finding is kept only when the word it flags is a SLUR or a LOADED TERM for a race, a people or a disability, or the
 * generic masculine for humanity: this closed list. A word with an ordinary sense beside its loaded one ("crippled"
 * of a wounded animal, "retarded" for slowed, "dumb" for silent, "madman" of a character who is one) is left out.
 * Personal pronouns were never flagged (5.2).
 */
const LOADED_TERMS = set(
    'mankind manmade man-made manpower manhours manhour halfbreed half-breed half-breeds negro negroes oriental orientals eskimo eskimos japs redskin redskins savages gyp gypped gimp cretin cretins retard retards spaz spastic mongoloid wacko schizo deaf-mute deafmute imbecile imbeciles',
);

/** One processor per configuration, built when first needed (no timer, no state between texts). */
let plainProcessor: ReturnType<typeof buildProcessor> | null = null;
let alexProcessor: ReturnType<typeof buildProcessor> | null = null;

function buildProcessor(alex: boolean) {
    const p = retext().use(retextEnglish).use(retextRepeatedWords);
    return alex ? p.use(retextEquality).use(retextProfanities, { sureness: 2 }) : p;
}

function processorFor(alex: boolean) {
    if (alex) return (alexProcessor ??= buildProcessor(true));
    return (plainProcessor ??= buildProcessor(false));
}

export function retextRules(ctx: RuleContext, alex: boolean): FindingDraft[] {
    const file = processorFor(alex).processSync(ctx.text);
    const out: FindingDraft[] = [];
    for (const m of file.messages) {
        ctx.work.ops++;
        const start = m.place && 'start' in m.place ? m.place.start.offset : undefined;
        const end = m.place && 'end' in m.place ? m.place.end.offset : undefined;
        if (start === undefined || end === undefined || end <= start) continue;
        const actual = ctx.text.slice(start, end);
        if (m.source === 'retext-repeated-words') {
            // "The the": delete from the end of the first word to the end of the second.
            const first = wordAt(ctx.seg.words, start);
            if (!first || first.start !== start) continue;
            const second = ctx.seg.words[first.index + 1];
            if (!second || second.end !== end) continue;
            // A run of three or more of one word ("No no no") is a voice’s emphasis, never a slip of the keys.
            const before = ctx.seg.words[first.index - 1];
            const after = ctx.seg.words[second.index + 1];
            const sameRun = (w: Word | undefined, next: Word) => w !== undefined && w.surface === next.surface && w.sentence === next.sentence && ctx.text.slice(Math.min(w.end, next.end), Math.max(w.start, next.start)).trim() === '';
            if (sameRun(before, first) || sameRun(after, second)) continue;
            out.push({ ruleId: 'repeated-words', start: second.start, end: second.end, params: { word: second.raw }, suggestion: { start: first.end, end: second.end, replacement: '' } });
        } else if (alex && (m.source === 'retext-equality' || m.source === 'retext-profanities')) {
            if (!LOADED_TERMS.has(actual.toLowerCase().replace(/['’]s$/, ''))) continue;
            out.push({ ruleId: 'inclusive-language', start, end, params: { word: actual, kind: m.source === 'retext-profanities' ? 'profanity' : 'equality' } });
        }
    }
    return out;
}
