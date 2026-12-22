/**
 * `.claude/worktrees/<id>/` holds full checkouts of this repository (issue #103). Jest must leave the root's
 * `.claude/` out, and must still find every test when it runs INSIDE such a checkout, where every path holds
 * `/.claude/`: an unanchored pattern made `npm test` there run nothing and report success. Patterns are compiled
 * as Jest compiles them: `<rootDir>` replaced by the root directory, then a RegExp.
 */
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const config = require(path.join(ROOT, 'jest.config.js')) as { projects: { displayName: string; testPathIgnorePatterns?: string[]; modulePathIgnorePatterns?: string[] }[] };

const ignored = (patterns: string[], rootDir: string, file: string) => patterns.some((p) => new RegExp(p.replace('<rootDir>', rootDir)).test(file));

describe('jest.config.js and .claude/ (#103)', () => {
    const WORKTREE = path.join(ROOT, '.claude', 'worktrees', 'abc123');

    it.each(config.projects.map((p) => [p.displayName, p] as const))('%s: ignores the root\'s .claude/, and nothing inside a worktree for being in one', (_name, project) => {
        for (const key of ['testPathIgnorePatterns', 'modulePathIgnorePatterns'] as const) {
            const patterns = project[key] ?? [];
            // from the repository root: the worktrees' copies are not this checkout's tests or modules
            expect(ignored(patterns, ROOT, path.join(WORKTREE, 'tests/unit/a.test.ts'))).toBe(true);
            expect(ignored(patterns, ROOT, path.join(ROOT, 'tests/unit/a.test.ts'))).toBe(false);
            // run inside the worktree: its own tests are found, a worktree of its own is still left out
            expect(ignored(patterns, WORKTREE, path.join(WORKTREE, 'tests/unit/a.test.ts'))).toBe(false);
            expect(ignored(patterns, WORKTREE, path.join(WORKTREE, 'src/components/ui/hooks/__tests__/a.test.ts'))).toBe(false);
            expect(ignored(patterns, WORKTREE, path.join(WORKTREE, '.claude/worktrees/def/tests/unit/a.test.ts'))).toBe(true);
            // no unanchored `.claude` pattern of any spelling
            for (const p of patterns) if (p.includes('.claude')) expect(p.startsWith('<rootDir>/')).toBe(true);
        }
    });

    it('the source scans leave .claude/ out too: git ignores it, and they read their population from git', () => {
        const out = execFileSync('git', ['check-ignore', '--no-index', '-v', '.claude/worktrees/abc123/tests/unit/a.test.ts'], { cwd: ROOT, encoding: 'utf8' });
        expect(out).toMatch(/^\.gitignore:\d+:\.claude\/\*\t/);
    });

    it('but the skills are source: git keeps .claude/skills/ while it ignores the rest of .claude/', () => {
        const kept = (p: string) => {
            try {
                execFileSync('git', ['check-ignore', '--no-index', '-q', p], { cwd: ROOT });
                return false;
            } catch {
                return true;
            }
        };
        expect(kept('.claude/skills/steward/SKILL.md')).toBe(true);
        expect(kept('.claude/worktrees/abc123/.claude/skills/steward/SKILL.md')).toBe(false);
        expect(kept('.claude/settings.local.json')).toBe(false);
    });
});
