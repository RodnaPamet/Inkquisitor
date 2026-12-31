/**
 * CRAFT-FRAMEWORK NAMES THE PRODUCT DOES NOT USE (roadmap hazard 3; 1.1's neutral labels; 6.H item 5, owner decision
 * 2026-12-04, D41). Structure ideas are free to use; a published framework's NAME, beat labels and worksheets are its
 * author's, and some may be trademarks (unverified: counsel's question). Counsel reviews the list and the product's wording before public
 * launch (`docs/launch-reviews/trademark-review.md`); until then the scan holds the product to none of them.
 *
 * Each entry says why it is on the list. A name is matched case-insensitively and in its common variants: any
 * spacing, hyphen or underscore between the words, a straight or curly apostrophe or none, a possessive, accents
 * folded, invisible characters and trademark signs removed (a ™ or ℠ would otherwise fold to the letters "tm" or "sm"
 * and glue itself to the name, so "Minto™" would not end its word). Every pattern is a fixed sequence with bounded
 * separators and no nested quantifier, so a match is linear in the text.
 *
 * Where a name is made of ordinary words, its pattern takes the name's own wording and no more, so plain English
 * passes: the two journey titles Phase 8 adds (D61) match only where "journey" ends its word ("the heroine journeys
 * home" passes); TV Tropes only as the site's plural name ("a TV trope" passes); and Truby's steps only beside his name
 * or in his book's own phrases (the 22 story steps or building blocks, a 22-step story, "22 steps to becoming"), so
 * "climbed 22 steps to the door" passes. The Seven-Point entry stays broad on purpose: "seven-point" is the method's
 * whole name, so a seven-point scale is refused and is worded otherwise. Bartle, a surname whose letters begin other
 * words, ends where its word ends (D110, owner decision 2026-12-29): "Bartle", "Bartle’s" (any apostrophe), "Bartles"
 * (the possessive without its apostrophe) and "Bartle types" are refused, and Bartlett (the pear and the surname),
 * Bartleby and Bartlemas pass; the possessive is read ahead of the match, so what matches is "bartle" as before.
 *
 * A FILE IS READ AS ITS READER SEES IT (`frameworkNamesInFile`), never as written alone: a JSON file's strings once
 * parsed; a TypeScript file's string and template literals once cooked, each chain of literals joined with `+` as the
 * one string it makes, and its JSX text as React renders it (each line trimmed, blank lines dropped, the lines joined by
 * one space; an element's text and its literal children, `{' '}` among them, as one run); every reading again with its
 * HTML character references decoded (Markdown and JSX decode them); and each
 * of those again with every run of whitespace that holds at most one line break read as one space, as a browser,
 * Starlight and React read a line wrap and its indentation. An escape is an ordinary way to write an apostrophe
 * (Python's `json.dumps` writes ’ as `\u2019`), and the raw text holds the escape, not the character, so a raw scan
 * alone passes `Writer\u2019s Journey` unseen; a wrapped line (`Story\n   Grid`, a help page's list item continued
 * under its text) and a concatenation (`'Story ' +\n 'Grid'`) put more between the words than a separator admits. The
 * fold leaves a run of two or more line breaks as it is (a paragraph break in Markdown), so it makes no name across two
 * paragraphs; JSX drops a blank line, and its rendered text does too. The raw text is still scanned, so a reading only
 * ever adds a hit.
 *
 * NOT ON THE LIST, by judgement: Kishōtenketsu (a four-part form of East Asian narrative, a genre term with no
 * author or brand, like "three-act structure" or "in medias res"); "inciting incident", "midpoint", "climax" and
 * other craft words in general use.
 */
import { Parser } from 'htmlparser2';
import * as ts from 'typescript';

export interface FrameworkName {
    /** The name as its owner spells it. */
    readonly name: string;
    /** Why it is on the list. */
    readonly why: string;
    readonly pattern: RegExp;
}

const SEP = '[\\s\\-_.‐-―]{0,3}';
const APOS = "['’ʼ`]?";

