/**
 * MAKING A MODEL READY, ON OUR SIDE OF THE RUNNER (Phase 14.4, D77): what `asset.prepare` is given, the job made of it, and
 * what is believed of what came back. Pure; `side.ts` starts the job, and the tool host keeps the files (`prepare.ts`).
 *
 * NOTHING OF A PROJECT is read or written: the model comes from the asset's own files, and what is made stays in the call's
 * folder until the host has taken it. The runner says which level it made and why it made no other; every figure an
 * approval rests on is measured afterwards from the files, by the checks (`src/lib/game/asset/checks/`).
 *
 * ONE MESH, SEVERAL FILES: a GLB for each level, and, where an FBX was asked for, one more for each engine and level, all out
 * of one job. Nothing here opens an FBX, and which way it stands in its engine nobody knows yet: it is known by its hash.
 */
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import type { AssetPrepared } from '@/lib/game/asset/schema';
import type { EngineNames } from '@/lib/game/asset/name-rules';
import { LEVEL_NOT_MADE, type Engine, type LevelNotMade } from '@/lib/game/asset/vocabulary';
import type { CommandArgs, PrepareStep } from '../../catalogue';
import { sha256Of } from '../../command';
import type { Sha256 } from '../../contract';
import { isExport, type BlenderResult, type FbxPreset, type RunnerCommand } from './job';

export type PrepareArgs = CommandArgs['asset.prepare'];

export interface AssetToPrepare {
    readonly model: Buffer;
    /** The pictures the steps name, by their hash. */
    readonly pictures: ReadonlyMap<string, Uint8Array>;
    /** What everything in the files is called: made from the asset's key. */
    readonly names: EngineNames;
    /** Whom the asset is for, and whether that one asks for the smaller versions too. */
    readonly engines: ReadonlyArray<{ readonly engine: Engine; readonly levels: boolean }>;
}
export interface PreparedFile {
    /** 0 is the model itself; the others are its smaller versions. */
    readonly level: number;
    readonly format: 'glb' | 'fbx';
    /** An FBX is one engine's; a GLB is the same for all. */
    readonly engine: Engine | null;
    /** What the runner counted in the file it had written. */
    readonly triangles: number;
    /** In the call's folder. */
    readonly jobPath: string;
    readonly sha256: Sha256;
    readonly bytes: number;
}
export interface PreparedAsset {
    readonly assetVersionId: string;
    readonly files: readonly PreparedFile[];
    readonly prepared: Pick<AssetPrepared, 'uvs' | 'notMade'>;
    readonly names: EngineNames;
    /** `recipeSchema` without its own hash, which is worked out where it is stored. */
    readonly recipe: { readonly tool: 'BLENDER'; readonly toolVersion: string; readonly commands: Array<{ id: string; version: number; argsSha256: Sha256 }>; readonly inputs: Sha256[] };
}

/** Where the side gets a version's files from, and where it leaves what was made of them. */
export interface AssetDesk {
    read(asked: Pick<PrepareArgs, 'assetVersionId' | 'sha256'> & { readonly pictures: readonly string[]; /** It is to go into a project, so the author has approved it. */ readonly approved?: true; /** And the engine whose file is made of it, when it is one engine's (14.H). */ readonly engine?: Engine | null; /** Only to read back a call already made: nothing goes into the project, so the version need only have been approved, and is not asked again (14.H, second review). */ readonly readBack?: true }): Promise<{ readonly ok: true; readonly asset: AssetToPrepare } | { readonly ok: false; readonly reason: string }>;
    made(one: PreparedAsset): void;
}

export const MODEL_INPUT = 'in/model.glb';
const pictureInput = (sha256: string): string => `in/${sha256.slice(0, 32)}.png`;
const levelOutput = (level: number): string => `out/${level}.glb`;
export const PRESET_OF: Readonly<Record<Engine, FbxPreset>> = { unity: 'UNITY', unreal: 'UNREAL' };
const engineOf = (preset: FbxPreset): Engine => (preset === 'UNITY' ? 'unity' : 'unreal');

export const picturesOf = (steps: readonly PrepareStep[]): string[] => [...new Set(steps.flatMap((s) => (s.id === 'material.assign_maps' ? [s.baseColour, s.normal, s.packed] : [])).filter((p) => p !== null))];

