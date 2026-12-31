/**
 * EVERY MODEL CALL PASSES THE WORKSPACE'S LEDGER (7.H-a, roadmap 7.H item 4: the free tier's $2 binds on every path).
 *
 * The ledger (`workspaceAiLedger` in `src/app-layer/usecases/model-calls.ts`) is what reads the workspace's STORED
 * ceiling (`storedCeilingMicroUsd`: Free's $2 in SaaS, the plan's cap, D43) and every share of it (the night's and its
 * halves, the backfill's day and month), each a fraction of that ceiling resolved under the spend lock. It is bound to
 * a call by the two usecase wrappers in that file; the cores they wrap (`@/lib/ai/call-structured`,
 * `@/lib/ai/server-tool-loop`) take a ledger from their caller and call the model with whatever they are handed. So a
 * path that reached a core directly, or reached `clientForRun` itself, would call the model under no ceiling at all.
 *
 * This guard holds that no first-party module does (every root of `FIRST_PARTY_ROOTS`, the desktop application's and the
 * bridges' included: Phase 10.1): a VALUE import of either core is allowed only in the usecase
 * wrapper (and the server-tool loop's own use of the core's settle helpers). Since 10.4 (D76) the cores reach the model
 * through `providerForRun` (`src/lib/ai/providers/registry.ts`), which is named only where `clientForRun` was allowed
 * before (its own file and the two cores), `clientForRun` only by the hosted provider's own file, and the provider
 * object itself (`anthropicProvider`, whose `connect` is the call) only by that file and the registry. A type-only
 * import is fine (every model seam types its deps through them).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { resolveSpecifier } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyModules, REPO_ROOT, repoRelative } from '../helpers/repo-files';

const CORES = ['@/lib/ai/call-structured', '@/lib/ai/server-tool-loop'];
/** Each core's FILE, by the alias it is reported under: a specifier counts by what it resolves to, however it is spelt. */
const CORE_FILES = new Map(CORES.map((alias) => [path.join(REPO_ROOT, 'src', `${alias.slice(2)}.ts`), alias]));
const VALUE_IMPORTERS_ALLOWED = new Set(['src/app-layer/usecases/model-calls.ts', 'src/lib/ai/server-tool-loop.ts']);
const CLIENT_FOR_RUN_ALLOWED = new Set(['src/lib/ai/providers/anthropic.ts']);
const PROVIDER_FOR_RUN_ALLOWED = new Set(['src/lib/ai/providers/registry.ts', 'src/lib/ai/call-structured.ts', 'src/lib/ai/server-tool-loop.ts']);
/**
 * The provider OBJECT a provider's file exports (its `connect` is the streamed call itself): named only by that file
 * and the registry that hands it out, so no module takes it past `providerForRun` and the ledger (second review, 10.4).
 */
const PROVIDER_OBJECTS: ReadonlyMap<string, string> = new Map([['anthropicProvider', 'src/lib/ai/providers/anthropic.ts']]);
const PROVIDER_OBJECT_ALLOWED = (file: string): Set<string> => new Set([file, 'src/lib/ai/providers/registry.ts']);

const sourcesOf = (p: Population): string[] => firstPartyModules(p.files).map(repoRelative);

/**
 * The core a specifier in `rel` names, as its alias, or the specifier itself. Resolved as the bundler resolves it —
 * the alias, `./call-structured` beside it, `../ai/call-structured`, `../../src/lib/ai/server-tool-loop` from a
 * script, a bare `src/lib/ai/call-structured` under tsconfig's baseUrl, `call-structured.js` for its TypeScript source
 * (final review, tests-2) — so no spelling of a path can name a core past the check (audit A-99).
 */
function specifierOf(rel: string, spec: string): string {
    const target = resolveSpecifier(spec, path.join(REPO_ROOT, rel));
    return (target !== null && CORE_FILES.get(target)) || spec;
}

/** The core modules `rel` imports as a VALUE (an import that is not type-only, an `import()`, a `require`). */
function valueImportsOfCores(rel: string, text: string): string[] {
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
    const found: string[] = [];
    const visit = (node: ts.Node) => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            const spec = specifierOf(rel, node.moduleSpecifier.text);
            if (CORES.includes(spec)) {
                const clause = node.importClause;
                const typeOnly =
                    clause !== undefined &&
                    (clause.isTypeOnly ||
                        (clause.name === undefined &&
                            clause.namedBindings !== undefined &&
                            ts.isNamedImports(clause.namedBindings) &&
                            clause.namedBindings.elements.length > 0 &&
                            clause.namedBindings.elements.every((e) => e.isTypeOnly)));
                if (!typeOnly) found.push(spec);
            }
        }
        if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
            const spec = specifierOf(rel, node.moduleSpecifier.text);
            if (CORES.includes(spec)) found.push(spec);
        }
        if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
            const spec = specifierOf(rel, node.moduleReference.expression.text);
            if (CORES.includes(spec)) found.push(spec);
        }
        if (ts.isCallExpression(node) && node.arguments.length > 0 && ts.isStringLiteral(node.arguments[0])) {
            const isDynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword;
            const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
            const spec = specifierOf(rel, node.arguments[0].text);
            if ((isDynamic || isRequire) && CORES.includes(spec)) found.push(spec);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return found;
}

