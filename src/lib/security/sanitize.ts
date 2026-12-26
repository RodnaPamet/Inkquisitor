/**
 * Server-side HTML sanitisation of author text, at the usecase layer.
 *
 * Every write path that persists author text routes it through one of these
 * helpers BEFORE the value is stored (Phase 1.1, ahead of roadmap 1.H's ask).
 * Render-time escaping in React helps, but is not enough: the bible is also
 * exported (Phase 1.3), sent to the model as fenced data (Phase 2) and read
 * back by whatever comes later, and each of those reads the stored value
 * verbatim. Sanitising on write means every reader inherits the same safety.
 * `tests/guards/encrypted-field-sanitiser-coverage.test.ts` fails for an
 * encrypted author-text field whose write path does not call one.
 *
 * Two profiles. Pick by what the field renders as:
 *
 *   - `sanitizeRichTextHtml(input)` — a rich-text field the editor stores as
 *     HTML (a template field of type `richtext`). A small allowlist of
 *     formatting tags and safe links.
 *
 *   - `sanitizePlainText(input)` — everything that has no formatting: titles,
 *     names, labels, summaries, notes, one-line and list fields. Strips ALL
 *     tags and decodes entities first, so a stored `&lt;script&gt;` cannot
 *     round-trip back into a `<script>` somewhere downstream.
 *
 * Library: `sanitize-html`, which runs on Node without a DOM polyfill and
 * takes a declarative allowlist.
 *
 * NESTING (audit A-113). The parser under it is quadratic in nesting depth, so
 * no profile parses markup nested past `HTML_NESTING_MAX` (`html-nesting.ts`):
 * the check reads the value as the parse would, linearly, and a deeper value is
 * taken as text, its characters kept and no element formed (`asTextOnly`,
 * `markupAsText`). A write path that should REFUSE such a value rather than
 * store its characters asks `sanitizerNestingWithin` first.
 *
 * Lifted from inflect-compliance's `src/lib/security/sanitize.ts` (see
 * docs/carve-manifest.md): both profiles verbatim; the URL helper and the
 * policy-content dispatcher (compliance domain) are not carried, and the
 * heading `id` allowance (inflect's policy table of contents) is dropped.
 */

import sanitizeHtml from 'sanitize-html';
import { htmlNestingWithin } from './html-nesting';

// ─── Nesting depth (audit A-113) ────────────────────────────────────

/**
 * What sanitize-html's parser reads of `html`. Since 2.18 it spells `<![CDATA[` as `<!&#91;CDATA[` before parsing
 * (GHSA-2rjc-9xvg-45j7: a bogus comment ending at the first `>`, as a browser reads it), so the depth check reads the
 * same: htmlparser2 reads a CDATA section to `]]>`, and a check of the unspelt string would not see the markup a CDATA
 * section hides from it but the sanitiser parses.
 */
function readBySanitizer(html: string): string {
    return html.replaceAll('<![CDATA[', '<!&#91;CDATA[');
}

/**
 * Would the rich-text or prose profile parse `html` within `HTML_NESTING_MAX` open elements? A write path that
 * refuses rather than store a deep value asks this first (`normaliseFieldValue`, the scene text writer); the
 * profiles themselves never hand a deeper value to the parser (`asTextOnly`).
 */
export function sanitizerNestingWithin(html: string): boolean {
    return htmlNestingWithin(readBySanitizer(html), { decodeEntities: true });
}

/**
 * `html` with every `<` as text, for a profile handed markup nested past the bound: htmlparser2's parse is quadratic
 * in depth, so the value is parsed as text and stored as its characters, never as markup. Linear, and markup-free (no
 * `<` is left to open an element); sanitising the result again gives the result.
 */
function asTextOnly(html: string): string {
    return html.replace(/</g, '&lt;');
}

// ─── Rich-text profile ──────────────────────────────────────────────

