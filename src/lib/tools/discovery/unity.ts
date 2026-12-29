/**
 * UNITY (Phase 13.4). Its own program is asked first: `unity editors -i --format json`, the format always named. Then what
 * the Hub wrote down, then the Hub's folders. The old `Unity Hub -- --headless` is never used.
 *
 * THE ANSWER is an envelope (`success`, `command`, `data`, `errors`, `warnings`); exit code 11 means that none was found.
 * What stands inside `data` is not documented, so it is walked: whatever holds a version and a path under one of the
 * names below is an editor. An answer that is cut, or no envelope, or full of things we cannot read, is noted and the
 * next place is asked. Its recorded answer is one written by hand until 16.1 has a real one (`tests/fakes/engines/unity/`).
 *
 * `unity` IS A NAME OTHERS HAVE. The editor is called so too, and starting that would open a window; on Linux the old
 * desktop was. So the editor's place is refused, and so are the system's own folders.
 */
import type { HostPlatform } from '../host/processes';
import { cleanVersion, jsonFile, onSearchPath, plistValue, type Candidate, type Finding, type ToolFinder } from './finder';
import { pathsOf, type DiscoveryHost } from './machine';
import { startChecked } from './start';

/** Its answer comes from a list it keeps; one that takes longer hangs. */
export const UNITY_LIST_MS = 20_000;
export const UNITY_LIST_ARGS = ['editors', '-i', '--format', 'json'] as const;
const NONE_FOUND = 11;

const UNITY_VERSION = /^\d+\.\d+\.\d+[abfpx]\d+(?:c\d+)?$/;
const INSIDE: Readonly<Record<HostPlatform, readonly string[]>> = { win32: ['Editor', 'Unity.exe'], darwin: ['Unity.app', 'Contents', 'MacOS', 'Unity'], linux: ['Editor', 'Unity'] };

function fits(real: string, platform: HostPlatform): boolean {
    const end = pathsOf(platform).sep + INSIDE[platform].join(pathsOf(platform).sep);
    return platform === 'win32' ? real.toLowerCase().endsWith(end.toLowerCase()) : real.endsWith(end);
}

/** The editor a path leads to, which may name the program, the application or its folder. */
function editorAt(platform: HostPlatform, said: string): string {
    if (fits(said, platform)) return said;
    if (platform === 'darwin' && said.endsWith('.app')) return `${said}/Contents/MacOS/Unity`;
    return pathsOf(platform).join(said, ...INSIDE[platform]);
}

const VERSION_NAMES = ['version', 'editorVersion', 'unityVersion'] as const;
const PATH_NAMES = ['path', 'location', 'editorPath', 'executablePath', 'installPath', 'installationPath'] as const;
const NODES_MAX = 2_000;

/** Every version with a path in a piece of JSON, however deep; `empty`: there was no thing in it that says anything. */
export function editorsIn(json: unknown): { editors: Array<{ version: string; path: string }>; empty: boolean } {
    const editors: Array<{ version: string; path: string }> = [];
    const queue: unknown[] = [json];
    let empty = true;
    for (let i = 0; i < queue.length && i < NODES_MAX; i++) {
        const at = queue[i];
        if (at === null || typeof at !== 'object') continue;
        const held = at as Record<string, unknown>;
        empty &&= !Object.values(held).some((v) => typeof v === 'string' && v !== '');
        const version = VERSION_NAMES.map((n) => cleanVersion(held[n])).find((v) => v !== null);
        const paths = PATH_NAMES.flatMap((n) => held[n] ?? []).filter((x): x is string => typeof x === 'string' && x !== '');
        if (version && paths.length > 0) for (const path of paths) editors.push({ version, path });
        else for (const child of Object.values(held)) if (queue.length < NODES_MAX) queue.push(child);
    }
    return { editors, empty };
}

