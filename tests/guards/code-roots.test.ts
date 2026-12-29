/**
 * EVERY FOLDER WITH CODE IS READ, OR SAYS WHY NOT (Phase 10.1, D68).
 *
 * The guards that hold the product's rules (one model client, one ledger, every read bounded, every encrypted field
 * sanitised) each listed the folders they read, `src/` and `scripts/`, so a folder that arrives later (`desktop/`,
 * `bridges/`) would have been read by none of them and every one would have stayed green. Now there is one list,
 * `FIRST_PARTY_ROOTS` in tests/helpers/repo-files.ts, and this file holds it from both ends:
 *
 *   1. every top-level folder git lists is a first-party root (or holds one) or is in `CODE_FREE_OR_EXCUSED` with a
 *      reason, and a folder said to hold no code holds none;
 *   2. the guards below read `firstPartyFiles` / `firstPartyModules`, and none names `src` or `scripts` as its whole
 *      population again.
 *
 * WHAT THIS GUARD DEFENDS AGAINST (owner decision 14, 2026-12-23): honest mistakes, a new folder nobody told the guards
 * about. A deliberate author, who could as well edit the list, is caught by review.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CODE_FREE_OR_EXCUSED, FIRST_PARTY_ROOTS, firstPartyFiles, firstPartyModules, isCodeFile, REPO_ROOT, repoRelative, repoRelativeFiles } from '../helpers/repo-files';
import { codeOf } from '../helpers/source-blocks';

const underRoot = (file: string): boolean => Object.keys(FIRST_PARTY_ROOTS).some((root) => file.startsWith(`${root}/`));

/** What is wrong with a file list: a top-level folder in neither list, and code in a folder said to hold none. */
function codeRootProblems(files: readonly string[]): string[] {
    const out: string[] = [];
    const folders = new Set(files.filter((f) => f.includes('/')).map((f) => f.slice(0, f.indexOf('/'))));
    for (const folder of [...folders].sort()) {
        if (!(folder in FIRST_PARTY_ROOTS) && !(folder in CODE_FREE_OR_EXCUSED)) out.push(`${folder}/: in neither FIRST_PARTY_ROOTS nor CODE_FREE_OR_EXCUSED`);
    }
    for (const file of files) {
        if (!file.includes('/') || underRoot(file) || !isCodeFile(file)) continue;
        if (CODE_FREE_OR_EXCUSED[file.slice(0, file.indexOf('/'))]?.kind === 'NO_CODE') out.push(`${file}: code in a folder excused as holding none`);
    }
    return out;
}

describe('every top-level folder is triaged', () => {
    it('git lists no folder in neither list, and no code in one said to hold none', () => {
        expect(codeRootProblems(repoRelativeFiles())).toEqual([]);
    });

    it('a new top-level folder with a code file fails, and so does code landing in a folder that held none', () => {
        expect(codeRootProblems([...repoRelativeFiles(), 'engine/run.ts'])).toEqual(['engine/: in neither FIRST_PARTY_ROOTS nor CODE_FREE_OR_EXCUSED']);
        expect(codeRootProblems(['docs/readme.md', 'docs/tools/make.mjs', 'packages/other/src/index.ts', 'packages/ui/src/index.ts', 'assets/build.py'])).toEqual([
            'docs/tools/make.mjs: code in a folder excused as holding none',
            'packages/other/src/index.ts: code in a folder excused as holding none',
            'assets/build.py: code in a folder excused as holding none',
        ]);
        // the desktop application and the bridges are roots already, so their first file needs no entry
        expect(codeRootProblems(['desktop/x.ts', 'bridges/blender/addon.py'])).toEqual([]);
    });

    it('no entry is stale, in both lists, or without its reason', () => {
        const files = repoRelativeFiles();
        const present = (folder: string) => files.some((f) => f.startsWith(`${folder}/`));
        expect(Object.keys(CODE_FREE_OR_EXCUSED).filter((folder) => !present(folder) || folder in FIRST_PARTY_ROOTS)).toEqual([]);
        for (const [folder, { reason }] of Object.entries(CODE_FREE_OR_EXCUSED)) expect([folder, reason.length > 10]).toEqual([folder, true]);
        for (const [root, runs] of Object.entries(FIRST_PARTY_ROOTS)) expect([root, runs.length > 10]).toEqual([root, true]);
        // the two folders that do not exist yet are the only roots with no file (the entry stays true when they land)
        expect(Object.keys(FIRST_PARTY_ROOTS).filter((root) => !present(root) && !['desktop', 'bridges'].includes(root))).toEqual([]);
    });
});

