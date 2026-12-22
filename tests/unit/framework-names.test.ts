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
 * page's wording, the readiness items' and the materials' included) and the published help site (`docs/user/`). A new
 * pack, template, generator or catalogue key is scanned the day it lands.
 */
import * as fs from 'node:fs';
import { repoFiles, repoRelative } from '../helpers/repo-files';
import { FRAMEWORK_NAMES, foldForScan, frameworkNamesIn, stringsIn } from '../helpers/banned-framework-terms';
import { MATERIAL_KINDS, MATERIAL_QUESTIONS } from '@/lib/materials/vocabulary';
import { RAW_TEMPLATES } from '@/lib/bible/templates';

const TEXT = /\.(?:md|json|ts|tsx)$/;

const POPULATION: ReadonlyArray<{ area: string; files: string[] }> = [
    { area: 'interview and craft packs', files: repoFiles({ under: 'src/lib/interview/packs' }).filter((f) => TEXT.test(f)) },
    { area: 'bible templates', files: repoFiles({ under: 'src/lib/bible/templates' }).filter((f) => TEXT.test(f)) },
    { area: 'the readiness model', files: repoFiles({ under: 'src/lib/readiness' }).filter((f) => TEXT.test(f)) },
    { area: 'the materials vocabulary', files: repoFiles({ under: 'src/lib/materials' }).filter((f) => /vocabulary\.ts$|store-limits\.json$/.test(f)) },
    { area: 'onboarding (the sample book)', files: repoFiles({ under: 'src/lib/onboarding' }).filter((f) => TEXT.test(f)) },
    { area: 'the code-worded questions (the generators)', files: repoFiles({ under: 'src/lib/interview/generators' }).filter((f) => TEXT.test(f)) },
    { area: 'the message catalogue', files: repoFiles({ under: 'messages' }).filter((f) => f.endsWith('.json')) },
    { area: 'the help site', files: repoFiles({ under: 'docs/user' }).filter((f) => TEXT.test(f)) },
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
    });

    it.each(POPULATION.map((p) => [p.area, p.files] as const))('%s name none', (_area, files) => {
        const hits = files.flatMap((f) => frameworkNamesIn(fs.readFileSync(f, 'utf8')).map((h) => `${repoRelative(f)}: ${h.name} ("${h.match}")`));
        expect(hits).toEqual([]);
    });

    it('the bible templates as the registry parsed them, and the materials’ questions as asked, name none', () => {
        const templates = Object.values(RAW_TEMPLATES).flatMap(stringsIn);
        const questions = MATERIAL_KINDS.flatMap((k) => MATERIAL_QUESTIONS[k].flatMap((q) => stringsIn(q)));
        expect(templates.length).toBeGreaterThan(100);
        expect(questions.length).toBeGreaterThan(20);
        expect(frameworkNamesIn([...templates, ...questions].join('\n'))).toEqual([]);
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
            ]) {
                expect([text, frameworkNamesIn(text)]).toEqual([text, []]);
            }
        });

        it('every listed name says why it is there, and matches its own spelling', () => {
            for (const f of FRAMEWORK_NAMES) {
                expect(f.why.length).toBeGreaterThan(20);
                expect(f.pattern.test(foldForScan(f.name))).toBe(true);
            }
        });
    });
});
