/**
 * UNREAL (Phase 13.4). The launcher's own list, the registry (Epic's builds for everybody, and the ones the author made
 * themselves), then the default folders. The exact version is in the engine's `Build.version`; nothing is started.
 */
import type { HostPlatform } from '../host/processes';
import { cleanVersion, jsonFile, type Candidate, type Finding, type ToolFinder } from './finder';
import { pathsOf } from './machine';
import { keyName, parseRegistry } from './registry';

export const UNREAL_KEY = 'HKLM\\SOFTWARE\\EpicGames\\Unreal Engine';
export const UNREAL_BUILDS_KEY = 'HKCU\\Software\\Epic Games\\Unreal Engine\\Builds';

const EDITOR: Readonly<Record<HostPlatform, readonly string[]>> = {
    win32: ['Engine', 'Binaries', 'Win64', 'UnrealEditor.exe'],
    darwin: ['Engine', 'Binaries', 'Mac', 'UnrealEditor.app', 'Contents', 'MacOS', 'UnrealEditor'],
    linux: ['Engine', 'Binaries', 'Linux', 'UnrealEditor'],
};
const editorIn = (platform: HostPlatform, folder: string): string => pathsOf(platform).join(folder, ...EDITOR[platform]);
const FOLDER = /^UE_(\d+\.\d+)$/i;

/** The launcher writes down what it installed: `{ "InstallationList": [{ "InstallLocation", "AppName": "UE_5.9" }] }`. */
async function launcherList(f: Finding): Promise<Candidate[]> {
    const { host } = f;
    if (host.platform !== 'win32' || !host.places.programData) return [];
    const said = await jsonFile(f, pathsOf('win32').join(host.places.programData, 'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat'), 'UNREAL_FILE_UNREADABLE');
    const list = (said as { InstallationList?: unknown } | null)?.InstallationList;
    if (!Array.isArray(list)) {
        if (said !== null) f.note('UNREAL_FILE_UNREADABLE');
        return [];
    }
    // It also lists games and plug-ins of the store.
    return list.flatMap((entry: { InstallLocation?: unknown; AppName?: unknown } | null) => {
        const version = typeof entry?.AppName === 'string' ? FOLDER.exec(entry.AppName)?.[1] : undefined;
        return version && typeof entry?.InstallLocation === 'string' ? [{ file: editorIn('win32', entry.InstallLocation), by: 'FILE' as const, version }] : [];
    });
}

/** Linux: `[Installations]`, then `<id>=<folder>` a line. */
async function installFile({ host }: Finding): Promise<Candidate[]> {
    if (host.platform !== 'linux' || !host.places.home) return [];
    const text = (await host.read(pathsOf('linux').join(host.places.home, '.config/Epic/UnrealEngine/Install.ini'))) ?? '';
    const found: Candidate[] = [];
    let inside = false;
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (line.startsWith('[')) inside = line === '[Installations]';
        else if (inside && line.includes('=')) found.push({ file: editorIn('linux', line.slice(line.indexOf('=') + 1).trim().replaceAll('"', '')), by: 'FILE' });
    }
    return found;
}

async function registry({ host }: Finding): Promise<Candidate[]> {
    if (host.platform !== 'win32') return [];
    const by = 'REGISTRY' as const;
    const installed = parseRegistry((await host.registry(UNREAL_KEY)) ?? '').flatMap((key) => {
        const folder = key.values.get('installeddirectory');
        return folder ? [{ file: editorIn('win32', folder), by, version: keyName(key) }] : [];
    });
    // Each value is one engine somebody built: its name is an id, its text the folder.
    const built = parseRegistry((await host.registry(UNREAL_BUILDS_KEY)) ?? '').flatMap((key) => [...key.values.values()].filter((v) => v !== '').map((folder) => ({ file: editorIn('win32', folder), by })));
    return [...installed, ...built];
}

async function folders({ host }: Finding): Promise<Candidate[]> {
    const p = pathsOf(host.platform);
    const roots = host.platform === 'win32' ? host.places.programFiles.map((f) => p.join(f, 'Epic Games')) : host.platform === 'darwin' ? ['/Users/Shared/Epic Games'] : [];
    const found: Candidate[] = [];
    for (const root of roots) {
        for (const name of await host.list(root)) {
            const version = FOLDER.exec(name)?.[1];
            if (version) found.push({ file: editorIn(host.platform, p.join(root, name)), by: 'FOLDER', version });
        }
    }
    return found;
}

const endsAs = (real: string, platform: HostPlatform): boolean => {
    const end = pathsOf(platform).sep + EDITOR[platform].join(pathsOf(platform).sep);
    return platform === 'win32' ? real.toLowerCase().endsWith(end.toLowerCase()) : real.endsWith(end);
};

export const UNREAL: ToolFinder = {
    tool: 'UNREAL',
    steps: [launcherList, installFile, registry, folders],
    onPath: ['UnrealEditor'],
    fits: endsAs,
    async version(host, real, claimed) {
        const p = pathsOf(host.platform);
        const engine = real.slice(0, -EDITOR[host.platform].slice(1).join(p.sep).length);
        try {
            const v = JSON.parse((await host.read(p.join(engine, 'Build', 'Build.version'))) ?? 'null') as { MajorVersion?: unknown; MinorVersion?: unknown; PatchVersion?: unknown } | null;
            const parts = [v?.MajorVersion, v?.MinorVersion, v?.PatchVersion];
            if (parts.every((n) => Number.isSafeInteger(n) && (n as number) >= 0)) return { version: parts.join('.'), exact: true };
        } catch {
            // It says nothing we can read; whoever named the folder did.
        }
        return { version: cleanVersion(claimed), exact: true };
    },
};
