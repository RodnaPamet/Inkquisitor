/**
 * A PREVIEW OF A MODEL (Phase 14.5, D77): from one GLB of the author's, a small copy that three.js can draw under this
 * application's security policy as it is: a plain `.gltf`, its `.bin` and small WebP pictures, each served by itself. The
 * policy lets a page run no WebAssembly and fetch no `blob:` address, so nothing in it is packed and nothing in it is inside
 * something else (what was tried on the production build: docs/implementation-notes/2026-12-29-14.5-the-viewer.md).
 *
 * WRITTEN ANEW, not trimmed: every triangle that stands in the scene is put where it stands, bones and all, and gathered
 * into one part for each level, material and set of lists. So what reaches the browser holds no skeleton, no movement, no
 * nesting, no name of the file's own and no extension we did not write, and is as large as what is drawn and no larger.
 *
 *     level_0, level_1 …   what stands in the scene, by its `_LOD` name
 *     collision            what is only bumped into
 *
 * AT MOST `PREVIEW_TRIANGLES_MAX` TRIANGLES. The largest parts give way first: a small one keeps all of its own. A mesh is
 * made smaller once, where it is, and then placed; one that stands very often stands fewer times, from all over, before it
 * is nothing. meshoptimizer stops where a shape would tear, so what it gives back is counted, and its rougher method takes
 * over where that is too many. HOW LARGE IT IS is measured on all of the author's points, never on what is left of them.
 *
 * It runs in the checks' worker (`checks/run.ts`), on a file that has passed the reading of its claims, and nowhere else.
 *
 * WHAT IS NOT SHOWN IS COUNTED (`shown`), and the page says each in a sentence: triangles and pictures that gave way, a
 * material's rarer effects (glass, clear coat) and a picture laid by a list of UVs three.js does not read, the materials of
 * the small parts that were gathered, parts made of lines or points, animations, and the shapes a mesh can change into.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { Document, Logger, type Material, type Mesh, type Node, type Primitive, type Texture, type TextureInfo } from '@gltf-transform/core';
import { EXTTextureWebP, KHRMaterialsEmissiveStrength, KHRMaterialsUnlit, KHRTextureTransform, type EmissiveStrength, type InstancedMesh, type Transform } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import sharp from 'sharp';
import { sha256Of } from '@/lib/tools/command';
import { cornersOf, extensionsIn, isPacked, numbers, orUnnamed, placedIn, quietIo, readGlb, slotsOf, type Placed, type Use } from './checks/measure';
import { pictureSize } from './picture-size';
import { PREVIEW_PICTURE_SIDE_MAX, PREVIEW_TRIANGLES_MAX, PREVIEW_VERSION, type MadePreview, type PreviewBounds, type PreviewList } from './preview-list';
import { MANIFEST_ITEMS_MAX } from './schema';

/** Each is drawn by itself: past this many the smallest are gathered into one, without a material. */
export const PREVIEW_PARTS_MAX = 256;
/** All its pictures together, in pixels: 64 of the largest. Past it each gets smaller. */
export const PREVIEW_PIXELS_MAX = 64 * PREVIEW_PICTURE_SIDE_MAX * PREVIEW_PICTURE_SIDE_MAX;
/** How many sets of UVs three.js can read. */
const UV_SETS = 4;
/** What stands very often keeps this many of its triangles, or all it has, and fewer of it stand. */
const STANDING_TRIANGLES = 12;
/** Triangles, as a list, a strip or a fan (`cornersOf`). Lines and points are no surface, and are not drawn. */
const DRAWN_MODES: readonly number[] = [4, 5, 6];
/** What of a material's extensions is written again. Anything else is an effect that is left out. */
const KEPT_EFFECTS = ['KHR_materials_unlit', 'KHR_materials_emissive_strength'];

type Matrix = ArrayLike<number>;
type Point = [number, number, number];

// ─── Fewer triangles ───────────────────────────────────────────────

/** How many triangles the largest may keep, so that all of them are at most `max`: whatever is under it keeps its own. */
export function capFor(sizes: readonly number[], max: number): number {
    const rising = [...sizes].sort((a, b) => a - b);
    let left = max;
    for (const [i, n] of rising.entries()) {
        const share = Math.floor(left / (rising.length - i));
        if (n > share) return share;
        left -= n;
    }
    return Infinity;
}