/** What stands between two items of one list, in prose or in code: commas, quotes, slashes, a line wrap, an "and". */
const LIST = '[\\s,;:/|&"\'\\-]{1,12}(?:and\\s{1,3}["\']?)?';
const MDA_LABEL = '(?:sensation|fantasy|narrative|challenge|fellowship|discovery|expression|submission)';
const BARTLE_LABEL = '(?:achievers?|explorers?|sociali[sz]ers?|killers?)';

export const FRAMEWORK_NAMES: readonly FrameworkName[] = [
    { name: 'Save the Cat', why: 'Blake Snyder’s screenwriting method and its beat sheet, sold as books, software and courses under the name.', pattern: new RegExp(`\\bsave${SEP}the${SEP}cat`, 'u') },
    { name: "Hero's Journey", why: 'Joseph Campbell’s monomyth as Christopher Vogler adapted it; the name of books and courses with their own stage labels.', pattern: new RegExp(`\\bhero(?:${APOS}s|es)?${SEP}journey`, 'u') },
    { name: 'Monomyth', why: 'Campbell’s own name for the same structure.', pattern: /\bmonomyth/u },
    { name: 'Snowflake Method', why: 'Randy Ingermanson’s novel-planning method, sold as books and software under the name.', pattern: /\bsnowflake/u },
    { name: 'Story Grid', why: 'Shawn Coyne’s editing method, and the name of his company and its courses.', pattern: new RegExp(`\\bstory${SEP}grid`, 'u') },
    { name: 'Seven-Point Story Structure', why: 'Dan Wells’s plotting method, taught under the name.', pattern: new RegExp(`\\b(?:seven|7)${SEP}point\\b`, 'u') },
    { name: "Dan Harmon's Story Circle", why: 'Dan Harmon’s eight-step structure, known by his name and as the story circle.', pattern: new RegExp(`\\b(?:story${SEP}circle|dan${SEP}harmon)`, 'u') },
    { name: 'Freytag’s Pyramid', why: 'Gustav Freytag’s five-part analysis of drama, taught under his name with its own labels.', pattern: /\bfreytag/u },
    { name: 'Fichtean Curve', why: 'John Gardner’s named shape (after Fichte), taught under the name with its own labels.', pattern: /\bfichtean/u },
    { name: 'Dramatica', why: 'A story theory sold as commercial software under the name; named in roadmap hazard 3.', pattern: /\bdramatica/u },
    // Phase 8's names (D61, owner decision 2026-12-27): the pattern work stands next to these, so they join the scan.
    { name: "The Writer's Journey", why: 'Christopher Vogler’s book and course adapting Campbell’s structure for writers, sold under the title with its own stage and character labels.', pattern: new RegExp(`\\bwriter(?:${APOS}s|s${APOS})?${SEP}journey(?!\\p{L})`, 'u') },
    { name: 'The Pyramid Principle', why: 'Barbara Minto’s method for structuring business writing: the title of her book and the name of the courses she teaches it in.', pattern: new RegExp(`\\bpyramid${SEP}principle`, 'u') },
    { name: 'Minto', why: 'The same method under its author’s name (“the Minto Pyramid”, “the Minto method”).', pattern: /\bminto\b/u },
    { name: 'SCQ(A)', why: 'Minto’s Situation–Complication–Question(–Answer) opening, taught under its initials as part of her method.', pattern: new RegExp(`\\bs${SEP}c${SEP}q(?:${SEP}a)?(?![\\p{L}\\p{N}])`, 'u') },
    { name: 'TV Tropes', why: 'A wiki whose trope names and pages are its contributors’ own, published under the site’s name; the pattern work never seeds from it (D52, D61).', pattern: new RegExp(`\\btv${SEP}tropes\\b`, 'u') },
    { name: 'The Seven Basic Plots', why: 'Christopher Booker’s book naming seven plots with its own labels, known by its title.', pattern: new RegExp(`\\b(?:seven|7)${SEP}basic${SEP}plots?\\b`, 'u') },
    { name: 'The Anatomy of Story', why: 'John Truby’s book and the screenwriting courses he teaches under the title.', pattern: new RegExp(`\\banatomy${SEP}of${SEP}story\\b`, 'u') },
    { name: "Truby's 22 Steps", why: 'Truby’s twenty-two-step structure from the same book, taught under his name and as the 22 steps or building blocks.', pattern: new RegExp(`\\b(?:truby|(?:22|twenty${SEP}two)${SEP}(?:story${SEP}steps?\\b|steps?${SEP}(?:story\\b|to${SEP}becoming\\b)|building${SEP}blocks?\\b))`, 'u') },
    { name: 'Story Genius', why: 'Lisa Cron’s book and the method and courses she teaches under its title.', pattern: new RegExp(`\\bstory${SEP}genius`, 'u') },
    { name: 'Story Engineering', why: 'Larry Brooks’s book and his structure taught under its title.', pattern: new RegExp(`\\bstory${SEP}engineering`, 'u') },
    { name: "The Heroine's Journey", why: 'Maureen Murdock’s book (and Gail Carriger’s, later) answering Campbell’s structure with stages of its own, known by the title.', pattern: new RegExp(`\\bheroine(?:${APOS}s|s${APOS})?${SEP}journey(?!\\p{L})`, 'u') },
    // Phase 12's names (D74; docs/game/research/game-dissection.md 6.5): the published methods of game design a game
    // project's wording stands next to. Its plain words are not on the list: loop, mechanic, economy, quest, boss.
    { name: 'MDA framework', why: 'Hunicke, LeBlanc and Zubek’s framework (mechanics, dynamics, aesthetics), taught under its initials.', pattern: new RegExp(`\\b(?:mda\\b|mechanics${LIST}dynamics${LIST}aesthetics\\b)`, 'u') },
    { name: 'Sensation, fantasy, narrative, challenge, fellowship, discovery, expression, submission', why: 'The eight kinds of fun the MDA paper names, a set of labels of its own: each word alone is plain English, so four of them listed together is what is refused.', pattern: new RegExp(`\\b${MDA_LABEL}(?:${LIST}${MDA_LABEL}){3}\\b`, 'u') },
    { name: 'Machinations', why: 'Joris Dormans’s diagrams for game economies, and the commercial tool sold under the name. The plural alone: one machination passes.', pattern: /\bmachinations\b/u },
    { name: 'Octalysis', why: 'Yu-kai Chou’s gamification framework, sold as a book, courses and certificates under the name.', pattern: /\boctalysis/u },
    { name: 'A Book of Lenses', why: 'Jesse Schell’s design book and the deck of cards sold with it, whose numbered lenses are its own.', pattern: new RegExp(`\\b(?:book|deck)${SEP}of${SEP}lenses\\b`, 'u') },
    { name: 'Bartle’s player types', why: 'Richard Bartle’s four kinds of player, taught and tested for under his name; the four labels listed together are the same set.', pattern: new RegExp(`\\b(?:bartle(?=(?:${APOS}s)?(?![a-z]))|${BARTLE_LABEL}(?:${LIST}${BARTLE_LABEL}){3}\\b)`, 'u') },
    { name: 'Quantic Foundry', why: 'The company whose Gamer Motivation Profile sorts players by its own named motivations.', pattern: new RegExp(`\\b(?:quantic${SEP}foundry|gamer${SEP}motivation${SEP}(?:profile|model)\\b)`, 'u') },
    { name: 'Ludii', why: 'A general game system and the language of named game parts it describes games in.', pattern: /\bludii\b/u },
];

