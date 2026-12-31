/**
 * WHICH CATALOGUE NAMESPACES EACH CLIENT TREE READS (issue #120) — one
 * definition, read by `tests/guards/client-message-namespaces.test.ts`.
 *
 * The root layout no longer hands the browser the whole of `messages/en.json`:
 * every App Router segment file (a layout, page, template, error, loading,
 * not-found or default file) that renders client components wraps them in
 * `<ClientMessages namespaces={[…]}>` (`src/lib/i18n/client-messages.tsx`),
 * which passes those top-level namespaces and nothing else. A client tree sees
 * its own segment's namespaces merged over every enclosing layout's.
 *
 * WHAT A SEGMENT USES is derived, never listed by hand: the bundled-import graph
 * (`client-import-graph.ts`, the same edges the bundle guards use) is walked
 * from the segment file, and every module reached AT OR BELOW a `'use client'`
 * boundary is read for `useTranslations(<namespace>)`. A module reached only
 * through server modules is a server component and reads the full catalogue
 * from the request config, so it is not counted. A namespace the walk cannot
 * read — a non-literal argument, `useTranslations()` with none, `useMessages()`
 * — is reported as UNANALYSABLE, never guessed.
 *
 * WHAT A SEGMENT DECLARES is read from the segment file itself: the literal
 * array in each `<ClientMessages namespaces={[…]}>` element. Anything else in
 * that attribute is unanalysable too.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import * as ts from 'typescript';

import { isClientModule, resolveSpecifier, specifiersOf } from './client-import-graph';
import { REPO_ROOT, repoFiles, repoRelative } from './repo-files';

/** The English catalogue as the app reads it: `messages/en.json` with `messages/game/en.json` under `game` (12.1) and `messages/patterns/en.json` under `patterns` (8.2; `src/i18n.ts`). */
export function messageCatalogue(): Record<string, unknown> {
    const read = (file: string) => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')) as Record<string, unknown>;
    return { ...read('messages/en.json'), game: read('messages/game/en.json'), patterns: read('messages/patterns/en.json') };
}

/** The App Router files Next renders as a segment of the tree. */
export const SEGMENT_FILE = /(?:^|\/)(?:page|layout|template|error|loading|not-found|default|global-error)\.(?:[jt]sx?)$/;

const APP_ROOT = 'src/app';

/** Every segment file under `src/app`, repo-relative, sorted. Route handlers (`route.ts`) are not segments. */
export function segmentFiles(): string[] {
    return repoFiles({ under: APP_ROOT, extensions: ['.ts', '.tsx', '.js', '.jsx'] })
        .map(repoRelative)
        .filter((f) => SEGMENT_FILE.test(f) && !f.startsWith(`${APP_ROOT}/api/`))
        .sort();
}

/** The layouts enclosing a segment file, outermost first, excluding the file itself. */
export function enclosingLayouts(segment: string): string[] {
    const out: string[] = [];
    let dir = path.posix.dirname(segment);
    const isLayout = /\/layout\.[jt]sx?$/.test(segment);
    const self = segment;
    for (;;) {
        for (const ext of ['tsx', 'ts', 'jsx', 'js']) {
            const candidate = `${dir}/layout.${ext}`;
            if (candidate !== self && fs.existsSync(path.join(REPO_ROOT, candidate))) out.unshift(candidate);
        }
        if (dir === APP_ROOT || dir === '.' || dir === '') break;
        dir = path.posix.dirname(dir);
    }
    // A layout file is never its own ancestor; a page's own-directory layout is.
    return isLayout ? out.filter((l) => l !== self) : out;
}

export interface NamespaceUse {
    /** The catalogue path the call reads (`'bible.board'`), or null when it cannot be read. */
    readonly namespace: string | null;
    /** `<repo-relative file>:<line>`. */
    readonly at: string;
    /** What was written, for a message. */
    readonly text: string;
}

/**
 * The one client module that reads the enclosing provider's messages whole: `<ClientMessages>`'s client half, which
 * lays its own over them. Its `useMessages()` is the merge, not a read of the catalogue.
 */
