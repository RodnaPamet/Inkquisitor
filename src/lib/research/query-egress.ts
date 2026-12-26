/**
 * THE QUERY EGRESS CHECK (Phase 2.6, decision D9): "queries are written from
 * the research brief and never carry manuscript or bible text".
 *
 * A research run sends text OUT of the product in two ways: the search queries
 * and the page URLs the model hands Anthropic's server-side web tools (which
 * pass them to the search provider and to the page's own site). This module
 * judges one such text against the book's STORED text (the bible, the
 * manuscript and, by the owner's decision 3 of 2026-12-22, the interview
 * answers and the submission materials, as `readBookText` in
 * `usecases/research-common.ts` reads them, decrypted for the run and never
 * kept):
 *
 *   QUOTES_BOOK_TEXT   the text shares a run of `SHINGLE_WORDS` consecutive
 *                      words, at least `SHINGLE_CONTENT_WORDS` of them content
 *                      words, with the book's stored text: a quotation, not a
 *                      topic. A single word (a character's name, a real
 *                      place) is not a quote: the brief may name its subject.
 *   CARRIES_SECRET     2.1's egress scanner finds a secret shape in it.
 *
 * WHERE IT RUNS, and what each place can promise:
 *
 *   1. the brief, when it is written and again when its run starts: the
 *      question, the purpose and every attached URL — refused before anything
 *      is sent (`BRIEF_QUOTES_BIBLE`). This is a GATE.
 *   2. the gather request: it carries the brief and NOTHING ELSE of the book
 *      (no bible text, no manuscript), so the model writing the queries holds
 *      no stored text to quote. This is the guarantee D9 rests on.
 *   3. every web_search query and web_fetch URL (its host as well as its path,
 *      query and fragment) the model issues, as the
 *      stream completes it: a refusal stops the run (`QUERY_REFUSED`). The
 *      provider runs a server tool itself, so the query may already have left
 *      by the time it is read here: this is a TRIPWIRE that records and stops,
 *      not a gate (see `src/lib/ai/server-tool-loop.ts`).
 *
 * WORDS IN SCRIPTS WRITTEN WITHOUT SPACES (A-34). `words()` splits only between
 * letter runs, so a whole Chinese, Japanese or Thai clause is one token and
 * yields no shingle at all. Such a run is cut into words by `Intl.Segmenter`
 * (the runtime's word dictionaries; the same cut on the index's side and the
 * outgoing side), and one of its words is a content word at two characters,
 * since most words in those scripts are shorter than three. A text's tokens
 * are segmented in ONE pass (joined by line breaks, where a word always
 * breaks), never one call a token: the call's own cost made a Japanese book's
 * index about ten times an English one's.
 *
 * THE INDEX IS BUILT IN PIECES. A text longer than `INDEX_PIECE_CHARS` is cut
 * at a separator no word spans (`PIECE_SEPARATORS`), the last words of a piece
 * carried into the next, so its shingles are exactly the whole text's; and
 * `buildBookTextIndexYielding`, which the usecases call, gives the event loop
 * a turn every `INDEX_YIELD_EVERY_CHARS`, so normalising and segmenting a book
 * near the bound is never one long synchronous span on the request's thread or
 * the worker's (what reads a whole text in one go is the scan for separators
 * and web addresses, a pass over its characters).
 *
 * A RUN WITH NO SEPARATOR IS CUT TOO (a HARD CUT, `hardCuts`): every
 * `INDEX_PIECE_CHARS` characters of a run holding no piece separator (an
 * unpunctuated Japanese paragraph, which `words()` keeps as one token), moved
 * back off a percent escape, off the escapes of one UTF-8 character and off a
 * surrogate pair, so the cut splits none of them. No cut inside such a run can
 * reproduce one segmenter call over the whole run exactly, since the dictionary
 * segmenter's choice of words is a best path over the whole run; so the hard
 * cut is part of how EVERY text is read, `textShingles` included (a text
 * without such a run, every brief and every query in practice, has none): a
 * word the cut falls inside is read as two words, and the
 * `HARD_CUT_WINDOW_CHARS` either side of the cut are read once more as one
 * text, so a quotation across the cut is still found. THE WINDOW'S ASSUMPTION:
 * a four-word shingle the cut falls inside is in the window, whichever of its
 * characters the cut falls before, when its four words and what joins them
 * span at most `HARD_CUT_WINDOW_CHARS` characters; a longer one is found only
 * at some cuts. 256 is room for four words of 63 letters; prose needs far less
 * (four German compound nouns of 33 to 39 letters span 145), and a unit test
 * plants such quotations, written out in full, with the cut inside each of
 * their words, so the window is not shrunk past them with the suite green.
 * The index's shingles are then exactly `textShingles` of its text, and no
 * segmenter call or normalising pass of the index reads more than one piece
 * (`INDEX_PIECE_CHARS` + 1).
 *
 * The tripwire also reads what a text spells in disguise (`revealedForm`,
 * issue #41 item 2): a punycode host label (`xn--…`) decoded, camel-case runs
 * split into their words, and a base64 run decoded when it decodes to text. It
 * stays a tripwire: an encoding it does not read still passes, and D15's
 * per-run list shows the author everything sent.
 *
 * Pure. No text is logged; a refusal is a code.
 */
