/**
 * READINESS IS NEVER CACHED (6.H-a, the roadmap's 6.H item 4).
 *
 * The checklist is computed from the book as it stands on every read: a change to the bible, the outline, the
 * continuity registers, the draft or the publishing path shows on the next load of the Readiness page. The
 * behavioural half is `tests/integration/readiness.test.ts` (each kind of change read back through
 * `getBookReadiness`); this is the structural half, because a cache is added by one line far from the checklist —
 * a `'use cache'` in a shared module, an `unstable_cache` around a repository read, a `revalidate` on the page —
 * and the integration test calls the usecase directly, below the page and the route where such a line would sit.
 *
 * So, over every source module the readiness page and its two API routes bundle (the shared import-graph walk):
 * no `'use cache'` directive, no `unstable_cache` / `cacheLife` / `cacheTag` from `next/cache`, no `cache` from
 * `react`, and no `processSharedMap` (2.H's verdict cache, keyed by content hashes; nothing of a book's state may
 * live in it). The page declares `dynamic = 'force-dynamic'`, and neither the page nor a route exports
 * `revalidate` or a static `dynamic`. And in the readiness modules proper, no module-scope state: no `let` / `var`
 * at the top level and no empty `Map` / `Set` / `WeakMap` waiting to be filled.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { reachFrom } from '../helpers/client-import-graph';
import { REPO_ROOT, repoRelative } from '../helpers/repo-files';

const PAGE = path.join(REPO_ROOT, 'src/app/w/[workspaceSlug]/books/[bookId]/readiness/page.tsx');
const ROUTES = [
    path.join(REPO_ROOT, 'src/app/api/w/[workspaceSlug]/books/[bookId]/readiness/route.ts'),
    path.join(REPO_ROOT, 'src/app/api/w/[workspaceSlug]/books/[bookId]/readiness/path/route.ts'),
    // 12.9: a game's milestones are listed on its Readiness page, and "what changed since" is read beside it.
    path.join(REPO_ROOT, 'src/app/api/w/[workspaceSlug]/books/[bookId]/milestones/route.ts'),
    path.join(REPO_ROOT, 'src/app/api/w/[workspaceSlug]/books/[bookId]/milestones/[milestoneId]/route.ts'),
    path.join(REPO_ROOT, 'src/app/api/w/[workspaceSlug]/books/[bookId]/milestones/[milestoneId]/changes/route.ts'),
];
const READINESS_MODULES = [
    'src/lib/readiness/',
    'src/components/readiness/',
    'src/app-layer/usecases/readiness.ts',
    'src/app-layer/repositories/readiness.repository.ts',
    'src/app/w/[workspaceSlug]/books/[bookId]/readiness/',
    'src/app/api/w/[workspaceSlug]/books/[bookId]/readiness/',
    // 12.9: a game's checklist, picked by the same page (D74).
    'src/lib/game/readiness/',
    'src/components/game/readiness/',
    'src/app-layer/usecases/game-readiness.ts',
    'src/app-layer/usecases/game-milestones.ts',
    'src/app-layer/repositories/game-readiness.repository.ts',
    'src/app/api/w/[workspaceSlug]/books/[bookId]/milestones/',
];
const NEXT_CACHE_NAMES = new Set(['unstable_cache', 'cacheLife', 'cacheTag', 'unstable_cacheLife', 'unstable_cacheTag']);

function parse(file: string): ts.SourceFile {
    return ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/** What in one module would cache a read: a reason a line, empty when nothing does. */
function cachingConstructs(sf: ts.SourceFile): string[] {
    const found: string[] = [];
    const visit = (n: ts.Node): void => {
        if (ts.isExpressionStatement(n) && ts.isStringLiteral(n.expression) && /^use cache(?::|$)/.test(n.expression.text)) {
            found.push(`'${n.expression.text}' directive`);
        }
        if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && n.importClause && !n.importClause.isTypeOnly) {
            const from = n.moduleSpecifier.text;
            const named = n.importClause.namedBindings;
            if (named && ts.isNamedImports(named)) {
                for (const el of named.elements) {
                    if (el.isTypeOnly) continue;
                    const name = (el.propertyName ?? el.name).text;
                    if (from === 'next/cache' && NEXT_CACHE_NAMES.has(name)) found.push(`${name} from next/cache`);
                    if (from === 'react' && name === 'cache') found.push('cache from react');
                }
            }
        }
        if (ts.isIdentifier(n) && n.text === 'processSharedMap') found.push('processSharedMap');
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return [...new Set(found)];
}

