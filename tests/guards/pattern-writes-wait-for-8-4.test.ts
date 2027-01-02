/**
 * NOTHING WRITES A STORY PLAN'S HISTORY OR QUESTIONS BEFORE 8.4 (Phase 8.3, deploy 1 of 2; D55, D59, 7.H item 10).
 * 8.3 ships the readers: `BibleVersionSource.PATTERN`, `QuestionGenerator.PATTERNS`, the two `sourcePattern…` columns on
 * both version tables and the widened `generatorsOff` CHECKs. 8.4 ships the writers. A release that wrote one of them
 * before its readers had shipped would leave a row the release before it cannot read after a rollback, so:
 *
 *   1. the string literals `'PATTERN'` and `'PATTERNS'` appear in code only in the reader files listed here, each for
 *      the reason given (a value list, a label key, or a refusal);
 *   2. no code module names either column;
 *   3. both version writers REFUSE a PATTERN version (their comparison is with `meta.source`, followed by a throw);
 *   4. the list a session runs and a setting may switch off still lacks PATTERNS, and the input schema refuses it.
 *
 * 8.4 deletes this file in the pull request that adds the writers. Threat model (owner decision 14, 2026-12-23): an
 * honest early writer, not a deliberate route around the scan.
 */
import * as fs from 'node:fs';
import ts from 'typescript';
import { InterviewDefaultsInput } from '@/app-layer/schemas/interview';
import { QUESTION_GENERATORS, STORED_QUESTION_GENERATORS } from '@/lib/interview/vocabulary';
import { codeModuleFiles, repoRelative } from '../helpers/repo-files';

/** Where the two values may be spelt before 8.4, and why. */
const READERS: Readonly<Record<string, string>> = {
    'src/lib/bible/kinds.ts': 'BIBLE_VERSION_SOURCES: the client-safe list the history pane reads a stored source from',
    'src/lib/ai-use/record.ts': 'VERSION_SOURCES: the AI-use record counts and words a stored PATTERN version',
    'src/lib/interview/vocabulary.ts': 'STORED_QUESTION_GENERATORS: what a stored question or setting may name',
    'src/app-layer/usecases/bible-common.ts': 'recordVersion refuses a PATTERN version until 8.4',
    'src/app-layer/usecases/relation-common.ts': 'recordRelationVersion refuses a PATTERN version until 8.4',
};
const WRITERS_REFUSE = ['src/app-layer/usecases/bible-common.ts', 'src/app-layer/usecases/relation-common.ts'];
const COLUMNS = ['sourcePatternStepId', 'sourcePatternPin'];

const files = codeModuleFiles({ tests: false });
const parse = (file: string) => ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);

interface Hit {
    file: string;
    text: string;
    node: ts.Node;
}

function literals(file: string, wanted: ReadonlySet<string>): Hit[] {
    const out: Hit[] = [];
    const walk = (node: ts.Node) => {
        if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && wanted.has(node.text)) out.push({ file: repoRelative(file), text: node.text, node });
        ts.forEachChild(node, walk);
    };
    walk(parse(file));
    return out;
}

describe('a story plan writes nothing before 8.4', () => {
    const values = new Set(['PATTERN', 'PATTERNS']);
    const hits = files.flatMap((f) => literals(f, values));

    it('spells PATTERN and PATTERNS only in the reader files, each with its reason', () => {
        expect(files.length).toBeGreaterThan(500);
        const outside = hits.filter((h) => !(h.file in READERS)).map((h) => `${h.file}: '${h.text}'`);
        expect(outside).toEqual([]);
        // Every listed reader still spells one, so a stale entry is not a silent allowance.
        expect(Object.keys(READERS).filter((f) => !hits.some((h) => h.file === f))).toEqual([]);
    });

    it('both version writers compare PATTERN with meta.source and throw', () => {
        for (const file of WRITERS_REFUSE) {
            const own = hits.filter((h) => h.file === file);
            expect(own.length).toBe(1);
            const cmp = own[0].node.parent;
            expect(ts.isBinaryExpression(cmp) && cmp.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken && cmp.left.getText() === 'meta.source').toBe(true);
            const guard = cmp.parent;
            expect(ts.isIfStatement(guard)).toBe(true);
            expect((guard as ts.IfStatement).thenStatement.getText()).toMatch(/^\{\s*throw new ValidationError\(/);
        }
    });

    it('names neither source column in any code module', () => {
        const named = files.filter((f) => COLUMNS.some((c) => fs.readFileSync(f, 'utf8').includes(c))).map(repoRelative);
        expect(named).toEqual([]);
    });

    it('keeps PATTERNS off the generators a session runs and a setting may switch off', () => {
        expect(QUESTION_GENERATORS).not.toContain('PATTERNS');
        expect(STORED_QUESTION_GENERATORS).toContain('PATTERNS');
        expect(InterviewDefaultsInput.safeParse({ generatorsOff: ['PATTERNS'] }).success).toBe(false);
        expect(InterviewDefaultsInput.safeParse({ generatorsOff: ['LADDER'] }).success).toBe(true);
    });
});