/** The same surface in at most `most` triangles. */
export function fewer(corners: Uint32Array, points: Float32Array, most: number): Uint32Array {
    if (corners.length <= most * 3) return corners;
    if (most === 0) return new Uint32Array();
    const [closely] = MeshoptSimplifier.simplify(corners, points, 3, most * 3, 1);
    if (closely.length > 0 && closely.length <= most * 3) return closely;
    const [roughly] = MeshoptSimplifier.simplifySloppy(corners, points, 3, null, most * 3, 1);
    if (roughly.length > 0 && roughly.length <= most * 3) return roughly;
    // Neither could: single triangles with nothing between them. Some of them, from all over it.
    const step = corners.length / 3 / most;
    return Uint32Array.from({ length: most * 3 }, (_, i) => corners[Math.floor(Math.floor(i / 3) * step) * 3 + (i % 3)]!);
}

// ─── Where it stands ───────────────────────────────────────────────

const times = (a: Matrix, b: Matrix): number[] => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)]! * b[Math.floor(i / 4) * 4 + k]!, 0));
const placeOf = (m: Matrix, [x, y, z]: Point): Point => [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!];

/** What is kept is a 32-bit float: a number past those is none. */
const isSomewhere = (p: Point): boolean => p.every((n) => Number.isFinite(Math.fround(n)));

/** How far a level reaches, by every point of the author's that a triangle of it uses. */
class Reach {
    private readonly low: Point = [Infinity, Infinity, Infinity];
    private readonly high: Point = [-Infinity, -Infinity, -Infinity];
    add(points: Float32Array, used: Uint32Array, matrixOf: (point: number) => Matrix): void {
        for (const i of used) {
            const here = placeOf(matrixOf(i), [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!]);
            if (!isSomewhere(here)) continue;
            for (const k of [0, 1, 2] as const) {
                if (here[k] < this.low[k]) this.low[k] = here[k];
                if (here[k] > this.high[k]) this.high[k] = here[k];
            }
        }
    }
    get bounds(): PreviewBounds | null {
        return this.low[0] === Infinity ? null : { low: this.low, high: this.high };
    }
}

/** What turns a surface's direction as its points are turned: the cofactors, so that a flat scale does no harm. */
function directionsOf(m: Matrix): { mirrored: boolean; turn: (n: Point) => Point } {
    const [a, b, c, d, e, f, g, h, i] = [m[0]!, m[1]!, m[2]!, m[4]!, m[5]!, m[6]!, m[8]!, m[9]!, m[10]!];
    const by = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
    const mirrored = a * by[0]! + b * by[1]! + c * by[2]! < 0;
    const sign = mirrored ? -1 : 1;
    return {
        mirrored,
        turn: ([x, y, z]) => {
            const n: Point = [by[0]! * x + by[3]! * y + by[6]! * z, by[1]! * x + by[4]! * y + by[7]! * z, by[2]! * x + by[5]! * y + by[8]! * z];
            const length = Math.hypot(...n) * sign;
            return Number.isFinite(1 / length) ? (n.map((v) => v / length) as Point) : [0, 1, 0];
        },
    };
}

/** A place, a turn and a size as one matrix. */
function composed([x, y, z]: readonly number[], [qx, qy, qz, qw]: readonly number[], [sx, sy, sz]: readonly number[]): number[] {
    const q = [qx!, qy!, qz!, qw!] as const;
    const at = (i: number, j: number): number => 2 * q[i]! * q[j]!;
    return [(1 - at(1, 1) - at(2, 2)) * sx!, (at(0, 1) + at(2, 3)) * sx!, (at(0, 2) - at(1, 3)) * sx!, 0, (at(0, 1) - at(2, 3)) * sy!, (1 - at(0, 0) - at(2, 2)) * sy!, (at(1, 2) + at(0, 3)) * sy!, 0, (at(0, 2) + at(1, 3)) * sz!, (at(1, 2) - at(0, 3)) * sz!, (1 - at(0, 0) - at(1, 1)) * sz!, 0, x!, y!, z!, 1];
}

