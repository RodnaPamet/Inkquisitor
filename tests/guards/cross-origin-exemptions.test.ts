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
 * exactly those modules: every module under src/ whose bundled specifiers (`bundledSpecifiers`, resolved with
 * `resolveSpecifier`, the bundlers' own spellings: `@/`, relative, an output extension, a bare `src/…`) name that
 * module counts, unless every one of its references there is a named import or re-export of OTHER names. A namespace
 * import, an `export *`, a `require()` or an `import()` counts, since the symbol is a member of what it gets. Each
 * holder's own uses are held too, so a listed module cannot hand the symbol on: a route passes it only as the value of a
 * `crossOrigin` property, the wrapper only compares it (or names its type), and no holder re-exports it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import ts from 'typescript';
import { withApiErrorHandling, type ApiWrapperOptions } from '@/lib/errors/api';
import { CROSS_ORIGIN_REFUSED } from '@/lib/security/same-origin';
import { bundledSpecifiers, resolveSpecifier } from '../helpers/client-import-graph';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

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

const SOURCE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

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

/** Whether `node` is the initializer of a property named `crossOrigin` (a key spelt as an identifier or a literal). */
function isCrossOriginValue(node: ts.Node): boolean {
    const parent = node.parent;
    if (ts.isPropertyAssignment(parent) && parent.initializer === node) {
        const key = parent.name;
        return (ts.isIdentifier(key) || ts.isStringLiteral(key)) && key.text === 'crossOrigin';
    }
    return ts.isShorthandPropertyAssignment(parent) && parent.name === node && parent.name.text === 'crossOrigin';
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

it('only the listed routes, and the wrapper that reads it, hold the exemption', () => {
    const files = repoRelativeFiles().filter((rel) => rel.startsWith('src/') && SOURCE.test(rel) && rel !== DEFINER);
    const holders = files.filter((rel) => holdingOf(rel, read(rel)).holds).sort();
    expect(holders).toEqual([...Object.keys(EXEMPT), READER].sort());
});

it('each holder uses the exemption only as its role allows, and none hands it on', () => {
    for (const file of Object.keys(EXEMPT)) {
        const source = read(file);
        const holding = holdingOf(file, source);
        expect([file, holding.symbols.length + holding.namespaces.length > 0]).toEqual([file, true]);
        expect([file, usesNotAllowed(file, source, holding, isCrossOriginValue)]).toEqual([file, []]);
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
    ];
    for (const [what, source] of refused) {
        const holding = holdingOf(ROUTE, source);
        expect([what, usesNotAllowed(ROUTE, source, holding, isCrossOriginValue).length > 0]).toEqual([what, true]);
    }
    const allowed = route(`const OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED } as const;\nexport const POST = withApiErrorHandling(${body}, { ...OPTIONS, rateLimit: false });\n`);
    expect(usesNotAllowed(ROUTE, allowed, holdingOf(ROUTE, allowed), isCrossOriginValue)).toEqual([]);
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