/**
 * Tags allowed in the rich-text profile. Headings, paragraphs, lists,
 * inline emphasis, links, code blocks, blockquotes, tables. No
 * `<script>`, `<style>`, `<iframe>`, `<object>`, `<embed>`, `<form>`,
 * `<input>`, no SVG, no MathML. The `sanitize-html` defaults already
 * exclude these, but we re-state the allowed set explicitly so a
 * library default change can't quietly widen it.
 */
const RICH_TEXT_ALLOWED_TAGS: string[] = [
    'p', 'br', 'hr',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'strong', 'em', 'u', 's', 'sub', 'sup', 'mark',
    'ul', 'ol', 'li',
    'blockquote',
    'code', 'pre',
    'a',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    'div', 'span',
];

/**
 * Per-tag attribute allowlist. Anything not listed here is stripped.
 * Notably, NO `style`, `class`, `id`, or any `on*` handlers anywhere.
 */
const RICH_TEXT_ALLOWED_ATTRS: Record<string, string[]> = {
    a: ['href', 'title', 'rel', 'target'],
    th: ['scope', 'colspan', 'rowspan'],
    td: ['colspan', 'rowspan'],
    code: ['data-language'],
    pre: ['data-language'],
};

/**
 * URL schemes accepted on `href` and friends. Note the deliberate
 * absence of `javascript:`, `data:` (except `data:image/...` which we
 * also exclude — embed images via the upload API instead), and
 * `vbscript:`. Relative URLs are accepted via
 * `allowProtocolRelative: false` + the schemes below being the only
 * legal protocol prefixes.
 */
const RICH_TEXT_ALLOWED_SCHEMES: string[] = ['http', 'https', 'mailto', 'tel'];

/**
 * Sanitise an HTML rich-text payload before persisting it.
 *
 * Behaviour:
 *   - Allowed tags: headings, paragraphs, lists, basic inline marks,
 *     links (`http`, `https`, `mailto`, `tel`), code blocks, tables.
 *   - All other tags are stripped (their text content is preserved; a
 *     dropped block leaves a space where its words would touch the next).
 *   - All attributes outside the per-tag allowlist are stripped — no
 *     `style`, `class`, `id`, `on*`.
 *   - All `<script>`, `<style>`, `<iframe>`, `<object>`, `<embed>` are
 *     dropped along with their text content (XSS sinks).
 *   - Links get `rel="noopener noreferrer"` and `target` gets coerced
 *     to `_blank` only when explicitly set — a bare link stays
 *     same-tab.
 *   - Returns `''` for `null` / `undefined` so callers can pipe an
 *     optional field through unconditionally.
 */
export function sanitizeRichTextHtml(input: string | null | undefined): string {
    if (input == null) return '';
    if (typeof input !== 'string') return '';
    const html = sanitizeHtml(sanitizerNestingWithin(input) ? input : asTextOnly(input), {
        allowedTags: [...RICH_TEXT_ALLOWED_TAGS, BLOCK_BREAK],
        allowedAttributes: RICH_TEXT_ALLOWED_ATTRS,
        allowedSchemes: RICH_TEXT_ALLOWED_SCHEMES,
        allowedSchemesAppliedToAttributes: ['href'],
        allowProtocolRelative: false,
        // Drop disallowed tags AND their text content for known XSS
        // sinks; for everything else, keep the inner text. This
        // matches user intent ("they tried to insert <script> with
        // text — strip the script AND don't ship the script body as
        // plain text") while preserving e.g. `<custom-tag>hi</custom-tag>`
        // → `hi`.
        nonTextTags: ['script', 'style', 'textarea', 'noscript', 'iframe', 'object', 'embed'],
        // Coerce `<a target="...">`: keep target only when it's a
        // recognised value, and always pair with a safe rel.
        transformTags: {
            // A block this profile drops leaves a break, so its words never fuse with the next (6.H-b).
            ...blockBreakTransforms(RICH_TEXT_DROPPED_BLOCK_TAGS),
            a: (tagName, attribs) => {
                const next: Record<string, string> = { ...attribs };
                // Force-safe relationship attrs.
                next.rel = 'noopener noreferrer';
                if (next.target && next.target !== '_blank' && next.target !== '_self') {
                    delete next.target;
                }
                return { tagName, attribs: next };
            },
        },
    });
    return closeBlockBreaks(html, true);
}

