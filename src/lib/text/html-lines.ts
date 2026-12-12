/**
 * Stored rich text as plain lines (`htmlToLines`) — the strip `<VersionDiff>` runs before it diffs, and the one the
 * bible's snapshot text, the field editor and the bundle import's field coercion use.
 *
 * Moved out of `src/components/ui/VersionDiff.tsx` (issue #120) as hygiene: that file is `'use client'`, and the
 * server's snapshot text (`src/lib/bible/snapshot-text.ts`, which the bundle import reaches through
 * `field-coercion.ts`'s use of its `escapeHtml`) imported `htmlToLines` from it. No call broke, but a server module
 * should not reach into a client module for a plain function: one refactor away, that import is a client reference
 * where a function was meant. This module carries no directive and no React, so the server and the browser
 * each get the functions themselves.
 */

/** A `<` starts a tag only when one of these follows it (as in HTML). */
const TAG_START = /^[A-Za-z/!?]$/;

/** Closing tags that end a line: every block, so a renamed heading never
 *  diffs glued to the paragraph after it (#5309). */
const LINE_ENDING_CLOSE_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre']);

/** What a tag becomes in the text: a line break for `<br>`, `<hr>` and a
 *  block's closing tag, nothing for every other tag. `inner` is the text
 *  between `<` and `>`. */
function tagReplacement(inner: string): string {
    const m = /^(\/?)([A-Za-z][A-Za-z0-9]*)/.exec(inner);
    if (!m) return '';
    const closing = m[1] === '/';
    const name = (m[2] ?? '').toLowerCase();
    if (!closing && (name === 'br' || name === 'hr')) return '\n';
    if (closing && LINE_ENDING_CLOSE_TAGS.has(name)) return '\n';
    return '';
}

/** How much of a tag's text is kept to name it (`tagReplacement` reads the name only). */
const TAG_NAME_PREFIX = 16;

/**
 * Remove every tag in ONE linear pass, leaving no `<` that begins a tag.
 *
 * The input is scanned once: a tag (a tag-starting `<` to the next `>`, or to
 * the end when it is unterminated) becomes `tagReplacement`; every other
 * character is kept. Removing a tag can join a stray `<` to the text after it
 * (`<<b>script>` → `<script>`), so the decision is taken on the OUTPUT being
 * built, not only on the input: a character that would start a tag after a
 * `<` already in the output turns that `<` into the start of a tag, which is
 * then removed up to the next `>` the output receives, exactly as a second
 * strip of the output would remove it. Every `<` left in the output is
 * therefore followed by something that cannot start a tag.
 *
 * It replaces a strip-until-nothing-changes loop, which was quadratic on
 * crafted nesting (`'<'.repeat(k) + '<b>' + 's>'.repeat(k)`: k passes over the
 * whole string; 60 KB took about five seconds, issue #6). Each input
 * character is visited a bounded number of times here.
 */
function stripTags(html: string, meter?: { steps: number }): string {
    const out: string[] = [];
    /** Inside a tag that formed in the output: the start of its text, or null. */
    let formed: string | null = null;

    const emit = (ch: string): void => {
        if (meter) meter.steps += 1;
        if (formed !== null) {
            if (ch === '>') {
                const replacement = tagReplacement(formed);
                formed = null;
                for (const r of replacement) emit(r);
            } else if (formed.length < TAG_NAME_PREFIX) {
                formed += ch;
            }
            return;
        }
        if (TAG_START.test(ch) && out[out.length - 1] === '<') {
            out.pop();
            formed = ch;
            return;
        }
        out.push(ch);
    };

    let i = 0;
    while (i < html.length) {
        if (meter) meter.steps += 1;
        const ch = html.charAt(i);
        if (ch === '<' && TAG_START.test(html.charAt(i + 1))) {
            const gt = html.indexOf('>', i + 1);
            const end = gt === -1 ? html.length : gt;
            // The scan to the tag's end reads every character up to it.
            if (meter) meter.steps += end - i;
            for (const r of tagReplacement(html.slice(i + 1, Math.min(end, i + 1 + TAG_NAME_PREFIX)))) emit(r);
            i = end + 1;
            continue;
        }
        emit(ch);
        i += 1;
    }
    // A tag still open at the end of the output was unterminated: it is dropped.
    return out.join('');
}

/**
 * How much work `stripTags` does on `html`: one step per input character
 * visited (a scan to a tag's end counts every character it reads) and per
 * character emitted. A deterministic measure of its cost, so the linear-time
 * guarantee is tested by counting rather than by the clock (a wall-clock bound
 * failed under a loaded machine). Keep it honest: a new loop or scan in
 * `stripTags` adds to the meter.
 */
export function stripTagsSteps(html: string): number {
    const meter = { steps: 0 };
    stripTags(html, meter);
    return meter.steps;
}

const ENTITIES: ReadonlyMap<string, string> = new Map([
    ['nbsp', ' '],
    ['amp', '&'],
    ['lt', '<'],
    ['gt', '>'],
    ['quot', '"'],
    ['#39', "'"],
]);

/** Decode the entities the editor emits in ONE pass, so `&amp;lt;` (the
 *  author's literal "&lt;") becomes "&lt;", never "<". An entity not in
 *  the map is left as written. */
function decodeEntities(text: string): string {
    return text.replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (whole, name: string) => ENTITIES.get(name) ?? whole);
}

/**
 * Turn stored HTML into plain text, one block per line, so the diff runs
 * on text. We don't do a full HTML→text reflow because that loses
 * paragraph boundaries. Tags are removed BEFORE entities are decoded, so a
 * "<" the author wrote (stored as `&lt;`) is text, never a tag. The result
 * is rendered by React as text.
 */
export function htmlToLines(html: string): string {
    return decodeEntities(stripTags(html)).trim();
}