export const MESSAGE_MERGE_MODULE = 'src/lib/i18n/merge-messages.tsx';

const NEXT_INTL_SPECIFIERS = new Set(['next-intl', 'use-intl', 'use-intl/react']);

/** The local names a module binds to next-intl's `useTranslations` and `useMessages`. */
function intlBindings(sf: ts.SourceFile): { translations: Set<string>; messages: Set<string> } {
    const translations = new Set<string>();
    const messages = new Set<string>();
    for (const st of sf.statements) {
        if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
        if (!NEXT_INTL_SPECIFIERS.has(st.moduleSpecifier.text)) continue;
        const bindings = st.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) continue;
        for (const el of bindings.elements) {
            const imported = (el.propertyName ?? el.name).text;
            if (imported === 'useTranslations') translations.add(el.name.text);
            if (imported === 'useMessages') messages.add(el.name.text);
        }
    }
    return { translations, messages };
}

/**
 * The catalogue path a namespace argument names (`'interview.launch'`), or null when it is not a literal. A
 * template names the path its head closes with a dot: `` `legal.${page}` `` needs all of `legal`.
 */
export function namespacePathOf(arg: ts.Expression | undefined): string | null {
    if (!arg) return null;
    if (ts.isStringLiteralLike(arg)) return arg.text || null;
    if (ts.isTemplateExpression(arg)) {
        const head = arg.head.text;
        const dot = head.lastIndexOf('.');
        return dot > 0 ? head.slice(0, dot) : null;
    }
    return null;
}

/** True when `path` is `prefix` or lies under it, segment by segment. */
export function pathCovers(prefix: string, path: string): boolean {
    return path === prefix || path.startsWith(`${prefix}.`);
}

/** The paths with every path that another one covers removed, sorted. */
export function reducePaths(paths: Iterable<string>): string[] {
    const all = [...new Set(paths)].sort();
    return all.filter((p) => !all.some((q) => q !== p && pathCovers(q, p)));
}

const useCache = new Map<string, NamespaceUse[]>();