// ─── Words never fuse (6.H-b, owner decision 2026-12-05) ────────────

/**
 * Block-level elements a profile may DROP while keeping their text. A block separates its text from what stands
 * beside it, so removing the tag alone fused the words on either side: `keep<pre>preformatted</pre>` was stored as
 * `keeppreformatted`. A profile that drops one of these renames it to `BLOCK_BREAK` (allowed, no attributes) and
 * `closeBlockBreaks` removes them, putting ONE space where the words on either side would otherwise touch. Inline
 * elements (a link, `<sup>`, `<code>`, `<font>`) are not here: dropping one joins nothing that was apart.
 */
const DROPPED_BLOCK_TAGS: readonly string[] = [
    'address', 'article', 'aside', 'caption', 'center', 'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt',
    'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup',
    'legend', 'listing', 'main', 'menu', 'nav', 'optgroup', 'option', 'plaintext', 'pre', 'search', 'section',
    'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'xmp',
];
/** The placeholder a dropped block becomes for one pass (a custom element name no profile keeps otherwise). */
const BLOCK_BREAK = 'inkquisitor-block-break';
const BLOCK_BREAK_TAG = new RegExp(`</?${BLOCK_BREAK}>`, 'g');

function blockBreakTransforms(tags: readonly string[]): Record<string, sanitizeHtml.Transformer> {
    const out: Record<string, sanitizeHtml.Transformer> = {};
    for (const tag of tags) out[tag] = () => ({ tagName: BLOCK_BREAK, attribs: {} });
    return out;
}

/**
 * Every run of block breaks removed, and ONE space put where it stood only when the text on both sides would
 * otherwise touch: a non-space character before it and one after it. When the profile keeps tags (`keepsTags`), a
 * kept tag's `>` before or `<` after counts as a separation too (`Gone<p>` stays as it was); in the plain-text profile
 * every `<` and `>` left is text. Whitespace already there (a newline a caller put in to keep lines apart) is left
 * exactly as it was, and nothing is added at the very start or end. Linear: a split on the tag (no quantifier) and a
 * look at one character each side.
 */
function closeBlockBreaks(html: string, keepsTags: boolean): string {
    if (!html.includes(BLOCK_BREAK)) return html;
    const parts = html.split(BLOCK_BREAK_TAG);
    let out = parts[0];
    for (let i = 1; i < parts.length; i++) {
        const piece = parts[i];
        if (piece === '') continue;
        if (out !== '' && touches(out[out.length - 1], piece[0], keepsTags)) out += ' ';
        out += piece;
    }
    return out;
}

function touches(before: string, after: string, keepsTags: boolean): boolean {
    if (/\s/.test(before) || /\s/.test(after)) return false;
    return !keepsTags || (before !== '>' && after !== '<');
}

/** The blocks the rich-text profile does not keep (a rich-text value keeps its headings, tables, `pre` and `div`). */
const RICH_TEXT_DROPPED_BLOCK_TAGS: readonly string[] = DROPPED_BLOCK_TAGS.filter((t) => !RICH_TEXT_ALLOWED_TAGS.includes(t));

// ─── Prose profile (Phase 5.1) ──────────────────────────────────────

/**
 * Tags a manuscript scene may hold: prose and nothing else. Paragraphs, line
 * breaks, a scene-break rule, emphasis, block quotes and lists (letters,
 * signs, verse) — no headings (a scene is not sectioned; the outline is the
 * manuscript's structure), no links, tables, code or images.
 */
const SCENE_ALLOWED_TAGS: string[] = ['p', 'br', 'hr', 'strong', 'em', 'u', 's', 'blockquote', 'ul', 'ol', 'li', 'span'];

/** A mention's element id: an id as the database mints them (`cuid`), nothing else. */
const MENTION_ID = /^[a-z0-9]{1,64}$/;

