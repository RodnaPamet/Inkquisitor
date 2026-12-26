/**
 * The routes that skip the cross-origin check on state-changing requests (audit A-123, owner decision 2026-12-22),
 * each with the reason it must be callable from another site. `withApiErrorHandling` refuses a POST, PUT, PATCH or
 * DELETE a browser sent from another origin (`@/lib/security/same-origin`); a route opts out with
 * `{ crossOrigin: CROSS_ORIGIN_ALLOWED }`, and a new one fails here until it is listed with its reason.
 *
 * The exemption is a VALUE THAT CANNOT BE SPELT (fs review, tests-4): a symbol made in `@/lib/security/same-origin` and
 * compared by identity in `src/lib/errors/api.ts`. While it was the string `'allow'`, counting the places a source
 * named `crossOrigin` missed every spelling that built the key or the options (`{ [`cross${'Origin'}`]: 'allow' }`,
 * `JSON.parse('{"crossOrigin":"allow"}')`), and both turned the check off with tsc and ESLint clean. Now no string
 * equals it, so a module can hold it only by importing it from the module that makes it, and this guard censuses
 * exactly those modules: every code module git lists outside tests/, in EVERY tree (src/, scripts/, packages/, the
 * root's configurations: tsc includes them and the bundlers follow a relative import anywhere, repair review of fs),
 * whose bundled specifiers (`bundledSpecifiers`, resolved with `resolveSpecifier`, the bundlers' own spellings: `@/`,
 * relative, an output extension, a bare `src/…`) name that module counts, unless every one of its references there is
 * a named import or re-export of OTHER names. A namespace import, an `export *`, a `require()` or an `import()`
 * counts, since the symbol is a member of what it gets. Each holder's own uses are held too, so a listed module cannot
 * hand the symbol on: a route passes it only as the value of a `crossOrigin` property of the object literal that is
 * `withApiErrorHandling`'s second argument, or of a module-level, unexported `const` used only as such an argument or
 * spread into one (`routeRole`); the wrapper only compares it (or names its type); and no holder re-exports it.
 *
 * WHAT THIS GUARD DEFENDS AGAINST (owner decision 14, 2026-12-23): honest mistakes, the ordinary code an honest
 * contributor or an assistant might write. A deliberate author with commit access, who could as well edit this guard,
 * is caught by review and the merge rules, not here: the shapes the audit's reviews built to get past it are listed in
 * issue #194, and the guard is not tightened against them. A form ordinary code takes that slips past it is a gap to
 * close.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import ts from 'typescript';
import { withApiErrorHandling, type ApiWrapperOptions } from '@/lib/errors/api';
import { CROSS_ORIGIN_REFUSED } from '@/lib/security/same-origin';
import { bundledSpecifiers, resolveSpecifier } from '../helpers/client-import-graph';
import { codeModuleFiles, REPO_ROOT, repoRelative } from '../helpers/repo-files';

/** The module that makes the exemption, its export's name, and the one module that reads it. */
const DEFINER = 'src/lib/security/same-origin.ts';
const EXPORTED = 'CROSS_ORIGIN_ALLOWED';
const READER = 'src/lib/errors/api.ts';

const EXEMPT: Readonly<Record<string, string>> = {
    'src/app/api/auth/[...nextauth]/route.ts':
        "NextAuth's own endpoints: Apple's callback is a cross-site form POST (relayed same-origin, issue #106), and every POST NextAuth acts on carries its double-submit CSRF token.",
    'src/app/api/stripe/webhook/route.ts': "Stripe's servers: authenticated by the signature over the raw body, and no session is read.",
    'src/app/api/email/unsubscribe/route.ts':
        "RFC 8058's one-click unsubscribe, POSTed by the mail client wherever the mail is read: the signed token is the only authority, and it can only turn one category off.",
};

function sourceFileOf(file: string, source: string): ts.SourceFile {
    const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.jsx$/.test(file) ? ts.ScriptKind.JSX : /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
    return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
}

const namesDefiner = (spec: string, file: string): boolean => resolveSpecifier(spec, path.join(REPO_ROOT, file)) === path.join(REPO_ROOT, DEFINER);
const nameOf = (n: ts.ModuleExportName): string => n.text;