/** Module-scope state: a top-level `let` / `var`, or a top-level empty Map, Set, WeakMap or WeakSet. */
function moduleScopeState(sf: ts.SourceFile): string[] {
    const found: string[] = [];
    for (const st of sf.statements) {
        if (!ts.isVariableStatement(st)) continue;
        const list = st.declarationList;
        const mutable = (list.flags & ts.NodeFlags.Let) !== 0 || (list.flags & (ts.NodeFlags.Const | ts.NodeFlags.Let | ts.NodeFlags.Using)) === 0;
        for (const d of list.declarations) {
            const name = d.name.getText(sf);
            if (mutable) {
                found.push(`top-level ${(list.flags & ts.NodeFlags.Let) !== 0 ? 'let' : 'var'} ${name}`);
                continue;
            }
            const init = d.initializer;
            if (init && ts.isNewExpression(init) && ts.isIdentifier(init.expression) && /^(?:Map|Set|WeakMap|WeakSet)$/.test(init.expression.text) && (init.arguments?.length ?? 0) === 0) {
                found.push(`top-level empty ${init.expression.text} ${name}`);
            }
        }
    }
    return found;
}

function exportedConst(sf: ts.SourceFile, name: string): ts.Expression | null | undefined {
    for (const st of sf.statements) {
        if (!ts.isVariableStatement(st) || !st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
        for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name) return d.initializer ?? null;
    }
    return undefined;
}

describe('readiness is never cached (6.H-a, item 4)', () => {
    const reach = reachFrom([PAGE, ...ROUTES]);
    const sources = [...reach.reached.keys()].filter((f) => repoRelative(f).startsWith('src/') || repoRelative(f).startsWith('packages/'));

    it('walks a real graph: the page, both routes, the usecase, the repository and the checklist', () => {
        const rel = new Set(sources.map(repoRelative));
        for (const f of [
            'src/app-layer/usecases/readiness.ts',
            'src/app-layer/repositories/readiness.repository.ts',
            'src/lib/readiness/checklist.ts',
            'src/components/readiness/ReadinessPage.tsx',
            'src/app-layer/usecases/game-readiness.ts',
            'src/app-layer/repositories/game-readiness.repository.ts',
            'src/lib/game/readiness/checklist.ts',
            'src/lib/game/readiness/read-model.ts',
            'src/components/game/readiness/GameReadinessPage.tsx',
            'src/components/game/readiness/MilestonesPanel.tsx',
        ]) {
            expect(rel).toContain(f);
        }
    });

    it('no module the readiness page or its routes bundle caches a read', () => {
        const offenders = sources.flatMap((f) => cachingConstructs(parse(f)).map((why) => `${reach.via(f)}: ${why}`));
        expect(offenders).toEqual([]);
    });

    it('the readiness modules hold no module-scope state', () => {
        const own = sources.filter((f) => READINESS_MODULES.some((p) => repoRelative(f).startsWith(p)));
        expect(own.length).toBeGreaterThanOrEqual(8);
        const offenders = own.flatMap((f) => moduleScopeState(parse(f)).map((why) => `${repoRelative(f)}: ${why}`));
        expect(offenders).toEqual([]);
    });

    it('the page is rendered on every request, and nothing sets a revalidation window', () => {
        const page = parse(PAGE);
        const dynamic = exportedConst(page, 'dynamic');
        expect(dynamic && ts.isStringLiteral(dynamic) ? dynamic.text : null).toBe('force-dynamic');
        for (const f of [PAGE, ...ROUTES]) {
            const sf = parse(f);
            expect([repoRelative(f), exportedConst(sf, 'revalidate')]).toEqual([repoRelative(f), undefined]);
            const d = exportedConst(sf, 'dynamic');
            if (d !== undefined) expect([repoRelative(f), d && ts.isStringLiteral(d) ? d.text : null]).toEqual([repoRelative(f), 'force-dynamic']);
        }
    });

    describe('the detectors find what they look for', () => {
        const src = (text: string) => ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
        it('caching constructs', () => {
            expect(cachingConstructs(src(`'use cache';\nexport async function f() { return 1; }`))).toEqual(["'use cache' directive"]);
            expect(cachingConstructs(src(`export async function f() { 'use cache: remote'; return 1; }`))).toEqual(["'use cache: remote' directive"]);
            expect(cachingConstructs(src(`import { unstable_cache as uc } from 'next/cache';`))).toEqual(['unstable_cache from next/cache']);
            expect(cachingConstructs(src(`import { cacheLife, cacheTag } from 'next/cache';`))).toEqual(['cacheLife from next/cache', 'cacheTag from next/cache']);
            expect(cachingConstructs(src(`import { cache } from 'react';`))).toEqual(['cache from react']);
            expect(cachingConstructs(src(`import { processSharedMap } from '@/lib/process-shared-cache';`))).toEqual(['processSharedMap']);
            expect(cachingConstructs(src(`import { revalidatePath } from 'next/cache';\nimport { useState } from 'react';\nconst s = 'use cache is a phrase';`))).toEqual([]);
        });
        it('module-scope state', () => {
            expect(moduleScopeState(src(`let n = 0;\nvar m = 1;\nconst c = new Map();\nconst w = new WeakMap<object, number>();`))).toEqual(['top-level let n', 'top-level var m', 'top-level empty Map c', 'top-level empty WeakMap w']);
            expect(moduleScopeState(src(`const KINDS = new Set(['A', 'B']);\nconst X = 1;\nfunction f() { let i = 0; const m = new Map(); return [i, m]; }`))).toEqual([]);
        });
    });
});