import { domainToUnicode } from 'node:url';
import { scanEgress } from '@/lib/ai/guard';
import { groundingForm } from '@/lib/enrichment/validate';
import { normaliseText, STOP_WORDS, words } from '@/lib/interview/text';

/** A quotation is this many consecutive words in common. */
export const SHINGLE_WORDS = 4;
/** …of which at least this many are content words (not stop words, three letters or more). */
export const SHINGLE_CONTENT_WORDS = 2;
/** The book text indexed at most, characters (a bound on the run's memory, not a sample: past it the check refuses everything). */
export const INDEX_TEXT_MAX_CHARS = 4_000_000;
/** A text longer than this is indexed a piece at a time (each piece cut at a separator, or at a hard cut in a run with none: `textPieces`). */
export const INDEX_PIECE_CHARS = 32_000;
/** The yielding build gives the event loop a turn after at least this many characters indexed. */
export const INDEX_YIELD_EVERY_CHARS = 64_000;
/** The characters either side of a hard cut that are also read as one text (`cutWindow`), so a quotation across the cut is found: any four words spanning at most this many (the header's assumption). */
export const HARD_CUT_WINDOW_CHARS = 256;

export type EgressRefusal = 'QUOTES_BOOK_TEXT' | 'CARRIES_SECRET' | 'INDEX_INCOMPLETE';

export interface BookTextIndex {
    readonly shingles: ReadonlySet<string>;
    /** True when the book's text passed `INDEX_TEXT_MAX_CHARS`: the check then refuses every text, never vouching unseen. */
    readonly incomplete: boolean;
}

/** A letter of a script written without spaces between words (CJK, Thai, Lao, Khmer, Myanmar). */
const NO_SPACE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

const isContent = (w: string): boolean => (NO_SPACE_SCRIPT.test(w) ? [...w].length >= 2 : w.length >= 3) && !STOP_WORDS.has(w);

let wordSegmenter: Intl.Segmenter | undefined;

/**
 * Tokens as words: each itself, unless it holds a script written without spaces, which is cut at its word
 * boundaries. Every such token is segmented in ONE call, joined by `\n`: a word always breaks before and after a
 * line break (Unicode word-break rules WB3a and WB3b) and no token holds one, so each token is cut exactly as it
 * would be on its own.
 */
function segmentedWords(tokens: string[]): string[] {
    const spaceless = tokens.filter((t) => NO_SPACE_SCRIPT.test(t));
    if (spaceless.length === 0) return tokens;
    wordSegmenter ??= new Intl.Segmenter('und', { granularity: 'word' });
    const cut: string[][] = spaceless.map(() => []);
    let k = 0;
    for (const s of wordSegmenter.segment(spaceless.join('\n'))) {
        if (s.segment === '\n') k++;
        else if (s.isWordLike) cut[k].push(s.segment);
    }
    const out: string[] = [];
    let j = 0;
    for (const t of tokens) {
        // One word at a time, never `push(...words)`: a long unpunctuated run is one token of more words than a call
        // may take as arguments.
        if (NO_SPACE_SCRIPT.test(t)) for (const w of cut[j++]) out.push(w);
        else out.push(t);
    }
    return out;
}

/** Percent-decoding rounds at most (a double-encoded `%2520` takes two). */
export const PERCENT_DECODE_ROUNDS = 4;

const PERCENT_RUN = /(?:%[0-9A-Fa-f]{2})+/g;

/**
 * Every `%XX` run decoded on its own, round after round until nothing changes:
 * a malformed escape elsewhere in the text (`%zz`, a lone `%E2`) must not stop
 * the rest from being decoded, or one stray `%` would hide a quotation spelt
 * with `%20` between its words. A run that is not UTF-8 reads as a space.
 */
