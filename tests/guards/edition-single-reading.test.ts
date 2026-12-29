/**
 * THE EDITION IS READ IN ONE PLACE (10.3; D69, D70): `src/lib/edition.ts`. Two rules:
 *
 *   1. no module names one of the edition's variables but that one and the two env modules that declare them (a comment
 *      may; an identifier, a member or a string may not). A second reading is how a record that forgot the variable, or
 *      a value nobody meant, comes to read as the online edition on somebody's own computer.
 *   2. no module takes `edition()`, and only the start-up rules take `isLocalEdition()`. Everything else asks a
 *      CAPABILITY (`capabilities()`), so what an edition does stays one table; a comparison with `'local'` or
 *      `'online'` somewhere else is a difference the table does not show. The variable's exported name
 *      (`process.env[EDITION_VARIABLE]`) and the table itself (`EDITION_CAPABILITIES`) are the same reading by another
 *      door, so they are held too.
 *   3. `wholeEnvironment()` is for an environment that already exists, never for an object written in place: it changes
 *      the type alone, so a record built by hand and passed through it forgets the edition with `tsc`'s blessing. Such a
 *      record spreads `editionVariables()`.
 *
 * WHAT THIS GUARD DEFENDS AGAINST (owner decision 14, 2026-12-23): honest mistakes. A deliberate author with commit
 * access is caught by review, not here.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { EDITION_VARIABLE_NAMES } from '@/lib/edition';
import { resolveSpecifier } from '../helpers/client-import-graph';
import { codeModuleFiles, REPO_ROOT, repoRelative } from '../helpers/repo-files';

const DEFINER = 'src/lib/edition.ts';
const MAY_NAME = new Set([DEFINER, 'src/env-schema.ts', 'src/env.ts']);
/** Who may take each export that tells the editions apart, and why. */
const MAY_TAKE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    edition: {},
    isLocalEdition: { 'src/lib/startup-checks.ts': 'the rules each edition is held to at start are per edition by nature' },
    EDITION_VARIABLE: { 'scripts/local-environment.ts': '`npm run local` SETS the variable for the two processes it starts' },
    EDITION_CAPABILITIES: {},
};
/** The functions that take a whole environment on trust (rule 3). */
const ON_TRUST = new Set(['wholeEnvironment', 'packRecordModeOfEnvironment']);
const VARIABLES = new Set<string>(EDITION_VARIABLE_NAMES);

