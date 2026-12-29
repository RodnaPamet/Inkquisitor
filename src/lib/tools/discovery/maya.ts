/**
 * MAYA (Phase 13.4). Its folders are in Autodesk's own help; its registry key was seen in posts alone. Nothing starts it:
 * the year is in the folder's name, and the exact version is 18.1's to add. Found does not mean licensed, and the page
 * says so.
 */
import type { HostPlatform } from '../host/processes';
import { cleanVersion, plistValue, type Candidate, type Finding, type ToolFinder } from './finder';
import { pathsOf } from './machine';
import { parseRegistry } from './registry';

export const MAYA_KEY = 'HKLM\\SOFTWARE\\Autodesk\\Maya';
const FOLDER = /^maya(\d{4}(?:\.\d+)?)$/i;

async function registry({ host }: Finding): Promise<Candidate[]> {
    if (host.platform !== 'win32') return [];
    return parseRegistry((await host.registry(MAYA_KEY)) ?? '').flatMap((key) => {
        const year = /\\Maya\\(\d{4}(?:\.\d+)?)\\Setup\\InstallPath$/i.exec(key.path)?.[1];
        const folder = key.values.get('maya_install_location');
        return year && folder ? [{ file: pathsOf('win32').join(folder, 'bin', 'maya.exe'), by: 'REGISTRY' as const, version: year }] : [];
    });
}

async function folders({ host }: Finding): Promise<Candidate[]> {
    const p = pathsOf(host.platform);
    const roots = host.platform === 'win32' ? host.places.programFiles.map((f) => p.join(f, 'Autodesk')) : [host.platform === 'darwin' ? '/Applications/Autodesk' : '/usr/autodesk'];
    const program = host.platform === 'win32' ? ['bin', 'maya.exe'] : host.platform === 'darwin' ? ['Maya.app', 'Contents', 'bin', 'maya'] : ['bin', 'maya'];
    const found: Candidate[] = [];
    for (const root of roots) {
        for (const name of await host.list(root)) {
            const version = FOLDER.exec(name)?.[1];
            if (version) found.push({ file: p.join(root, name, ...program), by: 'FOLDER', version });
        }
    }
    return found;
}

function fits(real: string, platform: HostPlatform): boolean {
    if (platform === 'win32') return /\\bin\\maya\.exe$/i.test(real);
    if (platform === 'darwin') return /\/Maya\.app\/Contents\/(?:bin\/maya|MacOS\/Maya)$/.test(real);
    // The system's own folders hold whatever is called so; Maya's lies in Maya's.
    return /\/bin\/maya(?:\.bin)?$/.test(real) && !/^\/(?:usr\/(?:local\/)?)?bin\//.test(real);
}

export const MAYA: ToolFinder = {
    tool: 'MAYA',
    steps: [registry, folders],
    onPath: ['maya'],
    fits,
    async version(host, real, claimed) {
        const file = host.platform === 'darwin' ? cleanVersion(await plistValue(host, real, 'CFBundleShortVersionString')) : null;
        const folder = real.split(/[\\/]/).flatMap((part) => FOLDER.exec(part)?.[1] ?? []);
        return { version: file ?? folder.at(-1) ?? claimed, exact: true };
    },
};