function stepCommand(step: PrepareStep): RunnerCommand {
    const id = step.id.split(/[._]/).join('-');
    switch (step.id) {
        case 'transform.normalise':
            return { id, name: step.id, version: step.version, params: { pivot: step.pivot } };
        case 'mesh.clean':
            return { id, name: step.id, version: step.version, params: { mergeMetres: step.mergeMetres, normals: step.normals } };
        case 'uv.auto':
            return { id, name: step.id, version: step.version, params: { angleDegrees: step.angleDegrees, margin: step.margin, where: step.where } };
        case 'material.assign_maps': {
            const { baseColour, normal, packed } = step;
            return { id, name: step.id, version: step.version, params: { ...(baseColour ? { baseColour: pictureInput(baseColour) } : {}), ...(normal ? { normal: pictureInput(normal) } : {}), ...(packed ? { packed: pictureInput(packed) } : {}) } };
        }
        case 'mesh.lods':
            return { id, name: step.id, version: step.version, params: { ratios: step.ratios } };
        case 'mesh.collision':
            return { id, name: step.id, version: step.version, params: { shape: step.shape } };
    }
}

/** The whole job: bring it in, the steps in their order, and one file for the model and for each smaller version of it, for each engine that is to have an FBX one more. */
export function prepareJob({ steps, fbx }: PrepareArgs, asset: AssetToPrepare): { inputs: { file: string; bytes: Uint8Array }[]; commands: RunnerCommand[] } {
    const lods = steps.find((s) => s.id === 'mesh.lods');
    const levels = lods ? Array.from({ length: lods.ratios.length + 1 }, (_, level) => level) : [0];
    const at = (level: number) => ({ ...(lods ? { level } : {}), names: asset.names });
    return {
        inputs: [{ file: MODEL_INPUT, bytes: asset.model }, ...picturesOf(steps).map((p) => ({ file: pictureInput(p), bytes: asset.pictures.get(p)! }))],
        commands: [
            { id: 'import', name: 'asset.import', version: 2, params: { file: MODEL_INPUT } },
            ...steps.map(stepCommand),
            ...levels.map((level): RunnerCommand => ({ id: `export-${level}`, name: 'export.gltf', version: 3, params: { file: levelOutput(level), ...at(level) } })),
            ...(fbx ? asset.engines : []).flatMap(({ engine, levels: all }) => levels.filter((level) => all || level === 0).map((level): RunnerCommand => ({ id: `${engine}-${level}`, name: 'export.fbx', version: 1, params: { file: `out/${engine}-${level}.fbx`, preset: PRESET_OF[engine], ...at(level) } }))),
        ],
    };
}

const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isNotMade = (v: unknown): v is LevelNotMade => LEVEL_NOT_MADE.some((r) => r === v);

/**
 * What came back, as the version it is to be; null when the runner's own figures do not say it. `outputs` are the files whose
 * bytes were held against their hashes.
 */
export function preparedOf(args: PrepareArgs, commands: readonly RunnerCommand[], result: BlenderResult, outputs: ReadonlyMap<string, { bytes: Uint8Array; sha256: Sha256 }>, { model, names }: Pick<AssetToPrepare, 'model' | 'names'>): PreparedAsset | null {
    const files: PreparedFile[] = [];
    const notMade: AssetPrepared['notMade'] = [];
    for (const [i, c] of commands.entries()) {
        if (!isExport(c)) continue;
        const level = c.params.level ?? 0;
        const [format, engine] = c.name === 'export.fbx' ? (['fbx', engineOf(c.params.preset)] as const) : (['glb', null] as const);
        const out = outputs.get(c.params.file);
        const { reason, triangles } = result.commands[i]?.metrics ?? {};
        if (out && isCount(triangles)) files.push({ level, format, engine, triangles, jobPath: c.params.file, sha256: out.sha256, bytes: out.bytes.length });
        else if (out || level === 0 || !isNotMade(reason)) return null;
        else if (format === 'glb') notMade.push({ level, reason });
    }
    // The figures of an FBX are those of its GLB: without one it has none. (Whether they agree is a check's to say.)
    if (files.some((f) => !files.some((g) => g.format === 'glb' && g.level === f.level))) return null;
    const unwrap = result.commands.find((c) => c.name === 'uv.auto')?.metrics;
    if (unwrap && ![unwrap.parts, unwrap.kept].every(isCount)) return null;
    const uvs = !unwrap || unwrap.parts === 0 ? 'KEPT' : unwrap.kept === 0 ? 'MADE' : 'PARTLY';
    return {
        assetVersionId: args.assetVersionId,
        files,
        prepared: { uvs, notMade },
        names,
        recipe: { tool: 'BLENDER', toolVersion: result.blender, commands: commands.map((c) => ({ id: c.name, version: c.version, argsSha256: sha256Of(canonicalJsonStringify(c.params)) })), inputs: [sha256Of(model), ...(picturesOf(args.steps) as Sha256[])] },
    };
}
