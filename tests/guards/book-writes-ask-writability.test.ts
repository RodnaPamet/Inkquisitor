/**
 * Every write to a book asks whether the book is writable on the plan (the 7.1 review, issue #97; owner decision
 * 2026-12-05). When a workspace holds more books than its plan allows, the books past the limit are read-only: reads,
 * exports, search and the book's own deletion stay allowed, and every other write refuses 403 BOOK_READ_ONLY_ON_PLAN at
 * the usecase seam (`src/app-layer/usecases/book-writability.ts`).
 *
 * The population is every mutating handler (POST, PUT, PATCH, DELETE) of a route that writes a book: under
 * `src/app/api/w/[workspaceSlug]/books/[bookId]/`, and the workspace-level source and fact routes (a book library's
 * source, a book's facts). It comes from git (`routeHandlerFiles`), so a new route is walked the day it lands. Each
 * usecase function such a handler calls must reach the seam (`assertBookWritable`, `requireWritableBook`, `requireWritableNovel`,
 * `runInWritableBook`, `assertSourceWritable`, or `requireBookUnderWritabilityLock` for an interview's next round, which
 * pauses the session rather than refusing: owner decision 2026-12-05) in its own body or in a function it calls (same module or another
 * usecase module), within three hops. A handler that writes nothing of the book's content is EXEMPT, by method and
 * path, with its reason; the list is closed and every entry must still exist.
 *
 * And where the seam is a statement of a transaction's callback, it is the callback's FIRST statement: the seam takes
 * the workspace's book lock shared, and every lock a write takes after it comes later (the lock order in the seam's
 * header). The behaviour itself is called in tests/integration/book-writability.test.ts.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { exportsOf, readRoute, routeHandlerFiles } from '../helpers/api-routes';
import { REPO_ROOT, repoFiles, repoRelative } from '../helpers/repo-files';

const SEAM = ['assertBookWritable', 'requireWritableBook', 'requireWritableNovel', 'requireWritableGame', 'runInWritableBook', 'assertSourceWritable', 'requireBookUnderWritabilityLock'] as const;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const W = 'src/app/api/w/[workspaceSlug]/';

/** Handlers that write nothing of a book's content, by `METHOD path`: each with the reason it stays allowed. */
const EXEMPT: Readonly<Record<string, string>> = {
    [`DELETE ${W}books/[bookId]/route.ts`]: 'Deleting the book itself stays allowed (owner decision 2026-12-05): a read-only book can be deleted to make room.',
    [`POST ${W}books/[bookId]/search/route.ts`]: 'Word search is a read (a POST so the query never sits in a URL); it stores nothing.',
    [`POST ${W}books/[bookId]/elements/page/route.ts`]: 'A page of the element list is a read (a POST so the pickers’ name search never sits in a URL, audit A-117); it stores nothing.',
    [`POST ${W}books/[bookId]/structure/economy/route.ts`]: 'Playing a game’s rounds is a read (Phase 12.7; a POST, since each press asks for new figures): it stores nothing, not the number of times either.',
    [`POST ${W}books/[bookId]/exports/route.ts`]: 'Exports stay allowed (owner decision 2026-12-05): an export reads the book and writes only its own file.',
    [`POST ${W}books/[bookId]/exports/[exportId]/rebuild/route.ts`]: 'Rebuilding an export: an export, which stays allowed.',
    [`POST ${W}books/[bookId]/exports/[exportId]/download/route.ts`]: 'Issuing an export’s download link: a read of a built file.',
    [`POST ${W}books/[bookId]/exports/cover/route.ts`]: 'An export’s cover belongs to the exports, which stay allowed; it changes nothing of the book’s text.',
    [`DELETE ${W}books/[bookId]/exports/cover/route.ts`]: 'Removing an export’s cover: as uploading one.',
    [`POST ${W}books/[bookId]/manuscript/import/preview/route.ts`]: 'The import preview reads the file and writes nothing; the confirm that writes asks the seam.',
    [`DELETE ${W}books/[bookId]/elements/[elementId]/route.ts`]: 'Deleting part of a read-only book makes room (owner decision 2026-12-05, the review’s question 4): an element and its history go as they always do.',
    [`DELETE ${W}books/[bookId]/relations/[relationId]/route.ts`]: 'Deleting part of a read-only book makes room (owner decision 2026-12-05, the review’s question 4): a relation is removed as it always is.',
    [`DELETE ${W}books/[bookId]/manuscript/scenes/[sceneId]/route.ts`]: 'Deleting part of a read-only book makes room (owner decision 2026-12-05, the review’s question 4): the soft delete, restorable for 30 days — but its restore asks the seam.',
    [`DELETE ${W}books/[bookId]/manuscript/chapters/[chapterId]/route.ts`]: 'Deleting part of a read-only book makes room (owner decision 2026-12-05, the review’s question 4): the soft delete, restorable for 30 days — but its restore asks the seam.',
    [`DELETE ${W}books/[bookId]/milestones/[milestoneId]/route.ts`]: 'Deleting a milestone of a read-only game makes room as deleting a part of a book does (owner, 2026-12-30): the OWNER’s alone; marking one asks the seam.',
    [`POST ${W}books/[bookId]/presence/route.ts`]: 'Presence (Phase 7.3, D46) is a heartbeat: it writes nothing to the database, only the viewer’s id to a short-lived store.',
    [`POST ${W}books/[bookId]/share-links/route.ts`]: 'A read-only share link (Phase 7.3, D46) writes nothing of the book; a book read-only on the plan may still be shared (the owner question the note lists).',
    [`DELETE ${W}books/[bookId]/share-links/[linkId]/route.ts`]: 'Revoking a share link only takes access away; it changes nothing of the book.',
    [`DELETE ${W}books/[bookId]/manuscript/parts/[partId]/route.ts`]: 'Deleting part of a read-only book makes room (owner decision 2026-12-05, the review’s question 4): the soft delete, restorable for 30 days — but its restore asks the seam.',
    [`POST ${W}books/[bookId]/sources/route.ts`]: 'Where an upload went before owner decision 10, kept one release (the final review): a 307 to `…/sources/upload`, the body unread and nothing written; the upload it sends on asks the seam there (`uploadSource`).',
    [`POST ${W}books/[bookId]/engine/projects/[projectLinkId]/unlink/route.ts`]: 'Letting an engine folder go (13.2) changes nothing of the book, and nothing in the folder: a game read-only on the plan may still be disconnected.',
    [`POST ${W}books/[bookId]/engine/runs/[runId]/stop/route.ts`]: 'Stopping a run (13.2) must always be possible, a game that became read-only while it ran included; it changes nothing of the book.',
    [`POST ${W}books/[bookId]/engine/runs/[runId]/calls/[callId]/close/route.ts`]: '"I have looked" (13.2) records that the author accounted for a call nobody else can; it starts nothing and changes nothing of the book.',
    [`POST ${W}books/[bookId]/engine/runs/[runId]/calls/[callId]/check/route.ts`]: '"Check what happened" (13.2) asks the tool host to look at a change whose answer was lost; it changes nothing, and what it finds is said of the call.',
    [`POST ${W}books/[bookId]/engine/runs/[runId]/rollback/route.ts`]: 'Going back to the copy before a change (13.3) must stay possible for a game that became read-only since: it takes a change out of the project folder and changes nothing of the book.',
};

