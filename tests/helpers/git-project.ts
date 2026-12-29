/**
 * REAL REPOSITORIES FOR THE VERSION-CONTROL TESTS (13.6), each in a folder of its own with settings of its own: nothing
 * of the machine's Git settings is read, and nothing outside the folder is written. The tests may start Git as they like;
 * the product may not (`src/lib/tools/vcs/git.ts`).
 */
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { realDisk } from '@/lib/tools/checkpoint/files';
import { takeManifest, type Manifest } from '@/lib/tools/checkpoint/manifest';
import { caseRuleOf } from '@/lib/tools/paths';
import { findGit } from '@/lib/tools/vcs/git';
import type { ToRead } from '@/lib/tools/vcs/read';

export interface GitTop {
    readonly top: string;
    /** Whoever the settings belong to in this test. */
    readonly environment: Record<string, string>;
    /** Our own folder: the app data's. */
    readonly scratch: string;
    /** Every marker a planted program left. */
    marks(): string[];
    clearMarks(): void;
    /** A command line that leaves the marker `name` and hands its input on. */
    planted(name: string): string;
    /** A hook file with the same. */
    plantHook(repository: string, hook: string): void;
    git(cwd: string, ...args: string[]): string;
    /** The same, while this process goes on: for a command that talks to it. */
    gitLater(cwd: string, ...args: string[]): Promise<string>;
    /** A new repository with one commit of `files`. */
    repository(name: string, files?: Record<string, string | Buffer>, ...init: string[]): string;
    remove(): void;
}

/** Git takes a path with `/` on every system, and a shell of its own reads the command line. */
const quoted = (p: string): string => `"${p.split('\\').join('/')}"`;

export function gitTop(): GitTop {
    const program = findGit();
    // Never skipped: a machine without Git has not shown that ours is safe.
    if (!program) throw new Error('these tests need Git');
    const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'ink-git-')));
    const [home, marks, scratch] = ['home', 'marks', 'scratch'].map((n) => path.join(top, n));
    for (const d of [home, marks, scratch]) mkdirSync(d);
    const script = path.join(top, 'planted.cjs');
    writeFileSync(script, `require('fs').writeFileSync(require('path').join(${JSON.stringify(marks)}, process.argv[2]), ''); process.stdin.on('error', () => {}).pipe(process.stdout.on('error', () => {}));`);
    writeFileSync(path.join(home, '.gitconfig'), '[user]\n\tname = Author\n\temail = author@example.com\n[init]\n\tdefaultBranch = main\n[protocol "file"]\n\tallow = always\n[uploadpack]\n\tallowFilter = true\n[core]\n\tautocrlf = false\n');
    const environment = { HOME: home, USERPROFILE: home, ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) };
    const planted = (name: string): string => `${quoted(process.execPath)} ${quoted(script)} ${name}`;
    const env = { ...environment, PATH: process.env.PATH ?? '', GIT_CONFIG_NOSYSTEM: '1' } as unknown as NodeJS.ProcessEnv;
    const git = (cwd: string, ...args: string[]): string => execFileSync(program, args, { cwd, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });
    const gitLater = async (cwd: string, ...args: string[]): Promise<string> => (await promisify(execFile)(program, args, { cwd, encoding: 'utf8', env, timeout: 60_000 })).stdout;
    return {
        top,
        environment,
        scratch,
        planted,
        git,
        gitLater,
        marks: () => readdirSync(marks).sort(),
        clearMarks: () => readdirSync(marks).forEach((m) => rmSync(path.join(marks, m))),
        plantHook(repository, hook) {
            const file = path.join(repository, '.git', 'hooks', hook);
            mkdirSync(path.dirname(file), { recursive: true });
            writeFileSync(file, `#!/bin/sh\n${planted(`hook-${hook}`)}\n`);
            chmodSync(file, 0o755);
        },
        repository(name, files = {}, ...init) {
            const at = path.join(top, name);
            mkdirSync(at, { recursive: true });
            git(at, 'init', '-q', ...init);
            put(at, files);
            git(at, 'add', '-A');
            git(at, 'commit', '-q', '--allow-empty', '-m', 'first');
            return at;
        },
        remove: () => rmSync(top, { recursive: true, force: true }),
    };
}

export function put(root: string, files: Record<string, string | Buffer>): void {
    for (const [file, content] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        writeFileSync(path.join(root, file), content);
    }
}

/** Dates the index back, so that Git trusts no file's time: it would have to read each one, through its filters. */
export const ageIndex = (gitDir: string): void => utimesSync(path.join(gitDir, 'index'), new Date('2001-01-01'), new Date('2001-01-01'));
export const indexState = (gitDir: string): string => {
    const s = statSync(path.join(gitDir, 'index'), { bigint: true });
    return `${s.ino} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`;
};

export async function manifestOf(root: string): Promise<Manifest> {
    const taken = await takeManifest({ root, tool: 'BLENDER', caseRule: await caseRuleOf(root), disk: realDisk });
    if (!taken.ok) throw new Error(`${taken.why} ${taken.files.join()}`);
    return taken.value.manifest;
}

export async function toRead(t: GitTop, root: string, over: Partial<ToRead> = {}): Promise<ToRead> {
    return { root, tool: 'BLENDER', caseRule: await caseRuleOf(root), manifest: await manifestOf(root), scratch: t.scratch, signal: new AbortController().signal, environment: t.environment, ...over };
}