export function percentDecoded(text: string): string {
    let current = text.replace(/\+/g, ' ');
    for (let round = 0; round < PERCENT_DECODE_ROUNDS; round++) {
        const next = current.replace(PERCENT_RUN, (run) => {
            try {
                return decodeURIComponent(run);
            } catch {
                return ' ';
            }
        });
        if (next === current) break;
        current = next;
    }
    return current;
}

/** The words of a text with no hard cut in it (a URL's host, path and query decoded and split at punctuation). */
function pieceWords(text: string): string[] {
    const decoded = percentDecoded(text);
    // Apostrophes made one and a possessive read as its name (2.5's grounding form), so a curly quote cannot hide a quotation.
    return segmentedWords(words(groundingForm(normaliseText(decoded.replace(/[_\-./?=&#:%@]+/g, ' ')))));
}

/** The words of `text` read part by part between its hard cuts `cuts` (a word a cut falls inside is two words). */
function wordsAcross(text: string, cuts: readonly number[]): string[] {
    if (cuts.length === 0) return pieceWords(text);
    const out: string[] = [];
    let from = 0;
    for (const to of [...cuts, text.length]) {
        for (const w of pieceWords(text.slice(from, to))) out.push(w);
        from = to;
    }
    return out;
}

/** The words of a text as the check compares them: each part between its hard cuts read on its own (`hardCuts`). */
export function egressWords(text: string): string[] {
    return wordsAcross(text, hardCuts(text));
}

function shinglesOf(ws: readonly string[], into: Set<string>): void {
    for (let i = 0; i + SHINGLE_WORDS <= ws.length; i++) {
        const run = ws.slice(i, i + SHINGLE_WORDS);
        if (run.filter(isContent).length < SHINGLE_CONTENT_WORDS) continue;
        into.add(run.join(' '));
    }
}

/** The shingles of one text as the check compares them (every form an outgoing text is read in, and the reference the index's pieces are held to). */
export function textShingles(text: string): Set<string> {
    const own = new Set<string>();
    const cuts = hardCuts(text);
    shinglesOf(wordsAcross(text, cuts), own);
    for (const cut of cuts) shinglesOf(pieceWords(cutWindow(text, cut)), own);
    return own;
}

const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"']+/gi;

/**
 * Index the book's stored text (each entry one value: a name, a summary, a
 * field's text). Web addresses written IN the bible (a research note's
 * sources) are left out: they are where facts came from, not the story, and
 * indexing them would refuse every later page of the same site.
 */
export function buildBookTextIndex(texts: readonly string[]): BookTextIndex {
    const shingles = new Set<string>();
    const steps = indexSteps(texts, shingles);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return { shingles, incomplete: step.value };
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * The same index as `buildBookTextIndex`, built with a turn of the event loop (`yieldNow`) after every
 * `INDEX_YIELD_EVERY_CHARS` characters indexed: what a usecase calls, on the request's thread or the worker's.
 */
export async function buildBookTextIndexYielding(texts: readonly string[], yieldNow: () => Promise<void> = nextTurn): Promise<BookTextIndex> {
    const shingles = new Set<string>();
    const steps = indexSteps(texts, shingles);
    let sinceYield = 0;
    for (let step = steps.next(); ; step = steps.next()) {
        if (step.done) return { shingles, incomplete: step.value };
        sinceYield += step.value;
        if (sinceYield >= INDEX_YIELD_EVERY_CHARS) {
            sinceYield = 0;
            await yieldNow();
        }
    }
}

/**
 * Where a piece may end: a character every step of `egressWords` reads as a gap between words whatever surrounds
 * it (white space and the CJK clause and sentence marks; never a format character, which normalising deletes and
 * so joins its neighbours, never a combining mark, never an apostrophe, which a word may hold, and never `%`, which
 * a percent run may hold). A unit test holds every member to that: the words of `a`, the separator and `b` are the
 * words of `a` and then those of `b`, for every pair of sides it tries.
 */
export const PIECE_SEPARATORS: ReadonlySet<number> = new Set([
    0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008,
    0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0x3001, 0x3002, 0xff01, 0xff0c, 0xff1f,
]);

/** `PIECE_SEPARATORS` as a table by UTF-16 code unit (the scans read one per character). */
const IS_SEPARATOR = new Uint8Array(0x10000);
for (const code of PIECE_SEPARATORS) IS_SEPARATOR[code] = 1;

const isHexDigit = (code: number): boolean => (code >= 0x30 && code <= 0x39) || ((code | 0x20) >= 0x61 && (code | 0x20) <= 0x66);

/** The byte a `%XX` escape at `i` stands for, or -1 when none starts there. */
function escapeByte(text: string, i: number): number {
    if (text.charCodeAt(i) !== 0x25 || !isHexDigit(text.charCodeAt(i + 1)) || !isHexDigit(text.charCodeAt(i + 2))) return -1;
    return parseInt(text.slice(i + 1, i + 3), 16);
}

/**
 * Where a hard cut due at `at` falls: moved back off a percent escape (`%E3` cut after its `%` or its first digit),
 * off the escapes of one UTF-8 character (a continuation byte's escape stays with the escapes before it), and off a
 * surrogate pair, so the cut splits none of them and each side decodes to its own characters. At most twelve back.
 */
function hardCutAt(text: string, at: number): number {
    let c = at;
    if (escapeByte(text, c - 1) >= 0) c -= 1;
    else if (escapeByte(text, c - 2) >= 0) c -= 2;
    for (let k = 0; k < 3; k++) {
        const byte = escapeByte(text, c);
        if (byte < 0x80 || byte > 0xbf || escapeByte(text, c - 3) < 0) break;
        c -= 3;
    }
    const low = text.charCodeAt(c);
    const high = text.charCodeAt(c - 1);
    if (low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff) c -= 1;
    return c;
}

/**
 * The hard cuts of a text: in every run holding no piece separator, the cut due `INDEX_PIECE_CHARS` characters after
 * the run's start or the cut before it (`hardCutAt`). Decided by the text alone, so the index and `textShingles` cut it
 * in the same places; a text with no run longer than `INDEX_PIECE_CHARS` has none.
 */
function hardCuts(text: string): number[] {
    const cuts: number[] = [];
    if (text.length <= INDEX_PIECE_CHARS) return cuts;
    let runStart = 0;
    for (let i = 0; i < text.length; i++) {
        if (IS_SEPARATOR[text.charCodeAt(i)] === 1) runStart = i + 1;
        else if (i - runStart >= INDEX_PIECE_CHARS) {
            runStart = hardCutAt(text, runStart + INDEX_PIECE_CHARS);
            cuts.push(runStart);
        }
    }
    return cuts;
}

/** The text either side of a hard cut, read as one text beside the parts (`HARD_CUT_WINDOW_CHARS` each way). */
function cutWindow(text: string, cut: number): string {
    return text.slice(Math.max(0, cut - HARD_CUT_WINDOW_CHARS), cut + HARD_CUT_WINDOW_CHARS);
}

/**
 * A text cut into pieces of at most `INDEX_PIECE_CHARS` + 1 characters: at its hard cuts `cuts`, and between them each
 * piece ending before a separator. Between two hard cuts no run passes `INDEX_PIECE_CHARS`, so a separator is always
 * found within one character past the bound.
 */
function* textPieces(text: string, cuts: readonly number[]): Generator<string> {
    let from = 0;
    for (const to of [...cuts, text.length]) {
        let start = from;
        while (to - start > INDEX_PIECE_CHARS) {
            let cut = -1;
            for (let i = start + INDEX_PIECE_CHARS; i > start; i--) {
                if (IS_SEPARATOR[text.charCodeAt(i)] === 1) {
                    cut = i;
                    break;
                }
            }
            if (cut === -1) {
                for (let i = start + INDEX_PIECE_CHARS + 1; i < to; i++) {
                    if (IS_SEPARATOR[text.charCodeAt(i)] === 1) {
                        cut = i;
                        break;
                    }
                }
            }
            if (cut === -1) break;
            yield text.slice(start, cut);
            start = cut + 1;
        }
        yield text.slice(start, to);
        from = to;
    }
}

/** Index `texts` into `into`, a piece at a time, yielding each piece's length; returns whether the bound was passed. */
function* indexSteps(texts: readonly string[], into: Set<string>): Generator<number, boolean> {
    let chars = 0;
    for (const t of texts) {
        chars += t.length;
        if (chars > INDEX_TEXT_MAX_CHARS) return true;
        const text = t.replace(URL_IN_TEXT, ' ');
        const cuts = hardCuts(text);
        // The last SHINGLE_WORDS - 1 words of a piece begin the next, so a quotation across a cut is still found.
        let carried: string[] = [];
        for (const piece of textPieces(text, cuts)) {
            const ws = carried.length === 0 ? pieceWords(piece) : [...carried, ...pieceWords(piece)];
            shinglesOf(ws, into);
            carried = ws.slice(-(SHINGLE_WORDS - 1));
            yield piece.length;
        }
        // Each hard cut's window, read as `textShingles` reads it.
        for (const cut of cuts) {
            const around = cutWindow(text, cut);
            shinglesOf(pieceWords(around), into);
            yield around.length;
        }
    }
    return false;
}

/**
 * The forms of an outgoing text the check reads: the text as written, and for
 * a web address also as the URL parser reads it (its host, path, query and
 * fragment, dot segments resolved). The HOST is read too: a host name is sent
 * to the resolver and to the site, so a subdomain spelt from the book's text
 * (`the-butler-poisoned-lady-ashworth.example.com`) carries it out as surely
 * as a path does.
 */
function checkedForms(text: string): string[] {
    const trimmed = text.trim();
    if (!/^https?:\/\//i.test(trimmed)) return [text];
    try {
        const u = new URL(trimmed);
        return [text, `${u.hostname} ${u.pathname} ${u.search} ${u.hash}`];
    } catch {
        return [text];
    }
}

/** A punycode label (`xn--…`), as a host name carries a non-ASCII word. */
const PUNYCODE_LABEL = /\bxn--[a-z0-9-]+/gi;
/** A lower-case letter followed by an upper-case one: where a camel-case run joins two words. */
const CAMEL_JOIN = /(\p{Ll})(\p{Lu})/gu;
/** A run that may be base64 (standard or URL-safe), long enough to carry a phrase; and the same without `/`, a URL's path separator. */
const BASE64_RUN = /[A-Za-z0-9+/_-]{16,}={0,2}/g;
const BASE64_SEGMENT = /[A-Za-z0-9+_-]{16,}={0,2}/g;
/** A decoded run counts as text only when this share of it is letters, digits, spaces or common punctuation. */
const BASE64_TEXT_SHARE = 0.9;

/** A base64 run's text, or null when it does not decode to readable UTF-8. */
function base64Text(run: string): string | null {
    const bytes = Buffer.from(run.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (bytes.length === 0) return null;
    const text = bytes.toString('utf8');
    if (text.includes('\uFFFD')) return null;
    const readable = text.match(/[\p{L}\p{N}\s.,;:'’"!?()-]/gu)?.length ?? 0;
    return readable / text.length >= BASE64_TEXT_SHARE ? text : null;
}

/**
 * What a text spells in disguise (issue #41 item 2): punycode labels decoded, camel-case runs split, base64 runs
 * that decode to text appended. Read beside the text as written, never instead of it.
 */
export function revealedForm(text: string): string {
    const unicodeHosts = text.replace(PUNYCODE_LABEL, (label) => domainToUnicode(label) || label);
    const split = unicodeHosts.replace(CAMEL_JOIN, '$1 $2');
    const decoded: string[] = [];
    for (const run of new Set([...(text.match(BASE64_RUN) ?? []), ...(text.match(BASE64_SEGMENT) ?? [])])) {
        const t = base64Text(run);
        if (t !== null) decoded.push(t);
    }
    return decoded.length === 0 ? split : `${split}\n${decoded.join('\n')}`;
}

/** Why `text` may not leave the product, or null. */
export function outgoingTextRefusal(text: string, index: BookTextIndex): EgressRefusal | null {
    if (index.incomplete) return 'INDEX_INCOMPLETE';
    if (scanEgress(text).verdict !== 'clean') return 'CARRIES_SECRET';
    const forms = checkedForms(text);
    for (const form of [...forms, ...forms.map(revealedForm)]) {
        for (const s of textShingles(form)) if (index.shingles.has(s)) return 'QUOTES_BOOK_TEXT';
    }
    return null;
}

/**
 * The tripwire's judgement of one server tool use: a web_search's `query`, a
 * web_fetch's `url`. Anything else (another tool, an input without the
 * expected string) is refused: the gather request offers no other tool.
 */
export function toolUseRefusal(use: { tool: string; input: unknown }, index: BookTextIndex): string | null {
    const input = use.input as { query?: unknown; url?: unknown } | null;
    if (use.tool === 'web_search') {
        if (typeof input?.query !== 'string') return 'UNREADABLE_TOOL_INPUT';
        return outgoingTextRefusal(input.query, index);
    }
    if (use.tool === 'web_fetch') {
        if (typeof input?.url !== 'string') return 'UNREADABLE_TOOL_INPUT';
        return outgoingTextRefusal(input.url, index);
    }
    return 'TOOL_NOT_PERMITTED';
}