function inScope(file: string): boolean {
    return file.startsWith(`${W}books/[bookId]/`) || file.startsWith(`${W}sources/[sourceId]/`) || file.startsWith(`${W}facts/`);
}

interface Case {
    readonly key: string;
    readonly file: string;
    readonly method: string;
    readonly calls: ReadonlyArray<{ module: string; name: string }>;
}

/** The usecase functions a handler's own code calls, with the module each is imported from. */
function usecaseCalls(source: string, initText: string): Array<{ module: string; name: string }> {
    const out: Array<{ module: string; name: string }> = [];
    const re = /import\s*\{([^}]+)\}\s*from\s*'@\/app-layer\/usecases\/([a-z0-9-]+)'/g;
    for (let m = re.exec(source); m; m = re.exec(source)) {
        for (const raw of m[1].split(',')) {
            const name = raw.replace(/^\s*type\s+/, '').split(/\s+as\s+/).pop()!.trim();
            if (name && new RegExp(`\\b${name}\\s*\\(`).test(initText)) out.push({ module: m[2], name });
        }
    }
    return out;
}

const cases: Case[] = routeHandlerFiles()
    .filter(inScope)
    .flatMap((file) => {
        const source = readRoute(file);
        return exportsOf(source, file)
            .handlers.filter((h) => MUTATING.has(h.method))
            .map((h) => ({ key: `${h.method} ${file}`, file, method: h.method, calls: usecaseCalls(source, h.init ? h.init.getText() : (h.fn?.getText() ?? '')) }));
    });

// ─── The usecase call graph ─────────────────────────────────────────

const modules = new Map<string, ts.SourceFile>();
function moduleOf(name: string): ts.SourceFile | null {
    if (!modules.has(name)) {
        const file = path.join(REPO_ROOT, 'src/app-layer/usecases', `${name}.ts`);
        modules.set(name, fs.existsSync(file) ? ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) : (null as unknown as ts.SourceFile));
    }
    return modules.get(name) ?? null;
}

