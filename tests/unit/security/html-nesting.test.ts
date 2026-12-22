/**
 * Markup nested past `HTML_NESTING_MAX` is never parsed (audit A-113).
 *
 * htmlparser2's open-element stack is an array it `unshift`s and `shift`s, so a parse costs the square of the
 * nesting depth: one 800 KB scene save of `<p>` and 200,000 `<em>` held the event loop for half a minute. The
 * check reads a value exactly as the guarded parse would and stops at the bound; every profile of the sanitiser,
 * the scene's mention read, rich-text field values and the source reader ask it before they parse.
 *
 * Work is COUNTED, never timed: `Parser.prototype.onopentagname` is the tokenizer's call for every element any
 * htmlparser2 parse meets, the sanitiser's included, so the number of calls is the parse's work.
 */
import { Parser } from 'htmlparser2';
import { HTML_NESTING_MAX, htmlNestingWithin } from '@/lib/security/html-nesting';
import { sanitizePlainText, sanitizerNestingWithin, sanitizeRichTextHtml, sanitizeSceneHtml } from '@/lib/security/sanitize';
import { mentionCandidates, sceneHtmlNestingWithin } from '@/lib/manuscript/scene-html';
import { normaliseFieldValue } from '@/lib/bible/field-values';
import { getFieldDef } from '@/lib/bible/templates';

const nested = (depth: number, tag = 'em') => `<${tag}>`.repeat(depth) + 'x' + `</${tag}>`.repeat(depth);
/**
 * Far past the bound, but not a scene's whole raw bound (400,000 levels): should the bound regress, a parse of this
 * still ends in a fraction of a second and the counts below say so, instead of holding the shard for minutes.
 */
const DEPTH = 20_000;
const DEEP = '<p>' + '<em>'.repeat(DEPTH);

function opensDuring(fn: () => void): number {
    const spy = jest.spyOn(Parser.prototype, 'onopentagname');
    try {
        fn();
        return spy.mock.calls.length;
    } finally {
        spy.mockRestore();
    }
}

describe('htmlNestingWithin', () => {
    it('admits exactly HTML_NESTING_MAX open elements, and no more', () => {
        expect(htmlNestingWithin(nested(HTML_NESTING_MAX))).toBe(true);
        expect(htmlNestingWithin(nested(HTML_NESTING_MAX + 1))).toBe(false);
        expect(htmlNestingWithin('no markup at all')).toBe(true);
    });

    it('stops at the bound: a value far deeper costs the bound in work, not its depth', () => {
        let within = true;
        const opens = opensDuring(() => {
            within = htmlNestingWithin(DEEP);
        });
        expect(within).toBe(false);
        expect(opens).toBeLessThanOrEqual(HTML_NESTING_MAX + 1);
    });

    it('reads as the parser does: implied closes and void elements never count as nesting', () => {
        expect(htmlNestingWithin('<p>a'.repeat(10_000))).toBe(true);
        expect(htmlNestingWithin('<li>a'.repeat(10_000))).toBe(true);
        expect(htmlNestingWithin('a<br>'.repeat(10_000))).toBe(true);
        expect(htmlNestingWithin('<p>a</p>'.repeat(10_000))).toBe(true);
    });

    it('is not fooled by a spelling that hides an open element from a pattern but not from the parser', () => {
        const deep = HTML_NESTING_MAX + 1;
        // A `>` and a close tag inside a quoted attribute value: one open element each, to the parser.
        expect(htmlNestingWithin('<em title="></em>">'.repeat(deep))).toBe(false);
        // A close tag inside raw text (a style element) closes nothing.
        expect(htmlNestingWithin('<em><style></em></style>'.repeat(deep))).toBe(false);
        // Inside SVG a style element is not raw text, so the markup in it opens elements.
        expect(htmlNestingWithin('<svg><style>' + '<em>'.repeat(deep))).toBe(false);
        // A close tag for an element that is not open closes nothing.
        expect(htmlNestingWithin('<em></b>'.repeat(deep))).toBe(false);
    });

    it('reads a CDATA section as the sanitiser does, which spells it as a bogus comment first', () => {
        // (The bogus comment ends at the first `>`, the first `<em>`'s: one element fewer than written.)
        const hidden = '<![CDATA[' + '<em>'.repeat(HTML_NESTING_MAX + 2) + ']]>';
        // htmlparser2 alone reads the section to `]]>`, hiding the markup in it…
        expect(htmlNestingWithin(hidden)).toBe(true);
        // …but sanitize-html parses it, so the sanitiser's check sees it.
        expect(sanitizerNestingWithin(hidden)).toBe(false);
    });
});

