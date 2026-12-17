/**
 * Each client tree is sent only the catalogue paths it reads (issue #120).
 *
 * The root layout used to hand `NextIntlClientProvider` the whole of `messages/en.json`, which React serialises into
 * every page's data, redirects included. Now every layout and page wraps its client components in
 * `<ClientMessages namespaces={[…]}>` (`src/lib/i18n/client-messages.tsx`), and this guard holds each list to what
 * the segment's client tree actually reads — derived from the import graph (`tests/helpers/client-namespaces.ts`),
 * never from a list kept by hand:
 *
 *   - EXACT. A segment declares every path its client modules read that no enclosing layout passes, and nothing
 *     else: a missing path renders as a raw key in the browser, a spare one is weight nobody reads. The failure
 *     prints the list to paste.
 *   - READABLE. A namespace the walk cannot read (a non-literal `useTranslations` argument, `useTranslations()` or
 *     `useMessages()` in client code) fails: it would need the whole catalogue.
 *   - REAL. Every declared path is a subtree or string of `messages/en.json`.
 *   - WRAPPED. Every JSX return of a segment that declares something returns `<ClientMessages>` at its root, so no
 *     client component renders outside the declaration.
 *   - NOWHERE WHOLE. The root provider is given `{}`; the only other provider is the merge's.
 *
 * Mutation-proved by hand: deleting `'bible.board'` from the book page's list, adding `'legal'` to the login page's,
 * or returning the books list's tree outside its `<ClientMessages>` each turns this red.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    MESSAGE_MERGE_MODULE,
    ROOT_LAYOUT,
    namespacePathOf,
    namespacePlan,
    pathCovers,
    reducePaths,
    rootRenderedModules,
    unwrappedReturns,
} from '../helpers/client-namespaces';
import { REPO_ROOT, repoFiles, repoRelative } from '../helpers/repo-files';
import { codeOf } from '../helpers/source-blocks';
import * as ts from 'typescript';

const catalogue = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'messages/en.json'), 'utf8')) as Record<string, unknown>;

function inCatalogue(p: string): boolean {
    let node: unknown = catalogue;
    for (const key of p.split('.')) {
        if (typeof node !== 'object' || node === null || !Object.prototype.hasOwnProperty.call(node, key)) return false;
        node = (node as Record<string, unknown>)[key];
    }
    return true;
}

const literal = (list: readonly string[]) => `[${list.map((n) => `'${n}'`).join(', ')}]`;

describe('each client tree is sent only the catalogue paths it reads (#120)', () => {
    const plan = namespacePlan();

    it('finds the segments (the walk is not empty)', () => {
        expect(plan.length).toBeGreaterThan(30);
        expect(plan.map((p) => p.segment)).toContain(ROOT_LAYOUT);
        // The root's chrome reads something, or the walk is broken.
        expect(plan.find((p) => p.segment === ROOT_LAYOUT)!.usage.paths.length).toBeGreaterThan(0);
    });

    it('every namespace a client module reads is a literal the walk can read', () => {
        const problems = plan.flatMap((p) => p.usage.unanalysable.map((u) => `${u.at}: ${u.text}`));
        expect([...new Set(problems)]).toEqual([]);
    });

    it('every segment declares exactly the paths its client tree reads that no enclosing layout passes', () => {
        const problems = plan
            .filter((p) => p.declared === null || p.declared.join('|') !== p.expected.join('|'))
            .map((p) => {
                if (p.declared === null) return `${p.segment}: a <ClientMessages namespaces={…}> that is not a literal array of strings`;
                const missing = p.expected.filter((e) => !p.declared!.includes(e)).map((e) => `'${e}' (read at ${p.usage.firstUse.get(e) ?? `a path under ${e}`})`);
                const spare = p.declared.filter((d) => !p.expected.includes(d)).map((d) => `'${d}'`);
                return `${p.segment}: declare ${literal(p.expected)}` + (missing.length ? `; missing ${missing.join(', ')}` : '') + (spare.length ? `; not read here ${spare.join(', ')}` : '');
            });
        expect(problems).toEqual([]);
    });

    it('every declared path is in messages/en.json', () => {
        const missing = plan.flatMap((p) => (p.declared ?? []).filter((d) => !inCatalogue(d)).map((d) => `${p.segment}: '${d}'`));
        expect(missing).toEqual([]);
    });

    it('a segment that declares paths returns its JSX inside <ClientMessages>', () => {
        const problems = plan
            .filter((p) => p.segment !== ROOT_LAYOUT && (p.declared ?? []).length > 0)
            .flatMap((p) => unwrappedReturns(p.segment) ?? [`${p.segment}: no default-exported function to check`]);
        expect(problems).toEqual([]);
    });

    it('the toast host’s content is read under the root layout (sonner renders it there)', () => {
        const roots = rootRenderedModules().map(repoRelative);
        expect(roots).toContain('src/components/ui/hooks/use-toast-with-undo.ts');
        const root = plan.find((p) => p.segment === ROOT_LAYOUT)!;
        // The undo toast reads `common.ui`; the root passes it, so no page that raises a toast depends on its own list.
        expect(root.declared!.some((d) => pathCovers(d, 'common.ui'))).toBe(true);
    });

    it('the whole catalogue is handed to no client provider', () => {
        const providers = repoFiles({ under: 'src', extensions: ['.ts', '.tsx'] })
            .map((f) => ({ f: repoRelative(f), src: codeOf(fs.readFileSync(f, 'utf8')) }))
            .filter(({ src }) => /<NextIntlClientProvider\b/.test(src));
        expect(providers.map((p) => p.f).sort()).toEqual([MESSAGE_MERGE_MODULE, ROOT_LAYOUT].sort());
        const root = providers.find((p) => p.f === ROOT_LAYOUT)!.src;
        expect(root).toMatch(/<NextIntlClientProvider messages=\{\{\}\} locale=\{locale\}>/);
        // Only <ClientMessages>'s server half reads the catalogue to pass it on.
        const readers = repoFiles({ under: 'src', extensions: ['.ts', '.tsx'] })
            .filter((f) => /\bgetMessages\(/.test(codeOf(fs.readFileSync(f, 'utf8'))))
            .map(repoRelative);
        expect(readers).toEqual(['src/lib/i18n/client-messages.tsx']);
    });
});

describe('the walk’s reading of a namespace argument', () => {
    const arg = (code: string) => {
        const sf = ts.createSourceFile('x.ts', `f(${code})`, ts.ScriptTarget.Latest, true);
        const call = (sf.statements[0] as ts.ExpressionStatement).expression as ts.CallExpression;
        return namespacePathOf(call.arguments[0]);
    };

    it('reads a literal path whole, and a template up to its last closed segment', () => {
        expect(arg(`'bible.board'`)).toBe('bible.board');
        expect(arg(`"common"`)).toBe('common');
        expect(arg('`legal.${page}`')).toBe('legal');
        expect(arg('`a.b.${c}.d`')).toBe('a.b');
    });

    it('cannot read a variable, a bare template or no argument', () => {
        expect(arg('ns')).toBeNull();
        expect(arg('`${ns}.x`')).toBeNull();
        expect(arg('')).toBeNull();
    });

    it('reduces paths that another covers', () => {
        expect(reducePaths(['bible.board', 'bible', 'common.ui', 'commonX'])).toEqual(['bible', 'common.ui', 'commonX']);
        expect(pathCovers('bible', 'bible.board')).toBe(true);
        expect(pathCovers('bible', 'bibles')).toBe(false);
    });
});
