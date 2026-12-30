/**
 * MAKING A MODEL READY, ON OUR SIDE OF THE RUNNER (Phase 14.4, D77): what `asset.prepare` is given, the job made of it, and
 * what is believed of what came back. Pure; `side.ts` starts the job, and the tool host keeps the files (`prepare.ts`).
 *
 * NOTHING OF A PROJECT is read or written: the model comes from the asset's own files, and what is made stays in the call's
 * folder until the host has taken it. The runner says which level it made and why it made no other; every figure an
 * approval rests on is measured afterwards from the files, by the checks (`src/lib/game/asset/checks/`).
 */
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import type { AssetPrepared } from '@/lib/game/asset/schema';
import { LEVEL_NOT_MADE, type LevelNotMade } from '@/lib/game/asset/vocabulary';
import type { CommandArgs, PrepareStep } from '../../catalogue';
import { sha256Of } from '../../command';
import type { Sha256 } from '../../contract';
import type { BlenderResult, RunnerCommand } from './job';

export type PrepareArgs = CommandArgs['asset.prepare'];

export interface AssetToPrepare {
    readonly model: Buffer;
    /** The pictures the steps name, by their hash. */
    readonly pictures: ReadonlyMap<string, Uint8Array>;
}
export interface PreparedFile {
    /** 0 is the model itself; the others are its smaller versions. */
    readonly level: number;
    /** In the call's folder. */
    readonly jobPath: string;
    readonly sha256: Sha256;
    readonly bytes: number;
}
export interface PreparedAsset {
    readonly assetVersionId: string;
    readonly files: readonly PreparedFile[];
    readonly prepared: AssetPrepared;
    /** `recipeSchema` without its own hash, which is worked out where it is stored. */
    readonly recipe: { readonly tool: 'BLENDER'; readonly toolVersion: string; readonly commands: Array<{ id: string; version: number; argsSha256: Sha256 }>; readonly inputs: Sha256[] };
}

/** Where the side gets a version's files from, and where it leaves what was made of them. */
export interface AssetDesk {
    read(asked: Pick<PrepareArgs, 'assetVersionId' | 'sha256'> & { readonly pictures: readonly string[] }): Promise<{ readonly ok: true; readonly asset: AssetToPrepare } | { readonly ok: false; readonly reason: string }>;
    made(one: PreparedAsset): void;
}

export const MODEL_INPUT = 'in/model.glb';
const pictureInput = (sha256: string): string => `in/${sha256.slice(0, 32)}.png`;
const levelOutput = (level: number): string => `out/${level}.glb`;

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
    }
}

/** The whole job: bring it in, the steps in their order, and one file for the model and for each smaller version of it. */
export function prepareJob({ steps }: PrepareArgs, asset: AssetToPrepare): { inputs: { file: string; bytes: Uint8Array }[]; commands: RunnerCommand[] } {
    const lods = steps.find((s) => s.id === 'mesh.lods');
    const levels = lods ? Array.from({ length: lods.ratios.length + 1 }, (_, level) => level) : [0];
    return {
        inputs: [{ file: MODEL_INPUT, bytes: asset.model }, ...picturesOf(steps).map((p) => ({ file: pictureInput(p), bytes: asset.pictures.get(p)! }))],
        commands: [
            { id: 'import', name: 'asset.import', version: 1, params: { file: MODEL_INPUT } },
            ...steps.map(stepCommand),
            ...levels.map((level): RunnerCommand => ({ id: `export-${level}`, name: 'export.gltf', version: 2, params: { file: levelOutput(level), ...(lods ? { level } : {}) } })),
        ],
    };
}

const isNotMade = (v: unknown): v is LevelNotMade => LEVEL_NOT_MADE.some((r) => r === v);

/**
 * What came back, as the version it is to be; null when the runner's own figures do not say it. `outputs` are the files whose
 * bytes were held against their hashes.
 */
export function preparedOf(args: PrepareArgs, commands: readonly RunnerCommand[], result: BlenderResult, outputs: ReadonlyMap<string, { bytes: Uint8Array; sha256: Sha256 }>, model: Sha256): PreparedAsset | null {
    const files: PreparedFile[] = [];
    const notMade: AssetPrepared['notMade'] = [];
    for (const [i, c] of commands.entries()) {
        if (c.name !== 'export.gltf') continue;
        const level = c.params.level ?? 0;
        const out = outputs.get(c.params.file);
        const reason = result.commands[i]?.metrics?.reason;
        if (out) files.push({ level, jobPath: c.params.file, sha256: out.sha256, bytes: out.bytes.length });
        else if (level > 0 && isNotMade(reason)) notMade.push({ level, reason });
        else return null;
    }
    const unwrap = result.commands.find((c) => c.name === 'uv.auto')?.metrics;
    if (unwrap && ![unwrap.parts, unwrap.kept].every((n) => Number.isInteger(n) && (n as number) >= 0)) return null;
    const uvs = !unwrap || unwrap.parts === 0 ? 'KEPT' : unwrap.kept === 0 ? 'MADE' : 'PARTLY';
    return {
        assetVersionId: args.assetVersionId,
        files,
        prepared: { uvs, notMade },
        recipe: { tool: 'BLENDER', toolVersion: result.blender, commands: commands.map((c) => ({ id: c.name, version: c.version, argsSha256: sha256Of(canonicalJsonStringify(c.params)) })), inputs: [model, ...(picturesOf(args.steps) as Sha256[])] },
    };
}