describe('the sanitiser never parses a value nested past the bound', () => {
    it.each([
        ['sanitizeSceneHtml', (v: string) => sanitizeSceneHtml(v)],
        ['sanitizeRichTextHtml', (v: string) => sanitizeRichTextHtml(v)],
        ['sanitizePlainText', (v: string) => sanitizePlainText(v)],
    ])('%s: bounded work, no element formed, every character kept, and a fixed point', (_name, sanitise) => {
        let out = '';
        const opens = opensDuring(() => {
            out = sanitise(DEEP);
        });
        // The check's own reads, a few at most: never the thousands of elements of the value.
        expect(opens).toBeLessThanOrEqual(4 * (HTML_NESTING_MAX + 1));
        expect(out).not.toContain('<');
        expect(out.split('&lt;em&gt;').length - 1).toBe(DEPTH);
        expect(sanitise(out)).toBe(out);
    });

    it('a plain value that becomes deep only once a layer of entities is decoded is never parsed either', () => {
        const encoded = '&lt;em&gt;'.repeat(DEPTH);
        let out = '';
        const opens = opensDuring(() => {
            out = sanitizePlainText(encoded);
        });
        expect(opens).toBeLessThanOrEqual(4 * (HTML_NESTING_MAX + 1));
        expect(out).not.toContain('<');
        expect(sanitizePlainText(out)).toBe(out);
    });

    it('leaves markup within the bound exactly as it was', () => {
        const within = `<p>${nested(HTML_NESTING_MAX - 1)}</p>`;
        expect(sanitizeSceneHtml(within)).toBe(within);
        expect(sanitizeRichTextHtml(within)).toBe(within);
        expect(sanitizePlainText(within)).toBe('x');
    });
});

describe('the write paths refuse a value nested past the bound before parsing it', () => {
    it('a rich-text field value is refused TOO_LONG', () => {
        const rich = getFieldDef('CHARACTER', 'wound')!;
        let result: ReturnType<typeof normaliseFieldValue> | null = null;
        const opens = opensDuring(() => {
            result = normaliseFieldValue(rich, `<p>${'<em>'.repeat(DEPTH)}x</p>`);
        });
        expect(result).toEqual({ ok: false, reason: 'TOO_LONG' });
        expect(opens).toBeLessThanOrEqual(HTML_NESTING_MAX + 1);
        expect(normaliseFieldValue(rich, `<p>${nested(HTML_NESTING_MAX - 1)}</p>`).ok).toBe(true);
    });

    it("a scene's raw text is out of bounds for both of its parses, and its mention read reads none of it", () => {
        expect(sceneHtmlNestingWithin(DEEP)).toBe(false);
        expect(sceneHtmlNestingWithin('<![CDATA[' + '<em>'.repeat(HTML_NESTING_MAX + 2) + ']]>')).toBe(false);
        expect(sceneHtmlNestingWithin(`<p>${nested(HTML_NESTING_MAX - 1)}</p>`)).toBe(true);
        let ids: string[] = [];
        const opens = opensDuring(() => {
            ids = mentionCandidates(DEEP + '<span data-mention="abc">A</span>');
        });
        expect(ids).toEqual([]);
        expect(opens).toBeLessThanOrEqual(HTML_NESTING_MAX + 1);
        expect(mentionCandidates('<p><span data-mention="abc">A</span></p>')).toEqual(['abc']);
    });
});
