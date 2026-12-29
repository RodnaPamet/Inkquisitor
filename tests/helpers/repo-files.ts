/**
 * The repo's file population, as **git** defines it.
 *
 * Lifted from inflect-compliance (see docs/carve-manifest.md); the history
 * below is that repository's, kept because it is the reason for the design.
 *
 * WHY THIS EXISTS
 * ───────────────
 * Source-scanning guards walk the tree with `fs.readdirSync` and decide what
 * to skip from a hand-written array — usually `['node_modules', '.next']`.
 * That array is a hand-maintained denominator, and nothing checks it against
 * reality. It drifted:
 *
 *   - `.claude/` has been in `.gitignore` since the repo adopted Claude Code,
 *     and `.claude/worktrees/<id>/` holds a FULL checkout of the repo. A walk
 *     that does not skip it reads the guard's own copy of itself and reports
 *     it as a violation:
 *
 *         2 file(s) read the legacy prisma/schema.prisma path directly:
 *           - .claude/worktrees/<id>/tests/guardrails/prisma-schema-folder-coverage.test.ts
 *           - .claude/worktrees/<id>/tests/helpers/prisma-schema.ts
 *
 *     Both are copies of files that are fine in the real tree.
 *
 *   - CI has no worktrees, so the failure is GREEN there and red only for
 *     whoever uses them. That is the worst place for a failure to live: it
 *     costs a local hour and never appears where anyone would fix it.
 *
 *   - The lists also disagree with each other. Across the 212 tree-walking
 *     files under `tests/guards` + `tests/guardrails` there are five distinct
 *     skip-list shapes (none / `node_modules` / `node_modules,.next` /
 *     `node_modules,.next,dist` / `build`). Divergence is the tell: nobody is
 *     maintaining them, they are copy-paste sediment.
 *
 * Asking git removes the denominator entirely. `git ls-files -co
 * --exclude-standard` is exactly "every file git considers part of this
 * repo": tracked files PLUS untracked files that are not ignored. Ignored
 * trees — `node_modules/`, `.next/`, `.claude/`, `dist/`,
 * every future addition to `.gitignore` — fall out for free, and a brand-new
 * file a contributor has not `git add`-ed yet is still scanned, so a guard
 * cannot go green locally on work CI would fail.
 *
 * PRACTICALITY. Measured on inflect-compliance: 5,991 paths in 93 ms, once per Jest
 * worker process (the result is cached at module scope). A `fs` walk of the
 * same tree is not meaningfully cheaper — it has to stat every entry it then
 * throws away.
 *
 * FAILURE MODE ON PURPOSE. If git is unavailable, or the directory is not a
 * work tree, this THROWS rather than falling back to a hand-written skip
 * list. A silent fallback would restore the exact failure this module exists
 * to remove — a guard quietly scanning a different population than the one it
 * claims to. Every environment that runs these tests has git: CI uses
 * `actions/checkout`, which leaves a real work tree behind.
 */
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';

/** Absolute path of the repo (or linked worktree) these tests belong to. */
export const REPO_ROOT = path.resolve(__dirname, '../..');

let cachedRelPaths: readonly string[] | null = null;

/**
 * Ask git for the file list of ONE work tree. Uncached, and parameterised on
 * `cwd` so a contract test can prove the ignore semantics against a
 * throwaway repo instead of planting files in this one (inflect-compliance's
 * source-scan-population guardrail does; Phase 0.4 lifts it) — a transient file
 * inside the real tree is visible to every other suite running in parallel,
 * and shows up there as an ENOENT between "listed" and "read".
 */
export function listGitFiles(cwd: string): string[] {
    let stdout: string;
    try {
        stdout = execFileSync(
            'git',
            [
                'ls-files',
                '--cached', // tracked
                '--others', // …plus untracked
                '--exclude-standard', // …minus everything .gitignore excludes
                '-z',
            ],
            {
                cwd,
                encoding: 'utf-8',
                // The default 1 MB buffer holds tens of thousands of paths,
                // but a generated tree
                // could push past it and a truncated list is a silently
                // shrunken denominator — the thing this module exists to
                // prevent. Give it room it will never need.
                maxBuffer: 64 * 1024 * 1024,
                stdio: ['ignore', 'pipe', 'pipe'],
            },
        );
    } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        throw new Error(
            `repo-files: could not ask git for the file list at ${cwd}.\n` +
                `${detail}\n\n` +
                'This helper deliberately has no fallback: a hand-written skip list is the ' +
                'failure it exists to remove. Run these tests from a real git work tree ' +
                '(CI uses actions/checkout, which leaves one).',
        );
    }

    // A tracked file deleted from the work tree (and not yet staged) is still
    // in the index, so `--cached` lists it, and every guard that reads it
    // fails on ENOENT. It is not part of the tree being tested: drop it.
    const deleted = new Set(
        execFileSync('git', ['ls-files', '--deleted', '-z'], {
            cwd,
            encoding: 'utf-8',
            maxBuffer: 64 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'pipe'],
        })
            .split('\0')
            .filter(Boolean),
    );
    return stdout
        .split('\0')
        .filter((f) => f && !deleted.has(f))
        .sort();
}

