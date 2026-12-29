/**
 * Who may say "every book" (issue #111, the fail-open fix).
 *
 * A context's book scope is REQUIRED (`src/lib/db/book-scope.ts`), so a context built without one fails `tsc`; this
 * guard holds the other half: the every-book value is constructed in exactly one module and handed out by exactly two
 * functions, each with a closed list of callers. The database narrows an every-book claim made for a collaborator
 * whatever this guard says (tests/integration/book-scope-rls.test.ts); this keeps the application from making one.
 *
 *   - the string `'ALL_BOOKS'` appears in first-party code (`FIRST_PARTY_ROOTS`) only in `src/lib/db/book-scope.ts`, so no
 *     other file can build (or cast) one;
 *   - `fullMemberBookScope(` is called only by `memberContext`, which reads the membership row it is given;
 *   - `systemBookScope(` is called only where a context acts for no person, each with its one reason;
 *   - `jobScope(` (every book, NO person: a '*' the database trusts) is called only by the listed job modules, and
 *     none of them is reachable from a route or page (`src/app/**`), so no request can bind one (the review of #111,
 *     SF2). A job acting FOR a person builds `memberContext` instead. "None of them" means each listed function AND
 *     every function of its file that leads to one (its same-file callers, to a fixed point: the unlisted entry points,
 *     and any request-side function that would run a job inline), so neither a caller in the job's own file nor an
 *     unlisted entry point that a route reaches goes unseen (audit A-105).
 */
import fs from 'node:fs';
import * as ts from 'typescript';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyModules, repoFiles, repoRelative } from '../helpers/repo-files';
import { codeOf, functionBodyOf } from '../helpers/source-blocks';
import { reachFrom } from '../helpers/client-import-graph';

interface Source {
    readonly file: string;
    readonly code: string;
}
const sourcesOf = (p: Population): Source[] => firstPartyModules(p.files).map((file) => ({ file: repoRelative(file), code: codeOf(p.textOf(file)) }));
const SOURCES = sourcesOf(GIT_POPULATION);

const SCOPE_MODULE = 'src/lib/db/book-scope.ts';

/** The callers of `systemBookScope`, each with the reasons it may give. A new one is a review decision. */
const SYSTEM_SCOPE_CALLERS: Record<string, readonly string[]> = {
    // jobScope (a job acting for no person) and bindWorkspaceInTransaction (sign-up's own workspace).
    'src/lib/db/rls-middleware.ts': ['JOB', 'WORKSPACE_PROVISIONING'],
    // An OWNER restoring a deleted workspace, verified by the discovery read before the context opens.
    'src/app-layer/usecases/workspace-deletion.ts': ['WORKSPACE_RESTORE'],
};

function callsOf(name: string, sources: readonly Source[] = SOURCES): Array<{ file: string; args: string }> {
    const re = new RegExp(`\\b${name}\\(([^)]*)\\)`, 'g');
    return sources.flatMap(({ file, code }) => [...code.matchAll(re)].filter(() => file !== SCOPE_MODULE).map((m) => ({ file, args: m[1].trim() })));
}