/** A function (declaration or `const x = (…) =>`) by name in a module. */
function functionNamed(sf: ts.SourceFile, name: string): ts.Node | null {
    for (const st of sf.statements) {
        if (ts.isFunctionDeclaration(st) && st.name?.text === name) return st;
        if (ts.isVariableStatement(st)) {
            for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) return d.initializer;
        }
    }
    return null;
}

/** The usecase module an identifier is imported from in `sf` (relative `./x` imports), or null. */
function importedFrom(sf: ts.SourceFile, name: string): string | null {
    for (const st of sf.statements) {
        if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
        const spec = st.moduleSpecifier.text;
        const m = /^(?:\.\/|@\/app-layer\/usecases\/)([a-z0-9-]+)$/.exec(spec);
        const named = st.importClause?.namedBindings;
        if (m && named && ts.isNamedImports(named) && named.elements.some((e) => e.name.text === name)) return m[1];
    }
    return null;
}

function calledNames(node: ts.Node): string[] {
    const names: string[] = [];
    const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) names.push(n.expression.text);
        ts.forEachChild(n, visit);
    };
    visit(node);
    return names;
}

function reachesSeam(module: string, name: string, depth: number, seen: Set<string>): boolean {
    const key = `${module}:${name}`;
    if (seen.has(key) || depth < 0) return false;
    seen.add(key);
    const sf = moduleOf(module);
    const fn = sf ? functionNamed(sf, name) : null;
    if (!sf || !fn) return false;
    const called = calledNames(fn);
    if (called.some((c) => (SEAM as readonly string[]).includes(c))) return true;
    return called.some((c) => {
        if (functionNamed(sf, c)) return reachesSeam(module, c, depth - 1, seen);
        const from = importedFrom(sf, c);
        return from !== null && reachesSeam(from, c, depth - 1, seen);
    });
}

// ─── The tests ──────────────────────────────────────────────────────

it('walks the book write routes (a population of none would pass vacuously)', () => {
    expect(cases.length).toBeGreaterThanOrEqual(60);
    expect(cases.some((c) => c.key === `PUT ${W}books/[bookId]/manuscript/scenes/[sceneId]/text/route.ts`)).toBe(true);
    expect(cases.some((c) => c.key === `PUT ${W}books/[bookId]/elements/[elementId]/fields/route.ts`)).toBe(true);
});

it('every exemption names a handler that exists (the list stays closed)', () => {
    const keys = new Set(cases.map((c) => c.key));
    expect(Object.keys(EXEMPT).filter((k) => !keys.has(k))).toEqual([]);
});

it.each(cases.filter((c) => !(c.key in EXEMPT)).map((c) => [c.key, c] as const))('%s calls a usecase and every one asks the seam', (_key, c) => {
    expect(c.calls.length).toBeGreaterThan(0);
    const missing = c.calls.filter((call) => !reachesSeam(call.module, call.name, 3, new Set())).map((call) => `${call.module}.${call.name}`);
    expect(missing).toEqual([]);
});

it('restoring a deleted part into a book is NOT exempt: every restore asks the seam', () => {
    const restores = cases.filter((c) => /deleted-(scenes|chapters|parts)\/\[[a-zA-Z]+\]\/restore\/route\.ts$/.test(c.file));
    expect(restores.length).toBe(3);
    expect(restores.filter((c) => c.key in EXEMPT)).toEqual([]);
    for (const c of restores) expect(c.calls.every((call) => reachesSeam(call.module, call.name, 3, new Set()))).toBe(true);
});

it('the seam without the refusal is an interview’s next round’s alone (it pauses the session instead)', () => {
    const callers: string[] = [];
    for (const f of repoFiles().map(repoRelative).filter((f) => /^src\/.*\.tsx?$/.test(f) && f !== 'src/app-layer/usecases/book-writability.ts')) {
        const sf = ts.createSourceFile(f, fs.readFileSync(path.join(REPO_ROOT, f), 'utf8'), ts.ScriptTarget.Latest, true);
        const visit = (n: ts.Node) => {
            if (ts.isIdentifier(n) && n.text === 'requireBookUnderWritabilityLock' && !ts.isImportSpecifier(n.parent)) {
                let fn: ts.Node | undefined = n.parent;
                while (fn && !ts.isFunctionDeclaration(fn)) fn = fn.parent;
                callers.push(`${f}:${fn && ts.isFunctionDeclaration(fn) ? fn.name?.text : '?'}`);
            }
            ts.forEachChild(n, visit);
        };
        visit(sf);
    }
    expect(callers).toEqual(['src/app-layer/usecases/interviews.ts:nextRound']);
});