interface Holding {
    /** Whether the module can hold the exemption: it reaches the defining module other than by named references to other exports. */
    holds: boolean;
    /** The local names the symbol (or the defining module's namespace) is bound to. */
    symbols: string[];
    namespaces: string[];
    /** Re-exports of the symbol or of the whole module: a holder must not hand it on. */
    reexports: string[];
}

/**
 * What a module's references to the defining module bind. Its bundled specifiers say how many references there are;
 * a reference counts as clean only when it is an import or re-export declaration naming exports other than the
 * symbol, so any form this reader does not know (a default import, a `require()`, an `import()`) is a holding.
 */
function holdingOf(file: string, source: string): Holding {
    const references = bundledSpecifiers(source, file).filter((spec) => namesDefiner(spec, file)).length;
    const sf = sourceFileOf(file, source);
    const symbols: string[] = [];
    const namespaces: string[] = [];
    const reexports: string[] = [];
    let clean = 0;
    for (const statement of sf.statements) {
        if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && namesDefiner(statement.moduleSpecifier.text, file)) {
            const clause = statement.importClause;
            if (!clause || clause.isTypeOnly) continue; // a side-effect import binds nothing; a type-only one no value (neither is a bundled reference that binds)
            const bindings = clause.namedBindings;
            if (clause.name === undefined && bindings && ts.isNamedImports(bindings)) {
                const values = bindings.elements.filter((e) => !e.isTypeOnly);
                const bound = values.filter((e) => nameOf(e.propertyName ?? e.name) === EXPORTED);
                symbols.push(...bound.map((e) => e.name.text));
                if (bound.length === 0 && values.length > 0) clean++;
            } else if (clause.name === undefined && bindings && ts.isNamespaceImport(bindings)) namespaces.push(bindings.name.text);
        } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) && namesDefiner(statement.moduleSpecifier.text, file)) {
            if (statement.isTypeOnly) continue;
            const clause = statement.exportClause;
            const from = statement.moduleSpecifier.getText(sf);
            if (clause && ts.isNamedExports(clause)) {
                const values = clause.elements.filter((e) => !e.isTypeOnly);
                const bound = values.filter((e) => nameOf(e.propertyName ?? e.name) === EXPORTED);
                reexports.push(...bound.map((e) => `export { ${nameOf(e.propertyName ?? e.name)} } from ${from}`));
                if (bound.length === 0 && values.length > 0) clean++;
            } else reexports.push(statement.getText(sf).replace(/\s+/g, ' '));
        }
    }
    return { holds: references > clean, symbols, namespaces, reexports };
}

/** `node` through the wrappers that leave its value as it is: parentheses, `as`, `satisfies`, a type assertion, a non-null `!`. */
function outermost(node: ts.Node): ts.Node {
    let n = node;
    while (
        ts.isParenthesizedExpression(n.parent) ||
        ts.isAsExpression(n.parent) ||
        ts.isSatisfiesExpression(n.parent) ||
        ts.isTypeAssertionExpression(n.parent) ||
        ts.isNonNullExpression(n.parent)
    )
        n = n.parent;
    return n;
}

/** The local names `withApiErrorHandling` is imported as from the wrapper's module (by any spelling of it), in `sf`. */
function wrapperNames(sf: ts.SourceFile, file: string): Set<string> {
    const names = new Set<string>();
    const reader = path.join(REPO_ROOT, READER);
    for (const statement of sf.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.importClause?.isTypeOnly) continue;
        if (resolveSpecifier(statement.moduleSpecifier.text, path.join(REPO_ROOT, file)) !== reader) continue;
        const bindings = statement.importClause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) for (const e of bindings.elements) if (!e.isTypeOnly && nameOf(e.propertyName ?? e.name) === 'withApiErrorHandling') names.add(e.name.text);
    }
    return names;
}

/**
 * Whether a route's use of the symbol is the one its role allows (repair review of fs, tests-4): the value of a
 * `crossOrigin` property (a key spelt as an identifier or a literal, or the shorthand of a local named `crossOrigin`)
 * of an object literal that is the SECOND ARGUMENT of `withApiErrorHandling` as the route imports it; or of a
 * module-level, unexported `const` whose every use is such an argument or a spread into one
 * (`{ ...NEXTAUTH_OPTIONS, rateLimit: … }`). Anywhere else the object could carry the symbol to a module the census
 * does not list: measured, `Object.assign(globalThis, { plantedOptions: { crossOrigin: CROSS_ORIGIN_ALLOWED } })` in a
 * listed route handed it to an unlisted one that read `globalThis.plantedOptions`, and the guard stayed green.
 */
