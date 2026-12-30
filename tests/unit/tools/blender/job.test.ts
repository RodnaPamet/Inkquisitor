/**
 * A job and a result, by the application's own rules (Phase 14.2). The runner's published schema is read here as text, so
 * that the two sides are seen to say the same; nothing of its program is imported.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { JOB_LIMITS, readJob, readResult, RUNNER_CODES, type BlenderJob } from '@/lib/tools/adapters/blender/job';
import { COMMANDS, LEVELS_MADE_MAX, MERGE_METRES_MAX } from '@/lib/tools/catalogue';
import { sha256Of } from '@/lib/tools/command';
import { REPO_ROOT } from '../../../helpers/repo-files';

const HASH = sha256Of('x');
const job = (over: object = {}) => ({
    schema: 'blender-job/4',
    jobId: 'call-1',
    budget: { seconds: 60, inputBytes: 1_000, triangles: 1_000 },
    inputs: [{ file: 'in/model.glb', sha256: HASH, bytes: 10 }],
    commands: [
        { id: 'import', name: 'asset.import', version: 2, params: { file: 'in/model.glb' } },
        { id: 'export', name: 'export.gltf', version: 3, params: { file: 'out/model.glb' } },
    ],
    ...over,
});
const read = (value: unknown) => readJob(Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)));
const VERSIONS: Readonly<Record<string, number>> = { 'scene.describe': 2, 'blockout.build': 2, 'asset.import': 2, 'export.gltf': 3 };
const command = (name: string, params: object, id = 'one') => ({ id, name, version: VERSIONS[name] ?? 1, params });
const place = (over: object = {}) => ({ inkId: 'crate0001', kind: 'BOX', name: 'BOX_e0001', tone: 'THING', position: [1, 2, 0], rotation: { x: 0, y: 0, z: 0, w: 1 }, size: [1, 1, 1], keep: false, ...over });
const build = (over: object = {}) => command('blockout.build', { layoutSha256: HASH, places: [place()], release: [], blend: 'out/level.blend', glb: 'out/level.glb', sheet: 'out/sheet.png', ...over }, 'build');
const PICTURE = { file: 'in/wood.png', sha256: HASH, bytes: 1 };
const lods = (ratios: number[] = [0.5, 0.25], id = 'lods') => command('mesh.lods', { ratios }, id);
const level = (n: number, over: object = {}) => command('export.gltf', { level: n, file: `out/${n}.glb`, ...over }, `level-${n}`);
const NAMES = { mesh: 'SM_Crate', material: 'M_Crate', texture: 'T_Crate' };
const fbx = (n: number, preset: string, over: object = {}) => command('export.fbx', { level: n, preset, file: `out/${preset}-${n}.fbx`, ...over }, `${preset}-${n}`);
/** A model made ready, whole: every step there is. */
const ready = () => [
    job().commands[0]!,
    command('transform.normalise', { pivot: 'BASE_CENTRE' }, 'a'),
    command('mesh.clean', { mergeMetres: 0.0001, normals: 'OUTWARD' }, 'b'),
    command('uv.auto', { angleDegrees: 66, margin: 0.01, where: 'MISSING' }, 'c'),
    command('material.assign_maps', { baseColour: PICTURE.file }, 'd'),
    lods(),
    command('mesh.collision', { shape: 'CONVEX' }, 'e'),
    level(0, { names: NAMES }),
    level(1),
    level(2),
    fbx(0, 'UNITY', { names: NAMES }),
    fbx(1, 'UNREAL'),
];
const FBX = { file: 'in/crate.fbx', sha256: HASH, bytes: 1 };
const SCENE = { file: 'in/level.blend', sha256: HASH, bytes: 1 };

it('takes a job, and gives it back', () => expect(read(job())).toEqual({ ok: true, job: job() }));