const coreOffenders = (p: Population) =>
    sourcesOf(p)
        .filter((rel) => !VALUE_IMPORTERS_ALLOWED.has(rel))
        .map((rel) => ({ rel, cores: valueImportsOfCores(rel, p.textOf(rel)) }))
        .filter((o) => o.cores.length > 0);

it('only the usecase wrapper reaches the model-call cores as a value', () => {
    expect(coreOffenders(GIT_POPULATION)).toEqual([]);
});

it('a desktop or bridge module that calls a core, or takes the client, fails by its file name (Phase 10.1)', () => {
    const planted = withPlants({
        'desktop/x.ts': "import { callStructured } from '../src/lib/ai/call-structured';\nvoid callStructured;",
        'bridges/unity/tool.mjs': "const m = await import('../../src/lib/ai/server-tool-loop.js');",
        'desktop/client.cts': "import { clientForRun } from '@/lib/ai/providers/anthropic';\nvoid clientForRun;",
        'desktop/w.cts': "import core = require('../src/lib/ai/call-structured');\nvoid core;",
        'desktop/type-only.ts': "import type { StructuredCallInput } from '@/lib/ai/call-structured';",
        'desktop/provider.ts': "import { providerForRun } from '@/lib/ai/providers/registry';\nvoid providerForRun;",
        'src/lib/materials/planted-provider.ts': "import { providerForRun } from '@/lib/ai/providers/registry';\nexport const p = providerForRun({ provider: 'anthropic' });",
        'src/lib/materials/planted-connect.ts': "import { anthropicProvider } from '@/lib/ai/providers/anthropic';\nexport const c = anthropicProvider.connect({});",
        'desktop/provider-object.ts': "import * as p from '../src/lib/ai/providers/anthropic';\nvoid p.anthropicProvider;",
    });
    expect(coreOffenders(planted).map((o) => o.rel)).toEqual(['bridges/unity/tool.mjs', 'desktop/w.cts', 'desktop/x.ts']);
    expect(clientOffenders(planted)).toEqual(['desktop/client.cts']);
    expect(providerOffenders(planted)).toEqual(['desktop/provider.ts', 'src/lib/materials/planted-provider.ts']);
    expect(providerObjectOffenders(planted)).toEqual(['desktop/provider-object.ts', 'src/lib/materials/planted-connect.ts']);
});

