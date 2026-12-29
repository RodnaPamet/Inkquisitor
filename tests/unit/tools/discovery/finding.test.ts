/**
 * FINDING THE TOOLS (Phase 13.4), on made-up machines: every way to every tool finds it alone, on each system; two ways to
 * one file are one; nothing that is broken hides anything else; and a program is started only when it may be.
 */
import type { Tool } from '@/lib/tools/contract';
import { lookForTools, type KnownProgram, type LookedAt } from '@/lib/tools/discovery';
import type { FoundBy } from '@/lib/tools/found-vocabulary';
import { fixture, madeUpMachine, type MadeUp } from '../../../helpers/made-up-machine';
import { recordedAnswer } from '../../../helpers/recorded-answers';

const WINDOWS = { home: 'C:\\Users\\author', appData: 'C:\\Users\\author\\AppData\\Roaming', programData: 'C:\\ProgramData', programFiles: ['C:\\Program Files'] };
const HOME = '/home/author';
const MAC = '/Users/author';
const look = (m: MadeUp, known: KnownProgram[] = [], apart: string[] = []) => lookForTools(madeUpMachine(m), { known, apart });
const short = (r: LookedAt) => r.found.map((f) => `${f.tool} ${f.toolVersion} ${f.foundBy} ${f.executable}`);
/** Unity's answer with its editors in this folder. */
const unityList = (folder: string): string => JSON.stringify(recordedAnswer('UNITY', 'editors-list').answer).split('HERE/').join(JSON.stringify(folder).slice(1, -1));
const at = (name: string, folder: string): string => fixture(name).split('HERE/').join(JSON.stringify(folder).slice(1, -1));

const WIN_BLENDER = 'D:\\Programme für Spiele\\制作 ツール\\Blender 4.5\\blender.exe';
const WIN_UNREAL = 'C:\\Program Files\\Epic Games\\UE_5.9\\Engine\\Binaries\\Win64\\UnrealEditor.exe';
const WIN_UNITY = 'C:\\Program Files\\Unity\\Hub\\Editor\\6000.7.1f1\\Editor\\Unity.exe';
const MAC_UNREAL = '/Users/Shared/Epic Games/UE_5.9/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor';
const LIN_UNREAL = '/home/author/src/UnrealEngine/Engine/Binaries/Linux/UnrealEditor';
const signed = { [WIN_BLENDER]: 'Stichting Blender Foundation' };

