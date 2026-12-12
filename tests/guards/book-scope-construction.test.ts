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
 *   - `systemBookScope(` is called only where a context acts for no person, each with its one reason.
 */
import fs from 'node:fs';
import { repoFiles, repoRelative } from '../helpers/repo-files';
import { codeOf } from '../helpers/source-blocks';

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