/**
 * Sanitise a scene's text (the editor's HTML) before it is stored (Phase 5.1).
 * The prose allowlist above; every attribute stripped but a MENTION's
 * `data-mention` on a `<span>`, kept only when it is shaped like an element id
 * and `keepMention` accepts it (the usecase passes the ids of elements of the
 * scene's own book, `scene-html.ts`: a mention of anything else is plain text). Script-like elements go with their contents, as in the
 * rich-text profile. A block element the profile drops (a heading, `pre`, a `div`, a table's cells) leaves a space
 * where it stood, so the words on either side never fuse (`closeBlockBreaks`). Returns '' for a non-string.
 */
export function sanitizeSceneHtml(input: string | null | undefined, keepMention: (elementId: string) => boolean = () => true): string {
    if (input == null || typeof input !== 'string') return '';
    const html = sanitizeHtml(sanitizerNestingWithin(input) ? input : asTextOnly(input), {
        allowedTags: [...SCENE_ALLOWED_TAGS, BLOCK_BREAK],
        allowedAttributes: { span: ['data-mention'] },
        allowedSchemes: [],
        allowProtocolRelative: false,
        nonTextTags: ['script', 'style', 'textarea', 'noscript', 'iframe', 'object', 'embed'],
        transformTags: {
            ...blockBreakTransforms(DROPPED_BLOCK_TAGS),
            span: (tagName, attribs) => {
                const id = attribs['data-mention'];
                const kept: Record<string, string> = {};
                if (typeof id === 'string' && MENTION_ID.test(id) && keepMention(id)) kept['data-mention'] = id;
                return { tagName, attribs: kept };
            },
        },
    });
    return closeBlockBreaks(html, true);
}

// ─── Plain-text profile ─────────────────────────────────────────────

/** The block elements the other profiles keep, which the plain-text profile drops too (and so separates). */
const PLAIN_TEXT_BLOCK_TAGS: readonly string[] = ['p', 'br', 'hr', 'blockquote', 'ul', 'ol', 'li'];

/**
 * Decode the HTML entities an attacker could use to smuggle a `<` or `>`
 * past a tag-stripper: named (`&lt;`), decimal-numeric (`&#60;`) and
 * hex-numeric (`&#x3c;`). `&amp;` is decoded LAST so a single pass turns
 * `&amp;lt;` into `&lt;` (not `<`) — the caller loops, peeling one layer per
 * pass, so multi-level encodings still fully resolve. Invalid code points are
 * left verbatim rather than throwing.
 */