function routeRole(file: string): (node: ts.Node) => boolean {
    const wrappersOf = new WeakMap<ts.SourceFile, Set<string>>();
    const wrappersIn = (sf: ts.SourceFile): Set<string> => {
        let names = wrappersOf.get(sf);
        if (!names) wrappersOf.set(sf, (names = wrapperNames(sf, file)));
        return names;
    };
    /** Whether `node` (unwrapped) is the second argument of a call of the wrapper. */
    const isWrapperOptions = (node: ts.Node): boolean => {
        const wrappers = wrappersIn(node.getSourceFile());
        const outer = outermost(node);
        const call = outer.parent;
        if (!ts.isCallExpression(call) || call.arguments[1] !== outer) return false;
        let callee: ts.Expression = call.expression;
        while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
        return ts.isIdentifier(callee) && wrappers.has(callee.text);
    };
    /** Whether every use of the module-level `const` `name` (declared at `declaration`) is the wrapper's options or a spread into them. */
    const usedOnlyAsOptions = (name: string, declaration: ts.Identifier): boolean => {
        let uses = 0;
        let fine = true;
        const sf = declaration.getSourceFile();
        const visit = (n: ts.Node): void => {
            if (ts.isIdentifier(n) && n.text === name && n !== declaration) {
                const parent = n.parent;
                const notAReference = (ts.isPropertyAccessExpression(parent) && parent.name === n) || (ts.isPropertyAssignment(parent) && parent.name === n) || ts.isImportSpecifier(parent);
                if (!notAReference) {
                    uses++;
                    const spread = outermost(n).parent;
                    if (!(isWrapperOptions(n) || (ts.isSpreadAssignment(spread) && ts.isObjectLiteralExpression(spread.parent) && isWrapperOptions(spread.parent)))) fine = false;
                }
            }
            ts.forEachChild(n, visit);
        };
        visit(sf);
        return fine && uses > 0;
    };
    return (node: ts.Node): boolean => {
        const parent = node.parent;
        const named =
            (ts.isPropertyAssignment(parent) && parent.initializer === node && (ts.isIdentifier(parent.name) || ts.isStringLiteral(parent.name)) && parent.name.text === 'crossOrigin') ||
            (ts.isShorthandPropertyAssignment(parent) && parent.name === node && parent.name.text === 'crossOrigin');
        if (!named || !ts.isObjectLiteralExpression(parent.parent)) return false;
        const object = parent.parent;
        if (isWrapperOptions(object)) return true;
        const declaration = outermost(object).parent;
        if (!ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name) || declaration.initializer !== outermost(object)) return false;
        const list = declaration.parent;
        const statement = list.parent;
        const exported = ts.isVariableStatement(statement) && (statement.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
        const moduleLevelConst = ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) !== 0 && ts.isVariableStatement(statement) && ts.isSourceFile(statement.parent) && !exported;
        return moduleLevelConst && usedOnlyAsOptions(declaration.name.text, declaration.name);
    };
}

/** Whether `node` is compared (`===`, `!==`) or named in a type (`typeof X`): the only uses the wrapper makes. */
function isComparedOrTyped(node: ts.Node): boolean {
    const parent = node.parent;
    if (ts.isTypeQueryNode(parent)) return true;
    return ts.isBinaryExpression(parent) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(parent.operatorToken.kind);
}

/**
 * Each use of the symbol in a holder that is not the one its role allows, as `<file>:<line> <text>`: a route's is the
 * value of a `crossOrigin` property, the wrapper's a comparison or a type; anything else (passed on, returned, stored,
 * exported, a namespace read some other way) could hand the symbol to a module the census does not list. Every
 * re-export is one too.
 */