/** The trademark signs (™ ℠ ® and the raised MC, MD and MR signs), removed before NFKD folds ™ and ℠ into letters. */
const TRADEMARK_SIGNS = /[™℠®\u{1F16A}-\u{1F16C}]/gu;

/** Text as the scan reads it: trademark signs removed, compatibility-folded, accents and invisible characters removed, lower case. */
export function foldForScan(text: string): string {
    return text
        .replace(TRADEMARK_SIGNS, '')
        .normalize('NFKD')
        .replace(/[̀-ͯ­​-‍⁠﻿]/gu, '')
        .toLowerCase();
}

/** Every framework name in `text`: the name and the words that matched, empty when there is none. */
export function frameworkNamesIn(text: string): Array<{ name: string; match: string }> {
    const folded = foldForScan(text);
    const out: Array<{ name: string; match: string }> = [];
    for (const f of FRAMEWORK_NAMES) {
        const m = f.pattern.exec(folded);
        if (m) out.push({ name: f.name, match: m[0] });
    }
    return out;
}

/** Every string anywhere in a JSON-shaped value (keys included: a key can be a label). */
export function stringsIn(value: unknown): string[] {
    if (typeof value === 'string') return [value];
    if (Array.isArray(value)) return value.flatMap(stringsIn);
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => [k, ...stringsIn(v)]);
    return [];
}

