/**
 * THIS COMPUTER, FOR THE FINDER (Phase 13.4). Node only, in the tool host only. Everything `machine.ts` names, on the real
 * disk, with bounds: a list, a file and an answer are each cut or refused past theirs, and a program has its time.
 *
 * THE SYSTEM'S OWN PROGRAMS (`reg.exe`, PowerShell, `codesign`) are named by their full paths, given constants and a file's
 * name, and started without a shell, with next to no environment. A TOOL'S program goes through `askTool`, and so does
 * the author's shell, whose profile may start anything.
 *
 * The Windows and macOS halves are written from the vendors' pages; nobody has run them yet (`docs/game/tool-places.md`).
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, open, readdir, realpath, rm, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOOK_ASKS_MAX_MS, LOOK_STALE_MS } from '../found-vocabulary';
import { ToolSlotTakenError, type MachineLock } from '../host/machine-lock';
import { hostPlatform, type HostPlatform } from '../host/processes';
import { askTool, LaunchRefusedError } from '../launch';
import { foldersOf, loginShellPath } from './login-path';
import type { Answer, DiscoveryHost, Places } from './machine';

const NAMES_MAX = 5_000;
const FILE_MAX_BYTES = 4 * 1_024 * 1_024;
const SYSTEM_ASK_MS = 60_000;
/** All the questions of one look to the system together. After it a signature is "not checked", and the look goes on. */
const SYSTEM_ASKS_MAX_MS = LOOK_STALE_MS / 2;
const SYSTEM_ANSWER_MAX_BYTES = 16 * 1_024 * 1_024;
const SEARCH_FOLDERS_MAX = 200;

/** The folders the system names, from this process's environment. */
export function placesOf(from: Readonly<Record<string, string | undefined>>, platform: HostPlatform, home: string): Places {
    const at = (name: string): string | null => {
        const value = (platform === 'win32' ? Object.entries(from).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] : from[name])?.trim();
        return value && (platform === 'win32' ? path.win32 : path.posix).isAbsolute(value) ? value : null;
    };
    const windows = platform === 'win32';
    return {
        home: home || null,
        appData: windows ? at('APPDATA') : null,
        programData: windows ? at('ProgramData') : null,
        programFiles: windows ? [...new Set([at('ProgramW6432') ?? at('ProgramFiles') ?? 'C:\\Program Files', at('ProgramFiles') ?? 'C:\\Program Files'])] : [],
        unityCliHome: at('UNITY_CLI_HOME'),
    };
}

const system32 = (...parts: string[]): string => path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...parts);
/** Asked beside whether the file is whole: that Apple issued its certificate. */
const FROM_APPLE = '-R=anchor apple generic';
/** How `codesign` ends: whole and from Apple; not whole, or not signed; whole, and the certificate is another's. */
const CODESIGN = { YES: 0, NOT_WHOLE: 1, NOT_FROM_APPLE: 3 } as const;
/** The file's name goes in by the environment, so that no letter of it is ever read as a command. */
const ASK_WINDOWS =
    "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $s=Get-AuthenticodeSignature -LiteralPath $env:INKQUISITOR_FILE; @{status=[string]$s.Status; subject=[string]$s.SignerCertificate.Subject} | ConvertTo-Json -Compress";

type AskSystem = (program: string, args: readonly string[], more?: Record<string, string>) => Promise<{ code: number | null; out: string; err: string }>;