/**
 * Repo-relative POSIX paths of every file git considers part of the repo.
 *
 * Tracked + untracked-but-not-ignored, i.e. what a `git status` would be
 * willing to talk about. Sorted, so callers that build error messages from
 * it get stable output.
 */
export function repoRelativeFiles(): readonly string[] {
    if (cachedRelPaths !== null) return cachedRelPaths;
    cachedRelPaths = listGitFiles(REPO_ROOT);
    return cachedRelPaths;
}

export interface RepoFilesOptions {
    /**
     * Restrict to one subtree, as a repo-relative path (`'src'`,
     * `'src/app/api'`). Matching is on path SEGMENTS, so `'src/app'` never
     * matches `src/app-layer/…`.
     */
    under?: string;
    /**
     * Restrict to these extensions, leading dot included (`['.ts', '.tsx']`).
     */
    extensions?: readonly string[];
}

/**
 * Absolute paths of the repo's files, optionally narrowed to a subtree
 * and/or a set of extensions.
 *
 * The replacement for a hand-rolled `walk(dir)` that skipped
 * `node_modules` / `.next`. Prefer this in any guard that scans source
 * text.
 */
export function repoFiles(opts: RepoFilesOptions = {}): string[] {
    const { under, extensions } = opts;
    const prefix = under ? under.replace(/\\/g, '/').replace(/\/+$/, '') + '/' : null;

    return repoRelativeFiles()
        .filter((rel) => (prefix === null ? true : rel.startsWith(prefix)))
        .filter((rel) =>
            extensions === undefined
                ? true
                : extensions.some((ext) => rel.endsWith(ext)),
        )
        .map((rel) => path.join(REPO_ROOT, rel));
}

/** Repo-relative POSIX form of an absolute path, for error messages. */
export function repoRelative(absPath: string): string {
    return path.relative(REPO_ROOT, absPath).replace(/\\/g, '/');
}

/** The extensions of a module tsc, a bundler or Node reads as CODE (`allowJs`; `.mts` / `.cts` under esbuild and tsx). */
export const CODE_MODULE_EXTENSIONS: readonly string[] = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

/** Whether a path names a code module: one of `CODE_MODULE_EXTENSIONS` (any case), and not a declaration file. */
export const isCodeModule = (file: string): boolean => CODE_MODULE_EXTENSIONS.some((ext) => file.toLowerCase().endsWith(ext)) && !/\.d\.[cm]?ts$/i.test(file);

/**
 * Absolute paths of every code module git lists, in EVERY tree of the repository (src/, scripts/, packages/,
 * eslint-rules/, site/, the root's configurations), whatever its code extension; a declaration file (`.d.ts`) is no
 * module of code. With `{ tests: false }`, the modules under tests/ and __mocks__/ are left out. `files` (repository
 * paths) is git's population unless a test hands it another.
 *
 * The population for a guard that asks which modules hold something (a model call, a writer taken), since the
 * bundlers follow a relative import into any tree (repair review of fs: a `.mts` model module under src/, and a
 * `scripts/` module re-exporting into a route, were invisible to populations of src/'s `.ts` / `.tsx` alone).
 */
