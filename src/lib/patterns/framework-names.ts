/**
 * THE LAUNCH'S FRAMEWORK NAMES, FOR PRODUCT CODE (Phase 8.1; D41, D61). The names `tests/helpers/banned-framework-terms.ts`
 * keeps out of the product's own wording, each with its pattern, copied here so that product code can refuse them in
 * what a model writes: `label-refusals.ts` applies them to a model's gloss, label and definition, and the catalogue's
 * mount gate may apply them too (8.2). Product code cannot import a test helper, so the list is held here.
 *
 * WHY IT IS A FILE OF ITS OWN, OUTSIDE `PATTERN_REVIEWED_PATHS` (`src/lib/launch/repo-facts.ts`): the framework-name
 * scan reads every pattern-reviewed file, and it would find every name below. So the names live in this data module,
 * which neither counsel's launch sign-off nor the pattern sign-off covers. Counsel reads the names once, in the launch's
 * brief, where the helper is reviewed; following a change to that list here never stales either sign-off.
 *
 * HELD EQUAL TO THE LAUNCH'S LIST, BOTH WAYS, BUT FOR ONE FLAG: `tests/unit/patterns/label-refusals.test.ts` compares
 * the two entry by entry, the name, the pattern's source and its flags, and the order, and fails on an entry missing
 * here, an entry here the launch's list does not hold, or any difference. A change to the launch's list therefore fails
 * that test until this copy follows it. The one difference allowed is the `ordinary` flag (D107), which the launch's
 * list does not carry, since its scan reads our own wording and refuses the word however written: the test holds the
 * names carrying it to exactly Machinations. Why each name is on the list stays in the launch-reviewed helper, beside
 * the name.
 *
 * ORDINARY (D107, the owner, 2026-12-29: "Ordinary words only as named"). A name that is also an ordinary English word
 * is refused in a model's GLOSS only when written as the framework's name, capitalised or quoted, as D93 already holds
 * an ordinary stage phrase: "the suitors' machinations" describes a passage, and "Machinations" or the word in
 * quotation marks names the method. In a label and a definition it is refused however written. Of the eight names the
 * game work added (D74), only Machinations is such a word; the names before them keep D93's reading, refused in a gloss
 * however written, the quote alone exempting it, even where one shares a plain word (Snowflake Method's "snowflake"):
 * the decision was asked of the eight. The seven other names of the game work are not ordinary words, each for a
 * reason of its shape: Octalysis and Ludii are coinages; MDA and Bartle are a set of initials and a surname, and their
 * other arms read "mechanics, dynamics, aesthetics" or four of Bartle's labels in a row, a list of labels in sequence,
 * never one plain word; the eight kinds of fun are refused only as four of them listed together, a list of labels in
 * sequence too; A Book of Lenses and Quantic Foundry (with its Gamer Motivation Profile) are fixed phrases no plain
 * sentence writes.
 *
 * Data only: no fold and no matcher (the folding and the matching are `label-refusals.ts`'s). No page shows these
 * names, and nothing here is pattern wording. Client-safe.
 */

/** Any spacing, hyphen, underscore or full stop between a name's words, at most three: the launch helper's own. */
const SEP = '[\\s\\-_.‐-―]{0,3}';
/** A straight or curly apostrophe, a modifier letter apostrophe, a backtick, or none: the launch helper's own. */
const APOS = "['’ʼ`]?";
/** What stands between two items of one list, in prose or in code (commas, quotes, slashes, a line wrap, an "and"): the launch helper's own. */
const LIST = '[\\s,;:/|&"\'\\-]{1,12}(?:and\\s{1,3}["\']?)?';
/** The eight kinds of fun the MDA paper names, and Bartle's four labels: the launch helper's own. */
const MDA_LABEL = '(?:sensation|fantasy|narrative|challenge|fellowship|discovery|expression|submission)';
const BARTLE_LABEL = '(?:achievers?|explorers?|sociali[sz]ers?|killers?)';

export interface PatternFrameworkName {
    /** The name as its owner spells it: the entry a refusal reports. */
    readonly name: string;
    /** The pattern, matched against text folded as the framework-name scan folds it (lower case, accents removed). */
    readonly pattern: RegExp;
    /**
     * An ordinary English word as well (D107, the header): in a gloss it counts only when written as a name. Absent means
     * not ordinary; the launch's list carries no such flag.
     */
    readonly ordinary?: true;
}

