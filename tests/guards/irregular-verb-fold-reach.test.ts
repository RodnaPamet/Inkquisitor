/**
 * THE IRREGULAR VERB FOLD HAS THREE READERS AND NO MORE (D104, D106). `foldIrregular`
 * (`src/lib/interview/irregular-verbs.ts`) may change what grounding, the polarity check and the pattern reading's
 * anchor decide, and nothing else: a fold reaching a stored key (a question's dedupe key, a fact's claim key, a draft
 * claim key, a continuity proposition) would move a key that is compared across releases, so a row written before
 * would no longer meet one written after. So:
 *
 *   - exactly three modules import the fold's module: `src/lib/interview/text.ts`, `src/lib/text/negation.ts` and
 *     `src/lib/patterns/dissect/validate.ts`;
 *   - each imports it as the plain named import `{ foldIrregular }` and re-exports nothing of it;
 *   - `foldIrregular` is used only inside `groundSentence` (text.ts), `foldedPolarity` (negation.ts, which
 *     `polarityKept` and D105's `polarityFlippedByFold` read) and `anchored` (the dissect validator, D106), never in
 *     `contentTokens`, `stem`, `polarisedTokens`, `negated` or any other export the key builders read.
 *
 * The population is every code module git lists outside tests/ (`codeModuleFiles`), read with the TypeScript parser
 * for every import, re-export, `import()` and `require()` (type-only ones too), each specifier resolved by the import
 * graph's one resolution (`resolveSpecifier`), so `./irregular-verbs.js`, a bare `src/…` path and `@/…` all name it.
 * Tests may import the module (they are not shipped). Decision 14: this holds the honest mistake, a new caller or a
 * fold slipped into a tokeniser; a deliberate author is review's.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { resolveSpecifier } from '../helpers/client-import-graph';
import { codeModuleFiles, REPO_ROOT, repoRelative } from '../helpers/repo-files';

const FOLD_MODULE = 'src/lib/interview/irregular-verbs.ts';
const IMPORTERS = ['src/lib/interview/text.ts', 'src/lib/text/negation.ts', 'src/lib/patterns/dissect/validate.ts'] as const;
/** Where each importer may use `foldIrregular`: the one function that folds. */
const FOLDING_FUNCTION: Readonly<Record<(typeof IMPORTERS)[number], string>> = {
    'src/lib/interview/text.ts': 'groundSentence',
    'src/lib/text/negation.ts': 'foldedPolarity',
    'src/lib/patterns/dissect/validate.ts': 'anchored',
};

interface Finding {
    readonly file: string;
    readonly problem: string;
}

const kindOf = (file: string) => (/\.[cm]?[jt]sx$/i.test(file) ? ts.ScriptKind.TSX : /\.[cm]?js$/i.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS);

/** Every module specifier a source names: imports and re-exports (type-only ones too), `import()` and `require()`. */
function specifiersIn(sf: ts.SourceFile): { spec: string; node: ts.Node }[] {
    const out: { spec: string; node: ts.Node }[] = [];
    const visit = (n: ts.Node): void => {
        if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteralLike(n.moduleSpecifier)) out.push({ spec: n.moduleSpecifier.text, node: n });
        if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference) && ts.isStringLiteralLike(n.moduleReference.expression)) out.push({ spec: n.moduleReference.expression.text, node: n });
        if (ts.isCallExpression(n) && n.arguments.length >= 1 && ts.isStringLiteralLike(n.arguments[0])) {
            if (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require')) out.push({ spec: n.arguments[0].text, node: n });
        }
        n.forEachChild(visit);
    };
    visit(sf);
    return out;
}

/** The name of the function declaration a node sits in, or null at module level. */
function enclosingFunction(n: ts.Node): string | null {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (ts.isFunctionDeclaration(p)) return p.name?.text ?? null;
    return null;
}

/**
 * The rule over an in-memory population (repository path → source), so the negative controls run it too. `exists` tells
 * the resolver which paths are modules.
 */
