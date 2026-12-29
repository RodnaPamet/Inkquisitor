/**
 * A job and a result, by the application's own rules (Phase 14.2). The runner's published schema is read here as text, so
 * that the two sides are seen to say the same; nothing of its program is imported.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { JOB_LIMITS, readJob, readResult, RUNNER_CODES, type BlenderJob } from '@/lib/tools/adapters/blender/job';
import { sha256Of } from '@/lib/tools/command';
import { REPO_ROOT } from '../../../helpers/repo-files';

const HASH = sha256Of('x');
const job = (over: object = {}) => ({
    schema: 'blender-job/2',
    jobId: 'call-1',
    budget: { seconds: 60, inputBytes: 1_000, triangles: 1_000 },
    inputs: [{ file: 'in/model.glb', sha256: HASH, bytes: 10 }],
    commands: [
        { id: 'import', name: 'asset.import', version: 1, params: { file: 'in/model.glb' } },
        { id: 'export', name: 'export.gltf', version: 1, params: { file: 'out/model.glb' } },
    ],
    ...over,
});
const read = (value: unknown) => readJob(Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)));
const command = (name: string, params: object, id = 'one') => ({ id, name, version: name === 'scene.describe' || name === 'blockout.build' ? 2 : 1, params });
const place = (over: object = {}) => ({ inkId: 'crate0001', kind: 'BOX', name: 'BOX_e0001', tone: 'THING', position: [1, 2, 0], rotation: { x: 0, y: 0, z: 0, w: 1 }, size: [1, 1, 1], keep: false, ...over });
const build = (over: object = {}) => command('blockout.build', { layoutSha256: HASH, places: [place()], release: [], blend: 'out/level.blend', glb: 'out/level.glb', sheet: 'out/sheet.png', ...over }, 'build');
const SCENE = { file: 'in/level.blend', sha256: HASH, bytes: 1 };

it('takes a job, and gives it back', () => expect(read(job())).toEqual({ ok: true, job: job() }));

it('takes a grey level, new and over an earlier one, and a scene to look at', () => {
    for (const one of [
        job({ inputs: [], commands: [build({ places: [place(), place({ inkId: 'spawn0001', kind: 'SPAWN', size: null })] })] }),
        job({ inputs: [SCENE], commands: [build({ earlier: SCENE.file, places: [place({ keep: true })], release: ['other0001'] })] }),
        job({ inputs: [SCENE], commands: [command('scene.describe', { file: SCENE.file })] }),
    ]) expect(read(one)).toEqual({ ok: true, job: one });
});

it.each<[string, unknown, string]>([
    ['text that is no JSON', '{', 'JOB_UNREADABLE'],
    ['a key that stands twice', JSON.stringify(job()).replace('"jobId"', '"jobId":"other","jobId"'), 'JOB_UNREADABLE'],
    ['more text than a job is', JSON.stringify(job()) + ' '.repeat(JOB_LIMITS.jobBytes), 'JOB_TOO_LARGE'],
    ['a member nobody knows', job({ script: 'x' }), 'JOB_INVALID'],
    ['a command nobody knows', job({ commands: [command('python.run', {})] }), 'JOB_INVALID'],
    ['another version of a command', job({ commands: [{ ...command('scene.describe', {}), version: 1 }] }), 'JOB_INVALID'],
    ['no command', job({ commands: [] }), 'JOB_INVALID'],
    ['65 commands', job({ commands: Array.from({ length: 65 }, (_, i) => command('scene.describe', {}, `c${i}`)) }), 'JOB_INVALID'],
    ['two commands of one id', job({ commands: [command('scene.describe', {}), command('scene.describe', {})] }), 'JOB_INVALID'],
    ['a budget past its bound', job({ budget: { seconds: 3_601, inputBytes: 1, triangles: 1 } }), 'JOB_INVALID'],
    ['inputs heavier than the budget', job({ budget: { seconds: 1, inputBytes: 9, triangles: 1 } }), 'BUDGET_EXCEEDED'],
    ['a way out of the folder', job({ commands: [command('export.gltf', { file: 'out/../../x.glb' })] }), 'PATH_REFUSED'],
    ['a full path', job({ commands: [command('export.gltf', { file: '/etc/x.glb' })] }), 'PATH_REFUSED'],
    ['a name Windows takes for a device', job({ commands: [command('export.gltf', { file: 'out/NUL.glb' })] }), 'PATH_REFUSED'],
    ['an input named with dots', job({ inputs: [{ file: 'in/a..glb', sha256: HASH, bytes: 1 }], commands: [command('scene.describe', {})] }), 'PATH_REFUSED'],
    ['a file that is not one of the inputs', job({ commands: [command('asset.import', { file: 'in/other.glb' })] }), 'JOB_INVALID'],
    ['two outputs that differ only in their case', job({ commands: [command('export.gltf', { file: 'out/A.glb' }, 'a'), command('export.gltf', { file: 'out/a.glb' }, 'b')] }), 'JOB_INVALID'],
    ['two inputs that differ only in their case', job({ inputs: ['in/A.glb', 'in/a.glb'].map((file) => ({ file, sha256: HASH, bytes: 1 })), commands: [command('scene.describe', {})] }), 'JOB_INVALID'],
    ['an export with the ending of a picture', job({ commands: [command('export.gltf', { file: 'out/a.png' })] }), 'JOB_INVALID'],
    ['a picture with the ending of an export', job({ commands: [command('render.sheet', { file: 'out/a.glb' })] }), 'JOB_INVALID'],
    ['a model where a scene is read', job({ commands: [command('scene.describe', { file: 'in/model.glb' })] }), 'JOB_INVALID'],
    ['a scene where a model is read', job({ inputs: [SCENE], commands: [command('asset.import', { file: SCENE.file })] }), 'JOB_INVALID'],
    ['a scene that is opened over a model', job({ inputs: [...job().inputs, SCENE], commands: [job().commands[0], command('scene.describe', { file: SCENE.file })] }), 'JOB_INVALID'],
    ['a level with nothing in it', job({ commands: [build({ places: [] })] }), 'JOB_INVALID'],
    ['a level of more places than one holds', job({ commands: [build({ places: Array.from({ length: JOB_LIMITS.places + 1 }, (_, i) => place({ inkId: `crate${String(i).padStart(5, '0')}` })) })] }), 'JOB_INVALID'],
    ['a level that names one thing twice', job({ commands: [build({ places: [place(), place()] })] }), 'JOB_INVALID'],
    ['a marker with a size', job({ commands: [build({ places: [place({ kind: 'SPAWN' })] })] }), 'JOB_INVALID'],
    ['a shape without one', job({ commands: [build({ places: [place({ size: null })] })] }), 'JOB_INVALID'],
    ['a thing to keep, and nothing to keep it in', job({ commands: [build({ places: [place({ keep: true })] })] }), 'JOB_INVALID'],
    ['a level saved as a model', job({ commands: [build({ blend: 'out/level.glb', glb: 'out/two.glb' })] }), 'JOB_INVALID'],
    ['a name with a way out in it', job({ commands: [build({ places: [place({ name: '../x' })] })] }), 'JOB_INVALID'],
])('refuses %s', (_, value, code) => expect(read(value)).toEqual({ ok: false, code }));

describe('a result', () => {
    const asked = job() as BlenderJob;
    const result = (over: object = {}) => ({
        schema: 'blender-result/2',
        jobId: 'call-1',
        status: 'SUCCEEDED',
        blender: '5.2.6',
        commands: asked.commands.map(({ id, name }) => ({ id, name, status: 'DONE', seconds: 1 })),
        outputs: [{ file: 'out/model.glb', sha256: HASH, bytes: 1 }],
        error: null,
        ...over,
    });
    const judged = (value: unknown, exitCode: number | null = 0) => {
        const r = readResult(Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)), asked, exitCode);
        return r.ok ? r.result.status : r.why;
    };
    const error = { code: 'OPERATOR_ERROR', detail: 'no' };

    it('is taken when it is whole and agrees with everything', () => {
        expect(judged(result())).toBe('SUCCEEDED');
        expect(judged(result({ status: 'REFUSED', error, commands: [], outputs: [] }), 4)).toBe('REFUSED');
        expect(judged(result({ status: 'FAILED', error, commands: [], outputs: [] }), 5)).toBe('FAILED');
    });
    it.each<[string, unknown, number | null, string]>([
        ['is cut off', JSON.stringify(result()).slice(0, 90), 0, 'RESULT_UNREADABLE'],
        ['has a member nobody knows', result({ next: 'rm -rf' }), 0, 'RESULT_UNREADABLE'],
        ['is of another job', result({ jobId: 'call-2' }), 0, 'RESULT_OF_ANOTHER_JOB'],
        ['names no job', result({ jobId: null }), 0, 'RESULT_OF_ANOTHER_JOB'],
        ['says done while the program said it failed', result(), 5, 'RESULT_DISAGREES'],
        ['says done and the program did not end by itself', result(), null, 'RESULT_DISAGREES'],
        ['says done and names an error', result({ error }), 0, 'RESULT_DISAGREES'],
        ['says it failed and not why', result({ status: 'FAILED' }), 5, 'RESULT_DISAGREES'],
        ['leaves a command out', result({ commands: result().commands.slice(1) }), 0, 'RESULT_DISAGREES'],
        ['has a command that failed', result({ commands: result().commands.map((c) => ({ ...c, status: 'FAILED' })) }), 0, 'RESULT_DISAGREES'],
        ['leaves an output out', result({ outputs: [] }), 0, 'RESULT_DISAGREES'],
        ['brings an output nobody asked for', result({ outputs: [...result().outputs, { file: 'out/more.glb', sha256: HASH, bytes: 1 }] }), 0, 'RESULT_DISAGREES'],
    ])('is refused when it %s', (_, value, exit, why) => expect(judged(value, exit)).toBe(why));
});

describe('beside the runner', () => {
    interface Schema {
        $defs: Record<string, Schema>;
        properties: Record<string, Schema>;
        enum?: string[];
        maximum: number;
    }
    const schema = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'bridges/blender/runner/ink/blender-job-2.schema.json'), 'utf8')) as Schema;
    const all = JSON.stringify(schema);

    it('the bounds are the published ones', () => {
        const { budget } = schema.$defs.job!.properties as { budget: Schema };
        expect([budget.properties.seconds!.maximum, budget.properties.inputBytes!.maximum, budget.properties.triangles!.maximum]).toEqual([JOB_LIMITS.seconds, JOB_LIMITS.inputBytes, JOB_LIMITS.triangles]);
    });
    it('a level holds as many places there as here', () => {
        const { params } = schema.$defs['blockout.build']!.properties as { params: Schema };
        expect((params.properties.places as unknown as { maxItems: number }).maxItems).toBe(JOB_LIMITS.places);
    });
    it('every code the runner has is known here, and every command of ours is one of its', () => {
        for (const code of RUNNER_CODES) expect(all).toContain(`"${code}"`);
        const enums = (at: unknown): string[][] => (at !== null && typeof at === 'object' ? [...(Array.isArray((at as Schema).enum) ? [(at as Schema).enum!] : []), ...Object.values(at).flatMap(enums)] : []);
        expect(enums(schema).filter((e) => e.includes('JOB_INVALID'))).toEqual([[...RUNNER_CODES]]);
        for (const name of ['scene.describe', 'asset.import', 'asset.validate', 'render.sheet', 'export.gltf', 'blockout.build']) expect(all).toContain(`"${name}"`);
    });
});