export const PATTERN_FRAMEWORK_NAMES: readonly PatternFrameworkName[] = [
    { name: 'Save the Cat', pattern: new RegExp(`\\bsave${SEP}the${SEP}cat`, 'u') },
    { name: "Hero's Journey", pattern: new RegExp(`\\bhero(?:${APOS}s|es)?${SEP}journey`, 'u') },
    { name: 'Monomyth', pattern: /\bmonomyth/u },
    { name: 'Snowflake Method', pattern: /\bsnowflake/u },
    { name: 'Story Grid', pattern: new RegExp(`\\bstory${SEP}grid`, 'u') },
    { name: 'Seven-Point Story Structure', pattern: new RegExp(`\\b(?:seven|7)${SEP}point\\b`, 'u') },
    { name: "Dan Harmon's Story Circle", pattern: new RegExp(`\\b(?:story${SEP}circle|dan${SEP}harmon)`, 'u') },
    { name: 'Freytag’s Pyramid', pattern: /\bfreytag/u },
    { name: 'Fichtean Curve', pattern: /\bfichtean/u },
    { name: 'Dramatica', pattern: /\bdramatica/u },
    { name: "The Writer's Journey", pattern: new RegExp(`\\bwriter(?:${APOS}s|s${APOS})?${SEP}journey(?!\\p{L})`, 'u') },
    { name: 'The Pyramid Principle', pattern: new RegExp(`\\bpyramid${SEP}principle`, 'u') },
    { name: 'Minto', pattern: /\bminto\b/u },
    { name: 'SCQ(A)', pattern: new RegExp(`\\bs${SEP}c${SEP}q(?:${SEP}a)?(?![\\p{L}\\p{N}])`, 'u') },
    { name: 'TV Tropes', pattern: new RegExp(`\\btv${SEP}tropes\\b`, 'u') },
    { name: 'The Seven Basic Plots', pattern: new RegExp(`\\b(?:seven|7)${SEP}basic${SEP}plots?\\b`, 'u') },
    { name: 'The Anatomy of Story', pattern: new RegExp(`\\banatomy${SEP}of${SEP}story\\b`, 'u') },
    { name: "Truby's 22 Steps", pattern: new RegExp(`\\b(?:truby|(?:22|twenty${SEP}two)${SEP}(?:story${SEP}steps?\\b|steps?${SEP}(?:story\\b|to${SEP}becoming\\b)|building${SEP}blocks?\\b))`, 'u') },
    { name: 'Story Genius', pattern: new RegExp(`\\bstory${SEP}genius`, 'u') },
    { name: 'Story Engineering', pattern: new RegExp(`\\bstory${SEP}engineering`, 'u') },
    { name: "The Heroine's Journey", pattern: new RegExp(`\\bheroine(?:${APOS}s|s${APOS})?${SEP}journey(?!\\p{L})`, 'u') },
    // Phase 12's names (D74, the game work's decision; docs/game/research/game-dissection.md 6.5), the published methods
    // of game design: the launch's list holds why each is there.
    { name: 'MDA framework', pattern: new RegExp(`\\b(?:mda\\b|mechanics${LIST}dynamics${LIST}aesthetics\\b)`, 'u') },
    { name: 'Sensation, fantasy, narrative, challenge, fellowship, discovery, expression, submission', pattern: new RegExp(`\\b${MDA_LABEL}(?:${LIST}${MDA_LABEL}){3}\\b`, 'u') },
    { name: 'Machinations', pattern: /\bmachinations\b/u, ordinary: true },
    { name: 'Octalysis', pattern: /\boctalysis/u },
    { name: 'A Book of Lenses', pattern: new RegExp(`\\b(?:book|deck)${SEP}of${SEP}lenses\\b`, 'u') },
    { name: 'Bartle’s player types', pattern: new RegExp(`\\b(?:bartle(?=(?:${APOS}s)?(?![a-z]))|${BARTLE_LABEL}(?:${LIST}${BARTLE_LABEL}){3}\\b)`, 'u') },
    { name: 'Quantic Foundry', pattern: new RegExp(`\\b(?:quantic${SEP}foundry|gamer${SEP}motivation${SEP}(?:profile|model)\\b)`, 'u') },
    { name: 'Ludii', pattern: /\bludii\b/u },
];
