/**
 * AN AUTHOR'S LINE AS INK SOURCE (12.9, D75). Ink reads many characters as its own: a line that holds one would be cut,
 * turned into a jump or refused by the compiler. So each is written with a backslash in front, and the words that come out
 * when the story is played are the words that went in. NEVER CHANGE THE WORDS: this module adds backslashes and nothing
 * else, and `check.ts` plays every export back to prove it.
 *
 * THE RULES, each tried with the real inkjs 2.4.1 before it was written here (the 12.9b implementation note holds the
 * runs):
 *
 *   anywhere      `{ } | # \`              a backslash in front
 *                 `->`  `<-`  `<>`         a backslash in front of the first character
 *                 `//`  `/*`               a backslash BETWEEN the two: ink removes comments before it reads a line, so
 *                                          one in front (`\//`) still loses the rest of the line
 *   in a choice   `[ ]`                    a backslash in front
 *                 `~` as its first character   a backslash in front: `* [~ …]` does not compile
 *   line start    `* + - = ~`              a backslash in front
 *                 `TODO` `INCLUDE` `EXTERNAL` `VAR` `CONST` `LIST`   a backslash in front of the first letter
 *
 * `TODO` IS A NOTE WITH OR WITHOUT ITS COLON: ink drops a line that starts `TODO later`, `TODO : later` or `TODO. later`
 * as it drops `TODO: later` (any character after the word that could not go on a name). So the word alone is the rule,
 * and a backslash in front of a letter that needed none changes nothing that is printed (`\TODOS` prints `TODOS`).
 *
 * WHAT INK DOES TO SPACES it does whatever is escaped: a run of spaces and tabs is printed as one space, and a line has
 * none at its ends. `asInkPrints` is that rule, and what the check compares with. A line break cannot be in a line at all,
 * so a paragraph that holds one is as many lines (`inkLines`).
 *
 * Pure and client-safe.
 */

/** Every line break ink ends a line at, and the carriage return, which the compiler refuses in the middle of one. */
const LINE_BREAK = /\r\n|\r|\n/;

/** A text as ink prints it: runs of spaces and tabs as one space, none at the ends. */
export function asInkPrints(text: string): string {
    return text.replace(/[ \t]+/g, ' ').replace(/^ | $/g, '');
}

/** The lines of one paragraph, as ink will print each. A line with nothing to print is no line. */
export function inkLines(paragraph: string): string[] {
    return paragraph
        .split(LINE_BREAK)
        .map(asInkPrints)
        .filter((line) => line !== '');
}

/** Whether a text can be ONE line of ink: something to print, and no line break. */
export function isOneInkLine(text: string): boolean {
    return !LINE_BREAK.test(text) && asInkPrints(text) !== '';
}

const ALWAYS = new Set(['{', '}', '|', '#', '\\']);
const IN_A_CHOICE = new Set(['[', ']']);
const AT_THE_START = new Set(['*', '+', '-', '=', '~']);
const WORDS_AT_THE_START = ['TODO', 'INCLUDE', 'EXTERNAL', 'VAR', 'CONST', 'LIST'];

function escaped(text: string, inChoice: boolean): string {
    let out = '';
    for (let i = 0; i < text.length; i++) {
        const c = text.charAt(i);
        const next = text.charAt(i + 1);
        if (ALWAYS.has(c) || (inChoice && IN_A_CHOICE.has(c))) out += `\\${c}`;
        else if ((c === '-' && next === '>') || (c === '<' && (next === '-' || next === '>'))) out += `\\${c}`;
        else if (c === '/' && (next === '/' || next === '*')) out += '/\\';
        else out += c;
    }
    return out;
}

/** One line of text (`inkLines` gives them), as ink source. */
export function escapeInkLine(line: string): string {
    const body = escaped(line, false);
    // A backslash is already there when the line starts with `->` or with a character escaped anywhere.
    const startsEscaped = body.startsWith('\\');
    const first = line.charAt(0);
    if (!startsEscaped && (AT_THE_START.has(first) || WORDS_AT_THE_START.some((word) => line.startsWith(word)))) return `\\${body}`;
    return body;
}

/** One choice's text (`asInkPrints` of the author's words), as what stands between the brackets of `* [ ]`. */
export function escapeInkChoice(text: string): string {
    const body = escaped(text, true);
    return text.startsWith('~') ? `\\${body}` : body;
}
