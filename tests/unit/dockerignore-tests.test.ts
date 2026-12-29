/**
 * No test file reaches the Docker build context. `next build` inside the image
 * type-checks every file tsconfig.json includes, and test files import
 * tests/helpers, which .dockerignore leaves out: one co-located test in the
 * context fails the image build (0.H, eslint-rules/__tests__). The population
 * is git's.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { repoRelativeFiles, REPO_ROOT } from '../helpers/repo-files';

function dockerignoreLines(): string[] {
    return fs
        .readFileSync(path.join(REPO_ROOT, '.dockerignore'), 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#') && !l.startsWith('!'));
}

/** The directory patterns .dockerignore excludes (lines ending in `/`). */
function excludedDirs(): { anywhere: boolean; dir: string }[] {
    return dockerignoreLines()
        .filter((l) => l.endsWith('/'))
        .map((l) => (l.startsWith('**/') ? { anywhere: true, dir: l.slice(3, -1) } : { anywhere: false, dir: l.replace(/^\//, '').slice(0, -1) }));
}

/**
 * The file patterns .dockerignore excludes (lines not ending in `/`), each as a matcher over a repository path:
 * `*` and `?` stay within one path segment, a leading `**\/` matches in any directory, and a pattern with no `/`
 * matches at the root, as Docker reads it.
 */
function excludedFilePatterns(): RegExp[] {
    return dockerignoreLines()
        .filter((l) => !l.endsWith('/'))
        .map((l) => {
            const anywhere = l.startsWith('**/');
            const body = (anywhere ? l.slice(3) : l.replace(/^\//, ''))
                .split('')
                .map((c) => (c === '*' ? '[^/]*' : c === '?' ? '[^/]' : c.replace(/[.+^${}()|[\]\\]/g, '\\$&')))
                .join('');
            return new RegExp(`^${anywhere ? '(?:.*/)?' : ''}${body}$`);
        });
}

function excluded(file: string, dirs: ReturnType<typeof excludedDirs>): boolean {
    const parts = file.split('/');
    return dirs.some(({ anywhere, dir }) =>
        anywhere ? parts.slice(0, -1).includes(dir) : file === dir || file.startsWith(`${dir}/`),
    );
}

it('every test file is outside the Docker build context', () => {
    const dirs = excludedDirs();
    const tests = repoRelativeFiles().filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f));
    expect(tests.length).toBeGreaterThan(50);
    expect(tests.filter((f) => !excluded(f, dirs))).toEqual([]);
});

/** A module specifier that reaches the repository's tests/ folder, relative from `file` or through the `@/` alias. */
function reachesTests(file: string, specifier: string): boolean {
    if (specifier.startsWith('@/')) return path.posix.normalize(`src/${specifier.slice(2)}`).startsWith('tests/');
    if (!specifier.startsWith('.')) return false;
    return path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)).startsWith('tests/');
}

it('no TypeScript file left in the Docker build context imports from tests/ (6.H-b: scripts/export-goldens.ts)', () => {
    const dirs = excludedDirs();
    const patterns = excludedFilePatterns();
    const kept = repoRelativeFiles().filter((f) => /\.(ts|tsx|mts|cts)$/.test(f) && !excluded(f, dirs) && !patterns.some((p) => p.test(f)));
    expect(kept.length).toBeGreaterThan(100);
    const offenders: string[] = [];
    for (const file of kept) {
        const source = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
        for (const m of source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
            if (reachesTests(file, m[1])) offenders.push(`${file} -> ${m[1]}`);
        }
    }
    expect(offenders).toEqual([]);
});

it('the import check sees a relative and an aliased path into tests/', () => {
    expect(reachesTests('scripts/x.ts', '../tests/helpers/y')).toBe(true);
    expect(reachesTests('src/lib/a/b.ts', '../../../tests/helpers/y')).toBe(true);
    expect(reachesTests('src/lib/a.ts', '@/lib/b')).toBe(false);
    expect(reachesTests('scripts/x.ts', './lib/y')).toBe(false);
    expect(reachesTests('scripts/x.ts', 'node:fs')).toBe(false);
});

it('the file-pattern matcher reads a name, a glob and an any-directory glob', () => {
    const names = excludedFilePatterns();
    expect(names.some((p) => p.test('scripts/export-goldens.ts'))).toBe(true);
    expect(names.some((p) => p.test('playwright.config.ts'))).toBe(true);
    expect(names.some((p) => p.test('scripts/evaluate-packs.ts'))).toBe(false);
});

it('leaves the desktop application and the bridges out of the context, and the server’s type check (Phase 10.1, D68)', () => {
    const dirs = excludedDirs();
    for (const file of ['desktop/x.ts', 'desktop/src/main.ts', 'bridges/blender/inkquisitor/__init__.py']) expect([file, excluded(file, dirs)]).toEqual([file, true]);
    expect(excluded('src/lib/desktop/x.ts', dirs)).toBe(false);
    const { config, error } = ts.readConfigFile(path.join(REPO_ROOT, 'tsconfig.json'), (f) => fs.readFileSync(f, 'utf8'));
    expect(error).toBeUndefined();
    expect((config as { exclude: string[] }).exclude).toContain('desktop');
});

it('leaves the CI scanner’s databases out: the exporter’s image is built after the first scan, in the same workspace (Phase 10.1)', () => {
    // trivy-action keeps its cache at `<workspace>/.cache/trivy` unless a step says otherwise
    const ci = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toContain('uses: aquasecurity/trivy-action@');
    expect(ci).not.toMatch(/^\s*cache-dir:/m);
    expect(excluded('.cache/trivy/db/trivy.db', excludedDirs())).toBe(true);
});

it('the matcher reads both pattern kinds', () => {
    const dirs = [{ anywhere: false, dir: 'tests' }, { anywhere: true, dir: '__tests__' }];
    expect(excluded('tests/unit/x.test.ts', dirs)).toBe(true);
    expect(excluded('eslint-rules/__tests__/x.test.ts', dirs)).toBe(true);
    expect(excluded('src/lib/x.test.ts', dirs)).toBe(false);
});
