/**
 * The prose checks' rule version moves with the rules (Phase 5.2, D34).
 *
 * A scene's stored check names the `PROSE_RULES_VERSION` it ran under; a check
 * from an older version reads OUTDATED and the editor asks for it again. So a
 * change to what the rules find that leaves the version where it was would
 * leave every stored check standing. This test hashes the files that decide a
 * finding — the engine and everything it imports, and the exact versions of
 * the MIT packages that run rules (retext and its plugins, write-good) — and
 * fails when they change without the version: bump `PROSE_RULES_VERSION` by one
 * and add the new hash under it in `RECORDED` (the old entries stay: they are
 * the history).
 *
 * The rules' DATA is not in those packages but in what they depend on through
 * caret ranges, fixed only by package-lock.json: write-good's wordy, cliché and
 * weasel lists (too-wordy, no-cliches, weasel-words), retext-profanities' cuss,
 * the sentence splitter (parse-english), and the scene reader's HTML parser
 * (htmlparser2). So every package a rule file imports is followed through the
 * lockfile, as Node resolves it, and the whole closure's resolved versions and
 * integrities are recorded per version in `RECORDED_CLOSURE` (audit A-101): a
 * lockfile-only move (`npm update`, Dependabot) fails here until the version is
 * bumped and both hashes are recorded under it.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveSpecifier } from '../../helpers/client-import-graph';
import { PROSE_RULES_VERSION } from '@/lib/prose-checks/vocabulary';

const ROOT = path.join(__dirname, '../../..');
const ENTRY_POINTS = ['src/lib/prose-checks/engine.ts', 'src/lib/prose-checks/baseline.ts'];
/** The packages whose code runs a rule: their pinned versions are part of the hash. */
const RULE_PACKAGES = ['retext', 'retext-english', 'retext-equality', 'retext-profanities', 'retext-repeated-words', 'write-good'];

/**
 * The packages a rule file imports that decide no finding, each with why: everything else a rule file imports is part
 * of the closure.
 */
const NOT_RULE_PACKAGES: Readonly<Record<string, string>> = {
    zod: 'validates stored rows and wire shapes; no finding is computed by it',
};

/**
 * Each version and the hash of the package closure it runs on (`closureHash`). Recorded from version 4, whose
 * closure in the lockfile of the commit that recorded it (4ae54ebe) is exactly this one, versions and integrities.
 */
const RECORDED_CLOSURE: Readonly<Record<number, string>> = {
    4: 'sha256:8921529bad54babae51f07ada3605611e8658a461acfa7799d61d6664d97effb',
    // main's domutils advisory fix moved htmlparser2's domutils, dom-serializer and entities; no rule file changed.
    5: 'sha256:973fc89e15c95b2f75cfca6eb5815fd9e8dd0b240be66c2bbcb7f5bb7526fa7c',
};

/** Each version and the hash it records. */
const RECORDED: Readonly<Record<number, string>> = {
    1: 'sha256:8548ac1bb734cade981fc4520536eb3d9581a759da02b3e5306043cc721159fc',
    // 5.H-b: the retune over the usefulness sample (roadmap 5.H item 3; issue #73 items 1, 4, 6).
    2: 'sha256:f3d92f19b729f3f22fb53d10b264f0b9d7417f4213e1c503dbac358447f2e206',
    // The 5.H-b review: the elided-word speech opening, the auxiliary's infinitive, the opt-in rules (held-out usefulness).
    3: 'sha256:33dee81219b17c65a0ff5e41be4eba30846697fd6a6b91dc5bdc7242ad94c0e4',
    // 6.H-a (#83): a cut check keeps what it found before its split and names the next batch.
    4: 'sha256:834b3851cf671ccab9e58ba8bfc91c85fd8ec437a6a30ef27588fc6eeb16b1d3',
    // The lockfile moved htmlparser2's dependencies (RECORDED_CLOSURE); no rule changed but the version's own comment.
    5: 'sha256:7bc9e677f9bdb7f16ccd162dbc7581a65e52e7e3811c1f2a0fb97e0f8fbf03d1',
};

