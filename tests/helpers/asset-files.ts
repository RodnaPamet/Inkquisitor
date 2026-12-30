/** Models that are sound, and ones with one fault each, for the checks of an asset (Phase 14.1). */
import { encodePng } from '@/lib/png';
import type { AssetOriginFacts } from '@/lib/game/asset/schema';
import { judgeAsset, type JudgeInput } from '@/lib/game/asset/checks/judge';
import type { Measured } from '@/lib/game/asset/checks/facts';
import type { AssetBrief } from '@/lib/game/asset/hash';
import { box, Glb, type Shape } from './glb';

export const NO_BRIEF: AssetBrief = { asset_type: 'prop', triangle_limit: null, texture_pixels: null, height_metres: null, skeleton: null };
export const OWN_WORK: AssetOriginFacts = { origin: 'IMPORTED', licence: 'own-work', author: null, sourceUrl: null, sourceSha256: null, obtainedAt: '2026-12-29' };

interface Points {
    readonly shape: Shape;
    readonly normals: number[];
    readonly uvs: number[];
}
/** A box a face at a time, as an exporter writes one: a point for each corner of each face, with its normal and its UVs. */
export function hardBox(low?: Parameters<typeof box>[0], high?: Parameters<typeof box>[1]): Points {
    const { points, triangles } = box(low, high);
    const own: Array<[number, number, number]> = [];
    const [normals, uvs]: [number[], number[]] = [[], []];
    const faces = Array.from({ length: 6 }, (_, f) => [triangles[f * 2]!, triangles[f * 2 + 1]!] as const);
    faces.forEach(([[a, b, c], [, , d]], f) => {
        for (const i of [a, b, c, d]) own.push([...points[i]!]);
        const axis = f >> 1;
        normals.push(...Array.from({ length: 4 }, () => [0, 1, 2].map((k) => (k === axis ? (f % 2 ? 1 : -1) : 0))).flat());
        const [u, v] = [(f % 3) / 3 + 0.02, (f % 2) / 2 + 0.02];
        uvs.push(u, v, u + 0.28, v, u + 0.28, v + 0.28, u, v + 0.28);
    });
    return { shape: { points: own, triangles: faces.flatMap((_, f) => [[f * 4, f * 4 + 1, f * 4 + 2], [f * 4, f * 4 + 2, f * 4 + 3]] as const) }, normals, uvs };
}
const attributes = ({ normals, uvs }: Points) => ({ NORMAL: { type: 'VEC3', of: normals }, TEXCOORD_0: { type: 'VEC2', of: uvs } }) as const;

export interface CrateOver {
    readonly collision?: boolean;
    readonly levels?: readonly number[];
    readonly picture?: Buffer | null;
    readonly material?: Record<string, unknown>;
    readonly document?: Record<string, unknown>;
    readonly low?: Parameters<typeof box>[0];
    readonly high?: Parameters<typeof box>[1];
    /** What is asked of the builder before it is packed. */
    readonly also?: (glb: Glb, crate: number) => void;
}
const flat = (width: number, height = width): Buffer => encodePng(width, height, 3, () => [120, 80, 40]);

/** A crate a metre high with a picture on it, a shape to bump into, and what else is asked for. Every check passes. */
export function crateGlb({ collision = true, levels = [0], picture = flat(512), material, document, low, high, also }: CrateOver = {}): Buffer {
    const g = new Glb();
    const whole = hardBox(low, high);
    const primitive = { material: 0 };
    let first = 0;
    for (const level of levels) {
        // Half as many triangles would leave a box open: a later level is the same box without its hard edges' points.
        const mesh = level === 0 ? g.mesh(whole.shape, `Crate_LOD0`, { attributes: attributes(whole), primitive }) : g.mesh(tetra(low, high), `Crate_LOD${level}`, { attributes: { NORMAL: { type: 'VEC3', of: Array.from({ length: 4 }, () => [0, 1, 0]).flat() }, TEXCOORD_0: { type: 'VEC2', of: [0, 0, 1, 0, 0, 1, 1, 1] } }, primitive });
        const node = g.node(`Crate_LOD${level}`, mesh);
        if (level === 0) first = node;
    }
    if (collision) g.node('UCX_Crate_01', g.mesh(box(low, high), 'UCX_Crate_01'));
    also?.(g, first);
    const images = picture ? [{ name: 'Crate_colour', bufferView: g.view(picture), mimeType: 'image/png' }] : [];
    return g.bytes({
        materials: [{ name: 'Wood', pbrMetallicRoughness: picture ? { baseColorTexture: { index: 0 } } : {}, ...material }],
        ...(picture ? { textures: [{ source: 0 }], images } : {}),
        ...document,
    });
}
/** Four triangles that reach every side of the box. */
function tetra([x0, y0, z0]: readonly [number, number, number] = [-0.5, 0, -0.5], [x1, y1, z1]: readonly [number, number, number] = [0.5, 1, 0.5]): Shape {
    return { points: [[x0, y0, z0], [x1, y1, z0], [x1, y0, z1], [x0, y1, z1]], triangles: [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]] };
}

export const judged = (measured: Measured, over: Partial<JudgeInput> = {}) =>
    judgeAsset({
        files: [{ file: { path: 'engine/crate.glb', role: 'engine-unreal', format: 'glb' }, measured }],
        assetType: 'prop',
        targetProfiles: ['unreal-desktop-nanite'],
        budgetClass: null,
        brief: NO_BRIEF,
        origin: OWN_WORK,
        solid: false,
        unwrapped: false,
        creditAsked: false,
        ...over,
    });