describe('firstPartyFiles', () => {
    const files = ['src/a.ts', 'src/a.css', 'src/types.d.ts', 'packages/ui/src/b.TSX', 'packages/ui/package.json', 'scripts/c.mjs', 'desktop/d.cts', 'bridges/blender/e.py', 'tests/f.ts', 'srcs/g.ts', 'next.config.mjs'];
    it('reads every root, by whole path segments, narrowed by extension in any case, and skips a root with no file', () => {
        expect(firstPartyFiles({}, files).map(repoRelative)).toEqual(files.slice(0, 4).concat(['scripts/c.mjs', 'desktop/d.cts', 'bridges/blender/e.py']));
        expect(firstPartyFiles({ extensions: ['.tsx', '.py'] }, files).map(repoRelative)).toEqual(['packages/ui/src/b.TSX', 'bridges/blender/e.py']);
        expect(firstPartyModules(files).map(repoRelative)).toEqual(['src/a.ts', 'packages/ui/src/b.TSX', 'scripts/c.mjs', 'desktop/d.cts']);
        expect(firstPartyFiles({}, ['src/a.ts']).map(repoRelative)).toEqual(['src/a.ts']);
    });
});

/** The guards about the product's own code, wherever it is. Each proves itself on a planted `desktop/` file. */
const FIRST_PARTY_GUARDS = [
    'book-scope-construction',
    'comments-stay-off-the-model-path',
    'encrypted-field-sanitiser-coverage',
    'evaluation-records-current',
    'find-many-bounded',
    'judge-stays-in-evals',
    'model-calls-pass-the-ledger',
    'model-provider-host-single-seam',
    'no-module-scope-timers',
    'no-tag-stripping-pattern',
    'schema-index-coverage',
];

/** A population of `src/` or `scripts/` alone, as these guards used to write it. */
const WHOLE_POPULATIONS: readonly RegExp[] = [
    /\bunder:\s*(['"`])(?:src|scripts)\/?\1/,
    /\/\^(?:\((?:\?:)?)?(?:src|scripts)(?:\|(?:src|scripts))*\)?\\\/\.\*/,
    /\.startsWith\(\s*(['"`])(?:src|scripts)\/\1\s*\)/,
];
const narrowPopulations = (source: string): string[] => WHOLE_POPULATIONS.flatMap((p) => p.exec(codeOf(source))?.[0] ?? []);

describe('the first-party guards read every root', () => {
    it.each(FIRST_PARTY_GUARDS)('%s takes its population from firstPartyFiles, never from src or scripts alone, and plants a desktop file', (name) => {
        const source = fs.readFileSync(path.join(REPO_ROOT, 'tests/guards', `${name}.test.ts`), 'utf8');
        expect(codeOf(source)).toMatch(/\bfirstParty(?:Files|Modules)\(/);
        expect(narrowPopulations(source)).toEqual([]);
        expect(source).toMatch(/withPlants\(/);
        expect(source).toMatch(/['"]desktop\//);
    });

    it('the reader sees each way the old populations were written, and not a folder inside src', () => {
        for (const old of [
            "repoFiles({ under: 'src', extensions: ['.ts'] })",
            "repoFiles({ under: 'scripts' })",
            'repoRelativeFiles().filter((rel) => /^(src|scripts)\\/.*\\.(ts|tsx)$/.test(rel))',
            'repoRelativeFiles().filter((f) => /^src\\/.*\\.tsx?$/.test(f))',
            "if (!rel.startsWith('src/')) continue;",
        ]) expect([old, narrowPopulations(old).length]).toEqual([old, 1]);
        expect(narrowPopulations("reachFrom(repoFiles({ under: 'src/app', extensions: ['.ts'] })); f.startsWith('src/lib/ai/');\n// under: 'src' is what it was")).toEqual([]);
    });
});