it('THE SAMPLE BOOK: every seam refuses it, and the writes exempt for a plan-read-only book refuse it themselves (D44)', () => {
    // The seams: each asks the sample question (in its own body or through `assertNotSampleBook` / `book.sample`).
    const seam = fs.readFileSync(path.join(REPO_ROOT, 'src/app-layer/usecases/book-writability.ts'), 'utf8');
    const sf = ts.createSourceFile('book-writability.ts', seam, ts.ScriptTarget.Latest, true);
    for (const name of ['assertBookWritable', 'requireWritableBook', 'requireWritableNovel', 'requireWritableGame', 'requireBookUnderWritabilityLock', 'bookIsWritable']) {
        const fn = functionNamed(sf, name);
        expect([name, fn !== null && /assertNotSampleBook\(|book\.sample|BookRepository\.isSample\(/.test(fn.getText())]).toEqual([name, true]);
    }
    // Deleting ONE PART of a book stays allowed on a plan-read-only book (the exemptions above) and is NOT allowed on
    // the sample book: each of those usecases asks `assertNotSampleBook` itself. A game's milestone is one of them
    // (owner, 2026-12-30).
    const partDeletes = Object.keys(EXEMPT).filter((k) => k.startsWith('DELETE ') && !k.endsWith('books/[bookId]/route.ts') && !k.includes('/exports/') && !k.includes('/share-links/'));
    expect(partDeletes).toHaveLength(6);
    expect(partDeletes).toContain(`DELETE ${W}books/[bookId]/milestones/[milestoneId]/route.ts`);
    for (const key of partDeletes) {
        const c = cases.find((x) => x.key === key)!;
        expect(c.calls.length).toBeGreaterThan(0);
        for (const call of c.calls) {
            const fn = functionNamed(moduleOf(call.module)!, call.name);
            expect([key, call.name, fn !== null && calledNames(fn).includes('assertNotSampleBook')]).toEqual([key, call.name, true]);
        }
    }
    // And the one write a sample book takes besides its own deletion and restore is the transaction that makes it:
    // `applyBundleInTx` without the seam is reached only through `parseBuiltInBundle`, which only onboarding imports.
    const importers = repoFiles()
        .map(repoRelative)
        .filter((f) => /^src\/.*\.tsx?$/.test(f) && f !== 'src/app-layer/usecases/bible-import.ts' && /\bparseBuiltInBundle\b/.test(fs.readFileSync(path.join(REPO_ROOT, f), 'utf8')));
    expect(importers).toEqual(['src/app-layer/usecases/onboarding.ts']);
});

it('the graph walk finds a missing seam (a function that never asks it is reported)', () => {
    // `searchBook` is a read: it reaches no seam, so the walk must say so.
    expect(reachesSeam('book-search', 'searchBook', 3, new Set())).toBe(false);
    expect(reachesSeam('bible-elements', 'updateElementFields', 3, new Set())).toBe(true);
});

it('where the seam is a statement of a transaction callback, it is the callback’s first statement', () => {
    const misplaced: string[] = [];
    const files = repoFiles()
        .map(repoRelative)
        .filter((f) => /^src\/app-layer\/usecases\/[a-z0-9-]+\.ts$/.test(f))
        .map((f) => path.basename(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
        const sf = moduleOf(f.replace(/\.ts$/, ''));
        if (!sf) continue;
        const visit = (n: ts.Node) => {
            if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && (n.expression.text === 'runInWorkspaceContext' || n.expression.text === 'withSlugRetry')) {
                const cb = n.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a)) as ts.ArrowFunction | undefined;
                if (cb && ts.isBlock(cb.body)) {
                    cb.body.statements.forEach((st, i) => {
                        const expr = ts.isExpressionStatement(st) ? st.expression : ts.isVariableStatement(st) ? st.declarationList.declarations[0]?.initializer : undefined;
                        const call = expr && ts.isAwaitExpression(expr) ? expr.expression : expr;
                        if (i > 0 && call && ts.isCallExpression(call) && ts.isIdentifier(call.expression) && (SEAM as readonly string[]).includes(call.expression.text)) {
                            misplaced.push(`${f}:${sf.getLineAndCharacterOfPosition(st.getStart()).line + 1}`);
                        }
                    });
                }
            }
            ts.forEachChild(n, visit);
        };
        visit(sf);
    }
    expect(misplaced).toEqual([]);
});