const everyBookSpelledIn = (sources: readonly Source[]): string[] => sources.filter(({ file, code }) => file !== SCOPE_MODULE && /['"`]ALL_BOOKS['"`]/.test(code)).map(({ file }) => file);
/** `as WorkspaceRequestContext` / `as WorkspaceScope` on an object literal would let a context in without its scope. */
const scopeCastsIn = (sources: readonly Source[]): string[] => sources.filter(({ code }) => /\}\s*as\s+(?:WorkspaceRequestContext|WorkspaceScope)\b/.test(code)).map(({ file }) => file);

it('a desktop module that builds, casts or asks for an every-book scope fails by its file name (Phase 10.1)', () => {
    const planted = sourcesOf(
        withPlants({
            'desktop/x.ts': "export const scope = { kind: 'ALL_BOOKS', reason: 'JOB' };",
            'desktop/y.ts': "import { jobScope } from '../src/lib/db/rls-middleware';\nexport const s = jobScope(id);",
            'desktop/z.mts': 'export const ctx = { workspaceId } as WorkspaceRequestContext;',
        }),
    );
    expect(everyBookSpelledIn(planted)).toEqual(['desktop/x.ts']);
    expect(callsOf('jobScope', planted).map((c) => c.file).filter((f) => f.startsWith('desktop/'))).toEqual(['desktop/y.ts']);
    expect(scopeCastsIn(planted)).toEqual(['desktop/z.mts']);
});

it("the every-book value is spelled only in its own module (no other file can construct or cast one)", () => {
    expect(everyBookSpelledIn(SOURCES)).toEqual([]);
    // And the module does spell it (the scan reads code, not comments).
    expect(SOURCES.find(({ file }) => file === SCOPE_MODULE)?.code).toMatch(/kind: 'ALL_BOOKS' as const, reason: 'FULL_MEMBER' as const/);
});

it('a full member scope is built only by memberContext, from the membership row it is handed', () => {
    expect([...new Set(callsOf('fullMemberBookScope').map((c) => c.file))]).toEqual(['src/app-layer/member-context.ts']);
});

it('a system scope is built only by its listed callers, each with its own reason', () => {
    const calls = callsOf('systemBookScope');
    expect([...new Set(calls.map((c) => c.file))].sort()).toEqual(Object.keys(SYSTEM_SCOPE_CALLERS).sort());
    for (const { file, args } of calls) expect(SYSTEM_SCOPE_CALLERS[file]).toContain(args.replace(/^'|'$/g, ''));
});

it('a WorkspaceRequestContext or a scope is never made without a book scope by a cast around the type', () => {
    expect(scopeCastsIn(SOURCES)).toEqual([]);
});

/**
 * The callers of `jobScope`, by file and by the job function each call sits in: background jobs, run by the worker,
 * the exporter or an operator's script, acting for the workspace and for no person. A new one is a review decision:
 * a job that acts for someone builds `memberContext` from their membership row.
 */
const JOB_SCOPE_CALLERS: Record<string, readonly string[]> = {
    'src/app-layer/usecases/bible-facts.ts': ['executeBibleFactExtraction'],
    'src/app-layer/usecases/book-purge.ts': ['purgeDeletedBooks'],
    'src/app-layer/usecases/continuity-check.ts': ['executeContinuityCheck'],
    'src/app-layer/usecases/continuity-dispatch.ts': ['executeContinuityDispatch'],
    'src/app-layer/usecases/draft-read-dispatch.ts': ['executeDraftReadDispatch'],
    'src/app-layer/usecases/draft-read.ts': ['executeDraftRead'],
    'src/app-layer/usecases/embedding-backfill.ts': ['serveWorkspace', 'embeddingCoverage', 'retireEmbeddingRevision'],
    'src/app-layer/usecases/export-build.ts': ['executeExportBuild'],
    'src/app-layer/usecases/export-retention.ts': ['runExportRetention'],
    'src/app-layer/usecases/fact-backfill.ts': ['executeFactBackfill'],
    'src/app-layer/usecases/fact-layer-dispatch.ts': ['executeFactLayerDispatch', 'embedWorkspaceTasks'],
    'src/app-layer/usecases/lifecycle-email.ts': ['dispatchWorkspace', 'runLifecycleEmail'],
    'src/app-layer/usecases/prose-check-run.ts': ['executeProseCheck'],
    'src/app-layer/usecases/question-dedupe-rekey.ts': ['readNames', 'serveWorkspace'],
    'src/app-layer/usecases/research-run.ts': ['executeResearchRun'],
    'src/app-layer/usecases/scene-purge.ts': ['purgeLevel'],
    'src/app-layer/usecases/source-ingest.ts': ['executeSourceIngest'],
    'src/app-layer/usecases/stress-tests.ts': ['executeStressTest'],
    // 13.2: every step of the tool host goes through the one function; none of them is reached from a route.
    'src/app-layer/usecases/tool-call-steps.ts': ['inHostScope'],
    // 13.3: which folders the copies of a book's projects are in, before the purge takes the book.
    'src/app-layer/usecases/workspace-deletion.ts': ['purgeDeletedWorkspaces'],
};

const countOf = (code: string, re: RegExp): number => (code.match(re) ?? []).length;

it('a job scope (every book, no person) is built only by the listed job functions', () => {
    const files = [...new Set(callsOf('jobScope').map((c) => c.file))].filter((f) => f !== 'src/lib/db/rls-middleware.ts');
    expect(files.sort()).toEqual(Object.keys(JOB_SCOPE_CALLERS).sort());
    for (const [file, fns] of Object.entries(JOB_SCOPE_CALLERS)) {
        const src = fs.readFileSync(file, 'utf8');
        const inFunctions = fns.reduce((n, fn) => n + countOf(codeOf(functionBodyOf(src, fn)), /\bjobScope\(/g), 0);
        // Every call in the file sits inside one of its listed job functions.
        expect({ file, calls: countOf(codeOf(src), /\bjobScope\(/g) }).toEqual({ file, calls: inFunctions });
    }
});

/** The module's own name for code outside every top-level declaration (it runs when the module is imported). */
const MODULE_TOP_LEVEL = '<module top level>';

/**
 * The top-level declarations of a module that lead to one of `fns`: the listed functions, and every top-level function
 * or `const` of the same file (each name a destructuring binds included) that names one of them (a call, or the
 * function handed on as a value), and every alias an export gives one, to a fixed point; two declarations of one name
 * carry what both name, in either order.
 * Code at the module's top level that names one counts as `MODULE_TOP_LEVEL` (it would run on import), and so does the
 * module's DEFAULT export, in every spelling (`export default job`, `export { job as default }`,
 * `export default function job(…)`): an importer names a default as it likes, so the job's name need never appear in
 * the code that reaches it, and a request that reaches the file is taken to reach it.
 */
export function sameFileCarriers(source: string, fns: readonly string[], fileName = 'x.ts'): string[] {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const names = (node: ts.Node): Set<string> => {
        const out = new Set<string>();
        const visit = (n: ts.Node) => {
            if (ts.isIdentifier(n)) out.add(n.text);
            ts.forEachChild(n, visit);
        };
        visit(node);
        return out;
    };
    const declared = new Map<string, Set<string>>();
    // Every declaration ADDS to what its name carries (review of round 3): a function declared after an alias export of
    // the same name (`export { job as startNow }` … `function startNow() {}`) must not erase what the alias carries.
    const carry = (holder: string, refs: Iterable<string>) => {
        const into = declared.get(holder) ?? new Set<string>();
        for (const r of refs) into.add(r);
        declared.set(holder, into);
    };
    // Every name a declaration binds: `const go = …`, and each name of a destructuring (`const { go, run: [later] } = …`).
    const bound = (name: ts.BindingName): string[] =>
        ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((el) => (ts.isOmittedExpression(el) ? [] : bound(el.name)));
    const isDefault = (st: ts.Statement): boolean => (ts.canHaveModifiers(st) ? ts.getModifiers(st) ?? [] : []).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    for (const st of sf.statements) {
        if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) {
            carry(st.name.text, names(st));
            // `export default function job(…)` (round 3): the module's top level carries it, as for `export default job`.
            if (isDefault(st)) carry(MODULE_TOP_LEVEL, [st.name.text]);
        } else if (ts.isExportDeclaration(st)) {
            // `export { job }` names, it runs nothing: its importers are judged by name. But an ALIAS is a new name for
            // it (`export { job as startNow }`, round 2), which an importer spells and the job's name never appears in:
            // the exported name carries whatever its local one does. A default (`export { job as default }`) is named
            // by its importers as they like, so it counts as the module's top level (see the docstring above).
            if (st.moduleSpecifier || !st.exportClause || !ts.isNamedExports(st.exportClause)) continue;
            for (const spec of st.exportClause.elements) {
                const local = (spec.propertyName ?? spec.name).text;
                const exported = spec.name.text;
                if (exported === local) continue;
                carry(exported === 'default' ? MODULE_TOP_LEVEL : exported, [local]);
            }
        } else if (ts.isVariableStatement(st)) {
            // A destructured binding carries whatever its initializer names (`const { go } = { go: job }`), as a plain one does.
            for (const d of st.declarationList.declarations) for (const name of bound(d.name)) carry(name, d.initializer ? names(d.initializer) : []);
        } else if (!ts.isImportDeclaration(st) && !ts.isTypeAliasDeclaration(st) && !ts.isInterfaceDeclaration(st)) {
            carry(MODULE_TOP_LEVEL, names(st));
        }
    }
    const carriers = new Set(fns);
    for (let grew = true; grew; ) {
        grew = false;
        for (const [name, refs] of declared) {
            if (carriers.has(name)) continue;
            if ([...carriers].some((c) => refs.has(c))) {
                carriers.add(name);
                grew = true;
            }
        }
    }
    return [...carriers].sort();
}

it('no route or page reaches a job function that builds a job scope', () => {
    // A job module may share a file with request-side code (stress-tests.ts, bible-facts.ts); what no request may reach
    // is the job FUNCTION, nor a function of its own file that leads to it. So no module reachable from `src/app/**`
    // names one, the job's own file included (where only the carriers themselves may name each other).
    const reach = reachFrom(repoFiles({ under: 'src/app', extensions: ['.ts', '.tsx'] }));
    const reached = [...reach.reached.keys()].map((k) => ({ key: k, file: repoRelative(k) }));
    expect(reached.some(({ file }) => file === 'src/app-layer/usecases/bible-elements.ts')).toBe(true); // the walk is real
    const named: string[] = [];
    for (const [file, fns] of Object.entries(JOB_SCOPE_CALLERS)) {
        const carriers = sameFileCarriers(fs.readFileSync(file, 'utf8'), fns, file);
        // Its own file, when a request reaches it: nothing at its top level may run a job function on import.
        if (carriers.includes(MODULE_TOP_LEVEL) && reached.some((r) => r.file === file)) named.push(`${MODULE_TOP_LEVEL} of ${file}`);
        for (const fn of carriers.filter((c) => c !== MODULE_TOP_LEVEL)) {
            const re = new RegExp(`\\b${fn}\\b`);
            for (const r of reached) if (r.file !== file && re.test(codeOf(fs.readFileSync(r.key, 'utf8')))) named.push(`${fn} (${file}): ${reach.via(r.key)}`);
        }
    }
    expect(named).toEqual([]);
});

it('a request-side caller in the job\'s own file, and an unlisted entry point, are carriers (planted sources, A-105)', () => {
    const stress = [
        'export async function executeStressTest(p) { return runInWorkspaceContext(jobScope(p.workspaceId), () => 1); }',
        'export async function startStressTest(ctx, input) { if (queueDown) return executeStressTest(input); return enqueue(input); }',
        'export function unrelated() { return 2; }',
    ].join('\n');
    expect(sameFileCarriers(stress, ['executeStressTest'])).toEqual(['executeStressTest', 'startStressTest']);
    const lifecycle = [
        'export async function dispatchWorkspace(id) { return jobScope(id); }',
        'export const runLifecycleEmailDispatch = async () => servedWorkspace("x", {}, () => dispatchWorkspace("w"));',
        'export const entry = (d) => runLifecycleEmailDispatch(d);',
    ].join('\n');
    expect(sameFileCarriers(lifecycle, ['dispatchWorkspace'])).toEqual(['dispatchWorkspace', 'entry', 'runLifecycleEmailDispatch']);
    expect(sameFileCarriers('export function job() { return jobScope("w"); }\nvoid job();', ['job'])).toEqual([MODULE_TOP_LEVEL, 'job'].sort());
});

it('an export alias carries the job function it renames, and a plain or unrelated export does not (planted sources, round 2)', () => {
    const job = 'function executeStressTest(p) { return runInWorkspaceContext(jobScope(p.workspaceId), () => 1); }\nfunction other() { return 2; }';
    expect(sameFileCarriers(`${job}\nexport { executeStressTest as startNow };`, ['executeStressTest'])).toEqual(['executeStressTest', 'startNow']);
    // ...a carrier's alias too, and never an unrelated one's
    const via = `${job}\nconst kick = (p) => executeStressTest(p);\nexport { kick as go, other as fine };`;
    expect(sameFileCarriers(via, ['executeStressTest'])).toEqual(['executeStressTest', 'go', 'kick']);
    // a default export is named by its importers as they like: the module's top level
    expect(sameFileCarriers(`${job}\nexport { executeStressTest as default };`, ['executeStressTest'])).toEqual([MODULE_TOP_LEVEL, 'executeStressTest'].sort());
    // `export { executeStressTest }` and a re-export from elsewhere add no name
    expect(sameFileCarriers(`${job}\nexport { executeStressTest, other };\nexport { x as y } from './z';`, ['executeStressTest'])).toEqual(['executeStressTest']);
});

it('a default export in every spelling is the module\'s top level when it carries a job function (planted sources, round 3)', () => {
    const job = 'export default async function executeStressTest(p) { return runInWorkspaceContext(jobScope(p.workspaceId), () => 1); }';
    expect(sameFileCarriers(job, ['executeStressTest'])).toEqual([MODULE_TOP_LEVEL, 'executeStressTest'].sort());
    // a default class or function that only CALLS the job carries it too
    const viaClass = 'function executeStressTest(p) { return jobScope(p); }\nexport default class Runner { go(p) { return executeStressTest(p); } }';
    expect(sameFileCarriers(viaClass, ['executeStressTest'])).toEqual([MODULE_TOP_LEVEL, 'Runner', 'executeStressTest'].sort());
    // an anonymous default that calls it, and `export default job`, are the top level already
    expect(sameFileCarriers('function job(p) { return jobScope(p); }\nexport default function (p) { return job(p); }', ['job'])).toEqual([MODULE_TOP_LEVEL, 'job'].sort());
    expect(sameFileCarriers('function job(p) { return jobScope(p); }\nexport default job;', ['job'])).toEqual([MODULE_TOP_LEVEL, 'job'].sort());
    // ...and a default that carries nothing, or a plain named export of the job, adds no top level
    expect(sameFileCarriers('export function job(p) { return jobScope(p); }\nexport default function other() { return 2; }', ['job'])).toEqual(['job']);
});

it('every declaration adds to what its name carries, whatever the order, and a destructured export carries its initializer (planted sources, review of round 3)', () => {
    const job = 'function executeStressTest(p) { return jobScope(p); }';
    const aliasFirst = `${job}\nexport { executeStressTest as startNow };\nfunction startNow() { return 1; }`;
    const aliasLast = `${job}\nfunction startNow() { return 1; }\nexport { executeStressTest as startNow };`;
    expect(sameFileCarriers(aliasFirst, ['executeStressTest'])).toEqual(['executeStressTest', 'startNow']);
    expect(sameFileCarriers(aliasLast, ['executeStressTest'])).toEqual(['executeStressTest', 'startNow']);
    // each name a destructuring binds, of any shape, carries every name its initializer holds (as a plain binding does)
    expect(sameFileCarriers(`${job}\nexport const { go } = { go: executeStressTest };`, ['executeStressTest'])).toEqual(['executeStressTest', 'go']);
    expect(sameFileCarriers(`${job}\nexport const [first, { run: later }] = [executeStressTest, { run: executeStressTest }];`, ['executeStressTest'])).toEqual(['executeStressTest', 'first', 'later']);
    // ...and one whose initializer names no carrier carries nothing
    expect(sameFileCarriers(`${job}\nexport const { a, b } = { a: 1, b: other };`, ['executeStressTest'])).toEqual(['executeStressTest']);
});
