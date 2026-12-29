/**
 * THE IMPORT GRAPH `next build` BUNDLES FROM A ROOT — one definition.
 *
 * Two guards ask what a module can reach:
 *
 *   - `client-reachable-modules-import-no-server-env` — `src/env.ts` reached
 *     from a `'use client'` file ships the server schema in First Load JS.
 *   - `proxy-imports-no-node-only-module` — the proxy's graph stays free of
 *     Node-only modules (issue #8).
 *
 * They must agree about what an EDGE is, because a disagreement is silent in
 * the direction that matters: a walker that misses an edge reports "not
 * reachable" about a module webpack bundles anyway.
 *
 * WHAT COUNTS AS AN EDGE. Value imports, re-exports, `import()` and `require()`
 * with a literal specifier — every one bundles the target. `import type` and
 * all-`type` specifier lists are erased at compile time and are not edges.
 * `@/` and `@inkquisitor/ui/` resolve to source, and so does a bare specifier
 * that names a file under tsconfig's `baseUrl` (the repository root:
 * `src/lib/...`); any other bare specifier is a package and is not walked (it is
 * reported in `unresolved` for the caller to judge). A specifier written with an
 * output extension (`./x.js`) names its TypeScript source when no `x.js` exists,
 * as tsc, esbuild and tsx read it (`TS_SOURCES_FOR`).
 *
 * Lifted from inflect-compliance's `tests/helpers/client-import-graph.ts` (see
 * docs/carve-manifest.md); its walked-package support is not carried.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import * as ts from 'typescript';

import { REPO_ROOT, repoFiles, repoRelative } from './repo-files';
import { codeOf } from './source-blocks';

export const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'];

/**
 * The TypeScript sources a specifier written with its OUTPUT's extension names (final review, tests-2): with the file
 * written absent, tsc (`moduleResolution: bundler`), esbuild (the worker's and the exporter's bundles) and tsx (the
 * scripts) all read `./call-structured.js` as `call-structured.ts`, so a walk that tried only the name as written found
 * no file and handed the specifier back as a package, and every guard asking what it names was blind to it (Next's
 * webpack sets no such alias, so the app's own graph refuses the spelling at build). `.jsx` names a `.ts` source as
 * well as a `.tsx` one (esbuild's order; tsc tries `.tsx` first), so `call-structured.jsx` is the core too. A tracked
 * output file beside its source, or a `.ts` and a `.tsx` of one name, would make the bundlers disagree about which one
 * an edge names; `ambiguousModuleFiles` finds none.
 */