export function foldReachFindings(sources: ReadonlyMap<string, string>): Finding[] {
    const findings: Finding[] = [];
    const exists = (candidate: string) => sources.has(repoRelative(candidate)) || fs.existsSync(candidate);
    for (const [file, source] of sources) {
        if (file === FOLD_MODULE) continue;
        const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kindOf(file));
        const isImporter = (IMPORTERS as readonly string[]).includes(file);
        for (const { spec, node } of specifiersIn(sf)) {
            const resolved = resolveSpecifier(spec, path.join(REPO_ROOT, file), exists);
            if (resolved === null || repoRelative(resolved) !== FOLD_MODULE) continue;
            if (!isImporter) {
                findings.push({ file, problem: `imports the fold's module (${spec})` });
                continue;
            }
            const named = ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && !node.importClause?.name && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings) ? node.importClause.namedBindings.elements : null;
            const plain = named !== null && named.length === 1 && named[0].name.text === 'foldIrregular' && named[0].propertyName === undefined && !named[0].isTypeOnly;
            if (!plain) findings.push({ file, problem: `imports the fold's module other than as the plain named import { foldIrregular } (${spec})` });
        }
        // Every use of the name outside an import: only inside the one folding function, and never re-exported.
        const visit = (n: ts.Node): void => {
            if (ts.isIdentifier(n) && n.text === 'foldIrregular') {
                const inImport = ts.findAncestor(n, (a) => ts.isImportDeclaration(a)) !== undefined;
                const inExport = ts.findAncestor(n, (a) => ts.isExportDeclaration(a) || ts.isExportAssignment(a)) !== undefined;
                if (inExport) findings.push({ file, problem: 're-exports foldIrregular' });
                else if (!inImport) {
                    const fn = enclosingFunction(n);
                    if (!isImporter || fn !== FOLDING_FUNCTION[file as (typeof IMPORTERS)[number]]) findings.push({ file, problem: `uses foldIrregular in ${fn ?? 'module scope'}` });
                }
            }
            if (ts.isExportDeclaration(n) && !n.exportClause && n.moduleSpecifier && ts.isStringLiteralLike(n.moduleSpecifier)) {
                const resolved = resolveSpecifier(n.moduleSpecifier.text, path.join(REPO_ROOT, file), exists);
                if (resolved !== null && repoRelative(resolved) === FOLD_MODULE) findings.push({ file, problem: 're-exports the fold’s module with export *' });
            }
            n.forEachChild(visit);
        };
        visit(sf);
    }
    return findings;
}

const population = new Map(codeModuleFiles({ tests: false }).map((abs) => [repoRelative(abs), fs.readFileSync(abs, 'utf8')] as const));

it('reads the population, and the fold module and both importers are in it (a guard over nothing would pass)', () => {
    expect(population.size).toBeGreaterThan(500);
    for (const f of [FOLD_MODULE, ...IMPORTERS]) expect(population.has(f)).toBe(true);
});

it('only text.ts, negation.ts and the dissect validator import the fold, each as { foldIrregular }, and each uses it in its one folding function', () => {
    expect(foldReachFindings(population)).toEqual([]);
});

it('each importer does use the fold where it should (a guard over a removed call would hold nothing)', () => {
    for (const file of IMPORTERS) {
        const sf = ts.createSourceFile(file, population.get(file)!, ts.ScriptTarget.Latest, true);
        const uses: string[] = [];
        const visit = (n: ts.Node): void => {
            if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'foldIrregular') uses.push(enclosingFunction(n) ?? '');
            n.forEachChild(visit);
        };
        visit(sf);
        expect([file, uses.length > 0 && uses.every((u) => u === FOLDING_FUNCTION[file])]).toEqual([file, true]);
    }
});