/** The source files `file` imports at run time (relative or `@/`), resolved to repository paths. */
function importsOf(file: string): string[] {
    const src = readFileSync(path.join(ROOT, file), 'utf8');
    const out: string[] = [];
    for (const m of src.matchAll(/^(?:import|export)\s+(?!type\b)[^'";]*?from\s+'([^']+)'/gm)) {
        // the import graph's one resolution, so `./x.js` and a bare baseUrl path name their module here too (final review, tests-2)
        const found = resolveSpecifier(m[1], path.join(ROOT, file));
        if (found) out.push(path.relative(ROOT, found).split(path.sep).join('/'));
    }
    return out;
}

/** The engine's import closure, sorted. */
export function ruleFiles(): string[] {
    const seen = new Set<string>();
    const queue = [...ENTRY_POINTS];
    while (queue.length > 0) {
        const f = queue.pop()!;
        if (seen.has(f)) continue;
        seen.add(f);
        queue.push(...importsOf(f));
    }
    return [...seen].sort();
}

/** The bare packages the rule files import (never a Node built-in), less those that decide no finding. */
export function rulePackageRoots(): string[] {
    const roots = new Set<string>();
    for (const f of ruleFiles()) {
        const src = readFileSync(path.join(ROOT, f), 'utf8');
        for (const m of src.matchAll(/^(?:import|export)\s+(?!type\b)[^'";]*?from\s+'([^'.@][^']*|@[^/']+\/[^']+)'/gm)) {
            const spec = m[1];
            if (spec.startsWith('node:') || spec.startsWith('@/')) continue;
            const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
            if (!(name in NOT_RULE_PACKAGES)) roots.add(name);
        }
    }
    return [...roots].sort();
}

interface LockPackage {
    version?: string;
    integrity?: string;
    dependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
}

/**
 * Every package the roots reach in package-lock.json, as Node resolves a dependency (the nearest `node_modules` up the
 * tree), by its lock key, with its resolved version and integrity. A dependency the lock does not hold fails: the walk
 * must not stop short silently.
 */
export function ruleClosure(roots: readonly string[] = rulePackageRoots()): Map<string, string> {
    const lock = JSON.parse(readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')) as { packages: Record<string, LockPackage> };
    const resolve = (from: string, name: string): string | null => {
        for (let base = from; ; ) {
            const key = `${base ? `${base}/` : ''}node_modules/${name}`;
            if (lock.packages[key]) return key;
            if (!base) return null;
            const i = base.lastIndexOf('/node_modules/');
            base = i < 0 ? '' : base.slice(0, i);
        }
    };
    const seen = new Map<string, string>();
    const queue = roots.map((r) => {
        const key = resolve('', r);
        if (!key) throw new Error(`package-lock.json holds no ${r}`);
        return key;
    });
    while (queue.length > 0) {
        const key = queue.pop()!;
        if (seen.has(key)) continue;
        const entry = lock.packages[key];
        seen.set(key, `${entry.version}\0${entry.integrity}`);
        for (const [name, optional] of [...Object.keys(entry.dependencies ?? {}).map((n) => [n, false] as const), ...Object.keys(entry.optionalDependencies ?? {}).map((n) => [n, true] as const)]) {
            const dep = resolve(key, name);
            if (dep) queue.push(dep);
            else if (!optional) throw new Error(`package-lock.json cannot resolve ${name} for ${key}`);
        }
    }
    return seen;
}

function closureHash(): string {
    const h = createHash('sha256');
    for (const [key, pin] of [...ruleClosure()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) h.update(`${key}\0${pin}\0`);
    return `sha256:${h.digest('hex')}`;
}

function rulesHash(): string {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    const h = createHash('sha256');
    for (const f of ruleFiles()) {
        // The version line itself is not a rule change.
        const text = readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n').replace(/^export const PROSE_RULES_VERSION = \d+;$/m, '');
        h.update(`${f}\0${text}\0`);
    }
    for (const p of RULE_PACKAGES) h.update(`${p}@${pkg.dependencies[p]}\0`);
    return `sha256:${h.digest('hex')}`;
}

it('the rule packages are pinned to exact versions (a range would move the rules unseen)', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    for (const p of RULE_PACKAGES) expect(pkg.dependencies[p]).toMatch(/^\d+\.\d+\.\d+$/);
});

it('the hashed files are the engine’s closure, and it holds every rule module', () => {
    const files = ruleFiles();
    expect(files).toEqual(expect.arrayContaining(['src/lib/prose-checks/rules/original.ts', 'src/lib/prose-checks/rules/ported.ts', 'src/lib/prose-checks/dialogue.ts', 'src/lib/prose-checks/vocabulary.ts']));
});

it('the rule files hash to what the current version records (else bump PROSE_RULES_VERSION and record the hash)', () => {
    expect(Number.isInteger(PROSE_RULES_VERSION) && PROSE_RULES_VERSION >= 1).toBe(true);
    expect({ version: PROSE_RULES_VERSION, hash: rulesHash() }).toEqual({ version: PROSE_RULES_VERSION, hash: RECORDED[PROSE_RULES_VERSION] });
});

it('versions only move forward: every recorded version up to the current one, and none past it', () => {
    const versions = Object.keys(RECORDED).map(Number).sort((a, b) => a - b);
    expect(versions).toEqual(Array.from({ length: PROSE_RULES_VERSION }, (_, i) => i + 1));
    const closures = Object.keys(RECORDED_CLOSURE).map(Number).sort((a, b) => a - b);
    expect(closures).toEqual(Array.from({ length: PROSE_RULES_VERSION - 3 }, (_, i) => i + 4));
});

it('the packages the rules run on resolve, in the lockfile, to what the current version records (A-101)', () => {
    // The closure holds the rule packages, and the data and parsers they lean on (a walk that stopped short would hold less).
    const roots = rulePackageRoots();
    expect(roots).toEqual(expect.arrayContaining(['htmlparser2', 'retext', 'retext-english', 'retext-profanities', 'write-good']));
    const names = new Set([...ruleClosure().keys()].map((k) => k.slice(k.lastIndexOf('node_modules/') + 'node_modules/'.length)));
    for (const data of ['too-wordy', 'no-cliches', 'weasel-words', 'cuss', 'parse-english']) expect([data, names.has(data)]).toEqual([data, true]);
    expect({ version: PROSE_RULES_VERSION, closure: closureHash() }).toEqual({ version: PROSE_RULES_VERSION, closure: RECORDED_CLOSURE[PROSE_RULES_VERSION] });
});