/** Every matrix a mesh is drawn with: one, or as many as its node says it stands for. */
function standings({ node, times: many }: Placed): Matrix[] {
    const world = node.getWorldMatrix();
    const held = node.getExtension<InstancedMesh>('EXT_mesh_gpu_instancing');
    if (!held) return [world];
    const list = (name: string, width: number, otherwise: readonly number[]) => {
        const a = held.getAttribute(name);
        return (i: number): readonly number[] => (a && i < a.getCount() ? a.getElement(i, new Array<number>(width)) : otherwise);
    };
    const [place, turn, size] = [list('TRANSLATION', 3, [0, 0, 0]), list('ROTATION', 4, [0, 0, 0, 1]), list('SCALE', 3, [1, 1, 1])];
    return Array.from({ length: many }, (_, i) => times(world, composed(place(i), turn(i), size(i))));
}

const isWorn = (node: Node): boolean => (node.getSkin()?.listJoints().length ?? 0) > 0;
/** For a mesh that wears a skeleton: the matrix of each point, from the bones that hold it, as they stand at rest. */
function wornBy(node: Node, p: Primitive): ((point: number) => Matrix) | null {
    const skin = node.getSkin();
    if (!skin || !isWorn(node)) return null;
    const joints = skin.listJoints();
    const back = skin.getInverseBindMatrices();
    const bones = joints.map((j, i) => (back && i < back.getCount() ? times(j.getWorldMatrix(), back.getElement(i, new Array<number>(16))) : j.getWorldMatrix()));
    const held = p.listSemantics().flatMap((s) => {
        const set = /^WEIGHTS_(\d+)$/.exec(s)?.[1];
        const [weights, which] = [p.getAttribute(s), set === undefined ? null : p.getAttribute(`JOINTS_${set}`)];
        return weights && which ? [{ weights: numbers(weights, 4), which: numbers(which, 4) }] : [];
    });
    return (point) => {
        const sum = new Array<number>(16).fill(0);
        let all = 0;
        for (const { weights, which } of held) {
            for (let k = 0; k < 4; k++) {
                const [w, bone] = [weights[point * 4 + k] ?? 0, bones[which[point * 4 + k] ?? 0]];
                if (!(w > 0) || !bone) continue;
                all += w;
                for (let i = 0; i < 16; i++) sum[i]! += bone[i]! * w;
            }
        }
        return all > 0 ? sum.map((v) => v / all) : bones[0]!;
    };
}

// ─── Gathering the parts ───────────────────────────────────────────

/** A list a point carries, besides where it is: its name in glTF, and how many numbers it is. */
interface Carried {
    readonly name: string;
    readonly width: number;
    readonly type: 'VEC2' | 'VEC3' | 'VEC4';
}
const uvSetsOf = (m: Material | null): number[] =>
    m ? [...new Set(slotsOf(m).flatMap(([, texture, info]) => (texture && info ? [info.getExtension<Transform>('KHR_texture_transform')?.getTexCoord() ?? info.getTexCoord()] : [])))].filter((n) => n < UV_SETS).sort() : [];

/** One part of the preview, while its points are gathered. */
class Part {
    private readonly points: number[] = [];
    private readonly lists: number[][];
    private readonly corners: number[] = [];

    constructor(
        readonly level: number | 'collision',
        readonly material: Material | null,
        readonly carried: readonly Carried[],
    ) {
        this.lists = carried.map(() => []);
    }
    get triangles(): number {
        return this.corners.length / 3;
    }

