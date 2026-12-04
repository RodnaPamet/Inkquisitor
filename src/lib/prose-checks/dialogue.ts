/**
 * THE DIALOGUE DETECTOR (Phase 5.2, D34 item 2): which stretches of a scene's
 * plain text are SPEECH, read from the style sheet's speech marks. Narration
 * rules (filter words, tense and person slips, the inclusive-language check,
 * openers, intensifiers, wordiness, clichés) never read inside a speech range.
 *
 * It works one line (paragraph) at a time and is deliberately simple; what it
 * does and where it stops:
 *
 *   double      “ opens and ” closes; a straight " toggles. A paragraph whose
 *               speech is never closed is speech to its end (the convention for
 *               speech running on into the next paragraph, which opens again).
 *   single      ‘ opens; ’ closes only when no letter follows it (so "don’t"
 *               stays inside); a straight ' opens only before a letter (or, since
 *               5.H-b, a dash or a double mark: "'—so long as I get
 *               SOMEWHERE'", "'\"Miss Alice!\" …'"; since the 5.H-b
 *               review, an elided word: "''Tis the voice…") and after
 *               the line's start, a space or an opening bracket or dash, and
 *               closes only after a non-space with no letter after it. A plural
 *               possessive inside speech ("the dogs’ bowl") closes it early:
 *               the rest of that speech reads as narration. Double marks are
 *               read too (5.H-b): in a book that speaks in single marks they
 *               quote a song, a sign or a letter, never narration.
 *   guillemets  « opens and » closes; ‹ and › likewise.
 *   dash        a paragraph opening with an em dash, a horizontal bar or a
 *               spaced en dash is speech to its end, but for its narration TAGS
 *               (5.H-b, issue #73 item 4): after a comma, a pronoun or a
 *               capitalised name and a speech verb from a closed list ("— Yes,
 *               she said, I will come") are narration to the next comma, stop
 *               or dash, so the tense and person checks read them. Decided
 *               conservatively: only those words are taken out; what follows
 *               the tag stays speech, as before, whether it is more speech or
 *               narration going on ("she said, and turned away").
 *   none        nothing is speech: every word is narration (so the narration
 *               rules read speech too; the settings say so).
 *   no sheet    double marks, single marks (curly and straight, read as under
 *               `single`) and guillemets: with nothing to say which a book uses,
 *               more is taken as speech, so the narration rules stay quiet on
 *               it rather than read a character's words as narration.
 *
 * Speech ranges include their marks. Italic runs are NOT speech here (the
 * tense and person checks skip them separately).
 */
import type { StyleQuoteMarks } from './vocabulary';
import type { TextRange } from './scene-text';

const LETTER = /[\p{L}\p{N}]/u;
/** The speech verbs a dash paragraph's narration tag holds (closed). */
const TAG_VERBS: ReadonlySet<string> = new Set(['said', 'says', 'asked', 'asks', 'replied', 'replies', 'answered', 'answers', 'cried', 'cries', 'called', 'calls', 'shouted', 'shouts', 'whispered', 'whispers', 'murmured', 'murmurs', 'muttered', 'mutters', 'added', 'adds', 'continued', 'continues', 'went', 'goes']);
const TAG_SUBJECTS: ReadonlySet<string> = new Set(['he', 'she', 'i', 'we', 'they', 'you', 'it']);
/** Where a dash paragraph's tag ends: the next comma, stop, mark or dash. */
const TAG_END = /[,.;:!?—–]/;

