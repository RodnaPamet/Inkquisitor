/** Engine records (Phase 13.1): what makes one current, what is pinned, and the script that makes one. */
import { existsSync, readdirSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { COMMANDS, type CatalogueEntry } from '@/lib/tools/catalogue';
import { sha256Of } from '@/lib/tools/command';
import { TOOLS, type EditorAdapter } from '@/lib/tools/contract';
import { FAKE_VERSION, fakeCommand, offerFakeTool } from '@/lib/tools/fake';
import { keepPictures, makePicturesFolder, readRecordArgs, RECORDER_COMES_WITH, recordOf, runRecorder, type Recorder } from '@/lib/tools/record-run';
import { bridgeHashOf, contractHashFrom, contractHashOf, engineRecordSchema, entrySource, filesHash, isRecordFileName, readFolder, readRecord, readRecords, recordFactsAt, recordFileName, recordStateFor, RECORDS_FOLDER, staleLines, systemHere, type RecordQuery } from '@/lib/tools/records';
import { BRIDGE_FOLDER } from '@/lib/tools/records';
import { BRIDGE_FOLDERS } from '../../helpers/bridge-folders';
import { aRecord, BRIDGE_NOW, contractNow, factsOf } from '../../helpers/engine-records';

const ROOT = path.join(__dirname, '../../..');
const asked: RecordQuery = { tool: 'UNREAL', version: '5.9.1', os: { system: 'WINDOWS', arch: 'X64' }, command: 'project.check' };
const line = (result: 'PASS' | 'FAIL' | 'NOT_RUN', contractSha256 = contractNow('project.check')) => ({ 'project.check': { result, contractSha256 } });

describe('whether a command was seen to work here', () => {
    it('is CURRENT for the very version and system it was run on', () => {
        expect(recordStateFor(asked, factsOf([aRecord()]))).toBe('CURRENT');
        expect(recordStateFor(asked, factsOf([aRecord({ os: { system: 'WINDOWS', arch: 'X64', release: '10.0.19045' } })]))).toBe('CURRENT'); // the release is kept, not compared
    });
    it('is not, for another version, system, processor, tool or command', () => {
        const facts = factsOf([aRecord()]);
        const others: Partial<RecordQuery>[] = [{ version: '5.9.2' }, { version: '5.9' }, { os: { system: 'MACOS', arch: 'X64' } }, { os: { system: 'WINDOWS', arch: 'ARM64' } }, { tool: 'UNITY' }, { command: 'scene.describe' }, { command: 'views.capture' }];
        for (const other of others) expect([other, recordStateFor({ ...asked, ...other }, facts)]).toEqual([other, 'NONE']);
    });
    it('is STALE once the bridge or the contract of that command moved, and CURRENT again with a new run', () => {
        const olderBridge = aRecord({ bridgeSha256: sha256Of('an older bridge') });
        const olderContract = aRecord({ commands: line('PASS', sha256Of('an older contract')) });
        expect(recordStateFor(asked, factsOf([olderBridge]))).toBe('STALE');
        expect(recordStateFor(asked, factsOf([olderContract]))).toBe('STALE');
        expect(recordStateFor(asked, factsOf([olderBridge, aRecord({ date: '2027-03-01' })]))).toBe('CURRENT');
        expect(staleLines(olderBridge, factsOf([]))).toEqual(['project.check']);
        expect(staleLines(aRecord(), factsOf([]))).toEqual([]);
    });
    it('a failure counts as no record, the newest one speaks, and on one day the failure does', () => {
        expect(recordStateFor(asked, factsOf([aRecord({ commands: line('FAIL') })]))).toBe('NONE');
        expect(recordStateFor(asked, factsOf([aRecord({ date: '2027-03-01', commands: line('FAIL') }), aRecord()]))).toBe('NONE');
        expect(recordStateFor(asked, factsOf([aRecord({ commands: line('FAIL') }), aRecord({ date: '2027-03-01' })]))).toBe('CURRENT');
        expect(recordStateFor(asked, factsOf([aRecord(), aRecord({ commands: line('FAIL') })]))).toBe('NONE');
        expect(recordStateFor(asked, factsOf([aRecord({ commands: line('NOT_RUN'), date: '2027-03-01' }), aRecord()]))).toBe('CURRENT');
    });
    it('is never CURRENT where a hash cannot be worked out, nor with no record', async () => {
        expect(recordStateFor(asked, { ...factsOf([aRecord()]), bridgeSha256: () => null })).toBe('STALE');
        expect(recordStateFor(asked, { ...factsOf([aRecord()]), contractSha256: () => null })).toBe('STALE');
        expect(recordStateFor(asked, factsOf([]))).toBe('NONE');
        const own = await mkdtemp(path.join(os.tmpdir(), 'ink-empty-'));
        try {
            for (const tool of TOOLS) expect(recordStateFor({ ...asked, tool }, recordFactsAt(path.join(own, 'no-such-folder')))).toBe('NONE');
        } finally {
            await rm(own, { recursive: true, force: true });
        }
    });
});

describe('a record file', () => {
    it('names no person, holds a line for a command we have, and pins both hashes', () => {
        expect(engineRecordSchema.safeParse(aRecord()).success).toBe(true);
        const bad: object[] = [{ role: 'Someone Real' }, { version: '5.9.1 (someone)' }, { commands: {} }, { commands: { 'no.such': { result: 'PASS', contractSha256: BRIDGE_NOW } } }, { commands: { 'project.check': { result: 'PASS', contractSha256: null } } }, { commands: { 'project.check': { result: 'OK', contractSha256: BRIDGE_NOW } } }, { bridgeSha256: null }, { note: 'x' }, { date: '2027-02-30' }, { tool: 'FAKE' }, { formatVersion: 2 }];
        for (const over of bad) expect([over, engineRecordSchema.safeParse({ ...aRecord(), ...over }).success]).toEqual([over, false]);
    });
    it('may be one of our own application, with no bridge and no contract', () => {
        const desktop = { ...aRecord(), tool: 'desktop', version: '1.0.0', bridgeSha256: null, commands: { 'first-run': { result: 'PASS', contractSha256: null } } };
        const parsed = engineRecordSchema.parse(desktop);
        expect(recordFileName(parsed)).toBe('desktop-1.0.0-2027-02-01.json');
        expect(staleLines(parsed, factsOf([]))).toEqual([]);
        expect(engineRecordSchema.safeParse({ ...desktop, bridgeSha256: BRIDGE_NOW }).success).toBe(false);
        expect(engineRecordSchema.safeParse({ ...desktop, commands: { 'first-run': { result: 'PASS', contractSha256: BRIDGE_NOW } } }).success).toBe(false);
    });
    it('is read only under its own name', () => {
        const text = JSON.stringify(aRecord());
        for (const name of ['unreal-5.9.1-2027-02-01.json', 'unreal-5.9.1-2027-02-01-2.json']) expect(readRecord(name, text).record).not.toBeNull();
        for (const name of ['unreal-5.9.2-2027-02-01.json', 'unity-5.9.1-2027-02-01.json', 'unreal-5.9.1-2027-02-01-1.json', 'unreal-5.9.1-2027-02-01-copy.json', 'notes.json']) expect([name, readRecord(name, text).record]).toEqual([name, null]);
        expect(readRecord('unreal-5.9.1-2027-02-01.json', '{').record).toBeNull();
        expect(isRecordFileName(recordFileName(aRecord(), 12), aRecord())).toBe(true);
    });
});

describe('what is pinned', () => {
    it("the bridge's folder: each name and each byte, but not a Windows checkout's line ends or a program's leftovers", async () => {
        const files = [{ path: 'a.py', bytes: Buffer.from('one\ntwo\n') }, { path: 'b/c.bin', bytes: Buffer.from([0, 13, 10]) }];
        const now = filesHash(files);
        expect(filesHash([...files].reverse())).toBe(now);
        expect(filesHash([{ ...files[0], bytes: Buffer.from('one\r\ntwo\r\n') }, files[1]])).toBe(now);
        for (const other of [[{ ...files[0], bytes: Buffer.from('one\ntwo') }, files[1]], [{ ...files[0], path: 'A.py' }, files[1]], [files[0], { ...files[1], bytes: Buffer.from([0, 10]) }], [files[0]]]) expect(filesHash(other)).not.toBe(now);
        expect(filesHash([])).toBeNull();
        const at = await mkdtemp(path.join(os.tmpdir(), 'ink-bridge-'));
        try {
            const bridge = path.join(at, BRIDGE_FOLDER.UNREAL);
            await mkdir(path.join(bridge, '__pycache__'), { recursive: true });
            await writeFile(path.join(bridge, 'a.py'), 'x');
            const before = bridgeHashOf(at, 'UNREAL');
            expect(before).not.toBeNull();
            await writeFile(path.join(bridge, '__pycache__/a.pyc'), 'y');
            expect(bridgeHashOf(at, 'UNREAL')).toBe(before);
            expect(readFolder(bridge).map((f) => f.path)).toEqual(['a.py']);
            await symlink(at, path.join(bridge, 'link'), 'junction');
            expect(bridgeHashOf(at, 'UNREAL')).toBeNull();
            expect(bridgeHashOf(at, 'MAYA')).toBeNull();
        } finally {
            await rm(at, { recursive: true, force: true });
        }
    });
    it("the contract of one command: both files and its own entry, and not another command's", async () => {
        const read = (f: string) => readFile(path.join(ROOT, 'src/lib/tools', f), 'utf8');
        const now = { contract: await read('contract.ts'), effects: await read('effects.ts'), catalogue: await read('catalogue.ts') };
        const entry: CatalogueEntry = COMMANDS['scene.describe'];
        const hash = contractHashFrom(now, 'scene.describe', entry);
        expect(hash).toBe(contractHashOf(ROOT, 'scene.describe'));
        expect(contractHashFrom({ ...now, contract: `${now.contract}//` }, 'scene.describe', entry)).not.toBe(hash);
        expect(contractHashFrom({ ...now, effects: `${now.effects}//` }, 'scene.describe', entry)).not.toBe(hash);
        const own = entrySource(now.catalogue, 'scene.describe')!;
        expect(contractHashFrom({ ...now, catalogue: now.catalogue.replace(own, own.replace('2 * MINUTE', '3 * MINUTE')) }, 'scene.describe', entry)).not.toBe(hash);
        const others = entrySource(now.catalogue, 'nav.bake')!;
        expect(contractHashFrom({ ...now, catalogue: now.catalogue.replace(others, others.replace('30 * MINUTE', '3 * MINUTE')) }, 'scene.describe', entry)).toBe(hash);
        // a bound that stands elsewhere in the catalogue reaches the hash through what the entry comes to
        for (const over of [{ timeLimitMs: 1 }, { answerMaxBytes: 1 }, { writes: ['.txt'] }]) expect(contractHashFrom(now, 'scene.describe', { ...entry, ...over })).not.toBe(hash);
        expect(contractHashFrom(now, 'scene.describe', { ...entry, args: z.strictObject({}) })).not.toBe(hash);
        expect(contractHashFrom({ ...now, contract: now.contract.replace(/\n/g, '\r\n'), catalogue: now.catalogue.replace(/\n/g, '\r\n') }, 'scene.describe', entry)).toBe(hash);
    });
    it('every command of the catalogue has a contract hash of its own', () => {
        const hashes = (Object.keys(COMMANDS) as (keyof typeof COMMANDS)[]).map((id) => contractHashOf(ROOT, id));
        expect(hashes).not.toContain(null);
        expect(new Set(hashes).size).toBe(hashes.length);
    });
    it('each tool has the bridge folder its licence was decided for', () => {
        expect(Object.values(BRIDGE_FOLDER).sort()).toEqual(Object.keys(BRIDGE_FOLDERS).sort());
    });
});

describe('the script', () => {
    it('takes a tool, a role and a version, and no project', () => {
        expect(readRecordArgs(['--tool', 'unreal', '--role', 'TESTER'])).toEqual({ ok: true, tool: 'UNREAL', role: 'TESTER', version: null, pictures: null });
        for (const bad of [[], ['--tool', 'unreal'], ['--tool', 'fake', '--role', 'OWNER'], ['--tool', 'constructor', '--role', 'OWNER'], ['--tool', 'unreal', '--role', 'Someone'], ['--tool', 'unreal', '--role', 'OWNER', '--project', '/x'], ['--tool'], ['--tool', 'unreal', '--tool', 'unity', '--role', 'OWNER']]) expect([bad, readRecordArgs(bad).ok]).toEqual([bad, false]);
        expect(Object.keys(RECORDER_COMES_WITH).sort()).toEqual([...TOOLS, 'desktop'].sort());
    });

    it('takes a folder for the pictures: under the working directory, never among the records, and nowhere else', () => {
        const at = { cwd: path.resolve('/work/repo'), recordsFolder: path.resolve('/work/repo', RECORDS_FOLDER) };
        const asked = (folder: string) => readRecordArgs(['--tool', 'blender', '--role', 'NIGHTLY_JOB', '--pictures', folder], at);
        expect(asked('engine-pictures')).toEqual({ ok: true, tool: 'BLENDER', role: 'NIGHTLY_JOB', version: null, pictures: path.join(at.cwd, 'engine-pictures') });
        expect(asked(path.join(at.cwd, 'out', 'pictures'))).toMatchObject({ ok: true, pictures: path.join(at.cwd, 'out', 'pictures') });
        expect(asked('..records')).toMatchObject({ ok: true }); // a name that only begins with two dots is under it
        for (const bad of ['', '.', '..', '../elsewhere', 'a/../../elsewhere', path.resolve('/tmp/pictures'), path.resolve('/work/repo-2/pictures'), path.resolve('/work'), RECORDS_FOLDER, `${RECORDS_FOLDER}/pictures`, path.join(at.recordsFolder, 'a', 'b')]) expect([bad, asked(bad).ok]).toEqual([bad, false]);
        expect(readRecordArgs(['--tool', 'blender', '--role', 'OWNER', '--pictures']).ok).toBe(false);
        expect(readRecordArgs(['--tool', 'blender', '--role', 'OWNER', '--pictures', 'a', '--pictures', 'b'], at).ok).toBe(false);
    });

    /** Every project the runs of this file were given. */
    const projects: string[] = [];
    const recorder = (over: { wrap?: (a: EditorAdapter) => EditorAdapter; noDisk?: boolean } = {}): Recorder => ({
        tool: 'UNREAL',
        makeProject: async (folder) => {
            projects.push(folder);
            expect(readdirSync(folder)).toEqual([]);
            if (over.noDisk) throw new Error('no disk');
            await writeFile(path.join(folder, 'Game.txt'), 'a new project');
        },
        makeAdapter: ({ projectRoot, jobsRoot, verifyMac }) => {
            expect(projectRoot).toBe(projects.at(-1));
            const { adapter } = offerFakeTool({ allowFake: true, tool: 'UNREAL', projectRoot, jobsRoot, verifyMac })!;
            return over.wrap ? over.wrap(adapter) : adapter;
        },
        cases: [
            { command: { id: 'project.check', version: 1, args: {}, plan: null }, effects: ['READ'] },
            { command: { id: 'views.capture', version: 1, args: { file: null, views: ['FRONT'], width: 64, height: 64 }, plan: null }, effects: ['READ'], outputsHold: (files) => files[0].bytes.readUInt32BE(16) === 64 },
            { command: { id: 'asset.validate', version: 1, args: { file: 'none.glb' }, plan: null } as never, effects: ['READ'] },
            { command: { id: 'nav.bake', version: 1, args: {}, plan: null } as never, effects: ['WRITE_FILE'] },
            { command: fakeCommand('fake.place', { objects: [{ inkId: 'ink00000001', name: 'Gate', at: [1, 2, 3] }] }), effects: ['WRITE_SCENE'] },
        ],
    });
    const options = { signal: new AbortController().signal, deadlineMs: 60_000 };

    it('drives the adapter in a project it makes and removes, reads and writes, and says what it saw', async () => {
        const run = (await runRecorder(recorder(), (found) => found[0], options))!;
        try {
            expect(Object.fromEntries(run.results)).toEqual({ 'project.check': 'PASS', 'views.capture': 'PASS', 'asset.validate': 'FAIL', 'nav.bake': 'NOT_RUN', 'fake.place': 'PASS' });
            expect(run.pictures).toEqual([{ name: 'views.capture-1.png', sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }]);
            expect(existsSync(run.jobsRoot)).toBe(true); // the pictures stay for the person
            // and the run says where each lies: under its own folder, the very bytes it hashed
            expect([...run.pictureFiles.keys()]).toEqual(run.pictures.map((p) => p.name));
            for (const p of run.pictures) {
                expect(path.relative(run.jobsRoot, run.pictureFiles.get(p.name)!)).not.toMatch(/^\.\./);
                expect(sha256Of(await readFile(run.pictureFiles.get(p.name)!))).toBe(p.sha256);
            }
            const about = { os: { system: 'LINUX', arch: 'X64' } as const, release: '6.18', date: '2027-02-01', role: 'TESTER' as const };
            expect(recordOf(run, about, factsOf([]))).toBeNull(); // the fake's own command is in no catalogue
            const known = { ...run, results: new Map([...run.results].filter(([id]) => id !== 'fake.place')) };
            const record = recordOf(known, about, factsOf([]))!;
            expect(record).toMatchObject({ tool: 'UNREAL', version: FAKE_VERSION, bridgeSha256: BRIDGE_NOW, commands: { 'project.check': { result: 'PASS', contractSha256: contractNow('project.check') } } });
            expect(recordOf(known, about, { ...factsOf([]), bridgeSha256: () => null })).toBeNull();
        } finally {
            await rm(run.jobsRoot, { recursive: true, force: true });
        }
    });

    it("keeps the pictures under the record's names, each copy held to the record's hash, and with no folder asked for copies nothing", async () => {
        const run = (await runRecorder(recorder(), (found) => found[0], options))!;
        const cwd = await mkdtemp(path.join(os.tmpdir(), 'ink-pictures-'));
        const at = { cwd, recordsFolder: path.join(cwd, RECORDS_FOLDER) };
        try {
            const [picture] = run.pictures;
            const bytes = await readFile(run.pictureFiles.get(picture.name)!);

            // no option, no folder: the script is given null and nothing is made
            expect(readRecordArgs(['--tool', 'blender', '--role', 'TESTER'], at)).toMatchObject({ ok: true, pictures: null });
            expect(readdirSync(cwd)).toEqual([]);

            // the folder is made by us, new or empty, and only where it may be
            const folder = (await makePicturesFolder(path.join(cwd, 'out', 'pictures'), at))!;
            expect(readdirSync(folder)).toEqual([]);
            expect(await makePicturesFolder(folder, at)).toBe(folder); // there and empty
            expect(await keepPictures(run, run, folder)).toEqual([{ ...picture, kept: 'KEPT' }]);
            expect(readdirSync(folder)).toEqual(['views.capture-1.png']);
            expect((await readFile(path.join(folder, picture.name))).equals(bytes)).toBe(true);
            expect(await makePicturesFolder(folder, at)).toBeNull(); // no longer empty
            expect((await keepPictures(run, run, folder))[0].kept).toBe('MISSING'); // and never written over
            expect((await readFile(path.join(folder, picture.name))).equals(bytes)).toBe(true);
            for (const bad of [cwd, os.tmpdir(), at.recordsFolder, path.join(at.recordsFolder, 'pictures')]) expect([bad, await makePicturesFolder(bad, at)]).toEqual([bad, null]);
            expect(existsSync(at.recordsFolder)).toBe(false);
            if (process.platform !== 'win32') {
                // a link that leads out of the working directory is followed before it is believed
                const outside = await mkdtemp(path.join(os.tmpdir(), 'ink-pictures-outside-'));
                try {
                    await symlink(outside, path.join(cwd, 'linked'));
                    expect(await makePicturesFolder(path.join(cwd, 'linked', 'pictures'), at)).toBeNull();
                    expect(await makePicturesFolder(path.join(cwd, 'linked', 'a', 'b'), at)).toBeNull();
                    expect(readdirSync(outside)).toEqual([]); // and nothing was made where it leads
                    // nor among the records, by a link to them or to a folder above them
                    await mkdir(at.recordsFolder, { recursive: true });
                    await symlink(at.recordsFolder, path.join(cwd, 'records-link'));
                    await symlink(path.dirname(at.recordsFolder), path.join(cwd, 'docs-link'));
                    expect(await makePicturesFolder(path.join(cwd, 'records-link'), at)).toBeNull();
                    expect(await makePicturesFolder(path.join(cwd, 'records-link', 'pictures'), at)).toBeNull();
                    expect(await makePicturesFolder(path.join(cwd, 'docs-link', path.basename(at.recordsFolder), 'pictures'), at)).toBeNull();
                    expect(readdirSync(at.recordsFolder)).toEqual([]);
                    // a link that leads nowhere is not a folder to make, and one inside the working directory is fine
                    await symlink(path.join(outside, 'not-there'), path.join(cwd, 'dangling'));
                    expect(await makePicturesFolder(path.join(cwd, 'dangling'), at)).toBeNull();
                    expect(await makePicturesFolder(path.join(cwd, 'dangling', 'pictures'), at)).toBeNull();
                    expect(readdirSync(outside)).toEqual([]);
                    await symlink(path.join(cwd, 'out'), path.join(cwd, 'inside-link'));
                    expect(await makePicturesFolder(path.join(cwd, 'inside-link', 'more'), at)).toBe(path.join(await realpath(cwd), 'out', 'more'));
                    await rm(at.recordsFolder, { recursive: true });
                } finally {
                    await rm(outside, { recursive: true, force: true });
                }
            }

            // a picture that is not the one the record names by hash: said, and no copy of it stays
            const other = (await makePicturesFolder(path.join(cwd, 'other'), at))!;
            const wrong = { pictures: [{ name: picture.name, sha256: sha256Of(Buffer.from('another picture')) }] };
            expect(await keepPictures(run, wrong, other)).toEqual([{ ...wrong.pictures[0], kept: 'DIFFERS' }]);
            expect(readdirSync(other)).toEqual([]);
            // a file that changed after the run hashed it
            await writeFile(run.pictureFiles.get(picture.name)!, 'changed since');
            expect((await keepPictures(run, run, other))[0].kept).toBe('DIFFERS');
            // a picture the run has no file for, or whose file is gone; the next one is still kept
            await writeFile(run.pictureFiles.get(picture.name)!, bytes);
            const two = { pictures: [{ name: 'views.capture-9.png', sha256: picture.sha256 }, picture] };
            expect((await keepPictures(run, two, other)).map((p) => p.kept)).toEqual(['MISSING', 'KEPT']);
            expect(readdirSync(other)).toEqual(['views.capture-1.png']);
            await rm(run.pictureFiles.get(picture.name)!);
            expect((await keepPictures(run, run, (await makePicturesFolder(path.join(cwd, 'third'), at))!))[0].kept).toBe('MISSING');
        } finally {
            await rm(run.jobsRoot, { recursive: true, force: true });
            await rm(cwd, { recursive: true, force: true });
        }
    });

    it('a tool that says done and did nothing is a FAIL, and so is one that throws; the project is removed all the same', async () => {
        const lying = (a: EditorAdapter): EditorAdapter => new Proxy(a, { get: (t, k: keyof EditorAdapter) => (k === 'apply' ? async (...[, , cap]: Parameters<EditorAdapter['apply']>) => ({ outcome: 'EXECUTED', value: { changes: [], wrote: [], outputs: [], stateSha256: cap.stateSha256 } }) : k === 'observe' ? () => Promise.reject(new Error('x')) : typeof t[k] === 'function' ? (t[k] as (...x: unknown[]) => unknown).bind(t) : t[k]) });
        const run = (await runRecorder(recorder({ wrap: lying }), (found) => found[0], options))!;
        await rm(run.jobsRoot, { recursive: true, force: true });
        expect(Object.fromEntries(run.results)).toMatchObject({ 'project.check': 'FAIL', 'fake.place': 'FAIL' });
        await expect(runRecorder(recorder({ noDisk: true }), (found) => found[0], options)).rejects.toThrow('no disk');
        expect(await runRecorder(recorder(), () => null, options)).toBeNull();
    });

    it('a run the person stopped is no record: what was cut off is not a failure of the tool', async () => {
        const stop = new AbortController();
        const stopping = (a: EditorAdapter): EditorAdapter => new Proxy(a, { get: (t, k: keyof EditorAdapter) => (k === 'observe' ? (...x: Parameters<EditorAdapter['observe']>) => (stop.abort(), t.observe(...x)) : typeof t[k] === 'function' ? (t[k] as (...x: unknown[]) => unknown).bind(t) : t[k]) });
        expect(await runRecorder(recorder({ wrap: stopping }), (found) => found[0], { ...options, signal: stop.signal })).toBeNull();
    });

    it('leaves none of those projects behind', () => {
        expect(projects).toHaveLength(6);
        for (const p of projects) expect([path.basename(p).startsWith('inkquisitor-record-project-'), existsSync(p)]).toEqual([true, false]);
    });

    it('its record is read back from the folder and speaks for this repository', async () => {
        const at = await mkdtemp(path.join(os.tmpdir(), 'ink-records-'));
        try {
            await cp(path.join(ROOT, 'src/lib/tools'), path.join(at, 'src/lib/tools'), { recursive: true });
            await mkdir(path.join(at, BRIDGE_FOLDER.UNREAL), { recursive: true });
            await writeFile(path.join(at, BRIDGE_FOLDER.UNREAL, 'a.py'), 'x');
            await mkdir(path.join(at, RECORDS_FOLDER), { recursive: true });
            const facts = recordFactsAt(at);
            const record = aRecord({ bridgeSha256: facts.bridgeSha256('UNREAL')!, commands: { 'project.check': { result: 'PASS', contractSha256: facts.contractSha256('project.check')! } } });
            await writeFile(path.join(at, RECORDS_FOLDER, recordFileName(record)), JSON.stringify(record));
            await writeFile(path.join(at, RECORDS_FOLDER, 'README.md'), 'words');
            expect(readRecords(at)).toEqual([{ name: recordFileName(record), record }]);
            expect(recordStateFor(asked, recordFactsAt(at))).toBe('CURRENT');
            // Asked with no records handed over, as the tool host asks in service: the folder of the release it runs from is read.
            const cwd = jest.spyOn(process, 'cwd').mockReturnValue(at);
            try {
                jest.isolateModules(() => {
                    const fresh = jest.requireActual<typeof import('@/lib/tools/records')>('@/lib/tools/records');
                    expect(fresh.recordStateFor(asked)).toBe('CURRENT');
                    expect(fresh.recordStateFor({ ...asked, version: '5.9.2' })).toBe('NONE');
                });
            } finally {
                cwd.mockRestore();
            }
            await writeFile(path.join(at, BRIDGE_FOLDER.UNREAL, 'a.py'), 'y');
            expect(recordStateFor(asked, recordFactsAt(at))).toBe('STALE');
        } finally {
            await rm(at, { recursive: true, force: true });
        }
    });

    it('knows the systems a tool runs on', () => {
        expect(systemHere('win32', 'x64')).toEqual({ system: 'WINDOWS', arch: 'X64' });
        expect(systemHere('darwin', 'arm64')).toEqual({ system: 'MACOS', arch: 'ARM64' });
        expect(systemHere('freebsd', 'x64')).toBeNull();
        expect(systemHere('linux', 'riscv64')).toBeNull();
    });
});