describe('each way finds it alone', () => {
    const cases: Array<[string, MadeUp, Tool, string, FoundBy, string]> = [
        // Windows
        ['Windows, Blender, the uninstall entry', { platform: 'win32', files: { [WIN_BLENDER]: '' }, registry: { 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall': fixture('reg-uninstall.txt') } }, 'BLENDER', '4.5.1', 'REGISTRY', WIN_BLENDER],
        [
            'Windows, Blender, what a .blend opens with',
            { platform: 'win32', files: { 'C:\\Portable\\blender-4.2\\blender.exe': '', 'C:\\Portable\\blender-4.2\\blender-launcher.exe': '' }, registry: { 'HKCR\\.blend': fixture('reg-blend.txt'), 'HKCR\\blendfile\\shell\\open\\command': fixture('reg-blendfile.txt') } },
            'BLENDER',
            'unknown',
            'REGISTRY',
            'C:\\Portable\\blender-4.2\\blender.exe',
        ],
        ['Windows, Blender, its folder', { platform: 'win32', files: { 'C:\\Program Files\\Blender Foundation\\Blender 4.2\\blender.exe': '' } }, 'BLENDER', '4.2', 'FOLDER', 'C:\\Program Files\\Blender Foundation\\Blender 4.2\\blender.exe'],
        ['Windows, Blender, PATH', { platform: 'win32', files: { 'E:\\bl\\blender.exe': '' }, path: ['E:\\bl'] }, 'BLENDER', 'unknown', 'PATH', 'E:\\bl\\blender.exe'],
        ['Windows, Maya, the registry', { platform: 'win32', files: { 'E:\\Autodesk\\Maya2027\\bin\\maya.exe': '' }, registry: { 'HKLM\\SOFTWARE\\Autodesk\\Maya': fixture('reg-maya.txt') } }, 'MAYA', '2027', 'REGISTRY', 'E:\\Autodesk\\Maya2027\\bin\\maya.exe'],
        ['Windows, Maya, its folder', { platform: 'win32', files: { 'C:\\Program Files\\Autodesk\\Maya2027\\bin\\maya.exe': '' } }, 'MAYA', '2027', 'FOLDER', 'C:\\Program Files\\Autodesk\\Maya2027\\bin\\maya.exe'],
        ['Windows, Maya, PATH', { platform: 'win32', files: { 'E:\\m\\bin\\maya.exe': '' }, path: ['E:\\m\\bin'] }, 'MAYA', 'unknown', 'PATH', 'E:\\m\\bin\\maya.exe'],
        [
            'Windows, Unity, its own program',
            {
                platform: 'win32',
                files: { 'D:\\U\\6000.7.1f1\\Editor\\Unity.exe': '', 'C:\\Users\\author\\.local\\bin\\unity.exe': '' },
                signed: { 'C:\\Users\\author\\.local\\bin\\unity.exe': 'Unity Technologies ApS' },
                answers: { 'C:\\Users\\author\\.local\\bin\\unity.exe': { exitCode: 0, text: unityList('D:\\U\\') } },
            },
            'UNITY',
            '6000.7.1f1',
            'VENDOR',
            'D:\\U\\6000.7.1f1\\Editor\\Unity.exe',
        ],
        ['Windows, Unity, the Hub’s list', { platform: 'win32', files: { 'D:\\U\\6000.7.1f1\\Editor\\Unity.exe': '', 'C:\\Users\\author\\AppData\\Roaming\\UnityHub\\editors.json': at('editors-v1.json', 'D:\\U\\') } }, 'UNITY', '6000.7.1f1', 'FILE', 'D:\\U\\6000.7.1f1\\Editor\\Unity.exe'],
        ['Windows, Unity, the Hub’s second folder', { platform: 'win32', files: { 'D:\\U\\6000.7.1f1\\Editor\\Unity.exe': '', 'C:\\Users\\author\\AppData\\Roaming\\UnityHub\\secondaryInstallPath.json': '"D:\\\\U"' } }, 'UNITY', '6000.7.1f1', 'FILE', 'D:\\U\\6000.7.1f1\\Editor\\Unity.exe'],
        ['Windows, Unity, its folder', { platform: 'win32', files: { [WIN_UNITY]: '' } }, 'UNITY', '6000.7.1f1', 'FOLDER', WIN_UNITY],
        ['Windows, Unity, PATH', { platform: 'win32', files: { 'D:\\6000.7.1f1\\Editor\\Unity.exe': '' }, path: ['D:\\6000.7.1f1\\Editor'] }, 'UNITY', '6000.7.1f1', 'PATH', 'D:\\6000.7.1f1\\Editor\\Unity.exe'],
        ['Windows, Unreal, the launcher’s list', { platform: 'win32', files: { [WIN_UNREAL]: '', 'C:\\ProgramData\\Epic\\UnrealEngineLauncher\\LauncherInstalled.dat': fixture('LauncherInstalled.dat') } }, 'UNREAL', '5.9', 'FILE', WIN_UNREAL],
        ['Windows, Unreal, the registry', { platform: 'win32', files: { [WIN_UNREAL]: '' }, registry: { 'HKLM\\SOFTWARE\\EpicGames\\Unreal Engine': fixture('reg-unreal.txt') } }, 'UNREAL', '5.9', 'REGISTRY', WIN_UNREAL],
        [
            'Windows, Unreal, one the author built',
            { platform: 'win32', files: { 'D:\\src\\UnrealEngine\\Engine\\Binaries\\Win64\\UnrealEditor.exe': '', 'D:\\src\\UnrealEngine\\Engine\\Build\\Build.version': fixture('Build.version') }, registry: { 'HKCU\\Software\\Epic Games\\Unreal Engine\\Builds': fixture('reg-unreal-builds.txt') } },
            'UNREAL',
            '5.9.1',
            'REGISTRY',
            'D:\\src\\UnrealEngine\\Engine\\Binaries\\Win64\\UnrealEditor.exe',
        ],
        ['Windows, Unreal, its folder', { platform: 'win32', files: { [WIN_UNREAL]: '' } }, 'UNREAL', '5.9', 'FOLDER', WIN_UNREAL],
        ['Windows, Unreal, PATH', { platform: 'win32', files: { 'D:\\u\\Engine\\Binaries\\Win64\\UnrealEditor.exe': '' }, path: ['D:\\u\\Engine\\Binaries\\Win64'] }, 'UNREAL', 'unknown', 'PATH', 'D:\\u\\Engine\\Binaries\\Win64\\UnrealEditor.exe'],
        // macOS
        ['macOS, Blender, the applications', { platform: 'darwin', files: { '/Applications/Blender.app/Contents/MacOS/Blender': '', '/Applications/Blender.app/Contents/Info.plist': fixture('Info.plist') } }, 'BLENDER', '4.5.1', 'FOLDER', '/Applications/Blender.app/Contents/MacOS/Blender'],
        ['macOS, Blender, PATH', { platform: 'darwin', links: { '/opt/homebrew/bin/blender': '/Volumes/X/Blender.app/Contents/MacOS/Blender' }, files: { '/Volumes/X/Blender.app/Contents/MacOS/Blender': '' }, path: ['/opt/homebrew/bin'] }, 'BLENDER', 'unknown', 'PATH', '/Volumes/X/Blender.app/Contents/MacOS/Blender'],
        ['macOS, Maya, the applications', { platform: 'darwin', files: { '/Applications/Autodesk/maya2027/Maya.app/Contents/bin/maya': '' } }, 'MAYA', '2027', 'FOLDER', '/Applications/Autodesk/maya2027/Maya.app/Contents/bin/maya'],
        ['macOS, Maya, PATH', { platform: 'darwin', files: { '/opt/Maya.app/Contents/bin/maya': '' }, path: ['/opt/Maya.app/Contents/bin'] }, 'MAYA', 'unknown', 'PATH', '/opt/Maya.app/Contents/bin/maya'],
        [
            'macOS, Unity, its own program',
            { platform: 'darwin', places: { home: MAC, unityCliHome: '/opt/unity-cli' }, files: { '/V/6000.7.1f1/Unity.app/Contents/MacOS/Unity': '', '/opt/unity-cli/bin/unity': '' }, signed: { '/opt/unity-cli/bin/unity': 'Unity Technologies SF' }, answers: { '/opt/unity-cli/bin/unity': { exitCode: 0, text: unityList('/V/') } } },
            'UNITY',
            '6000.7.1f1',
            'VENDOR',
            '/V/6000.7.1f1/Unity.app/Contents/MacOS/Unity',
        ],
        ['macOS, Unity, the Hub’s list', { platform: 'darwin', files: { '/V/6000.7.1f1/Unity.app/Contents/MacOS/Unity': '', [`${MAC}/Library/Application Support/UnityHub/editors.json`]: at('editors-old.json', '/V/') } }, 'UNITY', '6000.7.1f1', 'FILE', '/V/6000.7.1f1/Unity.app/Contents/MacOS/Unity'],
        ['macOS, Unity, its folder', { platform: 'darwin', files: { '/Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity': '' } }, 'UNITY', '6000.7.1f1', 'FOLDER', '/Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity'],
        ['macOS, Unity, PATH', { platform: 'darwin', files: { '/V/Unity.app/Contents/MacOS/Unity': '' }, path: ['/V/Unity.app/Contents/MacOS'] }, 'UNITY', 'unknown', 'PATH', '/V/Unity.app/Contents/MacOS/Unity'],
        ['macOS, Unreal, its folder', { platform: 'darwin', files: { [MAC_UNREAL]: '' } }, 'UNREAL', '5.9', 'FOLDER', MAC_UNREAL],
        ['macOS, Unreal, PATH', { platform: 'darwin', links: { '/opt/bin/UnrealEditor': MAC_UNREAL.replace('/Users/Shared', '/V') }, files: { [MAC_UNREAL.replace('/Users/Shared', '/V')]: '' }, path: ['/opt/bin'] }, 'UNREAL', 'unknown', 'PATH', MAC_UNREAL.replace('/Users/Shared', '/V')],
        // Linux
        ['Linux, Blender, the snap', { platform: 'linux', links: { '/snap/blender/current/blender': '/snap/blender/5000/blender' }, files: { '/snap/blender/5000/blender': '' }, answers: { '/snap/blender/5000/blender': { exitCode: 0, text: 'Blender 4.5.1 LTS\n\tbuild date: 2026-07-29\n' } } }, 'BLENDER', '4.5.1', 'FOLDER', '/snap/blender/5000/blender'],
        ['Linux, Blender, PATH', { platform: 'linux', files: { '/usr/bin/blender': '' }, path: ['/usr/bin'], answers: { '/usr/bin/blender': { exitCode: 0, text: 'an add-on says hello\nBlender 4.2.0\n' } } }, 'BLENDER', '4.2.0', 'PATH', '/usr/bin/blender'],
        ['Linux, Maya, its folder', { platform: 'linux', files: { '/usr/autodesk/maya2027/bin/maya': '' } }, 'MAYA', '2027', 'FOLDER', '/usr/autodesk/maya2027/bin/maya'],
        ['Linux, Maya, its folder with a capital', { platform: 'linux', files: { '/usr/autodesk/Maya2027/bin/maya': '' } }, 'MAYA', '2027', 'FOLDER', '/usr/autodesk/Maya2027/bin/maya'],
        ['Linux, Maya, PATH', { platform: 'linux', links: { '/usr/local/bin/maya': '/opt/maya2026/bin/maya' }, files: { '/opt/maya2026/bin/maya': '' }, path: ['/usr/local/bin'] }, 'MAYA', '2026', 'PATH', '/opt/maya2026/bin/maya'],
        ['Linux, Unity, its own program', { platform: 'linux', files: { '/v/6000.7.1f1/Editor/Unity': '', '/opt/u/unity': '' }, path: ['/opt/u'], answers: { '/opt/u/unity': { exitCode: 0, text: unityList('/v/') } } }, 'UNITY', '6000.7.1f1', 'VENDOR', '/v/6000.7.1f1/Editor/Unity'],
        ['Linux, Unity, the Hub’s list', { platform: 'linux', files: { '/v/6000.7.1f1/Editor/Unity': '', [`${HOME}/.config/unityhub/editors.json`]: at('editors-v1.json', '/v/') } }, 'UNITY', '6000.7.1f1', 'FILE', '/v/6000.7.1f1/Editor/Unity'],
        ['Linux, Unity, its folder', { platform: 'linux', files: { [`${HOME}/Unity/Hub/Editor/6000.7.1f1/Editor/Unity`]: '' } }, 'UNITY', '6000.7.1f1', 'FOLDER', `${HOME}/Unity/Hub/Editor/6000.7.1f1/Editor/Unity`],
        ['Linux, Unity, PATH', { platform: 'linux', files: { '/v/Editor/Unity': '' }, path: ['/v/Editor'] }, 'UNITY', 'unknown', 'PATH', '/v/Editor/Unity'],
        ['Linux, Unreal, its list', { platform: 'linux', files: { [LIN_UNREAL]: '', '/home/author/src/UnrealEngine/Engine/Build/Build.version': fixture('Build.version'), [`${HOME}/.config/Epic/UnrealEngine/Install.ini`]: fixture('Install.ini') } }, 'UNREAL', '5.9.1', 'FILE', LIN_UNREAL],
        ['Linux, Unreal, PATH', { platform: 'linux', files: { [LIN_UNREAL]: '' }, path: ['/home/author/src/UnrealEngine/Engine/Binaries/Linux'] }, 'UNREAL', 'unknown', 'PATH', LIN_UNREAL],
    ];
    it.each(cases)('%s', async (_name, m, tool, version, by, executable) => {
        const places = m.platform === 'win32' ? WINDOWS : { home: m.platform === 'darwin' ? MAC : HOME };
        const r = await look({ ...m, places: { ...places, ...m.places } });
        expect(short(r)).toEqual([`${tool} ${version} ${by} ${executable}`]);
        expect(r.notes).toEqual([]);
    });
});

it('on an empty computer of each system nothing is found, nothing is noted, and nothing is started', async () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
        const machine = madeUpMachine({ platform, places: platform === 'win32' ? WINDOWS : { home: HOME }, path: platform === 'win32' ? ['C:\\Windows'] : ['/usr/bin'] });
        expect(await lookForTools(machine, { known: [], apart: [] })).toEqual({ found: [], gone: [], notes: [] });
        expect(machine.started).toEqual([]);
    }
});

it('two versions are two; one file by three ways is one, and says the first of them', async () => {
    const r = await look({
        platform: 'win32',
        places: WINDOWS,
        files: { [WIN_UNREAL]: '', 'C:\\Program Files\\Epic Games\\UE_5.6\\Engine\\Binaries\\Win64\\UnrealEditor.exe': '', 'C:\\ProgramData\\Epic\\UnrealEngineLauncher\\LauncherInstalled.dat': fixture('LauncherInstalled.dat') },
        registry: { 'HKLM\\SOFTWARE\\EpicGames\\Unreal Engine': fixture('reg-unreal.txt').toUpperCase().replaceAll('INSTALLEDDIRECTORY', 'InstalledDirectory') },
    });
    expect(short(r)).toEqual([`UNREAL 5.9 FILE ${WIN_UNREAL}`, 'UNREAL 5.6 FOLDER C:\\Program Files\\Epic Games\\UE_5.6\\Engine\\Binaries\\Win64\\UnrealEditor.exe']);
});

it('what is listed and is not there is not found', async () => {
    const r = await look({ platform: 'win32', places: WINDOWS, files: { 'C:\\ProgramData\\Epic\\UnrealEngineLauncher\\LauncherInstalled.dat': fixture('LauncherInstalled.dat') }, registry: { 'HKLM\\SOFTWARE\\Autodesk\\Maya': fixture('reg-maya.txt') } });
    expect(r).toEqual({ found: [], gone: [], notes: [] });
});

describe('a program known from before', () => {
    const here = '/usr/autodesk/maya2027/bin/maya';
    const known = (over: Partial<KnownProgram> = {}): KnownProgram => ({ id: 'k1', tool: 'MAYA', executable: here, foundBy: 'PATH', chosenByAuthor: false, ...over });

    it('is gone when its file is, and only then: no list and no folder has to name it', async () => {
        expect(await look({ platform: 'linux', files: { '/opt/x/bin/maya': '' } }, [known({ executable: '/opt/x/bin/maya' })])).toMatchObject({ found: [{ known: ['k1'], foundBy: 'PATH' }], gone: [] });
        expect(await look({ platform: 'linux' }, [known()])).toMatchObject({ found: [], gone: [{ id: 'k1', problem: 'NOT_THERE' }] });
    });

    it('and the author’s own choice comes first, even where another way finds the same file', async () => {
        const files = { [here]: '', '/usr/autodesk/maya2026/bin/maya': '', '/opt/mine/bin/maya': '' };
        const r = await look({ platform: 'linux', files }, [known({ id: 'mine', executable: '/opt/mine/bin/maya', chosenByAuthor: true, foundBy: 'AUTHOR' }), known({ id: 'too', chosenByAuthor: true, foundBy: 'AUTHOR' })]);
        expect(r.found.map((f) => [f.executable, f.foundBy, f.chosenByAuthor, f.known])).toEqual([
            ['/opt/mine/bin/maya', 'AUTHOR', true, ['mine']],
            [here, 'AUTHOR', true, ['too']],
            ['/usr/autodesk/maya2026/bin/maya', 'FOLDER', false, []],
        ]);
    });

    it('a choice that is another program, or a folder, says so', async () => {
        const files = { '/usr/bin/true': '', '/opt/maya/bin/maya': '' };
        const r = await look({ platform: 'linux', files }, [known({ id: 'a', executable: '/usr/bin/true', chosenByAuthor: true }), known({ id: 'b', executable: '/opt/maya/bin', chosenByAuthor: true })]);
        expect(r.gone).toEqual([{ id: 'a', problem: 'NOT_THAT_PROGRAM' }, { id: 'b', problem: 'NOT_THAT_PROGRAM' }]);
    });
});

it('a program in the folder of a linked project is never used: named by the author, found, or reached by a link', async () => {
    const project = '/home/author/Game';
    const inside = `${project}/Tools/blender`;
    const known: KnownProgram = { id: 'k', tool: 'BLENDER', executable: inside, foundBy: 'AUTHOR', chosenByAuthor: true };
    const machine = madeUpMachine({ platform: 'linux', files: { [inside]: '', [`${project}/Editor/Unity`]: '' }, links: { '/usr/local/bin/blender': inside, '/games/tower': project }, path: ['/usr/local/bin', `${project}/Editor`] });
    const r = await lookForTools(machine, { known: [known], apart: ['/games/tower', '/nowhere'] });
    expect([r.found, r.gone, machine.started]).toEqual([[], [{ id: 'k', problem: 'INSIDE_A_PROJECT' }], []]);
});

describe('who made it is asked before it is started', () => {
    const own = 'C:\\Program Files\\Blender Foundation\\Blender 4.5\\blender.exe';
    const machine = (by?: string) => madeUpMachine({ platform: 'win32', places: WINDOWS, files: { [own]: '' }, ...(by ? { signed: { [own]: by } } : {}), answers: { [own]: { exitCode: 0, text: 'Blender 4.5.1 LTS\r\n' } } });
    const chosen: KnownProgram = { id: 'k', tool: 'BLENDER', executable: own, foundBy: 'AUTHOR', chosenByAuthor: true };

    it.each([
        ['by its maker', 'Stichting Blender Foundation', [], true, '4.5.1', null, 1],
        ['by nobody', undefined, [], false, '4.5', 'NOT_SIGNED', 0],
        ['by somebody else', 'Blender Foundationer GmbH', [], false, '4.5', 'NOT_SIGNED', 0],
        ['by nobody, and the author chose it', undefined, [chosen], false, '4.5.1', null, 1],
        ['and changed since', 'BROKEN', [], false, '4.5', 'SIGNATURE_BROKEN', 0],
        ['and changed since, and the author chose it', 'BROKEN', [chosen], false, null, 'SIGNATURE_BROKEN', 0],
    ] as const)('signed %s', async (_how, by, known, checked, version, problem, starts) => {
        const m = machine(by);
        const { found } = await lookForTools(m, { known, apart: [] });
        expect(found).toMatchObject([{ publisherChecked: checked, problem, ...(version ? { toolVersion: version } : {}) }]);
        expect(m.started).toEqual(Array.from({ length: starts }, () => ({ program: own, args: ['--version'] })));
    });

    it('and on a Mac', async () => {
        const app = '/Applications/Blender.app/Contents/MacOS/Blender';
        const of = (by?: string, ownCertificate = false) => madeUpMachine({ platform: 'darwin', ownCertificate, files: { [app]: '' }, ...(by ? { signed: { [app]: by } } : {}), answers: { [app]: { exitCode: 0, text: 'Blender 4.5.1' } } });
        const read = async (by?: string, own?: boolean) => (await lookForTools(of(by, own), { known: [], apart: [] })).found.map((f) => [f.publisherChecked, f.toolVersion, f.problem]);
        expect([await read('Stichting Blender Foundation'), await read(), await read('BROKEN')]).toEqual([[[true, '4.5.1', null]], [[false, 'unknown', 'NOT_SIGNED']], [[false, 'unknown', 'SIGNATURE_BROKEN']]]);
        // Its maker's name, on a certificate somebody made themselves.
        expect(await read('Stichting Blender Foundation', true)).toEqual([[false, 'unknown', 'NOT_SIGNED']]);
    });

    it('the version of a whole uninstall entry is enough: nothing is started', async () => {
        const m = madeUpMachine({ platform: 'win32', places: WINDOWS, signed, files: { [WIN_BLENDER]: '' }, registry: { 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall': fixture('reg-uninstall.txt') } });
        expect((await lookForTools(m, { known: [], apart: [] })).found).toMatchObject([{ publisherChecked: true, toolVersion: '4.5.1', problem: null }]);
        expect(m.started).toEqual([]);
    });
});

describe('Unity’s own program', () => {
    const list = '/opt/u/unity';
    const editor = `${HOME}/Unity/Hub/Editor/6000.3.2f1/Editor/Unity`;
    const machine = (answer: MadeUp['answers'] extends infer A | undefined ? (A extends Record<string, infer B> ? B : never) : never, more: Partial<MadeUp> = {}) =>
        madeUpMachine({ platform: 'linux', places: { home: HOME }, files: { [list]: '', [editor]: '', '/v/6000.7.1f1/Editor/Unity': '' }, path: ['/opt/u'], answers: { [list]: answer }, ...more });
    const whole = unityList('/v/');

    it('is asked for its list, with the format named, and never the Hub', async () => {
        const m = machine({ exitCode: 0, text: whole });
        expect(short(await lookForTools(m, { known: [], apart: [] }))).toEqual(['UNITY 6000.7.1f1 VENDOR /v/6000.7.1f1/Editor/Unity', `UNITY 6000.3.2f1 FOLDER ${editor}`]);
        expect(m.started).toEqual([{ program: list, args: ['editors', '-i', '--format', 'json'] }]);
        // It reports nothing of our asking to Unity.
        expect(m.told).toEqual([{ UNITY_NO_CLI_INVOKED_TELEMETRY: '1', UNITY_NO_CRASH_REPORT: '1', UNITY_NO_CLOUD: '1' }]);
    });

    it.each([
        ['cut in the middle', { exitCode: 0, text: whole.slice(0, 120) }, ['UNITY_LIST_UNREADABLE']],
        ['longer than is kept', { exitCode: 0, text: whole, cut: true }, ['UNITY_LIST_UNREADABLE']],
        ['no JSON', { exitCode: 0, text: 'Usage: unity' }, ['UNITY_LIST_UNREADABLE']],
        ['an envelope that failed', { exitCode: 1, text: '{"success":false,"data":null,"errors":["no"]}' }, ['UNITY_LIST_UNREADABLE']],
        ['a list with names we do not know', { exitCode: 0, text: '{"success":true,"data":[{"v":"6000.7.1f1","at":"/v"}]}' }, ['UNITY_LIST_UNREADABLE']],
        ['nothing in time', { end: 'TOO_LONG', exitCode: null, text: '' }, ['UNITY_LIST_NO_ANSWER']],
        ['that there is none', { exitCode: 11, text: '' }, []],
        ['an empty list', { exitCode: 0, text: '{"success":true,"data":{"editors":[]}}' }, []],
    ] as const)('answers %s: the next place is asked, and the page is told', async (_what, answer, notes) => {
        const r = await lookForTools(machine(answer), { known: [], apart: [] });
        expect(short(r)).toEqual([`UNITY 6000.3.2f1 FOLDER ${editor}`]);
        expect(r.notes).toEqual(notes);
    });

    it('is not started when Unity did not sign it, on a system where that can be asked', async () => {
        const at = '/opt/u/unity';
        const m = madeUpMachine({ platform: 'darwin', files: { [at]: '' }, path: ['/opt/u'], signed: { [at]: 'Somebody Else' }, answers: { [at]: { exitCode: 0, text: whole } } });
        expect(await lookForTools(m, { known: [], apart: [] })).toEqual({ found: [], gone: [], notes: ['UNITY_LIST_NOT_ASKED'] });
        expect(m.started).toEqual([]);
    });

    it('others are called so too: the editor itself, and a program of the system’s, are never started', async () => {
        const onWindows = madeUpMachine({ platform: 'win32', places: WINDOWS, files: { [WIN_UNITY]: '' }, path: [WIN_UNITY.slice(0, -'\\Unity.exe'.length)], signed: { [WIN_UNITY]: 'Unity Technologies ApS' } });
        const onLinux = madeUpMachine({ platform: 'linux', files: { '/usr/bin/unity': '' }, path: ['/usr/bin'] });
        // A disk that gives the name back as it was asked for.
        const small = '/V/Unity.app/Contents/MacOS/unity';
        const onMac = madeUpMachine({ platform: 'darwin', files: { [small]: '' }, path: ['/V/Unity.app/Contents/MacOS'], signed: { [small]: 'Unity Technologies ApS' } });
        await lookForTools(onWindows, { known: [], apart: [] });
        await lookForTools(onMac, { known: [], apart: [] });
        await lookForTools(onLinux, { known: [], apart: [] });
        expect([onWindows.started, onMac.started, onLinux.started]).toEqual([[], [], []]);
    });
});

describe('one that is broken hides nothing', () => {
    it('a file that is no list is noted, and the next place is tried', async () => {
        const r = await look({
            platform: 'win32',
            places: WINDOWS,
            files: { [WIN_UNREAL]: '', [WIN_UNITY]: '', 'C:\\ProgramData\\Epic\\UnrealEngineLauncher\\LauncherInstalled.dat': fixture('LauncherInstalled.dat').slice(0, 90), 'C:\\Users\\author\\AppData\\Roaming\\UnityHub\\editors.json': '{"data":[' },
        });
        expect(short(r)).toEqual([`UNITY 6000.7.1f1 FOLDER ${WIN_UNITY}`, `UNREAL 5.9 FOLDER ${WIN_UNREAL}`]);
        expect(r.notes).toEqual(['UNITY_FILE_UNREADABLE', 'UNREAL_FILE_UNREADABLE']);
    });

    it('a place that cannot be listed is noted, and the others are still shown', async () => {
        const r = await look({ platform: 'darwin', broken: ['/Applications/Autodesk'], files: { [MAC_UNREAL]: '', '/opt/Maya.app/Contents/bin/maya': '' }, path: ['/opt/Maya.app/Contents/bin'] });
        expect(r.found.map((f) => f.tool)).toEqual(['MAYA', 'UNREAL']);
        expect(r.notes).toEqual(['MAYA_PLACE_FAILED']);
    });

    it('a program that hangs is one without a version, and the others are still shown', async () => {
        const r = await look({ platform: 'linux', files: { '/usr/bin/blender': '', '/opt/b/blender': '', '/usr/autodesk/maya2027/bin/maya': '' }, path: ['/usr/bin', '/opt/b'], answers: { '/usr/bin/blender': { end: 'TOO_LONG', exitCode: null }, '/opt/b/blender': { exitCode: 0, text: 'Blender 4.5.1' } } });
        expect(r.found.map((f) => [f.tool, f.toolVersion, f.problem])).toEqual([
            ['BLENDER', 'unknown', 'NO_ANSWER'],
            ['BLENDER', '4.5.1', null],
            ['MAYA', '2027', null],
        ]);
    });

    it('more than are kept is said, and none known from before is what is left out', async () => {
        const files = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`/usr/autodesk/maya${2000 + i}/bin/maya`, '']));
        const last = '/usr/autodesk/maya2029/bin/maya';
        const r = await look({ platform: 'linux', files }, [{ id: 'k', tool: 'MAYA', executable: last, foundBy: 'FOLDER', chosenByAuthor: false }]);
        expect([r.found.length, r.notes, r.found.some((f) => f.executable === last)]).toEqual([20, ['MAYA_CUT'], true]);
    });
});

it('a version a file gives is a claim: one that is no version is none', async () => {
    const r = await look({ platform: 'win32', places: WINDOWS, files: { [WIN_UNREAL.replace('C:\\Program Files\\Epic Games\\UE_5.9', 'D:\\x')]: '' }, registry: { 'HKLM\\SOFTWARE\\EpicGames\\Unreal Engine': 'HKEY_LOCAL_MACHINE\\SOFTWARE\\EpicGames\\Unreal Engine\\<b>now\n    InstalledDirectory    REG_SZ    D:\\x\n' } });
    expect(r.found).toMatchObject([{ toolVersion: 'unknown' }]);
});