    /** Put one placing of a mesh's part here. A triangle with a corner that is nowhere is left out. */
    add(p: Primitive, points: Float32Array, corners: Uint32Array, matrixOf: (point: number) => Matrix): void {
        const lists = this.carried.map(({ name, width }) => {
            const a = p.getAttribute(name);
            // Colours come with or without an alpha.
            return { of: a && numbers(a, a.getElementSize()), has: a?.getElementSize() ?? 0, width, turns: name === 'NORMAL', name };
        });
        const known = new Map<number, number>();
        const first = matrixOf(corners[0]!);
        const { mirrored } = directionsOf(first);
        let [turnsBy, turn] = [first, directionsOf(first).turn];
        const placed = (i: number): number => {
            const at = known.get(i);
            if (at !== undefined) return at;
            const m = matrixOf(i);
            const here = placeOf(m, [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!]);
            if (!isSomewhere(here)) return known.set(i, -1).get(i)!;
            if (m !== turnsBy) [turnsBy, turn] = [m, directionsOf(m).turn];
            this.points.push(...here);
            lists.forEach(({ of, has, width, turns, name }, l) => {
                const own = Array.from({ length: width }, (_, k) => {
                    const v = of && k < has ? of[i * has + k]! : name === 'COLOR_0' ? 1 : 0;
                    return Number.isFinite(v) ? v : 0;
                });
                this.lists[l]!.push(...(turns ? turn(own as Point) : own));
            });
            const next = this.points.length / 3 - 1;
            known.set(i, next);
            return next;
        };
        for (let i = 0; i + 2 < corners.length; i += 3) {
            const [a, b, c] = [placed(corners[i]!), placed(corners[i + 1]!), placed(corners[i + 2]!)];
            // A mirrored one is turned inside out by its mirror, and a renderer turns it back.
            if (a >= 0 && b >= 0 && c >= 0) this.corners.push(a, mirrored ? c : b, mirrored ? b : c);
        }
    }
    /** Another part's triangles as well, without what only it carries. */
    take(other: Part): void {
        const from = this.points.length / 3;
        for (const n of other.points) this.points.push(n);
        for (const n of other.corners) this.corners.push(n + from);
    }
    write(out: Document): Primitive {
        const buffer = out.getRoot().listBuffers()[0]!;
        const list = (type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4', of: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) => out.createAccessor().setType(type).setArray(of).setBuffer(buffer);
        const p = out.createPrimitive().setAttribute('POSITION', list('VEC3', Float32Array.from(this.points))).setIndices(list('SCALAR', Uint32Array.from(this.corners)));
        this.carried.forEach(({ name, type }, i) => p.setAttribute(name, list(type, Float32Array.from(this.lists[i]!))));
        return p;
    }
}

/** One part of a mesh, as the author's file has it, and what is drawn of it. */
interface Own {
    readonly p: Primitive;
    readonly points: Float32Array;
    /** Every point a triangle of it uses, once. */
    readonly used: Uint32Array;
    readonly whole: number;
    corners: Uint32Array;
    /** How often it stands, how often of those it is drawn, and how many were looked at. */
    stands: number;
    kept: number;
    met: number;
}
function ownOf(p: Primitive): Own | null {
    const a = p.getAttribute('POSITION');
    const all = a ? cornersOf(p) : new Uint32Array();
    if (!a || all.length === 0) return null;
    const points = numbers(a, 3);
    const isSound = (corner: number): boolean => [0, 1, 2].every((k) => Number.isFinite(points[corner * 3 + k]!));
    // A point that is nowhere would take the rest with it.
    const corners = points.every(Number.isFinite) ? all : all.filter((_, i) => [0, 1, 2].every((k) => isSound(all[i - (i % 3) + k]!)));
    const seen = new Uint8Array(points.length / 3);
    const used = corners.filter((c) => seen[c] === 0 && (seen[c] = 1) === 1);
    return { p, points, used, whole: all.length / 3, corners, stands: 0, kept: 0, met: 0 };
}
/** Whether the `n`th place it stands in is one of those that are drawn: from the first to the last of them, evenly. */
const isKept = (n: number, { kept, stands }: Own): boolean => Math.floor(((n + 1) * kept) / stands) > Math.floor((n * kept) / stands);

interface Gathered {
    readonly parts: Part[];
    readonly levels: PreviewList['levels'];
    readonly collision: PreviewList['collision'];
    /** Materials some part of which is drawn without them. */
    readonly gathered: number;
}
function gather(document: Document): Gathered {
    const placed = placedIn(document);
    const meshes = new Map<Mesh, Own[]>();
    for (const { node, mesh, times: many } of placed) {
        if (!meshes.has(mesh)) meshes.set(mesh, mesh.listPrimitives().flatMap((p) => ownOf(p) ?? []));
        // A skeleton says where it stands by itself, and is worn once.
        for (const own of meshes.get(mesh)!) own.stands += isWorn(node) ? 1 : many;
    }
    const all = [...meshes.values()].flat();
    const cap = capFor(all.map((o) => o.whole * o.stands), PREVIEW_TRIANGLES_MAX);
    for (const o of all) {
        o.kept = o.stands;
        if (o.whole * o.stands <= cap) continue;
        const each = Math.max(Math.floor(cap / o.stands), Math.min(o.whole, STANDING_TRIANGLES, cap));
        o.corners = fewer(o.corners, o.points.every(Number.isFinite) ? o.points : o.points.map((n) => (Number.isFinite(n) ? n : 0)), each);
        o.kept = each === 0 ? 0 : Math.min(o.stands, Math.floor(cap / each));
    }

    const parts = new Map<string, Part>();
    const materials = new Map<Material | null, number>([[null, -1]]);
    const levels = new Map<number, { triangles: number; reach: Reach }>();
    let bumped: number | null = null;
    for (const one of placed) {
        const own = meshes.get(one.mesh)!;
        const whole = own.reduce((n, o) => n + o.whole, 0) * one.times;
        if (one.collision) bumped = (bumped ?? 0) + whole;
        else levels.set(one.level, { triangles: (levels.get(one.level)?.triangles ?? 0) + whole, reach: levels.get(one.level)?.reach ?? new Reach() });
        for (const o of own) {
            const { p, points, corners, used } = o;
            const worn = wornBy(one.node, p);
            const standing = worn ? [worn] : standings(one).map((m) => () => m);
            if (!one.collision) for (const where of standing) levels.get(one.level)!.reach.add(points, used, where);
            if (corners.length === 0) continue;
            const level = one.collision ? 'collision' : one.level;
            // What is bumped into is drawn as a shape: it has no material here.
            const material = one.collision ? null : p.getMaterial();
            if (!materials.has(material)) materials.set(material, materials.size);
            const carried: Carried[] = [
                ...(p.getAttribute('NORMAL') ? [{ name: 'NORMAL', width: 3, type: 'VEC3' } as const] : []),
                ...uvSetsOf(material).map((n) => ({ name: `TEXCOORD_${n}`, width: 2, type: 'VEC2' }) as const),
                ...(p.getAttribute('COLOR_0') && !one.collision ? [{ name: 'COLOR_0', width: 4, type: 'VEC4' } as const] : []),
            ];
            const key = [level, materials.get(material), ...carried.map((c) => c.name)].join('/');
            const part = parts.get(key) ?? parts.set(key, new Part(level, material, carried)).get(key)!;
            for (const where of standing) if (isKept(o.met++, o)) part.add(p, points, corners, where);
        }
    }
    const whole = [...parts.values()].filter((p) => p.triangles > 0);
    const drawn = fewParts(whole);
    return {
        parts: drawn,
        levels: drawn.every((p) => p.level === 'collision') ? [] : [...levels].sort(([a], [b]) => a - b).flatMap(([level, { triangles, reach: { bounds } }]) => (bounds ? [{ level, triangles, bounds }] : [])),
        collision: bumped === null ? null : { triangles: bumped },
        // A part that is not drawn as it was is in one of the gathered ones: its material may still be on a larger part.
        gathered: new Set(whole.flatMap((p) => (drawn.includes(p) ? [] : (p.material ?? [])))).size,
    };
}

/** The smallest past `PREVIEW_PARTS_MAX` become one for each level, without a material. */
function fewParts(parts: Part[]): Part[] {
    if (parts.length <= PREVIEW_PARTS_MAX) return parts;
    const levels = new Set(parts.map((p) => p.level));
    const bySize = [...parts].sort((a, b) => b.triangles - a.triangles);
    const whole = PREVIEW_PARTS_MAX - levels.size;
    const [kept, small] = [bySize.slice(0, whole), bySize.slice(whole)];
    for (const level of levels) {
        const rest = small.filter((p) => p.level === level);
        if (rest.length === 0) continue;
        const one = new Part(level, null, []);
        rest.forEach((p) => one.take(p));
        kept.push(one);
    }
    return kept;
}

// ─── Its materials and pictures ────────────────────────────────────

/** Every pixel of it is read, one picture at a time. Null for one that cannot be. */
async function smaller(image: Uint8Array, side: number, colour: boolean): Promise<Buffer | null> {
    try {
        const picture = sharp(image, { failOn: 'warning', sequentialRead: true, limitInputPixels: 16_384 * 16_384 }).resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true });
        // A picture that holds figures is kept to the figure.
        return await picture.webp(colour ? { quality: 88, smartSubsample: true } : { lossless: true }).toBuffer();
    } catch {
        return null;
    }
}

