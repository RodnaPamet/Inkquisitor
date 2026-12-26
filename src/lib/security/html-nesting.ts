/**
 * HTML nesting depth, bounded before any parse of untrusted HTML (audit A-113).
 *
 * htmlparser2 (the parser sanitize-html and every reader here use) keeps its open-element stack with
 * `Array.unshift` / `shift`, so each element opened or closed costs the depth of the stack, and a parse is
 * QUADRATIC in nesting: `'<p>' + '<em>'.repeat(200_000)`, 800 KB, held the event loop for about half a minute in
 * the sanitiser alone. No length bound helps, because the cost is in the depth, not the size: a scene's raw bound
 * (1.6M characters) holds 400,000 levels.
 *
 * `htmlNestingWithin(html, options)` answers whether a parse of `html` with `options` keeps at most
 * `HTML_NESTING_MAX` elements open at once (a void element counting while it is read). It runs htmlparser2's OWN
 * parser and stops at the first element past the bound, so the stack it holds is never deeper than the bound and the
 * check is linear in the input; and it reads the input exactly as the parse it guards will (implied closes, void
 * elements, raw text, foreign content, CDATA), so no spelling is deep to the one and shallow to the other. A
 * hand-written tag scanner cannot promise that: `<em title="></em>">` is one open element to the parser and an open
 * and a close to a pattern. So pass EXACTLY the string the guarded parse will read, with its options.
 *
 * The bound is far past anything the editors write (a scene's prose nests a few levels, a list inside a quote a
 * dozen) and close enough that a parse of the largest input at that depth costs no more than a few times a flat one.
 */
import { Parser, type ParserOptions } from 'htmlparser2';

/** The most elements open at once that any HTML Inkquisitor parses from a writer may hold. */
export const HTML_NESTING_MAX = 256;

/** Thrown from inside the parser's callbacks to stop it, and caught here alone. */
class NestingExceeded extends Error {}
const EXCEEDED = new NestingExceeded('nesting bound passed');

/** Does a parse of `html` with `options` keep at most `max` elements open at once? Linear in `html`. */
export function htmlNestingWithin(html: string, options: ParserOptions = {}, max: number = HTML_NESTING_MAX): boolean {
    if (!html.includes('<')) return true;
    let depth = 0;
    const parser = new Parser(
        {
            onopentagname() {
                depth += 1;
                if (depth > max) throw EXCEEDED;
            },
            onclosetag() {
                depth -= 1;
            },
        },
        options,
    );
    try {
        parser.parseComplete(html);
    } catch (err) {
        if (err === EXCEEDED) return false;
        throw err;
    }
    return true;
}