/** A reading's strings joined by a character no pattern's separator admits, so no name is made across two strings. */
const STRING_JOIN = '\u0000';

/** One line break: CR LF, LF, CR, or a Unicode line or paragraph separator. */
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/g;

/**
 * `text` with every run of whitespace that holds at most one line break read as one space (a line wrap and the
 * indentation after it, as a browser, Starlight and React read them). A run holding two or more is a paragraph break
 * and is left as it is, so no name is made across two paragraphs.
 */
export function whitespaceFolded(text: string): string {
    return text.replace(/\s+/gu, (run) => ((run.match(LINE_BREAK)?.length ?? 0) <= 1 ? ' ' : run));
}

/** A JSX text's spaces and tabs, the only characters JSX trims around a line break. */
const isJsxIndent = (c: string): boolean => c === ' ' || c === '\t';

/**
 * JSX text as React renders it (JSX's own rule, Babel's `cleanJSXElementLiteralChild` and TypeScript's emitter alike):
 * the text cut at its line breaks, each line's spaces and tabs trimmed where it meets a break, the lines holding nothing
 * else dropped, and the rest joined by one space. Character references are left as written, as JSX trims before it
 * decodes them; the reading decoded later reads them.
 */
export function jsxRenderedText(raw: string): string {
    const lines = raw.split(/\r\n|\n|\r/);
    const kept: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        let from = 0;
        let to = line.length;
        if (i > 0) while (from < to && isJsxIndent(line[from])) from++;
        if (i < lines.length - 1) while (to > from && isJsxIndent(line[to - 1])) to--;
        const trimmed = line.slice(from, to).replace(/\t/g, ' ');
        if (trimmed !== '') kept.push(trimmed);
    }
    return kept.join(' ');
}

/** An expression with its parentheses taken off. */
function unparenthesised(node: ts.Expression): ts.Expression {
    let e = node;
    while (ts.isParenthesizedExpression(e)) e = e.expression;
    return e;
}

const isPlus = (node: ts.Node): node is ts.BinaryExpression => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;

/** The operands of a chain of `+`, in order, through parentheses: `a + ('b' + c)` is `a`, `'b'`, `c`. */
function plusOperands(node: ts.Expression, out: ts.Expression[]): void {
    const e = unparenthesised(node);
    if (isPlus(e)) {
        plusOperands(e.left, out);
        plusOperands(e.right, out);
    } else {
        out.push(e);
    }
}

/**
 * The text a chain of `+` shows its reader, as one string: each string or template literal's cooked text where it
 * stands, a template literal's substitutions and every other operand a break (a `STRING_JOIN`), since the reader sees a
 * value there, not the literals' words side by side. Two literals next to each other in a chain are next to each other
 * in the string it makes, whatever its parentheses.
 */
function plusChainText(chain: ts.BinaryExpression): string {
    const operands: ts.Expression[] = [];
    plusOperands(chain, operands);
    return operands
        .map((e) => {
            if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
            if (ts.isTemplateExpression(e)) return [e.head.text, ...e.templateSpans.map((s) => s.literal.text)].join(STRING_JOIN);
            return STRING_JOIN;
        })
        .join('');
}