describe('negative controls', () => {
    const withFile = (file: string, source: string, base = population) => new Map([...base, [file, source]]);

    it('a third module importing the fold, by any spelling, is found', () => {
        for (const spec of ['@/lib/interview/irregular-verbs', '../interview/irregular-verbs', '../interview/irregular-verbs.js', 'src/lib/interview/irregular-verbs']) {
            const f = foldReachFindings(withFile('src/lib/facts/planted.ts', `import { foldIrregular } from '${spec}';\nexport const k = (t: string) => foldIrregular(t);\n`));
            expect(f.map((x) => x.file)).toEqual(['src/lib/facts/planted.ts', 'src/lib/facts/planted.ts']);
        }
        const viaRequire = foldReachFindings(withFile('scripts/planted.ts', "const iv = require('@/lib/interview/irregular-verbs');\nexport const k = iv;\n"));
        expect(viaRequire).toEqual([{ file: 'scripts/planted.ts', problem: "imports the fold's module (@/lib/interview/irregular-verbs)" }]);
        const typeOnly = foldReachFindings(withFile('src/lib/facts/planted.ts', "import type { foldIrregular } from '@/lib/interview/irregular-verbs';\n"));
        expect(typeOnly.length).toBeGreaterThan(0);
    });

    it('the fold slipped into a tokeniser of text.ts (a stored-key path) is found', () => {
        const text = population.get('src/lib/interview/text.ts')!;
        const planted = text.replace('        .map(stem);', '        .map((w) => foldIrregular(stem(w)));');
        expect(planted).not.toBe(text);
        expect(foldReachFindings(withFile('src/lib/interview/text.ts', planted))).toEqual([{ file: 'src/lib/interview/text.ts', problem: 'uses foldIrregular in contentTokens' }]);
    });

    it('the fold slipped into polarisedTokens (the continuity rules read it for propositions) is found', () => {
        const neg = population.get('src/lib/text/negation.ts')!;
        const planted = neg.replace('for (const t of contentTokens(w)) if (!out.has(t)) out.set(t, under);', 'for (const t of contentTokens(w).map(foldIrregular)) if (!out.has(t)) out.set(t, under);');
        expect(planted).not.toBe(neg);
        expect(foldReachFindings(withFile('src/lib/text/negation.ts', planted))).toEqual([{ file: 'src/lib/text/negation.ts', problem: 'uses foldIrregular in polarisedTokens' }]);
    });

    it('the fold slipped into the dissect validator outside anchored (its content stems, the claim-shaped code checks) is found', () => {
        const dissect = population.get('src/lib/patterns/dissect/validate.ts')!;
        const planted = dissect.replace('return new Set(contentTokens(groundingForm(text)));', 'return new Set(contentTokens(groundingForm(text)).map((t) => foldIrregular(t)));');
        expect(planted).not.toBe(dissect);
        expect(foldReachFindings(withFile('src/lib/patterns/dissect/validate.ts', planted))).toEqual([{ file: 'src/lib/patterns/dissect/validate.ts', problem: 'uses foldIrregular in contentStems' }]);
    });

    it('a re-export from an importer, an aliased import and a namespace import are found', () => {
        const text = population.get('src/lib/interview/text.ts')!;
        expect(foldReachFindings(withFile('src/lib/interview/text.ts', `${text}\nexport { foldIrregular };\n`)).map((x) => x.problem)).toEqual(['re-exports foldIrregular']);
        expect(foldReachFindings(withFile('src/lib/interview/text.ts', `${text}\nexport * from './irregular-verbs';\n`)).map((x) => x.problem)).toContain('re-exports the fold’s module with export *');
        const aliased = text.replace("import { foldIrregular } from '@/lib/interview/irregular-verbs';", "import { foldIrregular as f } from '@/lib/interview/irregular-verbs';");
        expect(aliased).not.toBe(text);
        expect(foldReachFindings(withFile('src/lib/interview/text.ts', aliased)).map((x) => x.problem)).toContain("imports the fold's module other than as the plain named import { foldIrregular } (@/lib/interview/irregular-verbs)");
        const ns = text.replace("import { foldIrregular } from '@/lib/interview/irregular-verbs';", "import * as iv from '@/lib/interview/irregular-verbs';");
        expect(foldReachFindings(withFile('src/lib/interview/text.ts', ns)).map((x) => x.problem)).toContain("imports the fold's module other than as the plain named import { foldIrregular } (@/lib/interview/irregular-verbs)");
    });
});
