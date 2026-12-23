/**
 * The routes that skip the cross-origin check on state-changing requests (audit A-123, owner decision 2026-12-22),
 * each with the reason it must be callable from another site. `withApiErrorHandling` refuses a POST, PUT, PATCH or
 * DELETE a browser sent from another origin (`@/lib/security/same-origin`); a route opts out with
 * `crossOrigin: 'allow'`, and a new one fails here until it is listed with its reason. Read from the syntax tree, so a
 * comment naming the option is not an exemption and a spread of a constant holding it still is.
 *
 * A file counts when its CODE names the option at all (final review, tests-4): any identifier, property name or string
 * literal `crossOrigin` outside `src/lib/errors/api.ts`, which reads it. Counting only `crossOrigin: 'allow'` property
 * assignments missed `const crossOrigin = 'allow' as const; withApiErrorHandling(h, { crossOrigin })` (a shorthand, which
 * type-checks), `{ ['crossOrigin']: 'allow' }` and `opts.crossOrigin = 'allow'`, each of which turns the check off. The
 * one name it is not is a JSX attribute's (`<link crossOrigin="anonymous" />`, the HTML attribute), which no wrapper
 * reads.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';
import { repoRelativeFiles } from '../helpers/repo-files';

const EXEMPT: Readonly<Record<string, string>> = {
    'src/app/api/auth/[...nextauth]/route.ts':
        "NextAuth's own endpoints: Apple's callback is a cross-site form POST (relayed same-origin, issue #106), and every POST NextAuth acts on carries its double-submit CSRF token.",
    'src/app/api/stripe/webhook/route.ts': "Stripe's servers: authenticated by the signature over the raw body, and no session is read.",
    'src/app/api/email/unsubscribe/route.ts':
        "RFC 8058's one-click unsubscribe, POSTed by the mail client wherever the mail is read: the signed token is the only authority, and it can only turn one category off.",
};

/** The places a source's code names `crossOrigin` (an identifier, a property name, a string literal), but a JSX attribute's name. */
function namesOfTheOptionIn(fileName: string, source: string): number {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, /\.[jt]sx$/.test(fileName) ? ts.ScriptKind.TSX : /\.[cm]?js$/.test(fileName) ? ts.ScriptKind.JS : ts.ScriptKind.TS);
    let found = 0;
    const visit = (node: ts.Node): void => {
        const named = (ts.isIdentifier(node) || ts.isPrivateIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === 'crossOrigin';
        if (named && !(ts.isJsxAttribute(node.parent) && node.parent.name === node)) found += 1;
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return found;
}
const exemptionsIn = (file: string): number => namesOfTheOptionIn(file, fs.readFileSync(file, 'utf8'));

it('only the listed routes skip the cross-origin check, and each still does', () => {
    const files = repoRelativeFiles().filter((rel) => /^src\/.*\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(rel) && rel !== 'src/lib/errors/api.ts');
    const exempting = files.filter((rel) => exemptionsIn(rel) > 0).sort();
    expect(exempting).toEqual(Object.keys(EXEMPT).sort());
});

it('reads the option however it is spelt, and not the HTML attribute of the same name (final review, tests-4)', () => {
    const planted = [
        "const crossOrigin = 'allow' as const;\nexport const POST = withApiErrorHandling(handler, { crossOrigin });\n",
        "export const POST = withApiErrorHandling(handler, { ['crossOrigin']: 'allow' });\n",
        "export const POST = withApiErrorHandling(handler, { [`crossOrigin`]: 'allow' });\n",
        "const opts: ApiWrapperOptions = {};\nopts.crossOrigin = 'allow';\nexport const POST = withApiErrorHandling(handler, opts);\n",
        "const opts: ApiWrapperOptions = {};\nopts['crossOrigin'] = 'allow';\nexport const POST = withApiErrorHandling(handler, opts);\n",
        "export const POST = withApiErrorHandling(handler, { 'crossOrigin': 'allow' });\n",
    ];
    for (const source of planted) expect([source, namesOfTheOptionIn('route.ts', source) > 0]).toEqual([source, true]);
    expect(namesOfTheOptionIn('page.tsx', 'export const Head = () => <link rel="preconnect" href="x" crossOrigin="anonymous" />;\n')).toBe(0);
    expect(namesOfTheOptionIn('route.ts', "// crossOrigin: 'allow' would turn it off\nexport const x = 'cross' + 'origin';\n")).toBe(0);
});

it('reads the option, not a comment about it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cross-origin-guard-'));
    const commented = path.join(dir, 'a.ts');
    fs.writeFileSync(commented, "// { crossOrigin: 'allow' }\nexport const x = 1;\n");
    const spread = path.join(dir, 'b.ts');
    fs.writeFileSync(spread, "const O = { crossOrigin: 'allow' } as const;\nexport const y = { ...O };\n");
    try {
        expect(exemptionsIn(commented)).toBe(0);
        expect(exemptionsIn(spread)).toBe(1);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