it('takes a grey level, new and over an earlier one, a scene to look at, and a model to make ready', () => {
    for (const one of [
        job({ inputs: [], commands: [build({ places: [place(), place({ inkId: 'spawn0001', kind: 'SPAWN', size: null })] })] }),
        job({ inputs: [SCENE], commands: [build({ earlier: SCENE.file, places: [place({ keep: true })], release: ['other0001'] })] }),
        job({ inputs: [SCENE], commands: [command('scene.describe', { file: SCENE.file })] }),
        job({ inputs: [...job().inputs, PICTURE], commands: ready() }),
        job({ inputs: [FBX], commands: [command('asset.import', { file: FBX.file })] }),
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
    ['a level nothing makes', job({ commands: [job().commands[0], level(1)] }), 'JOB_INVALID'],
    ['a level before it is made', job({ commands: [job().commands[0], level(1), lods()] }), 'JOB_INVALID'],
    ['a level past the last one', job({ commands: [job().commands[0], lods(), level(3)] }), 'JOB_INVALID'],
    ['a level, and objects of its own', job({ commands: [job().commands[0], lods(), level(1, { objects: ['crate0001'] })] }), 'JOB_INVALID'],
    ['levels made twice', job({ commands: [job().commands[0], lods(), lods([0.2], 'more')] }), 'JOB_INVALID'],
    ['a level as large as the one before', job({ commands: [job().commands[0], lods([0.5, 0.5])] }), 'JOB_INVALID'],
    ['five levels', job({ commands: [job().commands[0], lods([0.9, 0.5, 0.3, 0.2, 0.1])] }), 'JOB_INVALID'],
    ['points merged a hand’s breadth apart', job({ commands: [job().commands[0], command('mesh.clean', { mergeMetres: 0.1, normals: 'KEEP' })] }), 'JOB_INVALID'],
    ['maps, and none of them', job({ commands: [job().commands[0], command('material.assign_maps', {})] }), 'JOB_INVALID'],
    ['a model where a picture is read', job({ commands: [job().commands[0], command('material.assign_maps', { normal: 'in/model.glb' })] }), 'JOB_INVALID'],
    ['a picture out of the folder', job({ commands: [job().commands[0], command('material.assign_maps', { packed: '../wood.png' })] }), 'PATH_REFUSED'],
    ['a shape nobody knows', job({ commands: [job().commands[0], command('mesh.collision', { shape: 'MESH' })] }), 'JOB_INVALID'],
    ['an FBX for no engine', job({ commands: [job().commands[0], command('export.fbx', { file: 'out/a.fbx' })] }), 'JOB_INVALID'],
    ['an FBX for an engine nobody knows', job({ commands: [job().commands[0], lods(), fbx(0, 'GODOT')] }), 'JOB_INVALID'],
    ['an FBX with the ending of a GLB', job({ commands: [job().commands[0], lods(), fbx(0, 'UNITY', { file: 'out/a.glb' })] }), 'JOB_INVALID'],
    ['an FBX of a level nothing makes', job({ commands: [job().commands[0], fbx(1, 'UNITY')] }), 'JOB_INVALID'],
    ['a file’s own word for a part', job({ commands: [job().commands[0], command('export.gltf', { file: 'out/a.glb', names: { ...NAMES, mesh: 'crate; rm' } })] }), 'JOB_INVALID'],
    ['a name for the parts alone', job({ commands: [job().commands[0], command('export.gltf', { file: 'out/a.glb', names: { mesh: 'SM_A' } })] }), 'JOB_INVALID'],
    ['a name with a way out in it', job({ commands: [build({ places: [place({ name: '../x' })] })] }), 'JOB_INVALID'],
])('refuses %s', (_, value, code) => expect(read(value)).toEqual({ ok: false, code }));

describe('a result', () => {
    const asked = job() as BlenderJob;
    const result = (over: object = {}) => ({
        schema: 'blender-result/4',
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
    it('may leave out a smaller version it says it did not make, and never the model or one it says it made', () => {
        const levels = { ...job({ commands: [job().commands[0], lods([0.5]), level(0), level(1)] }) } as BlenderJob;
        const said = (outs: number[], metrics: object) =>
            readResult(
                Buffer.from(JSON.stringify(result({ commands: levels.commands.map(({ id, name }) => ({ id, name, status: 'DONE', seconds: 1, ...(id === 'level-1' ? { metrics } : {}) })), outputs: outs.map((n) => ({ file: `out/${n}.glb`, sha256: HASH, bytes: 1 })) }))),
                levels,
                0,
            ).ok;
        expect([said([0, 1], { written: true }), said([0], { written: false }), said([0], { written: true }), said([0], {}), said([1], { written: false }), said([0, 1], { written: false })]).toEqual([true, true, false, false, false, false]);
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
    const schema = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'bridges/blender/runner/ink/blender-job-4.schema.json'), 'utf8')) as Schema;
    const all = JSON.stringify(schema);

    it('the bounds are the published ones', () => {
        const { budget } = schema.$defs.job!.properties as { budget: Schema };
        expect([budget.properties.seconds!.maximum, budget.properties.inputBytes!.maximum, budget.properties.triangles!.maximum]).toEqual([JOB_LIMITS.seconds, JOB_LIMITS.inputBytes, JOB_LIMITS.triangles]);
    });
    it('a level holds as many places there as here', () => {
        const { params } = schema.$defs['blockout.build']!.properties as { params: Schema };
        expect((params.properties.places as unknown as { maxItems: number }).maxItems).toBe(JOB_LIMITS.places);
    });
    it('and so are the bounds of what a model is made ready with, on both sides and in the catalogue', () => {
        type Bounded = Schema & { minimum: number; maximum: number; maxItems: number; items: Bounded; properties: Record<string, Bounded> };
        const of = (name: string) => (schema.$defs[name]!.properties.params as Bounded).properties;
        const merge = of('mesh.clean').mergeMetres!;
        const { ratios } = of('mesh.lods');
        const uv = of('uv.auto');
        expect([merge.minimum, merge.maximum, ratios!.maxItems, ratios!.items.minimum, ratios!.items.maximum, uv.angleDegrees!.minimum, uv.angleDegrees!.maximum, uv.margin!.minimum, uv.margin!.maximum]).toEqual([0, MERGE_METRES_MAX, LEVELS_MADE_MAX, 0.01, 0.95, 1, 89, 0, 0.1]);
        const step = (o: object) => COMMANDS['asset.prepare'].args.safeParse({ assetVersionId: 'version000001', sha256: HASH, fbx: false, steps: [{ id: 'mesh.clean', version: 1, mergeMetres: 0, normals: 'KEEP' }, o] }).success;
        const both = (name: string, params: object) => [read(job({ commands: [job().commands[0], command(name, params)] })).ok, step({ id: name, version: 1, ...params })];
        for (const [ok, name, params] of [
            [true, 'uv.auto', { angleDegrees: 89, margin: 0.1, where: 'ALL' }],
            [false, 'uv.auto', { angleDegrees: 90, margin: 0.1, where: 'ALL' }],
            [false, 'uv.auto', { angleDegrees: 1, margin: 0.11, where: 'ALL' }],
            [true, 'mesh.lods', { ratios: [0.95, 0.01] }],
            [false, 'mesh.lods', { ratios: [0.96] }],
            [false, 'mesh.lods', { ratios: [0.009] }],
            [false, 'mesh.lods', { ratios: [0.2, 0.3] }],
            [true, 'mesh.collision', { shape: 'BOX' }],
            [true, 'mesh.collision', { shape: 'CONVEX' }],
            [false, 'mesh.collision', { shape: 'SPHERE' }],
        ] as const)
            expect([name, params, both(name, params)]).toEqual([name, params, [ok, ok]]);
    });
    it('every code the runner has is known here, and every command of ours is one of its', () => {
        for (const code of RUNNER_CODES) expect(all).toContain(`"${code}"`);
        const enums = (at: unknown): string[][] => (at !== null && typeof at === 'object' ? [...(Array.isArray((at as Schema).enum) ? [(at as Schema).enum!] : []), ...Object.values(at).flatMap(enums)] : []);
        expect(enums(schema).filter((e) => e.includes('JOB_INVALID'))).toEqual([[...RUNNER_CODES]]);
        for (const name of ['scene.describe', 'asset.import', 'asset.validate', 'render.sheet', 'export.gltf', 'blockout.build', 'transform.normalise', 'mesh.clean', 'uv.auto', 'material.assign_maps', 'mesh.lods', 'mesh.collision', 'export.fbx']) expect(all).toContain(`"${name}"`);
    });
});