function decodeHtmlEntities(s: string): string {
    return s
        .replace(/&#x([0-9a-f]+);/gi, (m, hex: string) => codePointOrRaw(parseInt(hex, 16), m))
        .replace(/&#(\d+);/g, (m, dec: string) => codePointOrRaw(parseInt(dec, 10), m))
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&apos;|&#39;|&#x27;/gi, "'")
        .replace(/&#47;|&#x2f;/gi, '/')
        .replace(/&amp;/gi, '&');
}

function codePointOrRaw(cp: number, raw: string): string {
    if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return raw;
    }
    return String.fromCodePoint(cp);
}

/**
 * Every spelling `decodeHtmlEntities` decodes, as one pattern, case-insensitive as it is (`&#39;`, `&#x27;`, `&#47;`
 * and `&#x2f;` are numeric). Kept beside the decoder: a spelling added there is added here, or a value holding it is
 * taken for its own fixed point (`plainTextPassLeavesUnchanged`). Linear: a match is tried only at an `&`, and the
 * runs it reads after one never reach the next.
 */
const DECODED_ENTITY = /&(?:#x[0-9a-f]+;|#\d+;|lt;|gt;|quot;|apos;|amp;)/i;

/** A character after `<` that makes htmlparser2 read markup there: an ASCII letter (a tag), `!`, `?` or `/`. */
function opensMarkup(c: number): boolean {
    return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 33 /* ! */ || c === 63 /* ? */ || c === 47 /* / */;
}

/**
 * Does ONE pass of `sanitizePlainText` give `s` back exactly as it is? Read in one linear scan, never parsed, and
 * conservative: `true` only when `s` holds nothing `decodeHtmlEntities` decodes and no `<` that could open markup, a
 * `<` before an ASCII letter, `!`, `?` or `/` with a `>` somewhere after it. Every other `<` is text: htmlparser2 reads a
 * `<` before any other character as text, and `escapeUnclosedMarkup` hands one with no `>` after it to the parser as
 * `&lt;`. Then the pass forms no element and decodes nothing of the author's; what the parser writes back (`&amp;`,
 * `&lt;`, `&gt;`) the pass's own decode turns back, so `s` is the pass's fixed point and `sanitizePlainText` parses it
 * exactly twice. The freeform layer's work budget charges such a value two passes (audit A-114): `R&D`, `AT&T`, `Q&A`
 * and `I <3 it` among them. `false` says only that a pass MAY change `s`.
 */
export function plainTextPassLeavesUnchanged(s: string): boolean {
    if (DECODED_ENTITY.test(s)) return false;
    const lastClose = s.lastIndexOf('>');
    for (let i = s.indexOf('<'); i !== -1 && i < lastClose; i = s.indexOf('<', i + 1)) {
        if (opensMarkup(s.charCodeAt(i + 1))) return false;
    }
    return true;
}

/**
 * A `<` that can never close is text, not markup (issue #45, item 4).
 *
 * An HTML tokenizer reads `<` before a letter, `/`, `!` or `?` as the start
 * of a tag, comment or declaration, and one that reaches the end of the input
 * unclosed is DROPPED — with everything after it. So plain text such as
 * `if a<b then c` used to be stored as `if a`: the sanitiser threw away the
 * author's words, not markup. Here every `<` that cannot be closed is handed
 * to the parser as `&lt;`, so it stays text:
 *
 *   - a tag, a closing tag, a bogus comment or a processing instruction
 *     closes at a `>`, so a `<` with no `>` anywhere after it cannot close;
 *   - a comment (`<!--`) closes only at `-->`, so one with no `-->` after it
 *     cannot close (a lone `>` does not end it).
 *
 * Nothing that DOES close is touched: `<b>`, `</p>`, `<!-- x -->` and
 * `<img onerror=…>` are still markup and still stripped, so the guarantee
 * stands that what is returned forms no element under an HTML parser (a `<`
 * left as text has no `>` after it, and a tokenizer drops an unclosed tag at
 * the end of input rather than making an element of it). One linear pass: the
 * last `>` and the last `-->` are found once.
 *
 * What is still read as markup is what a browser would read as markup:
 * `a<b and b>c` holds a complete `<b and b>`, and is `ac`. Writing `a < b`
 * (a space after `<`) keeps it text, as in HTML.
 */
function escapeUnclosedMarkup(s: string): string {
    if (!s.includes('<')) return s;
    const lastClose = s.lastIndexOf('>');
    const lastCommentClose = s.lastIndexOf('-->');
    let out = '';
    let from = 0;
    for (let i = s.indexOf('<'); i !== -1; i = s.indexOf('<', i + 1)) {
        // `<!-->` and `<!--->` close themselves, so a `-->` from i + 2 on counts.
        const closes = s.startsWith('<!--', i) ? lastCommentClose >= i + 2 : i < lastClose;
        if (closes) continue;
        out += `${s.slice(from, i)}&lt;`;
        from = i + 1;
    }
    return out + s.slice(from);
}

/**
 * A plain value whose markup nests past `HTML_NESTING_MAX`, as entity-encoded
 * text: `&`, `<` and `>` written as entities, the non-converged fallback's
 * shape. It holds no `<`, so it forms no markup, and it is a fixed point: a
 * second sanitise decodes it one layer, back to the same deep markup, which is
 * encoded again. Linear; nothing parses the deep value.
 */
function markupAsText(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Strip all HTML from a field that has NO formatting (title, label,
 * single-line description, comment body).
 *
 * SECURITY — entity order matters. The naive "strip tags, THEN decode
 * entities" is a stored-XSS double-unescape: `sanitize-html` leaves an
 * entity-encoded `&lt;script&gt;` untouched (it isn't a tag), and decoding
 * afterwards reconstitutes a live `<script>` — the exact element the
 * sanitiser exists to remove. So an attacker only has to pre-encode their
 * payload to defeat it.
 *
 * The fix strips, then decodes, and LOOPS until the text stabilises: each
 * pass parses the value as HTML (removing what is markup), takes its text and
 * decodes one layer of entities, and the next pass parses THAT. So
 * `&lt;script&gt;` and even multi-level `&amp;lt;script&amp;gt;` materialise
 * into real tags on a later pass and are removed exactly like a raw
 * `<script>`, and the fixed point is text that a parse leaves unchanged: it
 * forms no markup. Innocuous entities (`&amp;`, `&quot;`, `&#39;`) still
 * resolve to their readable characters.
 *
 * The FIRST pass parses before it decodes (Phase 3.H). Decoding first turned
 * the text of a value that also holds real markup into markup of its own: a
 * rich-text `<p>if a&lt;b then c</p><p>…` decoded to `<p>if a<b then c<p>…`,
 * where `<b then c<p>` is one tag and the words went with it. Parsing first,
 * real markup goes and `&lt;b` becomes the text `<b`, which a later pass keeps
 * (`escapeUnclosedMarkup`: nothing after it closes it).
 *
 * The cost of decoding to a fixed point, kept on purpose: an entity written
 * as text (`&amp;lt;`, meant literally) is read as what it encodes (`<`). A
 * single decode would leave the stored value changing under a second
 * sanitise, so an exported value would not import back as itself, and would
 * let a pre-encoded tag through one layer down.
 */
export function sanitizePlainText(input: string | null | undefined): string {
    if (input == null) return '';
    if (typeof input !== 'string') return '';

    /**
     * One pass: what is markup goes, and the text is decoded one layer by OUR
     * decoder (the parser decodes nothing: `decodeEntities: false`), so an
     * encoded control character (`&#0;`) is the character, which the callers'
     * `stripControlChars` removes, not the parser's replacement character.
     * Null when the markup nests past `HTML_NESTING_MAX` (A-113): such a value
     * is never parsed (the parse is quadratic in depth), whether it arrived
     * deep or a decoded layer made it so.
     */
    const strip = (s: string): string | null => {
        const prepared = escapeUnclosedMarkup(s);
        if (!htmlNestingWithin(readBySanitizer(prepared), { decodeEntities: false })) return null;
        return closeBlockBreaks(
            sanitizeHtml(prepared, {
                allowedTags: [BLOCK_BREAK],
                allowedAttributes: {},
                // Every block element goes here, the prose ones too: `<p>a</p><p>b</p>` is `a b`, never `ab`.
                transformTags: blockBreakTransforms([...DROPPED_BLOCK_TAGS, ...PLAIN_TEXT_BLOCK_TAGS]),
                parser: { decodeEntities: false },
            }),
            false,
        );
    };
    const pass = (s: string): string | null => {
        const stripped = strip(s);
        return stripped === null ? null : decodeHtmlEntities(stripped);
    };

    const first = pass(input);
    // Nested past the bound: the value as entity-encoded text (see `markupAsText`).
    if (first === null) return markupAsText(input);
    let current = first;
    let next = pass(current);
    // Peel one encoding layer per pass until stable. The bound is a backstop
    // against a pathological input; a handful of layers resolves any real one.
    for (let i = 0; next !== null && next !== current && i < 8; i++) {
        current = next;
        next = pass(current);
    }
    if (next === null) return markupAsText(current);
    if (next !== current) {
        // Did not converge — return the sanitiser's (entity-encoded, tag-free)
        // form, which is always safe, over a possibly-unsafe decode. (`current`
        // passed the nesting check in the pass that read it.)
        return strip(current) ?? markupAsText(current);
    }
    // Fixed point: a parse of `current` leaves it as it is, so it forms no
    // markup, and it is the readable literal text.
    return current;
}

