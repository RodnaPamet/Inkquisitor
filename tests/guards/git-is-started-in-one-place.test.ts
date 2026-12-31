/**
 * GIT AND PERFORCE ARE STARTED BY ONE MODULE, `src/lib/tools/vcs/git.ts` (Phase 13.6, D77), and Perforce by none. A
 * repository holds settings that make Git run programs of its author's, or of whoever sent the folder: what keeps them
 * from running is that module's, tried by `tests/unit/tools/vcs/git-trial.test.ts`. A quick `execFile('git', …)` beside
 * it has none of it.
 *
 * Refused in the product's own code (`FIRST_PARTY_ROOTS`, the bridges included): the program's name as a value, alone or
 * at the end of a path (`'git'`, `'/usr/bin/git'`, `'p4.exe'`), and a command line handed to something that runs one
 * (`exec('git status')`). A type, an import and a sentence are none of these. Shell scripts are not read: they are ours,
 * run in this repository, and never in an author's project.
 *
 * It is written for honest mistakes: a name put together from pieces is not seen.
 */
import path from 'node:path';
import * as ts from 'typescript';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { BRIDGE_CODE_EXTENSIONS, firstPartyFiles, firstPartyModules, repoRelative } from '../helpers/repo-files';

/** Each reads THIS repository, whose settings are ours, and none is reached with an author's folder. */
const MAY: Readonly<Record<string, string>> = {
    'src/lib/tools/vcs/git.ts': 'the one place',
    'src/lib/launch/git.ts': 'the launch checklist: what this repository holds at HEAD',
    'scripts/check-lock.js': 'the lock check: the files this repository tracks',
    'scripts/compare-checkout.js': 'this checkout against its own blobs',
    'scripts/audit-python-locks.js': 'the Python audit of the Security check: the locks this repository tracks under bridges/',
    'scripts/carve-audit.mjs': 'by hand, over this repository and the one it came from',
    'scripts/regrade-records.ts': 'the record re-grade (D104): the evaluation records this repository tracks, and its HEAD',
    'scripts/check-gpl-folder.js': 'the GPL folder check (14.H): the files this repository tracks under bridges/blender and beside it',
};

const PROGRAM = /^(?:.*[\\/])?(?:git|p4)(?:\.exe)?$/;
const PROGRAM_EXE = /^(?:.*[\\/])?(?:git|p4)\.exe$/i;
const COMMAND_LINE = /(?:^|[;&|(]\s*)(?:git|p4)(?:\.exe)?\s/;
const RUNS = /(?:exec|spawn|fork|run|shell|\$)/i;
const IN_ANOTHER_LANGUAGE = /["'](?:[^"'\n]*[\\/])?(?:git|p4)(?:\.exe)?["']|["'](?:git|p4)(?:\.exe)?\s+[a-z-]/g;

const named = (text: string): boolean => PROGRAM.test(text) || PROGRAM_EXE.test(text);

function inModule(source: string, name: string): number[] {
    const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
    const lines: number[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
        const text = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) ? node.text : null;
        if (text !== null) {
            const from = ts.isTemplateHead(node) ? node.parent.parent : node.parent;
            const run = (ts.isCallExpression(from) && RUNS.test(from.expression.getText(file))) || (ts.isTaggedTemplateExpression(from) && RUNS.test(from.tag.getText(file)));
            if (named(text) || (run && COMMAND_LINE.test(text))) lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
        }
        ts.forEachChild(node, visit);
    };
    visit(file);
    return lines;
}

function offenders(p: Population): string[] {
    const modules = firstPartyModules(p.files).flatMap((abs) => inModule(p.textOf(abs), abs).map((line) => `${repoRelative(abs)}:${line}`));
    const others = firstPartyFiles({ extensions: BRIDGE_CODE_EXTENSIONS }, p.files).flatMap((abs) => {
        const text = p.textOf(abs);
        return [...text.matchAll(IN_ANOTHER_LANGUAGE)].map((m) => `${repoRelative(abs)}:${text.slice(0, m.index).split('\n').length}`);
    });
    return [...modules, ...others];
}
const outside = (p: Population): string[] => offenders(p).filter((o) => !Object.hasOwn(MAY, o.replace(/:\d+$/, '')));

it('no other product code starts git or p4', () => {
    expect(outside(GIT_POPULATION)).toEqual([]);
});

it('each module that may is there, and does', () => {
    const found = new Set(offenders(GIT_POPULATION).map((o) => o.replace(/:\d+$/, '')));
    expect(Object.keys(MAY).filter((f) => !found.has(f))).toEqual([]);
});

it.each([
    ['src/lib/tools/planted.ts', "import { execFile } from 'node:child_process';\nexecFile('git', ['status']);", 2],
    ['src/app-layer/tool-host/planted.ts', "const program = '/usr/bin/git';", 1],
    ['src/lib/planted.ts', "exec('git status --porcelain');", 1],
    ['src/lib/planted.ts', 'execSync(`git log ${sha}`);', 1],
    ['src/lib/planted.ts', 'await $`git diff`;', 1],
    ['src/lib/planted.ts', "shell('cd project && git add .');", 1],
    ['src/lib/tools/unreal/planted.ts', "startHelper(profile, { executable: 'C:\\\\Program Files\\\\Perforce\\\\P4.EXE' });", 1],
    ['src/lib/tools/unreal/planted.ts', "spawn('p4', ['edit', file]);", 1],
    ['packages/ui/src/planted.tsx', "spawnSync('git.exe');", 1],
    ['scripts/planted.mjs', "execFileSync('git', ['pull']);", 1],
    ['desktop/planted.ts', "utilityProcess.fork('git');", 1],
    ['bridges/blender/planted.py', "import subprocess\nsubprocess.run(['git', 'status'])", 2],
    ['bridges/unity/Planted.cs', 'Process.Start("git", "status");', 1],
    ['bridges/unreal/Planted.cpp', 'FPlatformProcess::ExecProcess(TEXT("p4.exe"), TEXT("edit"));', 1],
])('%s that did would be named: %s', (file, text, line) => {
    expect(outside(withPlants({ [file]: text }))).toEqual([`${file}:${line}`]);
});

it('a type, an import, a folder of that name and a sentence are no start', () => {
    const text = "import { openGit } from './git';\nexport * from './git';\ntype Held = { in: 'git' };\nconst marks = ['.git', '.gitignore', '.p4config', 'GIT'];\nconst said = 'git could not say';\nit('git keeps it');";
    expect(outside(withPlants({ 'src/lib/tools/planted.ts': text }))).toEqual([]);
    expect(path.isAbsolute(firstPartyModules()[0])).toBe(true);
});