const systemAsker = (signal: AbortSignal): AskSystem => {
    const until = Date.now() + SYSTEM_ASKS_MAX_MS;
    return async (program, args, more = {}) => {
        const left = until - Date.now();
        return left <= 0 || signal.aborted ? { code: null, out: '', err: '' } : askSystem(program, args, more, Math.min(SYSTEM_ASK_MS, left), signal);
    };
};
function askSystem(program: string, args: readonly string[], more: Record<string, string>, timeout: number, signal: AbortSignal): Promise<{ code: number | null; out: string; err: string }> {
    const env = { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows', LC_ALL: 'C', ...more } as unknown as NodeJS.ProcessEnv;
    return new Promise((resolve) => {
        execFile(program, [...args], { encoding: 'utf8', timeout, signal, maxBuffer: SYSTEM_ANSWER_MAX_BYTES, windowsHide: true, env }, (error, out, err) => {
            // A number is what the program ended with; anything else, and it did not start or was cut off.
            const code = error === null ? 0 : typeof error.code === 'number' ? error.code : null;
            resolve({ code, out, err });
        });
    });
}

export interface ComputerDeps {
    /** `<app data>`: a program that is asked starts in an empty folder of its own there. */
    appData: string;
    lock: MachineLock;
    signal: AbortSignal;
    /** The folders of every linked project: nothing in one is started. */
    apart: readonly string[];
}

export function thisComputer(d: ComputerDeps): DiscoveryHost {
    const platform = hostPlatform();
    const until = Date.now() + LOOK_ASKS_MAX_MS;
    const ofSystem = systemAsker(d.signal);
    const ask: DiscoveryHost['run'] = async (program, args, timeMaxMs, variables): Promise<Answer> => {
        d.signal.throwIfAborted();
        const left = until - Date.now();
        if (left <= 0) return { end: 'TOO_LONG', exitCode: null, text: '', cut: false };
        const own = path.join(d.appData, 'tool-host');
        await mkdir(own, { recursive: true });
        const folder = await mkdtemp(path.join(own, 'ask-'));
        try {
            const said = await askTool({ args, variables, timeMaxMs: Math.min(timeMaxMs, left) }, { executable: program, apart: d.apart, jobFolder: folder }, { lock: d.lock, signal: d.signal });
            d.signal.throwIfAborted();
            return { ...said, end: said.end === 'EXITED' || said.end === 'NOT_STARTED' ? said.end : 'TOO_LONG' };
        } catch (err) {
            // Only a look that is called off ends here. A program that may not be started, or while another runs, says nothing.
            if (d.signal.aborted || !(err instanceof LaunchRefusedError || err instanceof ToolSlotTakenError)) throw err;
            return { end: 'NOT_STARTED', exitCode: null, text: '', cut: false };
        } finally {
            await rm(folder, { recursive: true, force: true }).catch(() => undefined);
        }
    };
    let searched: Promise<readonly string[]> | undefined;
    return {
        platform,
        places: placesOf(process.env, platform, os.homedir()),
        async list(folder) {
            try {
                return (await readdir(folder)).sort().slice(0, NAMES_MAX);
            } catch {
                return [];
            }
        },
        async read(file) {
            let handle;
            try {
                // Not blocking: a pipe in its place would never answer.
                handle = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
            } catch {
                return null;
            }
            try {
                const about = await handle.stat();
                if (!about.isFile()) return null;
                if (about.size > FILE_MAX_BYTES) throw new Error('a file of a list is too large to be one');
                return (await handle.readFile('utf8')).replace(/^\uFEFF/, '');
            } finally {
                await handle.close();
            }
        },
        async where(at) {
            try {
                const real = await realpath(at);
                const about = await stat(real);
                return about.isFile() ? { path: real, kind: 'FILE' } : about.isDirectory() ? { path: real, kind: 'FOLDER' } : null;
            } catch {
                return null;
            }
        },
        async registry(key) {
            if (platform !== 'win32') return null;
            const said = await ofSystem(system32('reg.exe'), ['query', key, '/s']);
            return said.code === 0 ? said.out : null;
        },
        async signature(file) {
            if (platform === 'win32') {
                const said = await ofSystem(system32('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', ASK_WINDOWS], { INKQUISITOR_FILE: file });
                return said.code === 0 ? { verified: true, trusted: true, text: said.out } : null;
            }
            if (platform !== 'darwin') return null;
            // An application is signed as a whole, so the whole is what is asked about.
            const end = file.lastIndexOf('.app/Contents/');
            const whole = end < 0 ? file : file.slice(0, end + '.app'.length);
            const checked = await ofSystem('/usr/bin/codesign', ['--verify', '--strict', FROM_APPLE, whole]);
            const about = await ofSystem('/usr/bin/codesign', ['--display', '--verbose=2', whole]);
            // It ends with something else when it did not understand us, which says nothing of the file.
            if (about.code === null || !Object.values<number | null>(CODESIGN).includes(checked.code)) return null;
            return { verified: checked.code !== CODESIGN.NOT_WHOLE, trusted: checked.code === CODESIGN.YES, text: `${about.err}\n${checked.err}` };
        },
        searchPath() {
            searched ??= (async () => {
                const shell = process.env.SHELL || os.userInfo().shell;
                const own = await loginShellPath(platform, shell, ask);
                return [...new Set([own ?? '', process.env.PATH ?? process.env.Path ?? ''].flatMap((text) => foldersOf(text, platform)))].slice(0, SEARCH_FOLDERS_MAX);
            })();
            return searched;
        },
        run: ask,
    };
}
