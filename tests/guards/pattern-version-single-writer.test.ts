/**
 * ONLY A STORY PLAN'S ACCEPTED PROPOSAL WRITES A PATTERN VERSION (Phase 8.4, deploy 2 of 2; D55). 8.3 shipped the
 * readers (`BibleVersionSource.PATTERN`, the two `sourcePattern…` columns, the CHECKs pairing them); 8.4 ships ONE
 * writer, `src/app-layer/usecases/pattern-proposals.ts`, and this guard keeps it the only one:
 *
 *   1. the string literal `'PATTERN'` appears in code only in the reader files, the two version writers' check, and the
 *      proposal usecase, each for the reason given;
 *   2. both version writers pair `meta.source === 'PATTERN'` with `meta.sourcePattern` and throw otherwise, so a
 *      PATTERN version without its step and pin, or a step and pin on another source, never reaches the CHECK;
 *   3. a `sourcePattern` member is given a value (an object member, a shorthand) only in the proposal usecase;
 *   4. the two columns are named only by the writers, the repository that inserts them and the proposal usecase;
 *   5. `QuestionGenerator.PATTERNS` has ONE writer since 8.4b, the plan generator in
 *      `src/lib/interview/generators/index.ts`: PATTERNS is spelt only in the generator list, the generator, the
 *      tie order, the usecase that feeds it targets and the setup sheet's list that leaves it out, and `generator: 'PATTERNS'` is given only by the generator.
 *
 * Threat model (owner decision 14, 2026-12-23): an honest second writer, not a deliberate route around the scan.
 */
import * as fs from 'node:fs';
import ts from 'typescript';
import { InterviewDefaultsInput } from '@/app-layer/schemas/interview';
import { QUESTION_GENERATORS, STORED_QUESTION_GENERATORS } from '@/lib/interview/vocabulary';
import { codeModuleFiles, repoRelative } from '../helpers/repo-files';

const WRITER = 'src/app-layer/usecases/pattern-proposals.ts';

/** Where `'PATTERN'` may be spelt, and why. */
const PATTERN_SPELT: Readonly<Record<string, string>> = {
    'src/lib/bible/kinds.ts': 'BIBLE_VERSION_SOURCES: the client-safe list the history pane reads a stored source from',
    'src/lib/ai-use/record.ts': 'VERSION_SOURCES: the AI-use record counts and words a stored PATTERN version',
    'src/app-layer/usecases/bible-common.ts': 'recordVersion pairs a PATTERN version with its step and pin',
    'src/app-layer/usecases/relation-common.ts': 'recordRelationVersion pairs a PATTERN version with its step and pin',
    [WRITER]: 'the one writer: an accepted proposal of a story plan',
};
const PATTERNS_WRITER = 'src/lib/interview/generators/index.ts';
/** Where `'PATTERNS'` may be spelt, and why (8.4b). */
const PATTERNS_SPELT: Readonly<Record<string, string>> = {
    'src/lib/interview/vocabulary.ts': 'QUESTION_GENERATORS: the generators a session runs and a setting may switch off',
    [PATTERNS_WRITER]: 'the one writer: the plan generator asks whether it is on and names its candidates',
    'src/lib/interview/generators/select.ts': 'GENERATOR_PRIORITY: where a plan question stands in a tie',
    'src/app-layer/usecases/interview-generators.ts': 'reads the plan targets only while the generator is on',
    'src/lib/interview/setup.ts': 'SETUP_SHEET_GENERATORS: the setup sheet offers no switch for the plan\'s generator outside a plan session',
};
const VERSION_WRITERS = ['src/app-layer/usecases/bible-common.ts', 'src/app-layer/usecases/relation-common.ts'];
const COLUMNS = ['sourcePatternStepId', 'sourcePatternPin'];
const COLUMN_NAMERS = ['src/app-layer/repositories/bible.repository.ts', ...VERSION_WRITERS, WRITER];

const files = codeModuleFiles({ tests: false });
const parse = (file: string) => ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);

interface Hit {
    file: string;
    node: ts.Node;
}

function walk(file: string, visit: (node: ts.Node) => boolean): Hit[] {
    const out: Hit[] = [];
    const go = (node: ts.Node) => {
        if (visit(node)) out.push({ file: repoRelative(file), node });
        ts.forEachChild(node, go);
    };
    go(parse(file));
    return out;
}

const literal = (text: string) => (n: ts.Node) => (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && n.text === text;

describe('a PATTERN version has one writer (8.4)', () => {
    const pattern = files.flatMap((f) => walk(f, literal('PATTERN')));
    const patterns = files.flatMap((f) => walk(f, literal('PATTERNS')));

    it('spells PATTERN only where it is read, checked or written by the proposal usecase', () => {
        expect(files.length).toBeGreaterThan(500);
        expect(pattern.filter((h) => !(h.file in PATTERN_SPELT)).map((h) => h.file)).toEqual([]);
        expect(Object.keys(PATTERN_SPELT).filter((f) => !pattern.some((h) => h.file === f))).toEqual([]);
    });

    it('both version writers pair PATTERN with its step and pin, and throw otherwise', () => {
        for (const file of VERSION_WRITERS) {
            const own = pattern.filter((h) => h.file === file);
            expect([file, own.length]).toEqual([file, 1]);
            const cmp = own[0].node.parent;
            expect(ts.isBinaryExpression(cmp) && cmp.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken && cmp.left.getText() === 'meta.source').toBe(true);
            const pair = cmp.parent.parent;
            expect(ts.isParenthesizedExpression(cmp.parent) && ts.isBinaryExpression(pair) && pair.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken && pair.right.getText() === '!!meta.sourcePattern').toBe(true);
            const guard = pair.parent;
            expect(ts.isIfStatement(guard) && (guard as ts.IfStatement).thenStatement.getText()).toMatch(/^\{\s*throw new ValidationError\(/);
        }
    });

    it('gives a sourcePattern member a value only in the proposal usecase', () => {
        const given = files.flatMap((f) => walk(f, (n) => (ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) && n.name.getText() === 'sourcePattern'));
        expect([...new Set(given.map((h) => h.file))]).toEqual([WRITER]);
    });

    it('names the two columns only in the writers, the repository that inserts them and the proposal usecase', () => {
        const named = files.filter((f) => COLUMNS.some((c) => fs.readFileSync(f, 'utf8').includes(c))).map(repoRelative).sort();
        expect(named).toEqual([...COLUMN_NAMERS].sort());
    });

    it('writes PATTERNS only from the plan generator (8.4b)', () => {
        expect(patterns.filter((h) => !(h.file in PATTERNS_SPELT)).map((h) => h.file)).toEqual([]);
        expect(Object.keys(PATTERNS_SPELT).filter((f) => !patterns.some((h) => h.file === f))).toEqual([]);
        const named = patterns.filter((h) => {
            const p = h.node.parent;
            return ts.isPropertyAssignment(p) && p.initializer === h.node && p.name.getText() === 'generator';
        });
        expect([...new Set(named.map((h) => h.file))]).toEqual([PATTERNS_WRITER]);
        expect(QUESTION_GENERATORS).toContain('PATTERNS');
        expect(STORED_QUESTION_GENERATORS).toContain('PATTERNS');
        expect(InterviewDefaultsInput.safeParse({ generatorsOff: ['PATTERNS'] }).success).toBe(true);
        expect(InterviewDefaultsInput.safeParse({ generatorsOff: ['LADDER'] }).success).toBe(true);
    });
});
