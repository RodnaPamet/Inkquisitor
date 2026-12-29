/**
 * The grounding rules' version moves with the rules (D104, 2026-12-29).
 *
 * Every record whose grader reaches grounding is graded through the shared grounding test and the polarity check
 * beside it, and a record pins its prompt's and its set's hashes, not the grader's. So an edit to the grounding modules
 * can move a committed record's verdict while every hash the record pins stays put, and nothing would say so. This test
 * hashes the files whose content decides a grounding verdict and fails when they change without the version. When it
 * fails: bump `GROUNDING_RULES_VERSION` (`src/lib/interview/grounding-version.ts`), add the new hash under the new name
 * in `RECORDED` (the old entries stay: they are the history), and run `npm run records:regrade` over every committed
 * record, at the previous commit and with the change, saying in the pull request which verdicts and figures moved.
 *
 * ANY change to a grader calls for that re-grade before and after, these files or not (a validator a grader replays):
 * at the previous commit, `git worktree add <dir> <commit>`, link `node_modules` into it, and run the script from
 * there. The script exits 0 even when a record fails to mount, unless `--strict` (exit 1 then); read its lines, not
 * its exit code. A version never released (nothing merged names it) is re-recorded in place rather than bumped.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { bundledSpecifiers, resolveSpecifier } from '../../helpers/client-import-graph';
import { GROUNDING_RULES_VERSION } from '@/lib/interview/grounding-version';

/**
 * The files whose content decides a grounding verdict: the grounding test with its normalisation, tokeniser and
 * stemmer, the irregular verb fold, and the polarity check every validator runs beside it. The closure test below
 * holds this list to the import graph, so a module they come to import is hashed too.
 */
const RULE_FILES = ['src/lib/interview/text.ts', 'src/lib/interview/irregular-verbs.ts', 'src/lib/text/negation.ts'] as const;
const ROOT = path.join(__dirname, '../../..');

/** Each version and the hash of the rule files it names. */
const RECORDED: Readonly<Record<string, string>> = {
    // D103, D104: the irregular verb fold, read by grounding and by the polarity check; with D105's polarityFlippedByFold
    // beside them, its newly-grounded rule (groundedOnlyThroughFold, held to polarityKept and to the sentence-level rule)
    // and the per-word rule both functions apply (re-recorded in place: grounding-1 was never released).
    'grounding-1': 'sha256:4218f81cbcf07e8e33e75e26543e9387829765a2982960c47421b184187b5f45',
};

function rulesHash(): string {
    const h = createHash('sha256');
    for (const f of RULE_FILES) {
        h.update(`${f}\0`);
        h.update(readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'));
        h.update('\0');
    }
    return `sha256:${h.digest('hex')}`;
}

it('the grounding rule files hash to what the current version records (else bump GROUNDING_RULES_VERSION, record the hash, re-grade every record)', () => {
    expect(GROUNDING_RULES_VERSION).toMatch(/^grounding-[1-9]\d*$/);
    expect({ version: GROUNDING_RULES_VERSION, hash: rulesHash() }).toEqual({ version: GROUNDING_RULES_VERSION, hash: RECORDED[GROUNDING_RULES_VERSION] });
});

it('versions only move forward: grounding-1 to the current one, each recorded once, and none past it', () => {
    const current = Number(GROUNDING_RULES_VERSION.slice('grounding-'.length));
    expect(Object.keys(RECORDED)).toEqual(Array.from({ length: current }, (_, i) => `grounding-${i + 1}`));
    expect(new Set(Object.values(RECORDED)).size).toBe(Object.keys(RECORDED).length);
});

/**
 * The source files `file` brings in at run time, by the import graph's one reading (`bundledSpecifiers`: every
 * import, re-export, `import()` and `require()` the bundlers follow, type-only ones aside) and its one resolution
 * (`resolveSpecifier`: `@/`, relative, `./x.js` for `./x.ts`, a bare `src/…`), as the fold-reach guard resolves them.
 * A package (a specifier that resolves to no repository file) is left out: it is pinned by the lock, not by this hash.
 */
function importsOf(file: string): string[] {
    const abs = path.join(ROOT, file);
    const out: string[] = [];
    for (const spec of bundledSpecifiers(readFileSync(abs, 'utf8'), abs)) {
        const found = resolveSpecifier(spec, abs);
        if (found) out.push(path.relative(ROOT, found).split(path.sep).join('/'));
    }
    return out;
}

it('the hashed files are exactly the grounding modules and everything they import (a new import cannot move a verdict unseen)', () => {
    const seen = new Set<string>();
    const queue: string[] = [...RULE_FILES];
    while (queue.length > 0) {
        const f = queue.pop()!;
        if (seen.has(f)) continue;
        seen.add(f);
        queue.push(...importsOf(f));
    }
    expect([...seen].sort()).toEqual([...RULE_FILES].sort());
});

it('the version file is not hashed: changing the name is not a rule change', () => {
    expect(RULE_FILES).not.toContain('src/lib/interview/grounding-version.ts');
});
