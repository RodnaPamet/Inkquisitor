/**
 * NO CRAFT-FRAMEWORK NAME IN THE PRODUCT'S OWN WORDING (6.H-a, the roadmap's 6.H item 5; owner decision 2026-12-04,
 * D41; hazard 3). The automated half of the trademark review: every text the product shows or asks with is scanned for
 * the names in `tests/helpers/banned-framework-terms.ts` (each with why it is there) in their common variants. Counsel's
 * sign-off on the list and the wording is a Phase 7 launch gate (`docs/launch-reviews/trademark-review.md`).
 *
 * THE POPULATION, from git (never a hand-written list of files): every interview and craft pack file (PACK.md,
 * evals.json, situations.json), every bible template, the readiness model (its vocabulary, checklist and the genre
 * ranges' sources and notes), the materials' questions, the questions code words itself (4.4's generators: the
 * ladder, pair, source and continuity templates an author is asked; audit A-103), the whole message catalogue (every
 * page's wording, the readiness items' and the materials' included), the published help site (`docs/user/`, and the
 * site's own sidebar labels, description and title: `site/manifest.json`, `site/astro.config.mjs`, `stage-docs.js`), and from
 * Phase 8 the pattern wording (`PATTERN_REVIEWED_PATHS`, D51 and D61: every file git lists that `isPatternReviewedPath`
 * covers, whatever its extension), and from Phase 12 the game wording (D74: every file `isGameReviewedPath` covers). A
 * new pack, template, generator, catalogue key, pattern or game file is scanned the day it lands, with no edit here.
 *
 * Each file is read as its reader sees it (`frameworkNamesInFile`): a JSON file's strings once parsed, a TypeScript
 * file's literals once cooked, its `+` chains of literals as one string and its JSX text as React renders it, HTML
 * character references decoded, and a line wrap read as one space, as well as the raw text, so a name written with an
 * escape (`Writer\u2019s Journey`), a reference (`Writer&rsquo;s Journey`), across a wrapped line (`Story\n   Grid`) or
 * across a concatenation (`'Story ' + 'Grid'`) is found.
 *
 * This file is launch-reviewed (`TRADEMARK_REVIEWED_PATHS`), so it holds nothing that a later subphase must edit as it
 * lands: which `PATTERN_REVIEWED_PATHS` and `GAME_REVIEWED_PATHS` entries are built yet, and what each covers, are
 * `repo-gates.test.ts`'s, so building either wording never stales counsel's launch sign-off (D51, D74).
 */
import * as fs from 'node:fs';
import { repoFiles, repoRelative } from '../helpers/repo-files';
import { FRAMEWORK_NAMES, foldForScan, frameworkNamesIn, frameworkNamesInFile, stringsIn } from '../helpers/banned-framework-terms';
import { MATERIAL_KINDS, MATERIAL_QUESTIONS } from '@/lib/materials/vocabulary';
import { RAW_TEMPLATES } from '@/lib/bible/templates';
import { isGameReviewedPath, isPatternReviewedPath } from '@/lib/launch/repo-facts';

const TEXT = /\.(?:md|json|ts|tsx)$/;

/** The help site's own published wording outside its pages: its sidebar labels, its description, its title. */
const HELP_SITE_WORDING: readonly string[] = ['site/manifest.json', 'site/astro.config.mjs', 'site/scripts/stage-docs.js'];

/** Every file git lists that the pattern wording covers (`isPatternReviewedPath`), whatever its extension. */
const PATTERN_FILES = repoFiles().filter((f) => isPatternReviewedPath(repoRelative(f)));

/** Every file git lists that a game project's wording covers (`isGameReviewedPath`), whatever its extension. */
const GAME_FILES = repoFiles().filter((f) => isGameReviewedPath(repoRelative(f)));