function editionProblems(file: string, source: string): string[] {
    const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.jsx$/.test(file) ? ts.ScriptKind.JSX : /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
    const out: string[] = [];
    const isDefiner = (spec: string) => resolveSpecifier(spec, path.join(REPO_ROOT, file)) === path.join(REPO_ROOT, DEFINER);
    const take = (name: string) => {
        if (name in MAY_TAKE && !(file in MAY_TAKE[name])) out.push(`${file}: takes ${name}`);
    };
    const visit = (n: ts.Node): void => {
        if (!MAY_NAME.has(file)) {
            // A string may hold more than the name (an env file's line), so it is searched; an identifier is the name.
            const text = ts.isIdentifier(n) ? n.text : ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n) ? n.text : null;
            if (text !== null) for (const name of VARIABLES) if (ts.isIdentifier(n) ? text === name : text.includes(name)) out.push(`${file}: names ${name}`);
        }
        if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) && isDefiner(n.moduleSpecifier.text)) {
            const typeOnly = ts.isImportDeclaration(n) ? n.importClause?.isTypeOnly === true : n.isTypeOnly;
            const bindings = ts.isImportDeclaration(n) ? n.importClause?.namedBindings : n.exportClause;
            if (!typeOnly) {
                if (bindings && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings))) for (const el of bindings.elements) take((el.propertyName ?? el.name).text);
                else out.push(`${file}: takes the whole module`);
            }
        }
        if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))) {
            const [spec] = n.arguments;
            if (spec && ts.isStringLiteralLike(spec) && isDefiner(spec.text)) out.push(`${file}: takes the whole module`);
        }
        if (ts.isCallExpression(n)) {
            const callee = ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : ts.isIdentifier(n.expression) ? n.expression.text : '';
            let given: ts.Node | undefined = n.arguments[0];
            while (given && (ts.isParenthesizedExpression(given) || ts.isAsExpression(given) || ts.isSatisfiesExpression(given))) given = given.expression;
            if (ON_TRUST.has(callee) && given && ts.isObjectLiteralExpression(given)) out.push(`${file}: hands ${callee}() a record built by hand`);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

const MODULES = codeModuleFiles({ tests: false }).map(repoRelative);

it('only src/lib/edition.ts and the env modules name the variables, and nothing compares the edition elsewhere', () => {
    expect(MODULES).toEqual(expect.arrayContaining([DEFINER, 'src/proxy.ts', 'scripts/worker.ts', 'scripts/local.ts', 'next.config.mjs']));
    expect(MODULES.filter((f) => f !== DEFINER).flatMap((f) => editionProblems(f, fs.readFileSync(path.join(REPO_ROOT, f), 'utf8')))).toEqual([]);
});

it('no permission is stale', () => {
    for (const [name, files] of Object.entries(MAY_TAKE)) {
        for (const file of Object.keys(files)) expect([file, fs.readFileSync(path.join(REPO_ROOT, file), 'utf8').includes(name)]).toEqual([file, true]);
    }
    for (const file of MAY_NAME) expect([file, fs.readFileSync(path.join(REPO_ROOT, file), 'utf8').includes('INKQUISITOR_EDITION')]).toEqual([file, true]);
});

it('finds each way of reading it again', () => {
    const at = 'src/lib/planted.ts';
    const caught: ReadonlyArray<readonly [source: string, says: string]> = [
        ["export const x = process.env.INKQUISITOR_EDITION === 'local';", 'names INKQUISITOR_EDITION'],
        ["import { env } from '@/env'; export const x = env['INKQUISITOR_EDITION'];", 'names INKQUISITOR_EDITION'],
        ['const { INKQUISITOR_PACKAGED } = process.env; export const x = INKQUISITOR_PACKAGED;', 'names INKQUISITOR_PACKAGED'],
        ["export const e = { INKQUISITOR_LOCAL_TEST_LANE: '1' };", 'names INKQUISITOR_LOCAL_TEST_LANE'],
        ["import { edition } from '@/lib/edition'; export const x = edition() === 'local';", 'takes edition'],
        ["import { edition as which } from './edition'; export const x = () => { switch (which()) { case 'local': return 1; } };", 'takes edition'],
        ["import { isLocalEdition } from '@/lib/edition.js'; export const x = isLocalEdition();", 'takes isLocalEdition'],
        ["export { edition } from '@/lib/edition';", 'takes edition'],
        ["import { EDITION_VARIABLE } from '@/lib/edition'; export const x = process.env[EDITION_VARIABLE] === 'local';", 'takes EDITION_VARIABLE'],
        ["import { capabilities, EDITION_CAPABILITIES } from '@/lib/edition'; export const x = capabilities() === EDITION_CAPABILITIES.local;", 'takes EDITION_CAPABILITIES'],
        ["import { wholeEnvironment } from '@/lib/edition'; export const x = wholeEnvironment({ NODE_ENV: env.NODE_ENV });", 'hands wholeEnvironment() a record built by hand'],
        ["import * as mount from './pack-mount'; export const x = mount.packRecordModeOfEnvironment({ NODE_ENV: 'production' } as Env);", 'hands packRecordModeOfEnvironment() a record built by hand'],
        ["import * as e from '@/lib/edition'; export const x = e.edition();", 'takes the whole module'],
        ["export * from '@/lib/edition';", 'takes the whole module'],
        ["export const x = async () => (await import('@/lib/edition')).edition();", 'takes the whole module'],
    ];
    for (const [source, says] of caught) expect(editionProblems(at, source).join('\n')).toContain(says);
});

it('leaves a capability, a type and a comment alone', () => {
    for (const source of [
        "import { capabilities, isTestServer } from '@/lib/edition'; export const x = capabilities().email;",
        "import { wholeEnvironment } from '@/lib/edition'; export const x = [wholeEnvironment(env), wholeEnvironment(process.env)];",
        "import type { Edition } from '@/lib/edition'; export type X = Edition;",
        '// INKQUISITOR_EDITION is read in src/lib/edition.ts\nexport const x = 1;',
        "import { edition } from '@/lib/prints'; export const x = edition() === 'local';",
    ]) {
        expect(editionProblems('src/lib/planted.ts', source)).toEqual([]);
    }
});