interface Pictures {
    readonly of: ReadonlyMap<Texture, Texture>;
    readonly files: Array<{ name: string; bytes: Buffer }>;
    readonly smaller: number;
    readonly leftOut: number;
}
async function picturesFor(materials: readonly Material[], out: Document): Promise<Pictures> {
    const uses = new Map<Texture, Set<Use>>();
    for (const m of materials) for (const [use, texture] of slotsOf(m)) if (texture) uses.set(texture, (uses.get(texture) ?? new Set()).add(use));
    const sizes = new Map([...uses.keys()].map((t) => [t, pictureSize((at, n) => (t.getImage() ?? new Uint8Array()).subarray(at, at + n))] as const));
    const pixels = (side: number): number => [...sizes.values()].reduce((sum, s) => sum + (s ? s.width * s.height * Math.min(1, side / Math.max(s.width, s.height)) ** 2 : 0), 0);
    let side = PREVIEW_PICTURE_SIDE_MAX;
    while (side > 1 && pixels(side) > PREVIEW_PIXELS_MAX) side = Math.floor(side / 2);
    const of = new Map<Texture, Texture>();
    const named = new Map<string, Texture>();
    const files: Pictures['files'] = [];
    let [shrunk, leftOut] = [0, 0];
    for (const [texture, as] of uses) {
        const size = sizes.get(texture);
        const bytes = size && (await smaller(texture.getImage()!, side, [...as].every((u) => u === 'BASE_COLOUR' || u === 'EMISSIVE')));
        if (!bytes) {
            leftOut++;
            continue;
        }
        if (Math.max(size.width, size.height) > side) shrunk++;
        const name = `${sha256Of(bytes)}.webp`;
        // Two of the author's that come to the same bytes are one file here, and one picture.
        if (!named.has(name)) {
            files.push({ name, bytes });
            named.set(name, out.createTexture().setURI(name).setMimeType('image/webp').setImage(new Uint8Array(bytes)));
        }
        of.set(texture, named.get(name)!);
    }
    return { of, files, smaller: shrunk, leftOut };
}