const POPULATION: ReadonlyArray<{ area: string; files: string[] }> = [
    { area: 'interview and craft packs', files: repoFiles({ under: 'src/lib/interview/packs' }).filter((f) => TEXT.test(f)) },
    { area: 'bible templates', files: repoFiles({ under: 'src/lib/bible/templates' }).filter((f) => TEXT.test(f)) },
    { area: 'the readiness model', files: repoFiles({ under: 'src/lib/readiness' }).filter((f) => TEXT.test(f)) },
    { area: 'the materials vocabulary', files: repoFiles({ under: 'src/lib/materials' }).filter((f) => /vocabulary\.ts$|store-limits\.json$/.test(f)) },
    { area: 'onboarding (the sample book)', files: repoFiles({ under: 'src/lib/onboarding' }).filter((f) => TEXT.test(f)) },
    { area: 'the code-worded questions (the generators)', files: repoFiles({ under: 'src/lib/interview/generators' }).filter((f) => TEXT.test(f)) },
    { area: 'the message catalogue', files: repoFiles({ under: 'messages' }).filter((f) => f.endsWith('.json')) },
    {
        // Its pages, and the wording the site itself publishes beside them: the sidebar's section labels
        // (site/manifest.json), its description (site/astro.config.mjs) and its title and landing label (stage-docs.js).
        area: 'the help site',
        files: [...repoFiles({ under: 'docs/user' }).filter((f) => TEXT.test(f)), ...repoFiles({ under: 'site' }).filter((f) => HELP_SITE_WORDING.includes(repoRelative(f)))],
    },
    { area: 'the pattern wording (PATTERN_REVIEWED_PATHS)', files: PATTERN_FILES },
    { area: 'the game wording (GAME_REVIEWED_PATHS)', files: GAME_FILES },
];

