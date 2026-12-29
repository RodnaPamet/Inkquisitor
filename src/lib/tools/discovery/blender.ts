/**
 * BLENDER (Phase 13.4). Windows: the uninstall entries, the program a `.blend` file opens with, the maker's folder.
 * macOS: the applications. Linux: the snap, and PATH, where a distribution's own is. A copy from the Store, from Steam or
 * out of a zip leaves little behind, and "Choose it myself" is the answer to it.
 *
 * The exact version is in the uninstall entry and in a Mac application's own file. Elsewhere `blender --version` says it.
 */
import type { HostPlatform } from '../host/processes';
import { cleanVersion, plistValue, type Candidate, type Finding, type ToolFinder } from './finder';
import { pathsOf, type DiscoveryHost } from './machine';
import { commandProgram, keyName, parseRegistry } from './registry';

export const BLENDER_UNINSTALL_KEY = 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const PUBLISHER = 'blender foundation';

const EXACT = /^\d+\.\d+\.\d+$/;

async function uninstallEntries({ host }: Finding): Promise<Candidate[]> {
    if (host.platform !== 'win32') return [];
    return parseRegistry((await host.registry(BLENDER_UNINSTALL_KEY)) ?? '').flatMap((key) => {
        const folder = key.values.get('installlocation');
        return folder && key.values.get('publisher')?.trim().toLowerCase() === PUBLISHER ? [{ file: pathsOf('win32').join(folder, 'blender.exe'), by: 'REGISTRY' as const, version: key.values.get('displayversion') }] : [];
    });
}

/** The kind of file `.blend` is, then what that kind is opened with. */
async function openedWith({ host }: Finding): Promise<Candidate[]> {
    if (host.platform !== 'win32') return [];
    const kinds = parseRegistry((await host.registry('HKCR\\.blend')) ?? '').filter((k) => keyName(k).toLowerCase() === '.blend');
    const kind = kinds[0]?.values.get('') ?? '';
    // It becomes a part of a key's path, so it is a plain name or nothing.
    if (!/^[\w.-]{1,80}$/.test(kind)) return [];
    return parseRegistry((await host.registry(`HKCR\\${kind}\\shell\\open\\command`)) ?? '').flatMap((key) => {
        const program = commandProgram(key.values.get('') ?? '');
        return program ? [{ file: pathsOf('win32').join(pathsOf('win32').dirname(program), 'blender.exe'), by: 'REGISTRY' as const }] : [];
    });
}

async function folders({ host }: Finding): Promise<Candidate[]> {
    const p = pathsOf(host.platform);
    const by = 'FOLDER' as const;
    if (host.platform === 'linux') return [{ file: '/snap/blender/current/blender', by }];
    if (host.platform === 'darwin') {
        const roots = ['/Applications', ...(host.places.home ? [p.join(host.places.home, 'Applications')] : [])];
        const found: Candidate[] = [];
        for (const root of roots) for (const name of await host.list(root)) if (/^blender\b.*\.app$/i.test(name)) found.push({ file: `${p.join(root, name)}/Contents/MacOS/Blender`, by });
        return found;
    }
    const found: Candidate[] = [];
    for (const files of host.places.programFiles) {
        const root = p.join(files, 'Blender Foundation');
        for (const name of await host.list(root)) {
            const version = /^Blender (\d+\.\d+)$/i.exec(name)?.[1];
            if (version) found.push({ file: p.join(root, name, 'blender.exe'), by, version });
        }
    }
    return found;
}

const FITS: Readonly<Record<HostPlatform, RegExp>> = {
    win32: /\\blender\.exe$/i,
    darwin: /\.app\/Contents\/MacOS\/Blender$/,
    // A distribution that keeps several calls them by their version.
    linux: /\/blender(?:-\d+(?:\.\d+)*)?$/,
};

export const BLENDER: ToolFinder = {
    tool: 'BLENDER',
    steps: [uninstallEntries, openedWith, folders],
    onPath: ['blender'],
    fits: (real, platform) => FITS[platform].test(real),
    async version(host: DiscoveryHost, real, claimed) {
        const said = cleanVersion(host.platform === 'darwin' ? await plistValue(host, real, 'CFBundleShortVersionString') : claimed) ?? claimed;
        return { version: said, exact: said !== null && EXACT.test(said) };
    },
};

/** `Blender 4.5.1 LTS`, on a line of its own; whatever stands around it is an add-on's. */
export const blenderSaid = (text: string): string | null => /^Blender (\d+\.\d+(?:\.\d+)?)\b/m.exec(text)?.[1] ?? null;