/** A material as this preview draws it, and whether that is plainer than it is. */
function materialFor(m: Material, out: Document, pictures: Pictures): { material: Material; plainer: boolean } {
    const made = out.createMaterial().setBaseColorFactor(m.getBaseColorFactor()).setAlphaMode(m.getAlphaMode()).setAlphaCutoff(m.getAlphaCutoff()).setDoubleSided(m.getDoubleSided()).setMetallicFactor(m.getMetallicFactor()).setRoughnessFactor(m.getRoughnessFactor()).setEmissiveFactor(m.getEmissiveFactor()).setNormalScale(m.getNormalScale()).setOcclusionStrength(m.getOcclusionStrength());
    const set: Readonly<Record<Exclude<Use, 'OTHER'>, (t: Texture) => TextureInfo | null>> = {
        BASE_COLOUR: (t) => made.setBaseColorTexture(t).getBaseColorTextureInfo(),
        NORMAL: (t) => made.setNormalTexture(t).getNormalTextureInfo(),
        METAL_ROUGH: (t) => made.setMetallicRoughnessTexture(t).getMetallicRoughnessTextureInfo(),
        OCCLUSION: (t) => made.setOcclusionTexture(t).getOcclusionTextureInfo(),
        EMISSIVE: (t) => made.setEmissiveTexture(t).getEmissiveTextureInfo(),
    };
    let unread = false;
    for (const [use, texture, info] of slotsOf(m)) {
        const picture = texture && pictures.of.get(texture);
        if (!picture || !info || use === 'OTHER') continue;
        const moved = info.getExtension<Transform>('KHR_texture_transform');
        const uvSet = moved?.getTexCoord() ?? info.getTexCoord();
        // Laid by a list three.js does not read: the material is drawn without that picture, and is plainer for it.
        if (uvSet >= UV_SETS) {
            unread = true;
            continue;
        }
        const own = set[use](picture)!.setTexCoord(uvSet).setWrapS(info.getWrapS()).setWrapT(info.getWrapT()).setMagFilter(info.getMagFilter()).setMinFilter(info.getMinFilter());
        if (moved) own.setExtension('KHR_texture_transform', out.createExtension(KHRTextureTransform).createTransform().setOffset(moved.getOffset()).setRotation(moved.getRotation()).setScale(moved.getScale()));
    }
    const shining = m.getExtension<EmissiveStrength>('KHR_materials_emissive_strength');
    if (shining) made.setExtension('KHR_materials_emissive_strength', out.createExtension(KHRMaterialsEmissiveStrength).createEmissiveStrength().setEmissiveStrength(shining.getEmissiveStrength()));
    if (m.getExtension('KHR_materials_unlit')) made.setExtension('KHR_materials_unlit', out.createExtension(KHRMaterialsUnlit).createUnlit());
    return { material: made, plainer: unread || m.listExtensions().some((e) => !KEPT_EFFECTS.includes(e.extensionName)) };
}