export const TS_SOURCES_FOR: Readonly<Record<string, readonly string[]>> = { '.js': ['.ts', '.tsx'], '.jsx': ['.ts', '.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };

/** The TypeScript sources `TS_SOURCES_FOR` reads a path with an output extension as (`x.js` → `x.ts`, `x.tsx`), none for any other. */
export function typeScriptSourcesOf(file: string): string[] {
    const ext = path.extname(file);
    return (TS_SOURCES_FOR[ext] ?? []).map((source) => file.slice(0, -ext.length) + source);
}

/**
 * The files of `files` one specifier could name differently by bundler: an output file beside a TypeScript source an
 * output-extension specifier would also name (`x.js` beside `x.ts`), and a `.tsx` beside a `.ts` of one name (tsc reads
 * `./x` and `./x.js` as `x.ts` but `./x.jsx` as `x.tsx`; esbuild reads `./x` as `x.tsx` but `./x.jsx` as `x.ts`).
 */
export function ambiguousModuleFiles(files: readonly string[]): string[] {
    const tracked = new Set(files);
    return files.filter((f) => typeScriptSourcesOf(f).some((source) => tracked.has(source))
        || (f.endsWith('.tsx') && tracked.has(f.slice(0, -'.tsx'.length) + '.ts'))).sort();
}

/** Whether a path is a file on disk: the default existence test of `resolveSpecifier`. */
export function isFileOnDisk(candidate: string): boolean {
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
}

/** The first file a module base names, as the bundler tries them (the base, the TypeScript source of an output extension, its extensions, its index). */
function fileAt(base: string, exists: (candidate: string) => boolean): string | null {
    const candidates = [
        base,
        ...typeScriptSourcesOf(base),
        ...EXTENSIONS.map((e) => base + e),
        ...EXTENSIONS.map((e) => path.join(base, `index${e}`)),
    ];
    return candidates.find(exists) ?? null;
}

/**
 * The source file a specifier names, or null for a package (not walked). Resolved in tsconfig's order: its `paths`
 * (`@/`, `@inkquisitor/ui/`), a relative path, then its `baseUrl` (the repository root), so a bare
 * `src/lib/ai/call-structured` that TypeScript, webpack and esbuild all resolve to the file is the file here too; only
 * a bare specifier that names no file under the root is a package. Every guard that asks what a specifier names asks
 * this (the D3 and dials guards included), so none tries fewer spellings than the bundlers do. `exists` is the file
 * test; a guard's negative controls pass one that also knows the modules they hold in memory.
 */
export function resolveSpecifier(spec: string, fromFile: string, exists: (candidate: string) => boolean = isFileOnDisk): string | null {
    if (spec.startsWith('@/')) return fileAt(path.join(REPO_ROOT, 'src', spec.slice(2)), exists);
    if (spec.startsWith('@inkquisitor/ui/')) return fileAt(path.join(REPO_ROOT, 'packages/ui/src', spec.slice('@inkquisitor/ui/'.length)), exists);
    if (spec.startsWith('./') || spec.startsWith('../')) return fileAt(path.resolve(path.dirname(fromFile), spec), exists);
    if (spec === '' || spec.startsWith('node:') || path.isAbsolute(spec)) return null;
    const base = path.resolve(REPO_ROOT, spec);
    // a baseUrl path stays under the root (`a/../../x` is no module of the repository)
    if (!base.startsWith(REPO_ROOT + path.sep)) return null;
    return fileAt(base, exists);
}

/**
 * Every specifier a module NAMES, a type-only one included, in the order it names them: for a rule about which package
 * or folder a module may know at all, where `bundledSpecifiers` asks what a bundler would follow. TypeScript's own
 * pre-processor reads it, so an `import type`, an `import('x').T` type and an `import x = require('x')` all count, and
 * a specifier in a comment or a string does not.
 */
export function namedSpecifiers(source: string): string[] {
    return ts.preProcessFile(source, true, true).importedFiles.map((f) => f.fileName);
}

/** Every specifier a module bundles: value imports, re-exports, `import x = require()`, import(), require(). */
export function bundledSpecifiers(source: string, fileName = 'x.ts'): string[] {
    const sf = ts.createSourceFile(
        fileName, source, ts.ScriptTarget.Latest, true,
        fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const out: string[] = [];
    const visit = (n: ts.Node): void => {
        if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
            const clause = n.importClause;
            const typeOnly = !!clause && (clause.isTypeOnly || (
                !clause.name
                && !!clause.namedBindings
                && ts.isNamedImports(clause.namedBindings)
                && clause.namedBindings.elements.length > 0
                && clause.namedBindings.elements.every((e) => e.isTypeOnly)
            ));
            if (!typeOnly) out.push(n.moduleSpecifier.text);
        } else if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
            const typeOnly = n.isTypeOnly || (
                !!n.exportClause
                && ts.isNamedExports(n.exportClause)
                && n.exportClause.elements.length > 0
                && n.exportClause.elements.every((e) => e.isTypeOnly)
            );
            if (!typeOnly) out.push(n.moduleSpecifier.text);
        } else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference) && ts.isStringLiteralLike(n.moduleReference.expression)) {
            // `import electron = require('electron')`: how a CommonJS TypeScript module (`.cts`) spells a value import
            if (!n.isTypeOnly) out.push(n.moduleReference.expression.text);
        } else if (
            ts.isCallExpression(n)
            && n.arguments.length === 1
            && ts.isStringLiteralLike(n.arguments[0])
            && (n.expression.kind === ts.SyntaxKind.ImportKeyword
                || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))
        ) {
            out.push(n.arguments[0].text);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

const specifierCache = new Map<string, string[]>();
export function specifiersOf(file: string): string[] {
    let s = specifierCache.get(file);
    if (!s) {
        s = bundledSpecifiers(fs.readFileSync(file, 'utf8'), file);
        specifierCache.set(file, s);
    }
    return s;
}

/** The directive must be the first statement; comments may precede it. */
export function isClientModule(source: string): boolean {
    // Comments blanked by codeOf (#4659), so trimStart skips them.
    const head = codeOf(source.replace(/^﻿/, ''));
    return /^['"]use client['"]/.test(head.trimStart());
}

/** Every `'use client'` file under `src/`, the roots of the client graph. */
export function clientRoots(): string[] {
    return repoFiles({ under: 'src', extensions: ['.ts', '.tsx'] })
        .filter((f) => isClientModule(fs.readFileSync(f, 'utf8')));
}

export interface Reach {
    /** Every source module reached, mapped to the module that first reached it. */
    readonly reached: ReadonlyMap<string, string | null>;
    /**
     * Every specifier that resolved to no source file, with the module that
     * imported it — packages and Node built-ins both land here. The CALLER
     * classifies: this walk has no opinion about which are allowed.
     */
    readonly unresolved: ReadonlyArray<{ readonly module: string; readonly spec: string }>;
    /** `a → b → c`, repo-relative, from a root to `file`. */
    via(file: string): string;
}

/** Breadth-first over the bundled-import graph from `roots`. */
export function reachFrom(roots: readonly string[]): Reach {
    const reached = new Map<string, string | null>();
    const queue: string[] = [];
    for (const r of roots) {
        if (!reached.has(r)) {
            reached.set(r, null);
            queue.push(r);
        }
    }
    const unresolved: Array<{ module: string; spec: string }> = [];
    for (let i = 0; i < queue.length; i++) {
        const file = queue[i];
        for (const spec of specifiersOf(file)) {
            const target = resolveSpecifier(spec, file);
            if (target === null) {
                unresolved.push({ module: file, spec });
                continue;
            }
            if (!reached.has(target)) {
                reached.set(target, file);
                queue.push(target);
            }
        }
    }
    const via = (file: string): string => {
        const chain: string[] = [];
        for (let f: string | null | undefined = file; f; f = reached.get(f)) chain.unshift(repoRelative(f));
        return chain.join(' → ');
    };
    return { reached, unresolved, via };
}