/** Where Unity's own program may be. */
async function listPrograms(host: DiscoveryHost): Promise<string[]> {
    const p = pathsOf(host.platform);
    const name = host.platform === 'win32' ? 'unity.exe' : 'unity';
    const { unityCliHome, home } = host.places;
    return [...(unityCliHome ? [p.join(unityCliHome, name), p.join(unityCliHome, 'bin', name)] : []), ...(home ? [p.join(home, '.local', 'bin', name)] : []), ...(await onSearchPath(host, ['unity']))];
}
function isListProgram(real: string, platform: HostPlatform): boolean {
    const name = pathsOf(platform).basename(real);
    // A Mac's disk may give the editor's name back in small letters.
    return name === (platform === 'win32' ? 'unity.exe' : 'unity') && !fits(real, platform) && !(platform === 'darwin' && /\.app\/contents\/macos\/unity$/i.test(real)) && !(platform === 'linux' && /^\/(?:usr\/)?s?bin\//.test(real));
}

async function ownList(f: Finding): Promise<Candidate[]> {
    const { host } = f;
    for (const file of await listPrograms(host)) {
        const real = await host.where(file);
        if (real?.kind !== 'FILE' || !isListProgram(real.path, host.platform)) continue;
        const { check, answer } = await startChecked(host, { tool: 'UNITY', realPath: real.path, chosenByAuthor: false }, UNITY_LIST_ARGS, UNITY_LIST_MS);
        if (!check.ok || !answer) {
            f.note('UNITY_LIST_NOT_ASKED');
            continue;
        }
        if (answer.end !== 'EXITED') {
            f.note('UNITY_LIST_NO_ANSWER');
            continue;
        }
        if (answer.exitCode === NONE_FOUND) return [];
        const list = answer.cut ? null : editorsOfAnswer(answer.text);
        if (list) return list.map((e) => ({ file: editorAt(host.platform, e.path), by: 'VENDOR' as const, version: e.version }));
        f.note('UNITY_LIST_UNREADABLE');
    }
    return [];
}
/** The editors of the envelope, or null: it is not one, it says it failed, or nothing in it could be read. */
export function editorsOfAnswer(text: string): Array<{ version: string; path: string }> | null {
    let said: { success?: unknown; data?: unknown } | null;
    try {
        said = JSON.parse(text) as typeof said;
    } catch {
        return null;
    }
    if (said === null || typeof said !== 'object' || said.success !== true || said.data === undefined) return null;
    const { editors, empty } = editorsIn(said.data);
    return editors.length > 0 || empty ? editors : null;
}

const hubFolders = ({ platform, places }: DiscoveryHost): string[] => {
    const p = pathsOf(platform);
    if (platform === 'win32') return places.appData ? [p.join(places.appData, 'UnityHub')] : [];
    if (!places.home) return [];
    return platform === 'darwin' ? [p.join(places.home, 'Library/Application Support/UnityHub')] : [p.join(places.home, '.config/unityhub'), p.join(places.home, '.config/UnityHub')];
};

/** Every version folder in one of the Hub's. */
async function versionsIn(host: DiscoveryHost, root: string, by: Candidate['by']): Promise<Candidate[]> {
    return (await host.list(root)).filter((name) => UNITY_VERSION.test(name)).map((version) => ({ file: editorAt(host.platform, pathsOf(host.platform).join(root, version)), by, version }));
}

async function hubFiles(f: Finding): Promise<Candidate[]> {
    const { host } = f;
    const found: Candidate[] = [];
    for (const folder of hubFolders(host)) {
        const p = pathsOf(host.platform);
        const { editors } = editorsIn(await jsonFile(f, p.join(folder, 'editors.json'), 'UNITY_FILE_UNREADABLE'));
        found.push(...editors.map((e) => ({ file: editorAt(host.platform, e.path), by: 'FILE' as const, version: e.version })));
        const second = await jsonFile(f, p.join(folder, 'secondaryInstallPath.json'), 'UNITY_FILE_UNREADABLE');
        if (typeof second === 'string' && second !== '') found.push(...(await versionsIn(host, second, 'FILE')));
    }
    return found;
}

async function folders({ host }: Finding): Promise<Candidate[]> {
    const p = pathsOf(host.platform);
    const { programFiles, home } = host.places;
    const roots = host.platform === 'win32' ? programFiles.map((f) => p.join(f, 'Unity', 'Hub', 'Editor')) : host.platform === 'darwin' ? ['/Applications/Unity/Hub/Editor'] : home ? [p.join(home, 'Unity/Hub/Editor')] : [];
    const found: Candidate[] = [];
    for (const root of roots) found.push(...(await versionsIn(host, root, 'FOLDER')));
    return found;
}

export const UNITY: ToolFinder = {
    tool: 'UNITY',
    steps: [ownList, hubFiles, folders],
    onPath: ['Unity'],
    fits,
    async version(host, real, claimed) {
        const folder = real.split(/[\\/]/).find((part) => UNITY_VERSION.test(part)) ?? null;
        const file = host.platform === 'darwin' ? await plistValue(host, real, 'CFBundleVersion') : null;
        return { version: (file && UNITY_VERSION.test(file.trim()) ? file.trim() : null) ?? folder ?? claimed, exact: true };
    },
};
