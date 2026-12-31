/**
 * THE CATALOGUE'S PATTERNS FILE (Phase 8.2; `src/lib/patterns/catalogue/patterns-file.ts`): parsed strictly, every
 * pattern held to positive atoms only (hazard 12), every order constraint tagged TELLING or STORY (D64), and our own
 * words (D61). The fixture file (`tests/fixtures/patterns/catalogue-mount/patterns.json`) is test wording only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseCataloguePatterns } from '@/lib/patterns/catalogue/patterns-file';

const FIXTURE = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/patterns/catalogue-mount/patterns.json'), 'utf8')) as { patterns: Record<string, unknown>[] };
const withFirst = (change: (p: Record<string, unknown>) => void): string => {
    const copy = structuredClone(FIXTURE);
    change(copy.patterns[0]);
    return JSON.stringify(copy);
};
const problems = (text: string) => {
    const r = parseCataloguePatterns(text);
    return r.ok ? [] : r.problems.map((p) => `${p.code} ${p.path}`);
};

describe('the patterns file', () => {
    it('the fixture parses, and becomes the engine\'s pattern shapes', () => {
        const r = parseCataloguePatterns(JSON.stringify(FIXTURE));
        if (!r.ok) throw new Error(JSON.stringify(r.problems));
        expect(r.defs.map((d) => d.name)).toEqual(['FixtureDescentWithAGuide', 'FixtureEscortOfTheDead', 'FixtureLeading']);
        expect(r.defs[0].constraints).toEqual([
            { kind: 'BEFORE', a: 'offer', b: 'descent', order: 'TELLING' },
            { kind: 'DISTINCT', a: 'traveller', b: 'guide' },
        ]);
    });

    it('refuses a negated atom: NOT and NOT_BETWEEN are not in the catalogue\'s schema (hazard 12)', () => {
        expect(problems(withFirst((p) => (p.constraints = [{ kind: 'NOT', steps: [{ move: 'RETURN', slots: { traveller: 'traveller' } }] }])))).toEqual([expect.stringMatching(/^SHAPE patterns\.0\.constraints\.0/)]);
        expect(problems(withFirst((p) => (p.constraints = [{ kind: 'NOT_BETWEEN', start: 'offer', end: 'descent', order: 'TELLING', step: { move: 'RETURN', slots: {} } }])))).toEqual([expect.stringMatching(/^SHAPE patterns\.0\.constraints\.0/)]);
    });

    it('refuses an order constraint with no order named (D64)', () => {
        expect(problems(withFirst((p) => (p.constraints = [{ kind: 'BEFORE', a: 'offer', b: 'descent' }])))).toEqual([expect.stringMatching(/^SHAPE patterns\.0\.constraints\.0/)]);
    });

    it('takes a STORY order as readily as a TELLING one', () => {
        expect(problems(withFirst((p) => (p.constraints = [{ kind: 'AFTER', a: 'descent', b: 'offer', order: 'STORY' }])))).toEqual([]);
    });

    it('refuses a published framework\'s name, and a code of ours, in wording a reader reads', () => {
        expect(problems(withFirst((p) => (p.label = 'a save the cat beat')))).toEqual(['LABEL_REFUSED patterns.0.label']);
        expect(problems(withFirst((p) => (p.definition = 'GO_DOWN_AMONG_THE_DEAD with a guide.')))).toEqual(['CODE_IN_WORDING patterns.0.definition']);
    });

    it('refuses a move the vocabulary does not hold, a role no step fills, and a second pattern of one name', () => {
        expect(problems(withFirst((p) => ((p.steps as { move: string }[])[0].move = 'TAKE_A_NAP')))).toEqual([expect.stringMatching(/^SHAPE patterns\.0\.steps\.0\.move/)]);
        expect(problems(withFirst((p) => (p.roles as unknown[]).push({ key: 'nobody', label: 'nobody at all' })))).toEqual(expect.arrayContaining([expect.stringMatching(/^ROLE_UNBOUND patterns\.0/)]));
        const twice = structuredClone(FIXTURE);
        twice.patterns.push(structuredClone(twice.patterns[0]));
        expect(problems(JSON.stringify(twice))).toEqual(['DUPLICATE_NAME patterns.3.name']);
    });

    it('refuses an unknown member, and a file that is not JSON', () => {
        expect(problems(withFirst((p) => (p.weight = 3)))).toEqual([expect.stringMatching(/^SHAPE patterns\.0/)]);
        expect(problems('{')).toEqual(['NOT_JSON (file)']);
    });
});