describe('no craft-framework name in the product’s wording (6.H-a, D41)', () => {
    it('reads a real population in every area', () => {
        for (const { area, files } of POPULATION) expect([area, files.length > 0]).toEqual([area, true]);
        // The packs are many files: a population of one would mean the walk lost its way.
        expect(POPULATION[0].files.length).toBeGreaterThanOrEqual(10);
        expect(POPULATION[1].files.length).toBeGreaterThanOrEqual(8);
        // The templates an author is asked by code live in wording.ts: a population without it scans none of them.
        const generators = POPULATION.find((p) => p.area.startsWith('the code-worded questions'))!.files.map(repoRelative);
        expect(generators).toContain('src/lib/interview/generators/wording.ts');
        // The help site's navigation and title are published as surely as its pages.
        const site = POPULATION.find((p) => p.area === 'the help site')!.files.map(repoRelative);
        expect(site.filter((f) => f.startsWith('site/')).sort()).toEqual([...HELP_SITE_WORDING].sort());
        expect(site).toContain('docs/user/index.md');
    });

    it.each(POPULATION.map((p) => [p.area, p.files] as const))('%s name none', (_area, files) => {
        const hits = files.flatMap((f) => frameworkNamesInFile(f, fs.readFileSync(f, 'utf8')).map((h) => `${repoRelative(f)}: ${h.name} ("${h.match}")`));
        expect(hits).toEqual([]);
    });

    it('the bible templates as the registry parsed them, and the materials’ questions as asked, name none', () => {
        const templates = Object.values(RAW_TEMPLATES).flatMap(stringsIn);
        const questions = MATERIAL_KINDS.flatMap((k) => MATERIAL_QUESTIONS[k].flatMap((q) => stringsIn(q)));
        expect(templates.length).toBeGreaterThan(100);
        expect(questions.length).toBeGreaterThan(20);
        expect(frameworkNamesIn([...templates, ...questions].join('\n'))).toEqual([]);
    });

    describe('a file is read as its reader sees it, never as written alone', () => {
        const names = (file: string, text: string) => frameworkNamesInFile(file, text).map((h) => h.name).sort();

        it.each([
            // A JSON escape, as Python's json.dumps writes a curly apostrophe; in a value and in a key.
            ['x.json', '{"rows":[{"reason":"after The Writer\\u2019s Journey"}]}', ["The Writer's Journey"]],
            ['x.json', '{"The Heroine\\u2019s Journey":"a key"}', ["The Heroine's Journey"]],
            ['x.json', '{"a":"Save\\u0020the cat, Mint\\u006f"}', ['Minto', 'Save the Cat']],
            // A TypeScript string escape, in a string and in a template literal around a substitution.
            ['x.ts', "export const A = 'the Heroine\\u2019s Journey';", ["The Heroine's Journey"]],
            ['x.ts', 'export const B = `${x} Story\\x20Grid ${y}`;', ['Story Grid']],
            // An HTML character reference, which Markdown and JSX decode.
            ['x.md', 'Not the Writer&rsquo;s Journey, nor a F&iacute;chtean curve.', ['Fichtean Curve', "The Writer's Journey"]],
            ['x.md', 'The Heroine&#8217;s Journey and the Writer&#x2019;s Journey.', ["The Heroine's Journey", "The Writer's Journey"]],
            ['x.tsx', 'export const P = () => <p title="Story&#32;Genius">The Writer&rsquo;s Journey</p>;', ['Story Genius', "The Writer's Journey"]],
            // A line wrap, which a browser, Starlight and React each read as one space: a list item's continuation line
            // indented under its text (the help site's own layout), a nested item's deeper indent, a CR LF line end.
            ['x.md', '1. Paste what you have, like a Story\n   Grid page (up to 5,000\n   characters).', ['Story Grid']],
            ['x.md', '- one\n    - a nested item names the Story\n      Grid here', ['Story Grid']],
            ['x.md', 'like a Save the\r\n    Cat beat', ['Save the Cat']],
            // JSX text as React renders it: wrapped onto indented lines (Prettier's layout), and across a blank line,
            // which JSX drops.
            ['x.tsx', 'export const P = () => (\n    <p>\n        This method is not the Story\n        Grid at all.\n    </p>\n);', ['Story Grid']],
            ['x.tsx', 'export const P = () => (\n    <p>\n        the Story\n\n        Grid\n    </p>\n);', ['Story Grid']],
            // An element's text and its literal children, which React renders as one run: the space Prettier writes as
            // {' '} at a wrap, a literal child beside text, and a comment child, which renders nothing.
            ['x.tsx', "export const P = () => <p>Not a Save the{' '}Cat beat</p>;", ['Save the Cat']],
            ['x.tsx', "export const P = () => (\n    <p>\n        Not a Save the{' '}\n        Cat beat\n    </p>\n);", ['Save the Cat']],
            ['x.tsx', "export const P = () => <p>{'Save the '}Cat</p>;", ['Save the Cat']],
            ['x.tsx', 'export const P = () => <>the Story{/* a note */} Grid</>;', ['Story Grid']],
            // A template literal wrapped in the source, and a JSON string holding an escaped line break.
            ['x.ts', 'export const Q = `This is the Story\n        Grid.`;', ['Story Grid']],
            ['x.json', '{"a":"the Story\\n     Grid"}', ['Story Grid']],
            // String literals joined with +, as the sample book writes its premise: one string to its reader, through
            // parentheses and into a template literal's leading text.
            ['x.ts', "export const S =\n    'the keeper who winds it, like a Story ' +\n    'Grid. ';", ['Story Grid']],
            ['x.ts', 'export const A = "Story" + " Grid";', ['Story Grid']],
            ['x.ts', "export const B = n + 'Save the ' + (`Cat ${k}` + x);", ['Save the Cat']],
        ])('%s: %s', (file, text, expected) => {
            // The raw text holds the escape, not the character: written alone, these pass the scan unseen.
            expect([text, frameworkNamesIn(text)]).toEqual([text, []]);
            expect(names(file, text)).toEqual(expected);
        });

        it('and makes no name across two strings, nor out of ordinary escaped text', () => {
            for (const [file, text] of [
                ['x.ts', "export const PARTS = ['the heroine', 'journey'];"],
                ['x.json', '["save the", "cat"]'],
                ['x.json', '{"a":"The writer\\u2019s journal, a heroine\\u2019s journeys"}'],
                ['x.md', 'The writer&rsquo;s journal; Tom &amp; Jerry; 3 &lt; 4.'],
                // A paragraph break (two line breaks) is not a wrap: Markdown shows two paragraphs.
                ['x.md', 'Not the end of the story\n\n   Grid lines open the next paragraph.'],
                // A value between two literals, and two list items, are not one string to the reader.
                ['x.ts', "export const S = 'the Story ' + name + ' Grid';"],
                ['x.tsx', 'export const L = () => <ul><li>the Story</li>\n    <li>Grid</li></ul>;'],
                ['x.tsx', 'export const P = () => <p>the Story{name} Grid</p>;'],
            ] as const) {
                expect([text, frameworkNamesInFile(file, text)]).toEqual([text, []]);
            }
        });

        it('refuses a .json file that does not parse, by name, rather than scan it as text alone', () => {
            expect(() => frameworkNamesInFile('messages/broken.json', '{ "a": "x", }')).toThrow(/messages\/broken\.json: not valid JSON/);
        });
    });

    describe('the scan finds each name in its variants', () => {
        it.each([
            ['Save the Cat', 'Which SAVE-THE-CAT beat opens act one?'],
            ['Save the Cat', 'save  the cat'],
            ["Hero's Journey", 'the Hero’s Journey'],
            ["Hero's Journey", "the hero's-journey stages"],
            ["Hero's Journey", 'a heros journey'],
            ['Monomyth', 'the monomyth'],
            ['Snowflake Method', 'the Snowflake Method'],
            ['Story Grid', 'a Story-Grid spreadsheet'],
            ['Seven-Point Story Structure', 'the Seven-Point Story Structure'],
            ['Seven-Point Story Structure', 'a 7 point plot'],
            ["Dan Harmon's Story Circle", 'Dan Harmon’s Story Circle'],
            ["Dan Harmon's Story Circle", 'the story circle'],
            ['Freytag’s Pyramid', 'Freytag’s pyramid'],
            ['Fichtean Curve', 'a FICHTEAN curve'],
            ['Dramatica', 'Dramatica Pro'],
            ['Save the Cat', 'Sa­ve the C​at'],
            ['Fichtean Curve', 'Fíchtean'],
            ["The Writer's Journey", 'Vogler’s The Writer’s Journey'],
            ["The Writer's Journey", 'a writers-journey stage'],
            ['The Pyramid Principle', 'the PYRAMID PRINCIPLE'],
            ['Minto', 'the Minto pyramid'],
            ['SCQ(A)', 'open with SCQ(A)'],
            ['SCQ(A)', 'an S-C-Q-A frame'],
            ['SCQ(A)', 'a scqa intro'],
            ['TV Tropes', 'see TV Tropes'],
            ['TV Tropes', 'tvtropes.org'],
            ['TV Tropes', 'as TV Tropes™ lists it'],
            ['The Seven Basic Plots', 'The Seven Basic Plots'],
            ['The Seven Basic Plots', 'one of the 7 basic plots'],
            ['The Anatomy of Story', 'The Anatomy of Story'],
            ["Truby's 22 Steps", 'Truby’s 22 steps'],
            ["Truby's 22 Steps", 'the twenty-two building blocks'],
            ["Truby's 22 Steps", 'the 22 story steps'],
            ["Truby's 22 Steps", 'a 22-step story structure'],
            ["Truby's 22 Steps", '22 Steps to Becoming a Master Storyteller'],
            ['Story Genius', 'a Story Genius blueprint'],
            ['Story Engineering', 'Story-Engineering'],
            ["The Heroine's Journey", 'the heroine’s journey'],
            ["The Heroine's Journey", 'a heroines journey'],
            // A trademark sign folds to letters under NFKD ("tm", "sm"), so the scan removes it first.
            ["The Writer's Journey", 'The Writer’s Journey™'],
            ["The Heroine's Journey", 'The Heroine’s Journey™'],
            ["The Heroine's Journey", 'Heroine’s Journey℠'],
            ['Minto', 'the Minto™ method'],
            ['Seven-Point Story Structure', 'a Seven-Point™ plot'],
            ['The Seven Basic Plots', 'The Seven Basic Plots®'],
            ['MDA framework', 'the MDA framework'],
            ['MDA framework', 'Mechanics, Dynamics and Aesthetics'],
            ['Sensation, fantasy, narrative, challenge, fellowship, discovery, expression, submission', "['discovery', 'fellowship', 'sensation', 'challenge']"],
            ['Sensation, fantasy, narrative, challenge, fellowship, discovery, expression, submission', 'Challenge, Fantasy, Narrative, and Expression'],
            ['Machinations', 'a Machinations diagram'],
            ['Octalysis', 'the Octalysis drives'],
            ['A Book of Lenses', 'The Art of Game Design: A Book of Lenses'],
            ['A Book of Lenses', 'a Deck of Lenses™ card'],
            ['Bartle’s player types', 'the Bartle test'],
            ['Bartle’s player types', 'Bartle’s player types'],
            ['Bartle’s player types', "Bartle's taxonomy"],
            ['Bartle’s player types', 'the Bartle types'],
            ['Bartle’s player types', 'a bartle-type player'],
            ['Bartle’s player types', 'the bartle_types key'],
            ['Bartle’s player types', 'achievers, explorers, socializers and killers'],
            ['Quantic Foundry', 'Quantic Foundry’s model'],
            ['Quantic Foundry', 'a Gamer Motivation Profile'],
            ['Ludii', 'written for Ludii'],
        ])('%s in “%s”', (name, text) => {
            expect(frameworkNamesIn(text).map((h) => h.name)).toContain(name);
        });

        it('and passes ordinary craft words', () => {
            for (const text of [
                'What does she want, and what stands in her way?',
                'The midpoint turns the story.',
                'A save, then the cat leaves.',
                'His journey home.',
                'Kishōtenketsu: four parts, a turn without conflict.',
                'Rate it from 1 to 5 (a five-point scale).',
                'A story told on a grid of streets.',
                'The writer keeps a journal of the journey.',
                'A pyramid of principles, stated plainly.',
                'Mint tea; the minutes of the meeting.',
                'Scenes, chapters and questions.',
                'A TV series full of tropes.',
                'Seven plots, all basic.',
                'The anatomy of a scene.',
                'Her 22 cats took two steps.',
                'She climbed 22 steps to the door.',
                'About 22 steps away, a Catch-22 steps in.',
                'The 22-step method.',
                'A familiar TV trope.',
                'A genius for story.',
                'The engineering of the story.',
                'The heroine journeys home.',
                'The hero, a heroine, and their journeys.',
                'The loop, its mechanic, the economy, a quest and a boss.',
                'What is the challenge, and what does the player discover?',
                'Challenge, discovery and expression.',
                'Explorers find it; killers hunt them.',
                'Mechanics first, then how the systems behave.',
                'Is it a machination of the duke’s?',
                'A book of maps, a set of lenses.',
                'What motivates the player?',
                'A ripe Bartlett pear.',
                'Bartleby, the scrivener.',
                'At Bartlemas fair.',
                'Bartlesville, Oklahoma.',
            ]) {
                expect([text, frameworkNamesIn(text)]).toEqual([text, []]);
            }
        });

        it('Bartle ends where its word ends (D110): the surname and its possessive are refused, a longer word is not', () => {
            const bartle = (t: string) => frameworkNamesIn(t).filter((h) => h.name === 'Bartle’s player types').map((h) => h.match);
            // The helper's apostrophes (straight, curly, the modifier letter, a backtick) and none: each possessive is the
            // name, in either case and before a full stop, and what matches is the surname alone.
            for (const apostrophe of ["'", '’', 'ʼ', '`', '']) {
                for (const text of [`Bartle${apostrophe}s player types`, `BARTLE${apostrophe}S TAXONOMY`, `as in Bartle${apostrophe}s.`, `the Bartles${apostrophe} types`]) {
                    expect([text, bartle(text)]).toEqual([text, ['bartle']]);
                }
                // A word that only begins with the surname is not it, possessive or not.
                for (const text of [`Bartlett${apostrophe}s pears`, `Bartleby${apostrophe}s office`, `Bartlemas${apostrophe} fair`, `a bartlett${apostrophe}s pear`]) {
                    expect([text, frameworkNamesIn(text)]).toEqual([text, []]);
                }
            }
            for (const text of ['Bartle', 'the Bartle test', 'Bartle-type', 'Bartle™ types']) expect([text, bartle(text)]).toEqual([text, ['bartle']]);
            for (const text of ['Bartlett', 'BARTLETT', 'Bartleby', 'Bartlemas', 'Bartlesville']) expect([text, frameworkNamesIn(text)]).toEqual([text, []]);
        });

        it('every listed name says why it is there, and matches its own spelling', () => {
            for (const f of FRAMEWORK_NAMES) {
                expect(f.why.length).toBeGreaterThan(20);
                expect(f.pattern.test(foldForScan(f.name))).toBe(true);
            }
        });
    });
});