/** Whether code in `rel` (not a comment) names `name`. */
function namesInCode(name: string, rel: string, text: string): boolean {
    if (!text.includes(name)) return false;
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
    let named = false;
    const visit = (node: ts.Node) => {
        if (named) return;
        if (ts.isIdentifier(node) && node.text === name) named = true;
        else if (ts.isStringLiteral(node) && node.text === name) named = true;
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return named;
}
const namesClientForRun = (rel: string, text: string): boolean => namesInCode('clientForRun', rel, text);

const clientOffenders = (p: Population): string[] =>
    sourcesOf(p)
        .filter((rel) => !CLIENT_FOR_RUN_ALLOWED.has(rel))
        .filter((rel) => namesClientForRun(rel, p.textOf(rel)));

const providerOffenders = (p: Population): string[] =>
    sourcesOf(p)
        .filter((rel) => !PROVIDER_FOR_RUN_ALLOWED.has(rel))
        .filter((rel) => namesInCode('providerForRun', rel, p.textOf(rel)));

it('providerForRun is named only by its own file and the two cores (10.4: where clientForRun was allowed)', () => {
    expect(providerOffenders(GIT_POPULATION)).toEqual([]);
    for (const rel of PROVIDER_FOR_RUN_ALLOWED) expect([rel, namesInCode('providerForRun', rel, GIT_POPULATION.textOf(rel))]).toEqual([rel, true]);
});

const providerObjectOffenders = (p: Population): string[] =>
    sourcesOf(p).filter((rel) => [...PROVIDER_OBJECTS].some(([name, file]) => !PROVIDER_OBJECT_ALLOWED(file).has(rel) && namesInCode(name, rel, p.textOf(rel))));

it('a provider object is named only by its own file and the registry: its connect() is reached through providerForRun alone', () => {
    expect(providerObjectOffenders(GIT_POPULATION)).toEqual([]);
    for (const [name, file] of PROVIDER_OBJECTS) {
        expect([file, namesInCode(name, file, GIT_POPULATION.textOf(file))]).toEqual([file, true]);
        expect(namesInCode(name, 'src/lib/ai/providers/registry.ts', GIT_POPULATION.textOf('src/lib/ai/providers/registry.ts'))).toBe(true);
    }
});

it('only the hosted provider\u2019s own file names clientForRun', () => {
    expect(clientOffenders(GIT_POPULATION)).toEqual([]);
    expect(namesClientForRun('src/x.ts', "// clientForRun is the seam\nconst a = 1;")).toBe(false);
    expect(namesClientForRun('src/x.ts', "import { clientForRun } from '@/lib/ai/providers/anthropic';")).toBe(true);
});

it('the detector sees a value import, a dynamic import and a require, and lets a type-only import pass', () => {
    expect(valueImportsOfCores('src/x.ts', "import { callStructured } from '@/lib/ai/call-structured';")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/x.ts', "import { runServerToolLoop, type X } from '@/lib/ai/server-tool-loop';")).toEqual(['@/lib/ai/server-tool-loop']);
    expect(valueImportsOfCores('src/x.ts', "const m = await import('@/lib/ai/call-structured');")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/x.ts', "const m = require('@/lib/ai/server-tool-loop');")).toEqual(['@/lib/ai/server-tool-loop']);
    expect(valueImportsOfCores('src/lib/ai/y.ts', "import { callStructured } from './call-structured';")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/x.ts', "export { callStructured } from '@/lib/ai/call-structured';")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/x.ts', "import type { StructuredCallInput } from '@/lib/ai/call-structured';")).toEqual([]);
    // a relative path names the same file (A-99): from a feature module, from a folder under src/lib/ai, from a script
    expect(valueImportsOfCores('src/lib/materials/foo.ts', "import { callStructured } from '../ai/call-structured';")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/lib/ai/guard/foo.ts', "import { runServerToolLoop } from '../server-tool-loop';")).toEqual(['@/lib/ai/server-tool-loop']);
    expect(valueImportsOfCores('scripts/foo.ts', "const m = await import('../src/lib/ai/call-structured');")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/app-layer/usecases/foo.ts', "export { callStructured } from '../../lib/ai/call-structured.ts';")).toEqual(['@/lib/ai/call-structured']);
    // tsconfig's baseUrl is the root, so TypeScript, webpack and esbuild all resolve a bare `src/…` to the file
    expect(valueImportsOfCores('src/lib/materials/foo.ts', "import { callStructured } from 'src/lib/ai/call-structured';")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('scripts/foo.ts', "const m = require('src/lib/ai/server-tool-loop');")).toEqual(['@/lib/ai/server-tool-loop']);
    // an output extension names the TypeScript source, as tsc, esbuild and tsx read it (final review, tests-2): a job only
    // the worker's esbuild bundle builds could otherwise call the model past the ceiling with every guard green
    expect(valueImportsOfCores('src/app-layer/usecases/continuity-check.ts', "import { callStructured } from '@/lib/ai/call-structured.js';")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/app-layer/usecases/continuity-check.ts', "import { callStructured } from '../../lib/ai/call-structured.js';")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/lib/ai/guard/foo.ts', "import { runServerToolLoop } from '../server-tool-loop.js';")).toEqual(['@/lib/ai/server-tool-loop']);
    expect(valueImportsOfCores('scripts/foo.mjs', "const m = await import('../src/lib/ai/call-structured.js');")).toEqual(['@/lib/ai/call-structured']);
    // `.jsx` names a `.ts` source too (esbuild, tsc and tsx all read it so)
    expect(valueImportsOfCores('src/app-layer/usecases/continuity-check.ts', "import { callStructured } from '@/lib/ai/call-structured.jsx';")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/app-layer/usecases/continuity-check.ts', "import { callStructured } from '../../lib/ai/call-structured.jsx';")).toEqual(['@/lib/ai/call-structured']);
    expect(valueImportsOfCores('src/x.ts', "import { z } from 'zod'; import * as fs from 'node:fs';")).toEqual([]);
    expect(CORE_FILES.size).toBe(2);
    for (const file of CORE_FILES.keys()) expect(fs.existsSync(file)).toBe(true);
    expect(valueImportsOfCores('src/x.ts', "import { type StructuredCallInput } from '@/lib/ai/call-structured';")).toEqual([]);
});