// ─── The preview ───────────────────────────────────────────────────

/** `bytes` has passed `prefilterGlb` and is the file `of`. Its files are written to `folder`, which is there and empty. */
export async function makePreview(bytes: Uint8Array, of: string, folder: string): Promise<MadePreview> {
    let document: Document;
    try {
        if (isPacked(extensionsIn(bytes).required)) return { ok: false, reason: 'PACKED_NOT_READ' };
        document = await readGlb(bytes);
    } catch {
        return { ok: false, reason: 'NOT_READABLE' };
    }
    await MeshoptSimplifier.ready;
    const { parts, levels, collision, gathered } = gather(document);
    if (levels.length === 0) return { ok: false, reason: 'NOTHING_IN_IT' };

    const out = new Document().setLogger(new Logger(Logger.Verbosity.SILENT));
    out.createBuffer();
    out.createExtension(EXTTextureWebP).setRequired(true);
    const used = [...new Set(parts.flatMap((p) => p.material ?? []))];
    const pictures = await picturesFor(used, out);
    const drawnAs = new Map(used.map((m) => [m, materialFor(m, out, pictures)] as const));
    const scene = out.createScene();
    for (const level of [...levels.map((l) => l.level), ...(collision ? (['collision'] as const) : [])]) {
        const name = level === 'collision' ? level : `level_${level}`;
        const mesh = out.createMesh(name);
        for (const part of parts.filter((p) => p.level === level)) mesh.addPrimitive(part.write(out).setMaterial(part.material && drawnAs.get(part.material)!.material));
        scene.addChild(out.createNode(name).setMesh(mesh));
    }

    const { json, resources } = await quietIo().registerExtensions([EXTTextureWebP, KHRTextureTransform, KHRMaterialsEmissiveStrength, KHRMaterialsUnlit]).writeJSON(out, { basename: 'preview' });
    const binary = resources[json.buffers![0]!.uri!]!;
    const files = [...pictures.files, { name: `${sha256Of(binary)}.bin`, bytes: binary }];
    json.buffers![0]!.uri = files.at(-1)!.name;
    const opened = Buffer.from(JSON.stringify(json), 'utf8');
    const open = `${sha256Of(opened)}.gltf`;
    files.push({ name: open, bytes: opened });
    for (const f of files) writeFileSync(path.join(folder, f.name), f.bytes, { flag: 'wx', mode: 0o600 });

    // The names of all of them, those a crowded preview draws without their material too.
    const placed = placedIn(document);
    const names = [...new Set(placed.filter((p) => !p.collision).flatMap((p) => p.mesh.listPrimitives().flatMap((q) => q.getMaterial() ?? [])))].map((m, i) => orUnnamed(m.getName(), 'material', i));
    const drawnOf = [...drawnAs.values()];
    return {
        ok: true,
        list: {
            state: 'READY',
            version: PREVIEW_VERSION,
            of,
            open,
            files: files.map((f) => ({ name: f.name, bytes: f.bytes.length })),
            levels,
            collision,
            materials: names.slice(0, MANIFEST_ITEMS_MAX),
            materialsUnnamed: Math.max(0, names.length - MANIFEST_ITEMS_MAX),
            shown: {
                triangles: parts.reduce((n, p) => n + p.triangles, 0),
                picturesSmaller: pictures.smaller,
                picturesLeftOut: pictures.leftOut,
                materialsPlainer: drawnOf.filter((d) => d.plainer).length,
                materialsGathered: gathered,
                partsNotDrawn: placed.reduce((n, p) => n + p.mesh.listPrimitives().filter((q) => !DRAWN_MODES.includes(q.getMode())).length * p.times, 0),
                animations: document.getRoot().listAnimations().length,
                shapes: new Set(placed.filter((p) => p.mesh.listPrimitives().some((q) => q.listTargets().length > 0)).map((p) => p.mesh)).size,
            },
        },
    };
}
