/**
 * CRAFT-FRAMEWORK NAMES THE PRODUCT DOES NOT USE (roadmap hazard 3; 1.1's neutral labels; 6.H item 5, owner decision
 * 2026-12-04, D41). Structure ideas are free to use; a published framework's NAME, beat labels and worksheets are its
 * author's, and some may be trademarks (unverified: counsel's question). Counsel reviews the list and the product's wording before public
 * launch (`docs/launch-reviews/trademark-review.md`); until then the scan holds the product to none of them.
 *
 * Each entry says why it is on the list. A name is matched case-insensitively and in its common variants: any
 * spacing, hyphen or underscore between the words, a straight or curly apostrophe or none, a possessive, accents
 * folded, invisible characters removed. Every pattern is a fixed sequence with bounded separators and no nested
 * quantifier, so a match is linear in the text.
 *
 * NOT ON THE LIST, by judgement: Kishōtenketsu (a four-part form of East Asian narrative, a genre term with no
 * author or brand, like "three-act structure" or "in medias res"); "inciting incident", "midpoint", "climax" and
 * other craft words in general use.
 */
export interface FrameworkName {
    /** The name as its owner spells it. */
    readonly name: string;
    /** Why it is on the list. */
    readonly why: string;
    readonly pattern: RegExp;
}

const SEP = '[\\s\\-_.‐-―]{0,3}';
const APOS = "['’ʼ`]?";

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
];

/** Text as the scan reads it: compatibility-folded, accents and invisible characters removed, lower case. */
export function foldForScan(text: string): string {
    return text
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
