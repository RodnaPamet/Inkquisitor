/**
 * The routes that skip the cross-origin check on state-changing requests (audit A-123, owner decision 2026-12-22),
 * each with the reason it must be callable from another site. `withApiErrorHandling` refuses a POST, PUT, PATCH or
 * DELETE a browser sent from another origin (`@/lib/security/same-origin`); a route opts out with
 * `crossOrigin: 'allow'`, and a new one fails here until it is listed with its reason. Read from the syntax tree, so a
 * comment naming the option is not an exemption and a spread of a constant holding it still is.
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

/** The `crossOrigin: 'allow'` property assignments in a source file. */
function exemptionsIn(file: string): number {
    const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    let found = 0;
    const visit = (node: ts.Node): void => {
        if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && node.name.text === 'crossOrigin') found += 1;
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return found;
}

it('only the listed routes skip the cross-origin check, and each still does', () => {
    const files = repoRelativeFiles().filter((rel) => /^src\/.*\.(ts|tsx)$/.test(rel) && rel !== 'src/lib/errors/api.ts');
    const exempting = files.filter((rel) => exemptionsIn(rel) > 0).sort();
    expect(exempting).toEqual(Object.keys(EXEMPT).sort());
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