/** Whether a `+` is an operand of a larger chain of `+` (through parentheses), which reads it with the rest. */
function insidePlusChain(node: ts.Node): boolean {
    let p = node.parent;
    while (p && ts.isParenthesizedExpression(p)) p = p.parent;
    return p !== undefined && isPlus(p);
}

/** A JSX child's text as React renders it, or null when the child is no text (an element, a value React shows). */
function jsxChildText(child: ts.JsxChild): string | null {
    if (ts.isJsxText(child)) return jsxRenderedText(child.text);
    if (ts.isJsxExpression(child)) {
        // `{/* a comment */}` renders nothing; a string or template literal with no substitution renders its text.
        if (child.expression === undefined) return '';
        const e = unparenthesised(child.expression);
        if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
    }
    return null;
}

/**
 * A JSX element's children as React renders them, as one string: its text and its literal children (`{' '}`, as
 * Prettier writes a space at a wrap, and `{'Save the '}`) side by side, each element or value a break, since React
 * renders adjacent text children as one run of text.
 */
function jsxChildrenText(children: ts.NodeArray<ts.JsxChild>): string {
    return children.map((c) => jsxChildText(c) ?? STRING_JOIN).join('');
}

/**
 * Every cooked string a TypeScript (or JavaScript) source shows: its string and template literals, each chain of `+`
 * as the one string it makes (beside its literals one by one), JSX text as React renders it, and each JSX element's
 * text and literal children as the one run of text React renders them as.
 */
function sourceStrings(file: string, text: string): string[] {
    const kind = /\.tsx$/i.test(file) ? ts.ScriptKind.TSX : /\.jsx$/i.test(file) ? ts.ScriptKind.JSX : /\.[cm]?js$/i.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
    const out: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
            out.push(node.text);
        } else if (ts.isJsxText(node)) {
            const rendered = jsxRenderedText(node.text);
            if (rendered !== '') out.push(rendered);
        } else if (isPlus(node) && !insidePlusChain(node)) {
            out.push(plusChainText(node));
        } else if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
            out.push(jsxChildrenText(node.children));
        }
        ts.forEachChild(node, visit);
    };
    // Parent links on, so a `+` knows whether it is an operand of a larger chain.
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind));
    return out;
}

/** `text` with its HTML character references decoded (`&rsquo;`, `&#8217;`, `&iacute;`), and nothing else read as markup. */
export function htmlReferencesDecoded(text: string): string {
    let out = '';
    const parser = new Parser({
        ontext: (t) => {
            out += t;
        },
    });
    // Every "<" is written as a reference first, so the parser meets no tag and returns the whole text.
    parser.write(text.replace(/</g, '&lt;'));
    parser.end();
    return out;
}

/**
 * Every framework name in a file of the product's wording, read as its reader sees it (the header): the raw text, a
 * JSON file's parsed strings, a TypeScript file's cooked literals, `+` chains and rendered JSX text, each of those with
 * its HTML character references decoded, and every one of them again with its line wraps read as one space. A `.json`
 * file that does not parse is refused by name, never scanned as text alone.
 */
export function frameworkNamesInFile(file: string, text: string): Array<{ name: string; match: string }> {
    const readings = [text];
    if (/\.json$/i.test(file)) {
        let value: unknown;
        try {
            value = JSON.parse(text);
        } catch {
            throw new Error(`${file}: not valid JSON, so its strings cannot be read as its reader reads them`);
        }
        readings.push(stringsIn(value).join(STRING_JOIN));
    } else if (/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(file)) {
        readings.push(sourceStrings(file, text).join(STRING_JOIN));
    }
    const seen = new Set<string>();
    const out: Array<{ name: string; match: string }> = [];
    const decoded = [...readings, ...readings.map(htmlReferencesDecoded)];
    for (const reading of [...decoded, ...decoded.map(whitespaceFolded)]) {
        for (const hit of frameworkNamesIn(reading)) {
            const key = `${hit.name}\u0000${hit.match}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(hit);
        }
    }
    return out;
}