function usesNotAllowed(file: string, source: string, holding: Holding, allowed: (node: ts.Node) => boolean): string[] {
    const sf = sourceFileOf(file, source);
    const out = holding.reexports.map((r) => `${file}: re-exports the exemption: ${r}`);
    const at = (node: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} ${node.parent.getText(sf).replace(/\s+/g, ' ').slice(0, 80)}`;
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node)) return;
        if (ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node.parent)) {
            if (holding.symbols.includes(node.text) && !allowed(node)) out.push(at(node));
            if (holding.namespaces.includes(node.text)) out.push(at(node));
        } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && holding.namespaces.includes(node.expression.text)) {
            if (node.name.text === EXPORTED && !allowed(node)) out.push(at(node));
            return;
        } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name) && holding.symbols.includes(node.expression.getText(sf))) {
            // `X.description` and the like read the symbol: not a use the role allows
            out.push(at(node.expression));
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

const read = (file: string): string => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');

/**
 * The census's population: every code module git lists outside tests/, in every tree and of every code extension
 * (`codeModuleFiles`), the defining module aside. tsc includes scripts/ and the bundlers follow a relative import into
 * any tree (repair review of fs, tests-4: `scripts/zz-allow.ts` re-exporting the symbol, imported by an unlisted route
 * as `../../../../../../scripts/zz-allow`, type-checked and turned the check off while a census of src/ stayed green).
 */
const censusFiles = (): string[] => codeModuleFiles({ tests: false }).map(repoRelative).filter((rel) => rel !== DEFINER);

it('only the listed routes, and the wrapper that reads it, hold the exemption, in every tree', () => {
    const files = censusFiles();
    // zero is never complete: the census reaches beyond src/ (scripts/, packages/ui/src/, the root's configurations)
    expect(files.filter((f) => f.startsWith('scripts/')).length).toBeGreaterThan(10);
    expect(files.filter((f) => f.startsWith('packages/')).length).toBeGreaterThan(10);
    expect(files).toContain('next.config.mjs');
    const holders = files.filter((rel) => holdingOf(rel, read(rel)).holds).sort();
    expect(holders).toEqual([...Object.keys(EXEMPT), READER].sort());
});

it('each holder uses the exemption only as its role allows, and none hands it on', () => {
    for (const file of Object.keys(EXEMPT)) {
        const source = read(file);
        const holding = holdingOf(file, source);
        expect([file, holding.symbols.length + holding.namespaces.length > 0]).toEqual([file, true]);
        expect([file, usesNotAllowed(file, source, holding, routeRole(file))]).toEqual([file, []]);
    }
    const reader = read(READER);
    const holding = holdingOf(READER, reader);
    expect(holding.symbols).toEqual([EXPORTED]);
    expect(usesNotAllowed(READER, reader, holding, isComparedOrTyped)).toEqual([]);
});

const ROUTE = 'src/app/api/w/[workspaceSlug]/planted/route.ts';
const HEAD = "import { NextResponse } from 'next/server';\nimport { withApiErrorHandling } from '@/lib/errors/api';\n";
const body = 'async () => NextResponse.json({ ok: true })';

it('counts every way a module can reach the exemption, by every spelling of the module that makes it (fs review, tests-4)', () => {
    const held: ReadonlyArray<readonly [string, string, string]> = [
        ['an alias', ROUTE, `${HEAD}import { CROSS_ORIGIN_ALLOWED as ok } from '@/lib/security/same-origin';\nexport const POST = withApiErrorHandling(${body}, { crossOrigin: ok });\n`],
        ['a literal import name', ROUTE, `${HEAD}import { 'CROSS_ORIGIN_ALLOWED' as ok } from '@/lib/security/same-origin';\nexport const POST = withApiErrorHandling(${body}, { crossOrigin: ok });\n`],
        ['a namespace', ROUTE, `${HEAD}import * as so from '@/lib/security/same-origin';\nexport const POST = withApiErrorHandling(${body}, { crossOrigin: so.CROSS_ORIGIN_ALLOWED });\n`],
        ['a relative path with an output extension', ROUTE, `${HEAD}import { CROSS_ORIGIN_ALLOWED } from '../../../../../lib/security/same-origin.js';\nexport const POST = withApiErrorHandling(${body}, { crossOrigin: CROSS_ORIGIN_ALLOWED });\n`],
        ['a bare path under the root', ROUTE, `${HEAD}import { CROSS_ORIGIN_ALLOWED } from 'src/lib/security/same-origin';\nexport const POST = withApiErrorHandling(${body}, { crossOrigin: CROSS_ORIGIN_ALLOWED });\n`],
        ['a require()', ROUTE, `${HEAD}const so = require('@/lib/security/same-origin');\nexport const POST = withApiErrorHandling(${body}, { crossOrigin: so.CROSS_ORIGIN_ALLOWED });\n`],
        ['an import()', ROUTE, `${HEAD}export async function POST(req: Request) {\n    const so = await import('@/lib/security/same-origin');\n    return withApiErrorHandling(${body}, { crossOrigin: so.CROSS_ORIGIN_ALLOWED })(req as never, {});\n}\n`],
        ['a default import', ROUTE, `${HEAD}import so from '@/lib/security/same-origin';\nexport const x = so;\n`],
        ['a re-export of everything', 'src/lib/http/planted-reexport.ts', "export * from '@/lib/security/same-origin';\n"],
        ['a named re-export', 'src/lib/http/planted-reexport.ts', "export { CROSS_ORIGIN_ALLOWED as ALLOW } from '@/lib/security/same-origin';\n"],
        ['a JavaScript module', 'src/lib/http/planted-allow.js', "import { CROSS_ORIGIN_ALLOWED } from '@/lib/security/same-origin';\nexport const OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED };\n"],
        // the repair review's plant: a scripts/ module re-exporting it, which an unlisted route then imported relatively
        ['a re-export from scripts/', 'scripts/zz-allow.ts', "export { CROSS_ORIGIN_ALLOWED as PLANTED_ALLOW } from '../src/lib/security/same-origin';\n"],
        ['a root configuration', 'zz.config.mjs', "import { CROSS_ORIGIN_ALLOWED } from './src/lib/security/same-origin';\nexport default CROSS_ORIGIN_ALLOWED;\n"],
    ];
    for (const [what, file, source] of held) expect([what, holdingOf(file, source).holds]).toEqual([what, true]);
    const notHeld: ReadonlyArray<readonly [string, string, string]> = [
        // the review's two plants: neither imports the symbol, and neither turns the check off (below)
        ['a key built from a template', ROUTE, `${HEAD}const KEY = \`cross\${'Origin'}\` as const;\nexport const POST = withApiErrorHandling(${body}, { [KEY]: 'allow' } as never);\n`],
        ['a JSON.parse result', ROUTE, `${HEAD}export const POST = withApiErrorHandling(${body}, JSON.parse('{"crossOrigin":"allow"}'));\n`],
        ['another export of the module', 'src/lib/http/planted-reason.ts', "import { CROSS_ORIGIN_REFUSED } from '@/lib/security/same-origin';\nexport const reason = CROSS_ORIGIN_REFUSED;\n"],
        ['a type-only import', 'src/lib/http/planted-type.ts', "import type { CROSS_ORIGIN_ALLOWED } from '@/lib/security/same-origin';\nexport type Allowed = typeof CROSS_ORIGIN_ALLOWED;\n"],
        ['a comment', 'src/lib/http/planted-comment.ts', "// import { CROSS_ORIGIN_ALLOWED } from '@/lib/security/same-origin';\nexport const x = 1;\n"],
    ];
    for (const [what, file, source] of notHeld) expect([what, holdingOf(file, source).holds]).toEqual([what, false]);
});

