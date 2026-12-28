/**
 * `evaluateReference` is exported for tests only (Phase 8.0, SEMANTICS: "`evaluateReference` (exhaustive einsum over
 * small domains) is the oracle. It is exported for tests only").
 *
 * Its cost is the product of every rule's domain sizes, so a product module reaching it would be an unbounded
 * evaluation outside every cap. The population is every code module git lists outside `tests/` and `__mocks__/` (in
 * every tree: src/, scripts/, packages/, the root's configurations), with a co-located test (`__tests__/`, `*.test.*`)
 * left to the test suites it belongs to. No such module may name `src/lib/tensor-logic/reference.ts` in any import, a
 * type-only one included (a type import is a dependency a later edit turns into a value one without anybody noticing),
 * in a re-export, an `import()`, a `require()` or an `import('…')` type. The reference itself is the one exception.
 */
import { readFileSync } from 'node:fs';
import * as ts from 'typescript';
import { resolveSpecifier } from '../../helpers/client-import-graph';
import { codeModuleFiles, repoRelative } from '../../helpers/repo-files';

const REFERENCE = 'src/lib/tensor-logic/reference.ts';

/** Every module specifier a file names, type-only ones included. */
function everySpecifier(source: string, fileName: string): string[] {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, /\.[cm]?tsx$|\.jsx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const out: string[] = [];
    const visit = (n: ts.Node): void => {
        if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) out.push(n.moduleSpecifier.text);
        else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference) && ts.isStringLiteral(n.moduleReference.expression)) out.push(n.moduleReference.expression.text);
        else if (ts.isCallExpression(n) && n.arguments.length >= 1 && ts.isStringLiteralLike(n.arguments[0]) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))) out.push(n.arguments[0].text);
        else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument) && ts.isStringLiteral(n.argument.literal)) out.push(n.argument.literal.text);
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

/** The product modules that name the reference, as repository paths. */
function importersOfReference(files: readonly string[], read: (file: string) => string): string[] {
    const found: string[] = [];
    for (const file of files) {
        const rel = repoRelative(file);
        if (rel === REFERENCE || /(?:^|\/)__tests__\//.test(rel) || /\.test\.[cm]?[jt]sx?$/.test(rel)) continue;
        const specs = everySpecifier(read(file), file);
        if (specs.some((spec) => {
            const target = resolveSpecifier(spec, file);
            return target !== null && repoRelative(target) === REFERENCE;
        })) found.push(rel);
    }
    return found;
}

describe('the reference evaluator is reached from tests only', () => {
    const files = codeModuleFiles({ tests: false });

    it('reads a population that holds the engine, the pattern modules and the scripts', () => {
        const rel = files.map(repoRelative);
        expect(rel).toEqual(expect.arrayContaining([REFERENCE, 'src/lib/tensor-logic/index.ts', 'src/lib/tensor-logic/engine.ts']));
        expect(rel.some((f) => f.startsWith('scripts/'))).toBe(true);
        expect(rel.some((f) => f.startsWith('tests/'))).toBe(false);
    });

    it('no product module imports it, by any spelling', () => {
        expect(importersOfReference(files, (f) => readFileSync(f, 'utf8'))).toEqual([]);
    });

    it('the check finds each spelling a product module could use (planted, in memory)', () => {
        const engine = files.find((f) => repoRelative(f) === 'src/lib/tensor-logic/engine.ts')!;
        const plants = [
            "import { evaluateReference } from './reference';",
            "import type { ReferenceOptions } from '@/lib/tensor-logic/reference';",
            "export { evaluateReference } from './reference';",
            "const r = require('./reference');",
            "const r = await import('@/lib/tensor-logic/reference');",
            "type R = import('./reference').ReferenceOptions;",
        ];
        for (const plant of plants) expect({ plant, found: importersOfReference([engine], () => plant) }).toEqual({ plant, found: ['src/lib/tensor-logic/engine.ts'] });
        expect(importersOfReference([engine], () => "import { evaluate } from './engine';")).toEqual([]);
    });
});