/** Every `useTranslations(…)` and `useMessages()` call in one module. */
export function namespaceUsesIn(file: string): NamespaceUse[] {
    const cached = useCache.get(file);
    if (cached) return cached;
    const source = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const { translations, messages } = intlBindings(sf);
    if (repoRelative(file) === MESSAGE_MERGE_MODULE) messages.clear();
    const out: NamespaceUse[] = [];
    if (translations.size + messages.size > 0) {
        const visit = (n: ts.Node): void => {
            if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
                const name = n.expression.text;
                const at = `${repoRelative(file)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
                if (translations.has(name)) out.push({ namespace: namespacePathOf(n.arguments[0]), at, text: n.getText(sf) });
                else if (messages.has(name)) out.push({ namespace: null, at, text: n.getText(sf) });
            }
            ts.forEachChild(n, visit);
        };
        visit(sf);
    }
    useCache.set(file, out);
    return out;
}

const directiveCache = new Map<string, boolean>();
function isClient(file: string): boolean {
    let v = directiveCache.get(file);
    if (v === undefined) {
        v = isClientModule(fs.readFileSync(file, 'utf8'));
        directiveCache.set(file, v);
    }
    return v;
}

export interface ClientUsage {
    /** Every catalogue path the client tree reads, reduced (a path another covers is dropped), sorted. */
    readonly paths: string[];
    /** Where each read path is first read. */
    readonly firstUse: ReadonlyMap<string, string>;
    /** Every read the walk could not resolve to a path. */
    readonly unanalysable: NamespaceUse[];
    /** The client modules reached, repo-relative, sorted. */
    readonly clientModules: string[];
}

/**
 * What the client tree reached from `starts` reads from the catalogue. Breadth first over (module, side): a module
 * reached on the server side flips to the client side at a `'use client'` directive, and everything below it is client.
 * `startsClient` treats the starts as client modules whatever their directive.
 */
export function clientUsageFrom(starts: readonly string[], startsClient = false): ClientUsage {
    const seen = new Set<string>();
    const queue: Array<{ file: string; client: boolean }> = starts.map((file) => ({ file, client: startsClient || isClient(file) }));
    const clientModules = new Set<string>();
    for (let i = 0; i < queue.length; i++) {
        const { file, client } = queue[i];
        const key = `${client ? 'c' : 's'}:${file}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (client) clientModules.add(file);
        for (const spec of specifiersOf(file)) {
            const target = resolveSpecifier(spec, file);
            if (target === null || !/\.[cm]?[jt]sx?$/.test(target)) continue;
            queue.push({ file: target, client: client || isClient(target) });
        }
    }
    const read = new Set<string>();
    const firstUse = new Map<string, string>();
    const unanalysable: NamespaceUse[] = [];
    for (const file of [...clientModules].sort()) {
        for (const use of namespaceUsesIn(file)) {
            if (use.namespace === null) {
                unanalysable.push(use);
                continue;
            }
            read.add(use.namespace);
            if (!firstUse.has(use.namespace)) firstUse.set(use.namespace, use.at);
        }
    }
    return { paths: reducePaths(read), firstUse, unanalysable, clientModules: [...clientModules].map(repoRelative).sort() };
}

/** The root layout: the one segment every client tree is under. */
export const ROOT_LAYOUT = `${APP_ROOT}/layout.tsx`;

/**
 * Modules whose JSX renders OUTSIDE the tree that imports them: content handed to sonner's `toast.custom(…)` is
 * rendered by the `<Toaster>` the root layout's providers mount, so it reads the ROOT layout's messages whichever page
 * raised the toast. Derived from the source — every module that calls `.custom(…)` on sonner's `toast`, under whatever
 * local name it imports it — never listed.
 */
export function rootRenderedModules(): string[] {
    return repoFiles({ extensions: ['.ts', '.tsx'] })
        .filter((f) => /^(?:src|packages\/ui\/src)\//.test(repoRelative(f)) && !/\/__tests__\//.test(f))
        .filter((f) => callsSonnerCustom(f))
        .sort();
}

function callsSonnerCustom(file: string): boolean {
    const source = fs.readFileSync(file, 'utf8');
    if (!source.includes('sonner')) return false;
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const names = new Set<string>();
    for (const st of sf.statements) {
        if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || st.moduleSpecifier.text !== 'sonner') continue;
        const b = st.importClause?.namedBindings;
        if (b && ts.isNamedImports(b)) for (const el of b.elements) if ((el.propertyName ?? el.name).text === 'toast') names.add(el.name.text);
    }
    let found = false;
    const visit = (n: ts.Node): void => {
        if (
            ts.isCallExpression(n)
            && ts.isPropertyAccessExpression(n.expression)
            && n.expression.name.text === 'custom'
            && ts.isIdentifier(n.expression.expression)
            && names.has(n.expression.expression.text)
        ) found = true;
        if (!found) ts.forEachChild(n, visit);
    };
    visit(sf);
    return found;
}

/** What one segment file's client tree reads; the root layout's includes what the toast host renders. */
export function clientUsageOf(segment: string): ClientUsage {
    const start = path.join(REPO_ROOT, segment);
    if (segment !== ROOT_LAYOUT) return clientUsageFrom([start]);
    const own = clientUsageFrom([start]);
    const portal = clientUsageFrom(rootRenderedModules(), true);
    const firstUse = new Map(own.firstUse);
    for (const [k, v] of portal.firstUse) if (!firstUse.has(k)) firstUse.set(k, v);
    return {
        paths: reducePaths([...own.paths, ...portal.paths]),
        firstUse,
        unanalysable: [...own.unanalysable, ...portal.unanalysable],
        clientModules: [...new Set([...own.clientModules, ...portal.clientModules])].sort(),
    };
}

export interface Declaration {
    /** The namespaces declared, in source order, or null when the attribute is not a literal array of strings. */
    readonly namespaces: string[] | null;
    readonly at: string;
}

/** The component a segment file wraps its client tree in. */
export const SCOPE_COMPONENT = 'ClientMessages';

/** Every `<ClientMessages namespaces={[…]}>` in a segment file. */
export function declarationsIn(segment: string): Declaration[] {
    const file = path.join(REPO_ROOT, segment);
    const source = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const out: Declaration[] = [];
    const visit = (n: ts.Node): void => {
        if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText(sf) === SCOPE_COMPONENT) {
            const at = `${segment}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
            const attr = n.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'namespaces');
            let namespaces: string[] | null = null;
            if (attr && ts.isJsxAttribute(attr) && attr.initializer && ts.isJsxExpression(attr.initializer)) {
                const expr = attr.initializer.expression;
                if (expr && ts.isArrayLiteralExpression(expr) && expr.elements.every((e) => ts.isStringLiteralLike(e))) {
                    namespaces = expr.elements.map((e) => (e as ts.StringLiteralLike).text);
                }
            }
            out.push({ namespaces, at });
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

/** The paths a segment file's declarations name, de-duplicated; null when one cannot be read. */
export function declaredNamespacesOf(segment: string): string[] | null {
    const decls = declarationsIn(segment);
    if (decls.some((d) => d.namespaces === null)) return null;
    return [...new Set(decls.flatMap((d) => d.namespaces ?? []))];
}

export interface SegmentPlan {
    readonly segment: string;
    readonly usage: ClientUsage;
    /** What the enclosing layouts' `<ClientMessages>` already pass. */
    readonly inherited: string[];
    /** What this segment must declare: the paths it reads that no enclosing layout passes, reduced, sorted. */
    readonly expected: string[];
    /** What it declares, sorted; null when a declaration cannot be read. */
    readonly declared: string[] | null;
}

/** Every segment file's derived need beside its declaration. */
export function namespacePlan(): SegmentPlan[] {
    return segmentFiles().map((segment) => {
        const usage = clientUsageOf(segment);
        const inherited = reducePaths(enclosingLayouts(segment).flatMap((l) => declaredNamespacesOf(l) ?? []));
        const expected = usage.paths.filter((p) => !inherited.some((d) => pathCovers(d, p)));
        const declared = declaredNamespacesOf(segment);
        return { segment, usage, inherited, expected, declared: declared ? [...declared].sort() : null };
    });
}

/** The default-exported function of a segment file, or null. */
function defaultExportedFunction(sf: ts.SourceFile): ts.FunctionLikeDeclaration | null {
    let named: string | null = null;
    for (const st of sf.statements) {
        const mods = ts.canHaveModifiers(st) ? (ts.getModifiers(st) ?? []) : [];
        const isDefault = mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
        if (ts.isFunctionDeclaration(st) && isDefault) return st;
        if (ts.isExportAssignment(st) && !st.isExportEquals && ts.isIdentifier(st.expression)) named = st.expression.text;
    }
    if (!named) return null;
    for (const st of sf.statements) if (ts.isFunctionDeclaration(st) && st.name?.text === named) return st;
    return null;
}

/**
 * Every `return <jsx>` of a segment file's default export that does not return a `<ClientMessages>` at its root —
 * a client tree rendered OUTSIDE the declaration, which would read only the enclosing layouts' messages. A return of
 * anything but JSX (`children`, a variable, `null`) is not judged. `null` when the file has no default export.
 */
export function unwrappedReturns(segment: string): string[] | null {
    const file = path.join(REPO_ROOT, segment);
    const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const fn = defaultExportedFunction(sf);
    if (!fn?.body) return null;
    const out: string[] = [];
    const visit = (n: ts.Node): void => {
        if (n !== fn && ts.isFunctionLike(n)) return;
        if (ts.isReturnStatement(n) && n.expression) {
            let e: ts.Expression = n.expression;
            while (ts.isParenthesizedExpression(e)) e = e.expression;
            const tag = ts.isJsxElement(e) ? e.openingElement.tagName.getText(sf) : ts.isJsxSelfClosingElement(e) ? e.tagName.getText(sf) : ts.isJsxFragment(e) ? '<>' : null;
            if (tag !== null && tag !== SCOPE_COMPONENT) out.push(`${segment}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} returns <${tag}>`);
        }
        ts.forEachChild(n, visit);
    };
    ts.forEachChild(fn.body, visit);
    return out;
}