it('holds a listed route to its role: the symbol passed on, read or re-exported is refused (fs review, tests-4)', () => {
    const route = (extra: string) => `${HEAD}import { CROSS_ORIGIN_ALLOWED } from '@/lib/security/same-origin';\n${extra}`;
    const refused: ReadonlyArray<readonly [string, string]> = [
        ['passed to a function', route(`export const POST = withApiErrorHandling(${body}, Object.fromEntries([['crossOrigin', CROSS_ORIGIN_ALLOWED]]));\n`)],
        ['stored and exported', route(`export const ALLOW = CROSS_ORIGIN_ALLOWED;\n`)],
        ['its description read', route(`export const name = CROSS_ORIGIN_ALLOWED.description;\n`)],
        ['re-exported', route(`export { CROSS_ORIGIN_ALLOWED as ALLOW } from '@/lib/security/same-origin';\n`)],
        // the repair review's plant, measured: an unlisted route read `globalThis.plantedOptions` and its check was off
        ['handed on in an object put on globalThis', route(`export const POST = withApiErrorHandling(${body}, { crossOrigin: CROSS_ORIGIN_ALLOWED });\nObject.assign(globalThis, { plantedOptions: { crossOrigin: CROSS_ORIGIN_ALLOWED } });\n`)],
        ['an options object passed to another function', route(`const keep = (o: object) => o;\nexport const OPTIONS = keep({ crossOrigin: CROSS_ORIGIN_ALLOWED });\n`)],
        ['the wrapper’s first argument', route(`export const POST = withApiErrorHandling({ crossOrigin: CROSS_ORIGIN_ALLOWED } as never);\n`)],
        ['an exported options const', route(`export const OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED } as const;\nexport const POST = withApiErrorHandling(${body}, OPTIONS);\n`)],
        ['an options const used once elsewhere', route(`const OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED } as const;\nexport const POST = withApiErrorHandling(${body}, OPTIONS);\nexport const leak = [OPTIONS];\n`)],
        ['an options const handed on in a shorthand', route(`const OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED } as const;\nexport const POST = withApiErrorHandling(${body}, OPTIONS);\nObject.assign(globalThis, { OPTIONS });\n`)],
        ['an options let', route(`let OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED };\nexport const POST = withApiErrorHandling(${body}, OPTIONS);\n`)],
        ['an options const inside a function', route(`export function make() {\n    const OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED } as const;\n    return withApiErrorHandling(${body}, OPTIONS);\n}\n`)],
        ['an unused options const', route(`const OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED } as const;\n`)],
        ['the wrapper taken under another name', route(`const wrap = withApiErrorHandling;\nexport const POST = wrap(${body}, { crossOrigin: CROSS_ORIGIN_ALLOWED });\n`)],
    ];
    for (const [what, source] of refused) {
        const holding = holdingOf(ROUTE, source);
        expect([what, usesNotAllowed(ROUTE, source, holding, routeRole(ROUTE)).length > 0]).toEqual([what, true]);
    }
    // the shapes the listed routes use: the options literal, a module const passed or spread, the wrapper typed or aliased on import
    const allowed: readonly string[] = [
        route(`export const POST = withApiErrorHandling(${body}, { rateLimit: false, crossOrigin: CROSS_ORIGIN_ALLOWED });\n`),
        route(`const OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED } as const;\nexport const POST = withApiErrorHandling(${body}, { ...OPTIONS, rateLimit: false });\n`),
        route(`const OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED } as const;\nexport const GET = withApiErrorHandling<never>(${body}, OPTIONS);\nexport const POST = withApiErrorHandling(${body}, (OPTIONS));\n`),
        `import { NextResponse } from 'next/server';\nimport { withApiErrorHandling as wrap } from '../../../../../lib/errors/api';\nimport { CROSS_ORIGIN_ALLOWED as crossOrigin } from '@/lib/security/same-origin';\nexport const POST = wrap(${body}, { crossOrigin });\n`,
    ];
    for (const source of allowed) expect([source, usesNotAllowed(ROUTE, source, holdingOf(ROUTE, source), routeRole(ROUTE))]).toEqual([source, []]);
});

it('turns nothing off for the review’s spelt options: a key built from a template, a JSON.parse result (fs review, tests-4)', async () => {
    const KEY = `cross${'Origin'}` as const;
    const ran = jest.fn();
    const spelt: ReadonlyArray<readonly [string, ApiWrapperOptions]> = [
        ['a key built from a template', { [KEY]: 'allow' } as unknown as ApiWrapperOptions],
        ['a JSON.parse result', JSON.parse('{"crossOrigin":"allow"}') as ApiWrapperOptions],
    ];
    for (const [what, options] of spelt) {
        const handler = withApiErrorHandling(async () => {
            ran();
            return NextResponse.json({ ok: true });
        }, options);
        const res = await handler(new NextRequest('http://localhost/api/planted', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' } }), {});
        const reason = ((await res.json()) as { error?: { details?: { reason?: unknown } } }).error?.details?.reason;
        expect([what, res.status, reason]).toEqual([what, 403, CROSS_ORIGIN_REFUSED]);
    }
    expect(ran).not.toHaveBeenCalled();
});
