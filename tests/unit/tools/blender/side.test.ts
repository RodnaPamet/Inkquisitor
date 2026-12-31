/**
 * What Blender's side of the channel lets through and what it stops (Phase 14.2), on a runner that starts nothing: what is
 * opened, what a job has to leave behind before it is believed, what is ours in the project, and which Blender is taken.
 */
import { appendFile, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { engineNames } from '@/lib/game/asset/name-rules';
import { offerBlender } from '@/lib/tools/adapters/blender';
import { boxGlb } from '@/lib/tools/adapters/blender/check-box';
import { blenderProfile, StartRefusedError } from '@/lib/tools/adapters/blender/launch';
import { WrittenLedger } from '@/lib/tools/adapters/blender/ledger';
import { firstLine, runBlenderJob } from '@/lib/tools/adapters/blender/run-job';
import { blenderSupport, isThatVersion } from '@/lib/tools/adapters/blender/version';
import { COMMANDS, type CommandId } from '@/lib/tools/catalogue';
import { sha256Of } from '@/lib/tools/command';
import type { Command, ProjectPath, Session } from '@/lib/tools/contract';
import { ToolSlotTakenError } from '@/lib/tools/host/machine-lock';
import { LaunchRefusedError } from '@/lib/tools/launch';
import { aCall, allowed, carriedOut, connected, dryRunOf, planned } from '../../../helpers/adapter-contract';
import { EXPORTED, exportOf, lookAt, makeBlenderSubject, type BlenderSubject } from '../../../helpers/blender-tool';
import type { FakeRunner } from '../../../helpers/fake-runner';
import { HOSTILE_GLBS } from '../../../helpers/glb';
import { NO_PROGRAMS } from '../../../helpers/tool-host';

let s: BlenderSubject;
let session: Session;
let runner: FakeRunner;
const inProject = (...p: string[]) => path.join(s.projectRoot, ...p);
beforeEach(async () => {
    s = await makeBlenderSubject();
    runner = s.runner!;
    session = await connected(s);
});
afterEach(() => s.dispose());

const ask = async (id: string, args: object, call = aCall()) => {
    const r = await s.adapter.observe(session, { id, version: COMMANDS[id as CommandId].version, args, plan: null } as unknown as Command, call);
    return r.ok ? { ...r.value, folder: path.join(s.jobsRoot, call.callId) } : `${r.error.code}${r.error.detail ? ` ${r.error.detail}` : ''}`;
};
const looked = async () => ask('views.capture', lookAt().args);

describe('which Blender', () => {
    it.each([['5.2.6', 'YES'], ['5.2', 'YES'], ['5.3.0', 'UNTESTED'], ['6.0.1', 'UNTESTED'], ['5.1.9', 'NO'], ['4.5.1', 'NO'], ['5.20.0', 'UNTESTED'], ['unknown', 'NO'], ['', 'NO'], ['5.2.6; rm', 'NO']])('%s is %s', (version, said) => expect(blenderSupport(version)).toBe(said));

    it('what answers has to be what was found', async () => {
        expect([isThatVersion('5.2', '5.2.6'), isThatVersion('5.2.6', '5.2.6'), isThatVersion('5.2.6', '5.2.60'), isThatVersion('5.2', '5.20.1')]).toEqual([true, true, false, false]);
        const other = await makeBlenderSubject({ runs: '5.2.7' });
        const r = await other.adapter.observe(await connected(other), other.reading, aCall());
        await other.dispose();
        expect(r).toMatchObject({ ok: false, error: { code: 'VERSION_UNSUPPORTED', detail: 'CHANGED' } });
    });

    it('one that nobody has checked looks, and is never written with', async () => {
        const newer = await makeBlenderSubject({ version: '5.3.0', runs: '5.3.0' });
        const open = await connected(newer);
        expect(await newer.adapter.observe(open, newer.reading, aCall())).toMatchObject({ ok: true });
        const c = await planned(newer, exportOf(1));
        expect(await newer.adapter.dryRun(open, c, aCall())).toMatchObject({ ok: false, error: { code: 'VERSION_UNSUPPORTED', detail: 'UNTESTED' } });
        // nor by a yes that another version was given
        const call = aCall();
        const cap = allowed(newer, open, c, await dryRunOf(s, session, await planned(s, exportOf(1))), call);
        expect(await newer.adapter.apply(open, c, cap, call)).toMatchObject({ outcome: 'FAILED', error: { code: 'VERSION_UNSUPPORTED', detail: 'UNTESTED' } });
        expect(await readdir(newer.projectRoot)).not.toContain('Models');
        await newer.dispose();
    });
});

describe('what is opened', () => {
    it.each<[string, string, object, string]>([
        ['no open scene', 'scene.describe', { file: null, inkIds: null, limit: 1 }, 'INVALID_ARGS NO_OPEN_SCENE'],
        ['a file that is not there', 'asset.validate', { file: 'none.glb' }, 'INVALID_ARGS NO_SUCH_FILE'],
        ['a format that waits for 14.4', 'asset.validate', { file: 'a.fbx' }, 'INVALID_ARGS FORMAT'],
        ['a view the sheet has not', 'views.capture', { ...lookAt().args, views: ['TOP'] }, 'INVALID_ARGS VIEW_NOT_MADE_TOP'],
        ['a picture that is not square', 'views.capture', { ...lookAt().args, height: 65 }, 'INVALID_ARGS PICTURE_SIZE'],
        ['a picture larger than the sheet’s', 'views.capture', { ...lookAt().args, width: 1_024, height: 1_024 }, 'INVALID_ARGS PICTURE_SIZE'],
    ])('%s is refused, and nothing is started', async (_, id, args, said) => {
        expect(await ask(id, args)).toBe(said);
        expect(runner.jobs).toEqual([]);
    });

    it('a file whose own claims do not fit is never handed to Blender', async () => {
        expect(HOSTILE_GLBS.length).toBeGreaterThan(5);
        for (const [name, make, reason] of HOSTILE_GLBS) {
            await writeFile(inProject('hostile.glb'), make());
            expect([name, await ask('asset.validate', { file: 'hostile.glb' })]).toEqual([name, /TOO_/.test(reason) ? expect.stringMatching(/^TOO_LARGE \w*TOO_\w+$/) : `INVALID_ARGS ${reason}`]);
        }
        expect(runner.jobs).toEqual([]);
    });

    it('a link out of the project is not followed', async () => {
        await writeFile(path.join(path.dirname(s.projectRoot), 'secret.glb'), boxGlb([1, 1, 1]));
        await symlink('../secret.glb', inProject('link.glb'));
        expect(await ask('asset.validate', { file: 'link.glb' })).toBe('PATH_REFUSED LEAVES_PROJECT');
    });
});

describe('what a job has to leave behind', () => {
    it.each<[string, NonNullable<FakeRunner['next']>, string]>([
        ['it ended well and left no result', async (f, said) => { await rm(path.join(f, 'result.json')); said.asLeft = true; }, 'TOOL_ERROR NO_RESULT'],
        ['Python failed', async (f, said) => { await rm(path.join(f, 'result.json')); said.asLeft = true; said.exitCode = 3; }, 'TOOL_ERROR PYTHON_ERROR'],
        ['the result is of another job', (_, said) => void (said.result.jobId = 'other'), 'TOOL_ERROR RESULT_OF_ANOTHER_JOB'],
        ['the exit code says otherwise', (_, said) => void (said.exitCode = 5), 'TOOL_ERROR RESULT_DISAGREES'],
        ['an output is not the one that was hashed', (f) => appendFile(path.join(f, 'out/sheet.png'), 'x'), 'TOOL_ERROR OUTPUT_DISAGREES'],
        ['an output has another hash', (_, said) => void (said.result.outputs[0]!.sha256 = sha256Of('other')), 'TOOL_ERROR OUTPUT_DISAGREES'],
        ['an output is missing', (f) => rm(path.join(f, 'out/sheet.png')), 'TOOL_ERROR OUTPUT_DISAGREES'],
        ['an output is a link', async (f) => { await rename(path.join(f, 'out/sheet.png'), path.join(f, 'real.png')); await symlink('../real.png', path.join(f, 'out/sheet.png')); }, 'TOOL_ERROR OUTPUT_DISAGREES'],
        ['the folder of the outputs is a link', async (f) => { await rename(path.join(f, 'out'), path.join(f, 'elsewhere')); await symlink('elsewhere', path.join(f, 'out')); }, 'TOOL_ERROR OUTPUT_DISAGREES'],
        ['the result is a link', async (f, said) => { said.asLeft = true; await rename(path.join(f, 'result.json'), path.join(f, 'r.json')); await symlink('r.json', path.join(f, 'result.json')); }, 'TOOL_ERROR NO_RESULT'],
    ])('%s', async (_, next, said) => {
        runner.next = next;
        expect(await looked()).toBe(said);
        expect(await looked()).toMatchObject({ outputs: [{ kind: 'PICTURE' }] });
    });

    it.each([['BUDGET_EXCEEDED', 'TOO_LARGE'], ['NOTHING_IMPORTED', 'INVALID_ARGS'], ['OPERATOR_CANCELLED', 'TOOL_ERROR']])('the runner’s own %s is %s, with one line and no path', async (code, as) => {
        runner.next = (_, said) => {
            Object.assign(said.result, { status: 'FAILED', commands: [], outputs: [], error: { code, detail: 'could not read /home/ada/secret/x.glb\nTraceback' } });
            said.exitCode = 5;
        };
        expect(await looked()).toBe(`${as} ${code}: could not read …`);
    });

    it('a call whose folder is there already is refused: an earlier try is never taken for this one', async () => {
        const call = aCall();
        await mkdir(path.join(s.jobsRoot, call.callId, 'out'), { recursive: true });
        await writeFile(path.join(s.jobsRoot, call.callId, 'result.json'), '{}');
        expect(await ask('views.capture', lookAt().args, call)).toBe('TOOL_ERROR JOB_FOLDER_USED');
        expect(runner.jobs).toEqual([]);
    });

    it.each<[string, () => Error, string]>([
        ['another program runs', () => new ToolSlotTakenError(), 'BUSY ANOTHER_PROGRAM'],
        ['nobody signed it any more', () => new StartRefusedError(), 'NOT_INSTALLED NOT_SIGNED'],
        ['there is no sandbox', () => new LaunchRefusedError('NO_SANDBOX'), 'NOT_INSTALLED NO_SANDBOX'],
    ])('%s: it says so', async (_, make, said) => {
        const folder = path.join(s.jobsRoot, 'one');
        const start = async () => Promise.reject(make());
        const job = runBlenderJob(start, { folder, executable: '/x', inputs: [], commands: [{ id: 'a', name: 'scene.describe', version: 2, params: {} }], seconds: 1, signal: new AbortController().signal });
        await expect(job).rejects.toMatchObject({ error: { code: said.split(' ')[0], detail: said.split(' ')[1] } });
        expect(await readdir(s.jobsRoot)).toEqual(['one']); // and no private folder
    });

    it.each([['TOO_LONG'], ['TOO_MUCH_MEMORY'], ['NOT_STARTED']] as const)('ended %s: it says which', async (end) => {
        const job = runBlenderJob(async () => ({ end, exitCode: null, gone: true }), { folder: path.join(s.jobsRoot, 'one'), executable: '/x', inputs: [], commands: [{ id: 'a', name: 'scene.describe', version: 2, params: {} }], seconds: 1, signal: new AbortController().signal });
        await expect(job).rejects.toMatchObject({ error: { code: 'TOOL_ERROR', detail: end } });
    });

    it('a tool’s own text is cut to a line that holds no path', () => {
        expect(firstLine('\n  Error in C:\\Users\\ada\\x.blend: no\u202e\nmore')).toBe('Error in …');
        // a person's name in a folder's
        expect(firstLine('Error in C:\\Users\\Ada Lovelace\\x.blend: no')).toBe('Error in …');
        expect(firstLine('could not read "/Users/Ada Lovelace/x.glb": no such file')).toBe('could not read …: no such file');
        expect(firstLine('12 m/s and/or no colour')).toBe('12 m/s and/or no colour');
        expect(firstLine('x'.repeat(999))).toHaveLength(200);
        expect(firstLine('')).toBe('');
    });
});

describe('what is ours in the project', () => {
    const write = async (n: number, to?: string) => carriedOut(s, session, await planned(s, exportOf(n, to)));

    it('a file of the author’s at the place of an export stays as it is', async () => {
        await mkdir(inProject('Models'));
        await writeFile(inProject(EXPORTED), 'theirs');
        const { dry, outcome } = await write(1);
        expect(dry).toMatchObject({ effects: ['WRITE_FILE', 'DESTROY'], changes: [{ op: 'UPDATE', editedByHand: true }] });
        expect(outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'EDITED_BY_HAND' } });
        expect(await readFile(inProject(EXPORTED), 'utf8')).toBe('theirs');
    });

    it('a plan whose file was changed after the approval is not carried out', async () => {
        const c = await planned(s, exportOf(1));
        await appendFile(inProject(c.plan!.path), ' ');
        expect((await carriedOut(s, session, c)).outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'STATE_CHANGED', detail: 'PLAN' } });
        expect(await readdir(s.projectRoot)).not.toContain('Models');
    });

    it('a new file is a write, and one of ours that is replaced is asked as DESTROY', async () => {
        expect((await write(1)).dry.effects).toEqual(['WRITE_FILE']);
        const second = await write(2);
        expect(second.dry.effects).toEqual(['WRITE_FILE', 'DESTROY']);
        expect(second.outcome.outcome).toBe('EXECUTED');
    });

    it('one that a rollback put back is still ours, and what is ours is known to the next start', async () => {
        await write(1);
        const first = await readFile(inProject(EXPORTED));
        await write(2);
        await writeFile(inProject(EXPORTED), first);
        const ledger = new WrittenLedger(s.dataFolder, s.projectRoot);
        expect(await ledger.isOurs(EXPORTED as ProjectPath, sha256Of(first))).toBe(true);
        expect((await dryRunOf(s, session, await planned(s, exportOf(2)))).changes).toMatchObject([{ editedByHand: false }]);
    });

    it('when our notes cannot be read, nothing is ours', async () => {
        await write(1);
        const [file] = (await readdir(s.dataFolder)).filter((n) => n.startsWith('blender-written-'));
        await writeFile(path.join(s.dataFolder, file!), '{"format":1,"files":[');
        expect(await new WrittenLedger(s.dataFolder, s.projectRoot).paths()).toEqual([]);
    });

    it('nothing is written among our own notes, over its own source, or with another ending', async () => {
        const c = await planned(s, exportOf(1, '.inkquisitor/local/x.glb'));
        expect(await s.adapter.dryRun(session, c, aCall())).toMatchObject({ ok: false, error: { code: 'PATH_REFUSED' } });
        for (const to of ['BOX-1.glb', 'x.fbx', '../x.glb']) expect(await s.adapter.dryRun(session, { ...exportOf(1, to), plan: c.plan }, aCall())).toMatchObject({ ok: false, error: { code: 'INVALID_ARGS' } });
    });

    it('an approved file is not made a second time, and nothing of a dry run or a read-back stays', async () => {
        const { outcome } = await write(1);
        if (outcome.outcome !== 'EXECUTED') throw new Error('not executed');
        expect(runner.jobs).toHaveLength(1);
        expect(await s.adapter.readBack(session, await planned(s, exportOf(1)), aCall())).toMatchObject({ ok: true, value: { verdict: 'MATCHED' } });
        expect(runner.jobs).toHaveLength(2); // the second Blender, which opened what lies there
        expect((await readdir(s.jobsRoot)).filter((n) => n.startsWith('own-') || n.endsWith('.home'))).toEqual([]);
        expect(outcome.value.outputs).toMatchObject([{ kind: 'REPORT', jobPath: 'export.json' }]);
    });

    it('a file that has our hash and does not open as what we made is no proof', async () => {
        await write(1);
        runner.next = (_, said) => void ((said.result.commands as { metrics: { triangles: number } }[])[0]!.metrics.triangles = 11);
        expect(await s.adapter.readBack(session, await planned(s, exportOf(1)), aCall())).toMatchObject({ ok: true, value: { verdict: 'MISMATCHED', differences: [{ fields: ['triangles'] }] } });
    });

    it('who hangs up while Blender works gets no file', async () => {
        const c = await planned(s, exportOf(1));
        const dry = await dryRunOf(s, session, c);
        const gone = new AbortController();
        const call = aCall({ signal: gone.signal });
        // another model under the same name: it is not made yet, so the apply starts Blender itself
        await writeFile(inProject('box-1.glb'), boxGlb([1, 1, 1], 'Cube.009'));
        runner.next = () => gone.abort();
        expect(await s.adapter.apply(session, c, allowed(s, session, c, dry, call), call)).toEqual({ outcome: 'UNKNOWN', reason: 'CONNECTION_LOST' });
        expect(await s.adapter.read(session, { limit: 5 }, aCall())).toMatchObject({ ok: true });
        expect(await readdir(s.projectRoot)).not.toContain('Models');
    });
});

