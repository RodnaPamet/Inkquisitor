/**
 * Who may say "every book" (issue #111, the fail-open fix).
 *
 * A context's book scope is REQUIRED (`src/lib/db/book-scope.ts`), so a context built without one fails `tsc`; this
 * guard holds the other half: the every-book value is constructed in exactly one module and handed out by exactly two
 * functions, each with a closed list of callers. The database narrows an every-book claim made for a collaborator
 * whatever this guard says (tests/integration/book-scope-rls.test.ts); this keeps the application from making one.
 *
 *   - the string `'ALL_BOOKS'` appears in code under `src/` and `scripts/` only in `src/lib/db/book-scope.ts`, so no
 *     other file can build (or cast) one;
 *   - `fullMemberBookScope(` is called only by `memberContext`, which reads the membership row it is given;
 *   - `systemBookScope(` is called only where a context acts for no person, each with its one reason;
 *   - `jobScope(` (every book, NO person: a '*' the database trusts) is called only by the listed job modules, and
 *     none of them is reachable from a route or page (`src/app/**`), so no request can bind one (the review of #111,
 *     SF2). A job acting FOR a person builds `memberContext` instead.
 */
import fs from 'node:fs';
import { repoFiles, repoRelative } from '../helpers/repo-files';
import { codeOf, functionBodyOf } from '../helpers/source-blocks';
import { reachFrom } from '../helpers/client-import-graph';

const SOURCES = [...repoFiles({ under: 'src', extensions: ['.ts', '.tsx'] }), ...repoFiles({ under: 'scripts', extensions: ['.ts', '.mjs', '.js'] })].map((file) => ({
    file: repoRelative(file),
    code: codeOf(fs.readFileSync(file, 'utf8')),
}));

const SCOPE_MODULE = 'src/lib/db/book-scope.ts';

/** The callers of `systemBookScope`, each with the reasons it may give. A new one is a review decision. */
const SYSTEM_SCOPE_CALLERS: Record<string, readonly string[]> = {
    // jobScope (a job acting for no person) and bindWorkspaceInTransaction (sign-up's own workspace).
    'src/lib/db/rls-middleware.ts': ['JOB', 'WORKSPACE_PROVISIONING'],
    // An OWNER restoring a deleted workspace, verified by the discovery read before the context opens.
    'src/app-layer/usecases/workspace-deletion.ts': ['WORKSPACE_RESTORE'],
};

function callsOf(name: string): Array<{ file: string; args: string }> {
    const re = new RegExp(`\\b${name}\\(([^)]*)\\)`, 'g');
    return SOURCES.flatMap(({ file, code }) => [...code.matchAll(re)].filter(() => file !== SCOPE_MODULE).map((m) => ({ file, args: m[1].trim() })));
}

it("the every-book value is spelled only in its own module (no other file can construct or cast one)", () => {
    const spelled = SOURCES.filter(({ file, code }) => file !== SCOPE_MODULE && /['"`]ALL_BOOKS['"`]/.test(code)).map(({ file }) => file);
    expect(spelled).toEqual([]);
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
    // `as WorkspaceRequestContext` / `as WorkspaceScope` on an object literal would let a context in without its scope.
    const casts = SOURCES.filter(({ code }) => /\}\s*as\s+(?:WorkspaceRequestContext|WorkspaceScope)\b/.test(code)).map(({ file }) => file);
    expect(casts).toEqual([]);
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

it('no route or page reaches a job function that builds a job scope', () => {
    // A job module may share a file with request-side code (stress-tests.ts, bible-facts.ts); what no request may reach
    // is the job FUNCTION. So no module reachable from `src/app/**`, other than the job's own file, names one.
    const reach = reachFrom(repoFiles({ under: 'src/app', extensions: ['.ts', '.tsx'] }));
    const reached = [...reach.reached.keys()].map((k) => ({ key: k, file: repoRelative(k) }));
    expect(reached.some(({ file }) => file === 'src/app-layer/usecases/bible-elements.ts')).toBe(true); // the walk is real
    const named: string[] = [];
    for (const [file, fns] of Object.entries(JOB_SCOPE_CALLERS)) {
        for (const fn of fns) {
            const re = new RegExp(`\\b${fn}\\b`);
            for (const r of reached) if (r.file !== file && re.test(codeOf(fs.readFileSync(r.key, 'utf8')))) named.push(`${fn}: ${reach.via(r.key)}`);
        }
    }
    expect(named).toEqual([]);
});