/** A dash paragraph's speech, with its narration tags taken out (offsets relative to the line). */
function dashSpeech(line: string, lead: number): TextRange[] {
    const out: TextRange[] = [];
    let from = lead;
    for (let i = line.indexOf(', ', lead); i !== -1; i = line.indexOf(', ', i + 2)) {
        // The two words after the comma: a subject (a pronoun, or a capitalised name) and a speech verb.
        const rest = line.slice(i + 2, i + 2 + 40);
        const words = rest.split(/[\s,.;:!?—–]+/, 2);
        if (words.length < 2) continue;
        const [subject, verb] = words;
        const isSubject = TAG_SUBJECTS.has(subject.toLowerCase()) || /^\p{Lu}\p{Ll}+$/u.test(subject);
        if (!isSubject || !TAG_VERBS.has(verb.toLowerCase())) continue;
        const tagStart = i + 2;
        const endAt = line.slice(tagStart).search(TAG_END);
        const tagEnd = endAt === -1 ? line.length : tagStart + endAt;
        if (tagStart > from) out.push({ start: from, end: i + 1 });
        from = tagEnd;
        i = tagEnd - 2 > i ? tagEnd - 2 : i;
    }
    if (from < line.length) out.push({ start: from, end: line.length });
    return out;
}
const OPENING_CONTEXT = /[\s([{—–\-"“«‹]/;
/** Besides a letter, what may follow a straight single mark that opens speech: a dash, or a quotation inside it ('"—found it…"'). */
const OPENS_AFTER_SINGLE: ReadonlySet<string> = new Set(['—', '–', '"', '“']);

function isLetter(c: string | undefined): boolean {
    return c !== undefined && LETTER.test(c);
}

/**
 * The end (exclusive) of a closing mark with no opener before it in `head` (the line up to its first opened quotation),
 * or 0: a curly ” or ’, a straight " or ', or a » / ›, right after speech's own closing punctuation ("talking!'",
 * "there,'") and followed by nothing, punctuation, or a tag. A mark after a letter is an apostrophe ("dogs’ bowl"),
 * never an orphan close.
 */
function orphanClose(head: string, double: boolean, single: boolean, guillemets: boolean): number {
    for (let i = head.length - 1; i >= 0; i--) {
        const c = head[i];
        const isClose = (double && (c === '”' || c === '"')) || (single && (c === '’' || c === "'")) || (guillemets && (c === '»' || c === '›'));
        if (!isClose) continue;
        // Speech ends on its own punctuation ("talking!'", "there,'"): a mark after a letter is an apostrophe ("dogs' bowl").
        if (i === 0 || !/[.,!?;:—–-]/.test(head[i - 1])) continue;
        // Only a mark that ends the speech: nothing but space and punctuation may follow it to the line's end (or to a
        // tag: ", said the Mouse").
        const after = head.slice(i + 1);
        if (!/^[\s,.;:!?)—–-]*(?:$|[\s,]+\p{Ll})/u.test(after.slice(0, 3)) && after.trim() !== '') continue;
        // An opener anywhere before it means it is not an orphan.
        const before = head.slice(0, i);
        if ((double && /[“"]/.test(before)) || (single && /(?:^|[\s(\[{—–-])['‘]\p{L}/u.test(before)) || (guillemets && /[«‹]/.test(before))) return 0;
        return i + 1;
    }
    return 0;
}

/**
 * 5.H-b review: a straight single mark that opens speech on an ELIDED word — the mark, then the elision's apostrophe and
 * a letter ("''Tis the voice of the Lobster", "'’twas") — opens it as a letter after it would.
 */
function opensOnElision(line: string, i: number): boolean {
    const next = line[i + 1];
    return (next === "'" || next === '’') && isLetter(line[i + 2]);
}

/** Speech ranges of one line (offsets relative to the line). */
function lineSpeech(line: string, style: StyleQuoteMarks | null): TextRange[] {
    if (style === 'none') return [];
    if (style === 'dash') {
        const lead = line.length - line.trimStart().length;
        const c = line[lead];
        const spacedEnDash = c === '–' && line[lead + 1] === ' ';
        return c === '—' || c === '―' || spacedEnDash ? dashSpeech(line, lead) : [];
    }
    const double = style === null || style === 'double' || style === 'single';
    const curlySingle = style === null || style === 'single';
    const straightSingle = style === null || style === 'single';
    const guillemets = style === null || style === 'guillemets';
    const out: TextRange[] = [];
    let open: number | null = null;
    let closer: 'double' | 'single' | 'guillemet' | 'single-guillemet' | null = null;
    const close = (end: number) => {
        if (open !== null) out.push({ start: open, end });
        open = null;
        closer = null;
    };
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (open === null) {
            if (double && (c === '“' || c === '"')) {
                open = i;
                closer = 'double';
            } else if (curlySingle && c === '‘') {
                open = i;
                closer = 'single';
            } else if (straightSingle && c === "'" && (isLetter(line[i + 1]) || OPENS_AFTER_SINGLE.has(line[i + 1]) || opensOnElision(line, i)) && (i === 0 || OPENING_CONTEXT.test(line[i - 1]))) {
                open = i;
                closer = 'single';
            } else if (guillemets && c === '«') {
                open = i;
                closer = 'guillemet';
            } else if (guillemets && c === '‹') {
                open = i;
                closer = 'single-guillemet';
            }
            continue;
        }
        if (closer === 'double' && (c === '”' || c === '"')) close(i + 1);
        else if (closer === 'single' && (c === '’' || (straightSingle && c === "'")) && !isLetter(line[i + 1]) && i > 0 && line[i - 1] !== ' ') close(i + 1);
        else if (closer === 'guillemet' && c === '»') close(i + 1);
        else if (closer === 'single-guillemet' && c === '›') close(i + 1);
    }
    // Speech left open runs to the paragraph's end (it continues in the next one).
    if (open !== null) close(line.length);
    // 5.H-b: a paragraph that CLOSES a quotation it never opened ("Oh dear, what nonsense I'm talking!'") is the end of
    // speech begun before it: from its start to that mark is speech, not narration.
    const firstOpen = out.length > 0 ? out[0].start : line.length;
    const orphan = orphanClose(line.slice(0, firstOpen), double, straightSingle || curlySingle, guillemets);
    if (orphan > 0) out.unshift({ start: 0, end: orphan });
    return out;
}

/** The speech ranges of a scene's plain text, sorted and disjoint (offsets into `text`). */
export function speechRanges(text: string, style: StyleQuoteMarks | null): TextRange[] {
    const out: TextRange[] = [];
    let base = 0;
    for (const line of text.split('\n')) {
        for (const r of lineSpeech(line, style)) out.push({ start: base + r.start, end: base + r.end });
        base += line.length + 1;
    }
    return out;
}

/**
 * A sorted, disjoint range list asked "does [start, end) touch any range?" in
 * O(log n) a question (the rules ask once a token).
 */
export class RangeSet {
    private readonly starts: number[];
    private readonly ends: number[];

    constructor(ranges: readonly TextRange[]) {
        const sorted = [...ranges].sort((a, b) => a.start - b.start);
        this.starts = sorted.map((r) => r.start);
        this.ends = sorted.map((r) => r.end);
    }

    get size(): number {
        return this.starts.length;
    }

    /** Does [start, end) overlap a range? */
    overlaps(start: number, end: number): boolean {
        // The last range starting before `end`.
        let lo = 0;
        let hi = this.starts.length - 1;
        let found = -1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (this.starts[mid] < end) {
                found = mid;
                lo = mid + 1;
            } else hi = mid - 1;
        }
        return found >= 0 && this.ends[found] > start;
    }

    /** Is the position inside a range? */
    contains(pos: number): boolean {
        return this.overlaps(pos, pos + 1);
    }
}