export function codeModuleFiles(opts: { tests?: boolean } = {}, files: readonly string[] = repoRelativeFiles()): string[] {
    const tests = opts.tests ?? true;
    return files
        .filter((rel) => isCodeModule(rel))
        .filter((rel) => tests || !/^(?:tests|__mocks__)\//.test(rel))
        .map((rel) => path.join(REPO_ROOT, rel));
}

/**
 * THE FOLDERS WHOSE CODE IS THE PRODUCT'S (Phase 10.1, D68): every tree that ships or runs beside the product, each with
 * what runs there. A guard that asks "does any code of ours do X?" reads all of them through `firstPartyFiles`, so a new
 * tree is read by every such guard the day its first file lands, never once each guard has been told. A root git lists no
 * file under yet (`desktop/`, `bridges/`) is simply empty.
 */
export const FIRST_PARTY_ROOTS: Readonly<Record<string, string>> = {
    src: 'the web application and the worker\'s code: routes, usecases, components and the shared libraries',
    'packages/ui/src': 'the product-neutral primitives the web application bundles into the browser',
    scripts: 'the worker\'s and exporter\'s entry points, the operator\'s scripts and the build tools',
    desktop: 'the desktop application\'s Electron processes, on the author\'s own computer (Phase 10 on)',
    bridges: 'the add-ons that run inside Blender, Unreal, Unity and Maya, each under its own licence (Phase 14 on)',
};

/** What a top-level folder outside the first-party roots holds: test code, tooling with checks of its own, or no code. */
export type ExcusedFolderKind = 'TESTS' | 'TOOLING' | 'NO_CODE';

/**
 * Every other top-level folder git lists, with why the first-party guards do not read it. `NO_CODE` is held: a code file
 * landing in such a folder, outside a first-party root, fails `tests/guards/code-roots.test.ts`, and so does a top-level
 * folder in neither list. A folder that gains code is moved to `FIRST_PARTY_ROOTS`, or to a kind whose reason is true.
 */
export const CODE_FREE_OR_EXCUSED: Readonly<Record<string, { kind: ExcusedFolderKind; reason: string }>> = {
    tests: { kind: 'TESTS', reason: 'test code: suites, helpers and fixtures, which never ship' },
    __mocks__: { kind: 'TESTS', reason: 'Jest\'s manual mocks: test code' },
    'eslint-rules': { kind: 'TOOLING', reason: 'the lint plugin: it runs in the Lint check, with a RuleTester suite for each rule' },
    site: { kind: 'TOOLING', reason: 'the help site: an install and a workflow of its own, publishing docs/user/ alone' },
    release: { kind: 'TOOLING', reason: 'the release tooling: an install of its own, run by release.yml alone' },
    deploy: { kind: 'TOOLING', reason: 'shell scripts and service files run on the host, held by shellcheck and tests/unit/deploy/' },
    '.zap': { kind: 'TOOLING', reason: 'the nightly scan\'s own hooks and gate, run by dast.yml on a runner\'s loopback and held by tests/unit/dast-workflow.test.ts' },
    packages: { kind: 'NO_CODE', reason: 'packages/ui/src is a first-party root; what lies beside it is a manifest and its settings' },
    '.claude': { kind: 'NO_CODE', reason: 'the working agreements as skills, in Markdown' },
    '.github': { kind: 'NO_CODE', reason: 'workflow files, each held by its own test' },
    '.husky': { kind: 'NO_CODE', reason: 'the pre-commit hook, which calls scripts/' },
    assets: { kind: 'NO_CODE', reason: 'the book fonts the exports embed' },
    docs: { kind: 'NO_CODE', reason: 'documentation' },
    fonts: { kind: 'NO_CODE', reason: 'the bible PDF\'s embedded font' },
    messages: { kind: 'NO_CODE', reason: 'the message catalogue' },
    prisma: { kind: 'NO_CODE', reason: 'the schema and its migrations: Prisma\'s language and SQL, and one shell script the compose stack runs' },
    public: { kind: 'NO_CODE', reason: 'static files served as they are' },
};

/** The bridges' languages (Python, C#, C and C++), beside the code modules: what "holds no code" also refuses. */
export const BRIDGE_CODE_EXTENSIONS: readonly string[] = ['.py', '.pyi', '.pyw', '.cs', '.c', '.cc', '.cpp', '.cxx', '.h', '.hh', '.hpp', '.inl'];

/** Whether a path names code in any language the repository holds or will hold. */
export const isCodeFile = (file: string): boolean => isCodeModule(file) || BRIDGE_CODE_EXTENSIONS.some((ext) => file.toLowerCase().endsWith(ext));

/**
 * Absolute paths of the files git lists under every `FIRST_PARTY_ROOTS` folder, optionally of these extensions (any case).
 * THE population of a guard about the product's own code; never write `under: 'src'` for one. `files` (repository paths) is
 * git's population unless a test hands it another, which is how a planted file is proved to be read.
 */
export function firstPartyFiles(opts: { extensions?: readonly string[] } = {}, files: readonly string[] = repoRelativeFiles()): string[] {
    const roots = Object.keys(FIRST_PARTY_ROOTS).map((root) => `${root}/`);
    const { extensions } = opts;
    return files
        .filter((rel) => roots.some((root) => rel.startsWith(root)))
        .filter((rel) => extensions === undefined || extensions.some((ext) => rel.toLowerCase().endsWith(ext)))
        .map((rel) => path.join(REPO_ROOT, rel));
}

/** The first-party code modules (TypeScript and JavaScript, declaration files left out): most guards' population. */
export function firstPartyModules(files: readonly string[] = repoRelativeFiles()): string[] {
    return firstPartyFiles({ extensions: CODE_MODULE_EXTENSIONS }, files).filter((abs) => isCodeModule(abs));
}