describe('an FBX, and an approved version of an asset', () => {
    const TO = 'Models/gate.fbx' as ProjectPath;
    const FBX = { ...exportOf(1), args: { ...exportOf(1).args, engine: 'unity', to: TO } } as Command;
    /** The same content, written down at another hour. */
    const atAnotherHour = (bytes: Buffer): Buffer => Buffer.from(bytes.toString('utf8').replace(/"hour":\d+/, '"hour":0'));

    it('is written, opened again, and is the same one when it was made at another hour', async () => {
        const { dry, outcome } = await carriedOut(s, session, await planned(s, FBX));
        expect(dry).toMatchObject({ effects: ['WRITE_FILE'], writes: [TO], changes: [{ op: 'CREATE', where: TO }] });
        expect(outcome.outcome).toBe('EXECUTED');
        expect(runner.asked.at(-1)!.commands.map((c) => [c.name, c.params])).toEqual([['asset.import', { file: 'in/model.glb' }], ['export.fbx', { file: 'out/model.fbx', preset: 'UNITY' }]]);
        expect(await s.adapter.readBack(session, await planned(s, FBX), aCall())).toMatchObject({ ok: true, value: { verdict: 'MATCHED' } });

        const earlier = atAnotherHour(await readFile(inProject(TO)));
        await writeFile(inProject(TO), earlier);
        // Somebody else's, until we know that we wrote it: it is not even opened.
        const before = runner.jobs.length;
        expect(await dryRunOf(s, session, await planned(s, FBX))).toMatchObject({ changes: [{ op: 'UPDATE', editedByHand: true }] });
        expect(runner.jobs).toHaveLength(before);
        await new WrittenLedger(s.dataFolder, s.projectRoot).note(TO, sha256Of(earlier));
        session = await connected(s);
        expect(await dryRunOf(s, session, await planned(s, FBX))).toMatchObject({ changes: [], writes: [] });
        expect(await s.adapter.readBack(session, await planned(s, FBX), aCall())).toMatchObject({ ok: true, value: { verdict: 'MATCHED' } });
        // Another model under it is another content.
        const other = { ...FBX, args: { ...FBX.args, file: 'box-2.glb' } } as Command;
        expect(await dryRunOf(s, session, await planned(s, other))).toMatchObject({ changes: [{ op: 'UPDATE', editedByHand: false }] });
    });

    it('is for one engine, and a GLB for none; and one model is named, of the project or of the assets', async () => {
        const c = await planned(s, FBX);
        const asset = { assetVersionId: 'version000001', sha256: sha256Of('shown') };
        for (const args of [{ ...FBX.args, engine: null }, { ...exportOf(1).args, engine: 'unity' }, { ...FBX.args, engine: 'godot' }, { ...FBX.args, asset }, { ...FBX.args, file: null }, { ...FBX.args, file: 'gate.fbx' }])
            expect(await s.adapter.dryRun(session, { ...c, args } as Command, aCall())).toMatchObject({ ok: false, error: { code: 'INVALID_ARGS' } });
        expect(runner.jobs).toEqual([]);
    });

    it('a version is taken by the hash that was shown and only once it is approved, under names of ours', async () => {
        const asked: unknown[] = [];
        let no: string | null = null;
        const of = await makeBlenderSubject({
            assets: {
                read: async (a) => {
                    asked.push(a);
                    return no ? { ok: false, reason: no } : { ok: true, asset: { model: boxGlb([1, 1, 1], 'evil name'), pictures: new Map(), names: engineNames('old_mill'), engines: [{ engine: 'unreal', levels: true }] } };
                },
                made: () => undefined,
            },
        });
        try {
            const open = await connected(of);
            const asset = { assetVersionId: 'version000001', sha256: sha256Of('shown') };
            const c = await planned(of, { ...FBX, args: { file: null, asset, engine: 'unreal', to: TO } } as Command);
            expect((await carriedOut(of, open, c)).outcome.outcome).toBe('EXECUTED');
            // the desk is told the engine the file is for (14.H), so it can ask whether that engine takes the version now
            expect(asked[0]).toEqual({ ...asset, pictures: [], approved: true, engine: 'unreal' });
            expect(of.runner!.asked[0]!.commands[1]).toMatchObject({ name: 'export.fbx', params: { preset: 'UNREAL', names: { mesh: 'SM_Old_Mill', material: 'M_Old_Mill', texture: 'T_Old_Mill' } } });
            no = 'NOT_APPROVED';
            expect(await of.adapter.dryRun(open, c, aCall())).toMatchObject({ ok: false, error: { code: 'INVALID_ARGS', detail: 'NOT_APPROVED' } });
        } finally {
            await of.dispose();
        }
        // Without the assets of a game there are none to export.
        expect(await s.adapter.dryRun(session, await planned(s, { ...FBX, args: { file: null, asset: { assetVersionId: 'version000001', sha256: sha256Of('shown') }, engine: 'unreal', to: TO } } as Command), aCall())).toMatchObject({ ok: false, error: { detail: 'NO_ASSETS' } });
    });

    it('a call already made is read back even once the version may go there no more: the desk is told it is a read-back (14.H, second review)', async () => {
        const asked: Array<{ readBack?: true }> = [];
        let stale = false;
        const of = await makeBlenderSubject({
            assets: {
                read: async (a) => {
                    asked.push(a);
                    return stale && !a.readBack ? { ok: false, reason: 'NOT_ENGINE_READY' } : { ok: true, asset: { model: boxGlb([1, 1, 1]), pictures: new Map(), names: engineNames('old_mill'), engines: [{ engine: 'unreal', levels: true }] } };
                },
                made: () => undefined,
            },
        });
        try {
            const open = await connected(of);
            const c = await planned(of, { ...FBX, args: { file: null, asset: { assetVersionId: 'version000001', sha256: sha256Of('shown') }, engine: 'unreal', to: TO } } as Command);
            expect((await carriedOut(of, open, c)).outcome.outcome).toBe('EXECUTED');
            expect(asked.every((a) => a.readBack === undefined)).toBe(true);
            // the author gave the asset another engine since: nothing more of it goes in, but what went in is still read back
            stale = true;
            expect(await of.adapter.dryRun(open, c, aCall())).toMatchObject({ ok: false, error: { detail: 'NOT_ENGINE_READY' } });
            expect(await of.adapter.readBack(open, c, aCall())).toMatchObject({ ok: true, value: { verdict: 'MATCHED' } });
            expect(asked.at(-1)).toMatchObject({ approved: true, readBack: true });
        } finally {
            await of.dispose();
        }
    });
});

it('the job never names the project or a file of it', async () => {
    const r = await looked();
    if (typeof r === 'string') throw new Error(r);
    const job = await readFile(path.join(r.folder, 'job.json'), 'utf8');
    expect(job).not.toContain(s.projectRoot);
    expect(job).not.toContain('box-1');
});

it('it connects only where our own program is', async () => {
    const [installation] = await s.adapter.discover(new AbortController().signal);
    const at = (folder?: string) =>
        offerBlender({ projectRoot: s.projectRoot, jobsRoot: s.jobsRoot, dataFolder: s.dataFolder, verifyMac: () => true, lock: NO_PROGRAMS, find: async () => [], mayStart: async () => true, start: runner.start, runner: folder }).connect({ installation: installation!, projectRoot: s.projectRoot }, aCall());
    expect(await at()).toMatchObject({ ok: true, value: { mode: 'BATCH', commands: ['project.check', 'scene.describe', 'views.capture', 'asset.validate', 'asset.export', 'level.greybox', 'asset.prepare'] } });
    expect(await at('/nowhere')).toMatchObject({ ok: false, error: { code: 'BRIDGE_MISSING' } });
});

it('Blender’s arguments stand in the order it reads them in, and its environment is a list of ours', () => {
    const { args, variables, memoryMaxBytes, timeMaxMs, sandbox } = blenderProfile('/ours/runner', 90);
    // `--python-exit-code` after `--python` comes too late, and a Python error would end with 0.
    expect(args).toEqual(['--background', '--factory-startup', '--disable-autoexec', '--offline-mode', '--python-use-system-env', '--python-exit-code', '3', '--python', path.join('/ours/runner', 'runner.py'), '--', '--job', { folder: 'JOB' }]);
    expect(variables).toMatchObject({ HOME: { folder: 'PRIVATE' }, TMPDIR: { folder: 'PRIVATE' }, LANG: 'C.UTF-8', TZ: 'UTC', PYTHONHASHSEED: '0' });
    expect({ memoryMaxBytes, timeMaxMs, readOnly: sandbox?.readOnly }).toEqual({ memoryMaxBytes: 4 * 1_024 ** 3, timeMaxMs: 90_000, readOnly: ['/ours/runner'] });
});
