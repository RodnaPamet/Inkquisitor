/**
 * TAKING THE MEASURE OF A MODEL (Phase 14.1): the official validator, glTF-Transform and our own arithmetic over one GLB
 * that has passed the reading of its claims (`prefilter.ts`). It runs in a worker with a deadline and a memory bound
 * (`run.ts`), never on another thread, and it judges nothing: `judge.ts` does.
 *
 * It answers figures and the file's own names for its parts. A file it cannot read is a code, never a parser's message.
 */
import { Logger, WebIO, type Accessor, type Document, type Material, type Mesh, type Node, type Primitive, type Texture, type TextureInfo } from '@gltf-transform/core';
import { ALL_EXTENSIONS, type InstancedMesh } from '@gltf-transform/extensions';
import sharp from 'sharp';
import validator from 'gltf-validator';
import { sha256Of } from '@/lib/tools/command';
import { pictureSize, type PictureType } from '../picture-size';
import { MANIFEST_ITEMS_MAX, PART_NAME_MAX } from '../schema';
import { driftBetween, type Soup } from './drift';
import type { FileFacts, Measured, Some } from './facts';
import { edgesOf, marginOf, overlapOf, weldPoints, type Share } from './surface';

/** An engine-ready GLB is not packed: neither engine takes these from one without more (asset-pipeline.md, section 4). */
const NOT_TAKEN = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression', 'KHR_texture_basisu', 'EXT_texture_webp', 'EXT_texture_avif', 'EXT_mesh_gpu_instancing'];
/** Packings nothing here opens. */
const PACKINGS = NOT_TAKEN.slice(0, 3);
/** How Unreal marks a shape that is only bumped into. */
const COLLISION = /^(UCX|UBX|UCP|USP)_/i;
const LEVEL = /_LOD(\d{1,2})$/i;
const LEVELS_MAX = 15;
/** The picture the margin of lightmap UVs is asked on, a side. */
export const LIGHTMAP_SIDE = 512;
/** The widest margin that is looked for. */
const MARGIN_ASKED = 2;
/** UVs a rounding away from the edge are at the edge. */
const UV_SLACK = 1e-3;
const ISSUES_MAX = 100;
/** A closed surface with less than this in it, as a part of the cube on its diagonal, holds nothing: a sheet with two sides. */
const NO_VOLUME = 1e-7;

type Point = [number, number, number];
export interface Placed {
    readonly node: Node;
    readonly mesh: Mesh;
    readonly name: string;
    readonly level: number;
    readonly collision: boolean;
    readonly times: number;
}

const cut = (text: string): string => text.slice(0, PART_NAME_MAX);
export const orUnnamed = (text: string, what: string, i: number): string => cut(text.trim() === '' ? `${what} ${i}` : text);
/** Counts, and keeps the first name. */
class Tally {
    private count = 0;
    private about: string | null = null;
    add(name: string, times = 1): void {
        if (times > 0) this.about ??= name;
        this.count += times;
    }
    get some(): Some {
        return { count: this.count, about: this.about };
    }
}

// ─── Triangles ─────────────────────────────────────────────────────

/** Three places in the primitive's lists for each triangle it draws. A corner that is not there makes none. */
export function cornersOf(p: Primitive): Uint32Array {
    const points = p.getAttribute('POSITION')?.getCount() ?? 0;
    const indices = p.getIndices();
    const count = indices ? indices.getCount() : points;
    const at = (i: number): number => (indices ? indices.getScalar(i) : i);
    const mode = p.getMode();
    const [strip, fan] = [mode === 5, mode === 6];
    if (mode !== 4 && !strip && !fan) return new Uint32Array();
    const triangles = strip || fan ? Math.max(count - 2, 0) : Math.floor(count / 3);
    const out = new Uint32Array(triangles * 3);
    let n = 0;
    for (let t = 0; t < triangles; t++) {
        const [a, b, c] = strip ? (t % 2 ? [t + 1, t, t + 2] : [t, t + 1, t + 2]) : fan ? [0, t + 1, t + 2] : [t * 3, t * 3 + 1, t * 3 + 2];
        const corners = [at(a!), at(b!), at(c!)];
        if (corners.some((i) => !(i < points))) continue;
        out.set(corners, n);
        n += 3;
    }
    return out.subarray(0, n);
}

/** An attribute's numbers, a point at a time, as floats whatever they are packed as. */
export function numbers(a: Accessor, width: number): Float32Array {
    const out = new Float32Array(a.getCount() * width);
    const one: number[] = [];
    for (let i = 0; i < a.getCount(); i++) {
        a.getElement(i, one);
        for (let k = 0; k < width; k++) out[i * width + k] = one[k] ?? 0;
    }
    return out;
}

interface Geometry {
    readonly points: Float32Array;
    /** Places in `points`. */
    readonly corners: Uint32Array;
}
/** Every primitive of a mesh as one surface. */
function geometryOf(mesh: Mesh): Geometry {
    const parts = mesh.listPrimitives().map((p) => ({ points: p.getAttribute('POSITION'), corners: cornersOf(p) })).filter((p): p is { points: Accessor; corners: Uint32Array } => p.points !== null && p.corners.length > 0);
    const points = new Float32Array(parts.reduce((n, p) => n + p.points.getCount() * 3, 0));
    const corners = new Uint32Array(parts.reduce((n, p) => n + p.corners.length, 0));
    let [atPoint, atCorner] = [0, 0];
    for (const p of parts) {
        points.set(numbers(p.points, 3), atPoint * 3);
        for (let i = 0; i < p.corners.length; i++) corners[atCorner++] = p.corners[i]! + atPoint;
        atPoint += p.points.getCount();
    }
    return { points, corners };
}

const pointAt = (g: Geometry, corner: number, m?: readonly number[]): Point => {
    const i = g.corners[corner]! * 3;
    const [x, y, z] = [g.points[i]!, g.points[i + 1]!, g.points[i + 2]!];
    return m ? [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!] : [x, y, z];
};
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Where a mesh stands. One that wears a skeleton stands where its bones put it, and its own node says nothing (glTF 2.0,
 * 3.7.3.3): at rest that is the first bone's place times its way back, and the same for every other bone.
 */
function standsAt(node: Node): readonly number[] {
    const skin = node.getSkin();
    const bone = skin?.listJoints()[0];
    if (!skin || !bone) return node.getWorldMatrix();
    const [a, b] = [bone.getWorldMatrix() as readonly number[], skin.getInverseBindMatrices()?.getElement(0, []) as readonly number[] | undefined];
    return b ? Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)]! * b[Math.floor(i / 4) * 4 + k]!, 0)) : a;
}

/** The area of its triangles in square metres where it stands, and how many have none. */
function areaOf(g: Geometry, m: readonly number[]): { area: number; zero: number } {
    let [area, zero] = [0, 0];
    for (let i = 0; i < g.corners.length; i += 3) {
        const [a, b, c] = [pointAt(g, i, m), pointAt(g, i + 1, m), pointAt(g, i + 2, m)];
        const n = cross(minus(b, a), minus(c, a));
        const one = Math.sqrt(dot(n, n)) / 2;
        // Under a thousandth of a square millimetre, or no number.
        if (one > 1e-9) area += one;
        else zero++;
    }
    return { area, zero };
}

/** Above nothing when a closed surface faces outwards. Measured from one of its own points, or a far-off one drowns it. */
function volumeOf(g: Geometry): number {
    const from = pointAt(g, 0);
    let volume = 0;
    for (let i = 0; i < g.corners.length; i += 3) volume += dot(minus(pointAt(g, i), from), cross(minus(pointAt(g, i + 1), from), minus(pointAt(g, i + 2), from))) / 6;
    return volume;
}

/** How much larger a thing is where it stands than in itself: negative where it is mirrored. */
const grownBy = (m: readonly number[]): number => dot([m[0]!, m[1]!, m[2]!], cross([m[4]!, m[5]!, m[6]!], [m[8]!, m[9]!, m[10]!]));

/** How far a point may stand outside a side of a convex shape, as a part of the shape's own size: a hundredth of a per cent. */
const CONVEX_WITHIN = 1e-4;
/** Whether no point stands outside any of its sides. */
function isConvex(g: Geometry, welded: Uint32Array): boolean {
    // The place each corner is at: the point that stands for it may be one no triangle uses.
    const own = [...new Set(g.corners.map((c) => welded[c]!))].map((i): Point => [g.points[i * 3]!, g.points[i * 3 + 1]!, g.points[i * 3 + 2]!]);
    // Far past what the checks allow a part to have: it is not asked, and such a part fails on its points.
    if (own.length > 1_024 || g.corners.length > 12_288) return false;
    const size = Math.max(...[0, 1, 2].map((k) => Math.max(...own.map((p) => p[k]!)) - Math.min(...own.map((p) => p[k]!))));
    for (let i = 0; i < g.corners.length; i += 3) {
        const a = pointAt(g, i);
        const n = cross(minus(pointAt(g, i + 1), a), minus(pointAt(g, i + 2), a));
        const length = Math.sqrt(dot(n, n));
        if (length === 0) continue;
        if (own.some((p) => dot(n, minus(p, a)) / length > size * CONVEX_WITHIN)) return false;
    }
    return true;
}

const uvTriangles = (p: Primitive, set: string): Float32Array | null => {
    const a = p.getAttribute(set);
    if (!a) return null;
    const uv = numbers(a, 2);
    const corners = cornersOf(p);
    const out = new Float32Array(corners.length * 2);
    corners.forEach((c, i) => out.set([uv[c * 2] ?? 0, uv[c * 2 + 1] ?? 0], i * 2));
    return out;
};
const uvAreaOf = (t: Float32Array): number => {
    let area = 0;
    for (let i = 0; i + 5 < t.length; i += 6) area += Math.abs((t[i + 2]! - t[i]!) * (t[i + 5]! - t[i + 1]!) - (t[i + 4]! - t[i]!) * (t[i + 3]! - t[i + 1]!)) / 2;
    return area;
};

// ─── Pictures ──────────────────────────────────────────────────────

export type Use = FileFacts['textures'][number]['use'];
export const slotsOf = (m: Material): Array<[Use, Texture | null, TextureInfo | null]> => [
    ['BASE_COLOUR', m.getBaseColorTexture(), m.getBaseColorTextureInfo()],
    ['NORMAL', m.getNormalTexture(), m.getNormalTextureInfo()],
    ['METAL_ROUGH', m.getMetallicRoughnessTexture(), m.getMetallicRoughnessTextureInfo()],
    ['OCCLUSION', m.getOcclusionTexture(), m.getOcclusionTextureInfo()],
    ['EMISSIVE', m.getEmissiveTexture(), m.getEmissiveTextureInfo()],
];
const isColour = (use: Use): boolean => use === 'BASE_COLOUR' || use === 'EMISSIVE';

/** Every pixel of it is decoded, one picture at a time. Null when it cannot be. */
async function channelsOf(image: Uint8Array): Promise<number | null> {
    try {
        const picture = sharp(image, { failOn: 'warning', sequentialRead: true, limitInputPixels: 16_384 * 16_384 });
        return (await picture.stats()).channels.length;
    } catch {
        return null;
    }
}

async function picturesOf(document: Document, notOpen: Tally): Promise<{ textures: FileFacts['textures']; names: Map<Texture, string>; sizes: Map<Texture, readonly [number, number]>; twoUses: Tally }> {
    const root = document.getRoot();
    const names = new Map(root.listTextures().map((t, i) => [t, orUnnamed(t.getName(), 'picture', i)]));
    const sizes = new Map<Texture, readonly [number, number]>();
    const uses = new Map<Texture, Set<Use>>();
    for (const material of root.listMaterials()) for (const [use, texture] of slotsOf(material)) if (texture) uses.set(texture, (uses.get(texture) ?? new Set()).add(use));
    const twoUses = new Tally();
    const textures: FileFacts['textures'] = [];
    for (const [texture, name] of names) {
        const image = texture.getImage() ?? new Uint8Array();
        const size = pictureSize((at, n) => image.subarray(at, at + n));
        if (!size) {
            notOpen.add(name);
            continue;
        }
        sizes.set(texture, [size.width, size.height]);
        const ours: readonly PictureType[] = ['PNG', 'JPEG', 'WEBP'];
        const channels = ours.includes(size.type) ? await channelsOf(image) : null;
        if (channels === null && ours.includes(size.type)) notOpen.add(name);
        const used = [...(uses.get(texture) ?? (['OTHER'] as const))];
        if (used.some(isColour) && used.some((u) => !isColour(u))) twoUses.add(name);
        for (const use of used) textures.push({ name, use, width: size.width, height: size.height, type: size.type, channels, sha256: sha256Of(image) });
    }
    return { textures, names, sizes, twoUses };
}

// ─── The file ──────────────────────────────────────────────────────

const levelIn = (name: string): number | null => {
    const found = LEVEL.exec(name);
    return found ? Math.min(Number(found[1]), LEVELS_MAX) : null;
};

/** What stands in the scene: the one the file opens on, or the first, or every node when it names none. */
export function placedIn(document: Document): Placed[] {
    const root = document.getRoot();
    const scene = root.getDefaultScene() ?? root.listScenes()[0];
    const tops = scene ? scene.listChildren() : root.listNodes().filter((n) => !n.getParentNode());
    const placed: Placed[] = [];
    // A list and no recursion: how deep a scene goes is the file's to say.
    const walk = tops.map((node) => ({ node, level: null as number | null }));
    for (let i = 0; i < walk.length; i++) {
        const { node, level: above } = walk[i]!;
        const level = levelIn(node.getName()) ?? above;
        const mesh = node.getMesh();
        if (mesh) {
            const own = mesh.getName().trim();
            const many = node.getExtension<InstancedMesh>('EXT_mesh_gpu_instancing');
            placed.push({
                node,
                mesh,
                name: orUnnamed(own || node.getName(), 'mesh', placed.length),
                level: level ?? levelIn(own) ?? 0,
                collision: COLLISION.test(node.getName()) || COLLISION.test(own),
                times: many ? Math.max(1, ...many.listAttributes().map((a) => a.getCount())) : 1,
            });
        }
        for (const child of node.listChildren()) walk.push({ node: child, level });
    }
    return placed;
}

function sameNames(document: Document): Some {
    const root = document.getRoot();
    const same = new Tally();
    for (const parts of [root.listNodes(), root.listMeshes(), root.listMaterials()]) {
        const seen = new Set<string>();
        for (const part of parts) {
            const name = part.getName().trim();
            if (name === '') continue;
            const key = name.normalize('NFC').toLowerCase();
            if (seen.has(key)) same.add(cut(name));
            seen.add(key);
        }
    }
    return same.some;
}

function notFinite(document: Document): Tally {
    const root = document.getRoot();
    const owners = new Map<Accessor, string>();
    root.listMeshes().forEach((mesh, i) => mesh.listPrimitives().forEach((p) => [...p.listAttributes(), ...p.listTargets().flatMap((t) => t.listAttributes())].forEach((a) => owners.set(a, orUnnamed(mesh.getName(), 'mesh', i)))));
    const bad = new Tally();
    root.listAccessors().forEach((a, i) => {
        const of = a.getArray();
        if (of instanceof Float32Array && of.some((n) => !Number.isFinite(n))) bad.add(owners.get(a) ?? orUnnamed(a.getName(), 'list', i));
    });
    return bad;
}

function skinOf(meshes: ReadonlyMap<Mesh, string>, skinned: ReadonlySet<Mesh>): FileFacts['skin'] {
    if (skinned.size === 0) return null;
    let [influences, offBy] = [0, 0];
    let [influencesAbout, offByAbout]: Array<string | null> = [null, null];
    for (const mesh of skinned) {
        for (const p of mesh.listPrimitives()) {
            const weights = p.listSemantics().filter((s) => s.startsWith('WEIGHTS_')).map((s) => numbers(p.getAttribute(s)!, 4));
            for (let i = 0; i < (p.getAttribute('POSITION')?.getCount() ?? 0); i++) {
                let [used, sum] = [0, 0];
                for (const w of weights) for (let k = 0; k < 4; k++) if (w[i * 4 + k]! > 0) [used, sum] = [used + 1, sum + w[i * 4 + k]!];
                if (used > influences) [influences, influencesAbout] = [used, meshes.get(mesh)!];
                // A sum past every number is as far off as one of nothing.
                const off = Number.isFinite(sum) ? Math.abs(sum - 1) : 1;
                if (off > offBy) [offBy, offByAbout] = [off, meshes.get(mesh)!];
            }
        }
    }
    return { influences, influencesAbout: influencesAbout ?? null, offBy, offByAbout: offByAbout ?? null };
}

/** The triangles of a level where they stand. */
function soupOf(placed: readonly Placed[], geometryFor: (mesh: Mesh) => Geometry): Soup {
    const shapes = placed.map((p) => ({ g: geometryFor(p.mesh), where: standsAt(p.node) }));
    const soup = new Float64Array(shapes.reduce((n, { g }) => n + g.corners.length * 3, 0));
    let at = 0;
    for (const { g, where } of shapes) for (let i = 0; i < g.corners.length; i++, at += 3) soup.set(pointAt(g, i, where), at);
    return soup;
}
/** From one corner of the box round these numbers, three a point, to the other. */
const reachOf = (soup: ArrayLike<number>): number => {
    const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (let i = 0; i < soup.length; i++) {
        const n = soup[i]!;
        if (!Number.isFinite(n)) continue;
        low[i % 3] = Math.min(low[i % 3]!, n);
        high[i % 3] = Math.max(high[i % 3]!, n);
    }
    return Math.hypot(...high.map((n, k) => Math.max(n - low[k]!, 0)));
};
type Level = FileFacts['levels'][number];
/** A level against the model it was made from. */
function comparedWith(model: Soup | null, level: Soup): Pick<Level, 'drift' | 'notCompared'> {
    const found = model && driftBetween(model, level);
    if (!model || !found) return { drift: null, notCompared: 'NOT_COMPARED' };
    if ('tooMany' in found.worse) return { drift: null, notCompared: 'TOO_MANY_TO_COMPARE' };
    return { drift: { percent: (100 * found.worse.metres) / (reachOf(model) || 1), sampled: found.worse.sampled }, notCompared: null };
}
/** The worse of two shares of a UV map; one that could not be worked out is the worst. */
const worse = (a: { percent: number | null; sampled: boolean; about: string | null } | null, b: Share, name: string): { percent: number | null; sampled: boolean; about: string | null } => {
    if (a?.percent === null) return a;
    if ('tooMany' in b) return { percent: null, sampled: false, about: name };
    return a && a.percent! >= b.percent ? { ...a, sampled: a.sampled || b.sampled } : { percent: b.percent, sampled: (a?.sampled ?? false) || b.sampled, about: b.percent > 0 ? name : null };
};

/** Every map of the file laid on one another; one map alone is what it was already found to be. */
function togetherOf(maps: ReadonlyArray<{ name: string; own: Float32Array }>, alone: FileFacts['uvOverlap']): FileFacts['uvTogether'] {
    if (maps.length < 2 || alone?.percent === null) return alone;
    const all = new Float32Array(maps.reduce((n, m) => n + m.own.length, 0));
    const from: number[] = [];
    let at = 0;
    for (const { own } of maps) {
        from.push(at);
        all.set(own, at);
        at += own.length;
    }
    const found = overlapOf(all);
    const whose = 'tooMany' in found ? 0 : from.findLastIndex((start) => start <= (found.at ?? 0));
    return worse(alone, found, maps[whose]!.name);
}

/**
 * `against`: the model a file of one level of detail was made from (14.4); null when it is not there or could not be read,
 * and left out for a file that is no such level.
 */
async function factsOf(document: Document, extensionsUsed: readonly string[], against?: Document | null): Promise<FileFacts> {
    const root = document.getRoot();
    const placed = placedIn(document);
    const shown = placed.filter((p) => !p.collision);
    const meshes = new Map<Mesh, string>();
    for (const p of shown) if (!meshes.has(p.mesh)) meshes.set(p.mesh, p.name);
    const bad = notFinite(document);
    const picturesNotOpen = new Tally();
    const pictures = await picturesOf(document, picturesNotOpen);

    // What each mesh is, once, however often it stands.
    const geometry = new Map<Mesh, Geometry>();
    const geometryFor = (mesh: Mesh): Geometry => geometry.get(mesh) ?? geometry.set(mesh, geometryOf(mesh)).get(mesh)!;
    const [noNormals, noTangents, noUvs, uvsOut] = [new Tally(), new Tally(), new Tally(), new Tally()];
    const edges = { open: 0, about: null as string | null };
    const hollow = new Tally();
    /** By mesh, where it is closed. */
    const volumes = new Map<Mesh, number>();
    const reversed = { closed: 0, count: 0, about: null as string | null };
    let normalMapped = 0;
    let uvOverlap: FileFacts['uvOverlap'] = null;
    const maps: Array<{ name: string; own: Float32Array }> = [];
    let lightmap: { overlap: ReturnType<typeof worse>; margin: number | null; about: string | null } | null = null;
    for (const [mesh, name] of meshes) {
        const g = geometryFor(mesh);
        if (g.corners.length === 0) continue;
        // A copy is welded: the points of the file stay as they are written.
        const first = weldPoints(g.points);
        const e = edgesOf(g.corners.map((c) => first[c]!));
        edges.open += e.open + e.uneven;
        if (e.open + e.uneven > 0) edges.about ??= name;
        if (e.open === 0) {
            const [volume, nothing] = [volumeOf(g), NO_VOLUME * reachOf(g.points) ** 3];
            reversed.closed++;
            volumes.set(mesh, Math.abs(volume));
            if (e.turned > 0 || volume < -nothing) {
                reversed.count++;
                reversed.about ??= name;
            } else if (volume <= nothing) hollow.add(name);
        }
        let [lacksNormals, lacksTangents, lacksUvs, out] = [false, false, false, false];
        for (const p of mesh.listPrimitives()) {
            if (cornersOf(p).length === 0) continue;
            const material = p.getMaterial();
            const slots = material ? slotsOf(material).filter(([, texture]) => texture) : [];
            lacksNormals ||= !p.getAttribute('NORMAL');
            const uv = p.getAttribute('TEXCOORD_0');
            // An unwrap that made nothing leaves every corner in one place: that is a map nothing can be drawn on.
            const own = uvTriangles(p, 'TEXCOORD_0');
            lacksUvs ||= !own || uvAreaOf(own) < 1e-12;
            if (own) {
                uvOverlap = worse(uvOverlap, overlapOf(own), name);
                maps.push({ name, own });
            }
            if (slots.some(([use]) => use === 'NORMAL')) {
                normalMapped++;
                lacksTangents ||= !p.getAttribute('TANGENT');
            }
            // glTF repeats a picture unless its sampler says it does not (10497 is "repeat", 33648 "repeat, mirrored").
            const held = slots.some(([, , info]) => info && [info.getWrapS(), info.getWrapT()].some((w) => (w as number) === 33_071));
            if (uv && held) out ||= numbers(uv, 2).some((n) => n < -UV_SLACK || n > 1 + UV_SLACK);
            const second = uvTriangles(p, 'TEXCOORD_1');
            if (second) {
                const margin = marginOf(second, LIGHTMAP_SIDE, MARGIN_ASKED);
                lightmap ??= { overlap: { percent: 0, sampled: false, about: null }, margin: MARGIN_ASKED, about: null };
                lightmap.overlap = worse(lightmap.overlap, overlapOf(second), name);
                if (!('tooMany' in margin) && lightmap.margin !== null && margin.count < lightmap.margin) lightmap.about ??= name;
                lightmap.margin = 'tooMany' in margin || lightmap.margin === null ? null : Math.min(lightmap.margin, margin.count);
            }
        }
        if (lacksNormals) noNormals.add(name);
        if (lacksTangents) noTangents.add(name);
        if (lacksUvs) noUvs.add(name);
        if (out) uvsOut.add(name);
    }

    // And where it stands: only there does it have a size.
    let [triangles, zeroSize] = [0, 0];
    const density = { low: Infinity, lowAbout: null as string | null, high: 0, highAbout: null as string | null };
    const levels = new Map<number, { triangles: number; meshes: Set<string>; bounds: { low: Point; high: Point } | null }>();
    const rows = new Map<Mesh, FileFacts['meshes'][number]>();
    for (const p of shown) {
        const g = geometryFor(p.mesh);
        const own = g.corners.length / 3;
        const where = standsAt(p.node);
        const { area, zero } = areaOf(g, where);
        triangles += own * p.times;
        zeroSize += zero * p.times;
        const level = levels.get(p.level) ?? { triangles: 0, meshes: new Set<string>(), bounds: null };
        level.triangles += own * p.times;
        level.meshes.add(p.name);
        const here = boundsOf(g, where);
        // Sound in itself, and placed where no engine has a number for it.
        if (!here && own > 0 && g.points.every(Number.isFinite)) bad.add(p.name);
        level.bounds = here && level.bounds ? { low: level.bounds.low.map((n, k) => Math.min(n, here.low[k]!)) as Point, high: level.bounds.high.map((n, k) => Math.max(n, here.high[k]!)) as Point } : (here ?? level.bounds);
        levels.set(p.level, level);
        const row = rows.get(p.mesh);
        const size = (here ? here.high.map((n, k) => n - here.low[k]!) : [0, 0, 0]) as Point;
        rows.set(p.mesh, row ? { ...row, placed: row.placed + p.times } : { name: p.name, triangles: own, vertices: p.mesh.listPrimitives().reduce((n, q) => n + (q.getAttribute('POSITION')?.getCount() ?? 0), 0), placed: p.times, size });
        if (p.level === 0 && area > 0) {
            let pixels = 0;
            for (const q of p.mesh.listPrimitives()) {
                const texture = q.getMaterial()?.getBaseColorTexture();
                const uv = texture ? uvTriangles(q, 'TEXCOORD_0') : null;
                const side = texture && pictures.sizes.get(texture);
                if (uv && side) pixels += uvAreaOf(uv) * side[0] * side[1];
            }
            const aMetre = Math.sqrt(pixels / area);
            if (aMetre > 0 && aMetre < density.low) [density.low, density.lowAbout] = [aMetre, p.name];
            if (aMetre > density.high) [density.high, density.highAbout] = [aMetre, p.name];
        }
    }

    const solids = new Map(placed.filter((p) => p.collision).map((p) => [p.mesh, p] as const));
    const collision = [...solids].map(([mesh, p], i) => {
        const g = geometryOf(mesh);
        const first = weldPoints(g.points);
        const e = edgesOf(g.corners.map((c) => first[c]!));
        const closed = g.corners.length > 0 && e.open === 0 && e.crowded === 0;
        const volume = closed ? Math.abs(volumeOf(g) * grownBy(standsAt(p.node))) : 0;
        return { name: orUnnamed(p.node.getName() || mesh.getName(), 'collision', i), vertices: new Set(g.corners.map((c) => first[c]!)).size, triangles: g.corners.length / 3, closed, convex: closed && isConvex(g, first), volume: Number.isFinite(volume) ? volume : 0 };
    });
    const used = new Set([...meshes.keys()].flatMap((m) => m.listPrimitives().flatMap((p) => p.getMaterial() ?? [])));
    const materials = [...used].map((m, i) => ({ name: orUnnamed(m.getName(), 'material', i), textures: [...new Set(slotsOf(m).flatMap(([, texture]) => (texture ? [pictures.names.get(texture)!] : [])))] }));
    const skinned = new Set(shown.filter((p) => p.node.getSkin()).map((p) => p.mesh));
    const soup = (level: number): Soup => soupOf(shown.filter((p) => p.level === level), geometryFor);
    const lowest = Math.min(...levels.keys());
    // The model a level is held against: the first level of its own file, or, of a file that is one level, another file's.
    const model = against ? soupIn(against) : against === undefined && levels.size > 1 ? soup(lowest) : null;
    const levelRows = [...levels]
        .sort(([a], [b]) => a - b)
        .map(([level, l]): Level => ({ level, triangles: l.triangles, meshes: [...l.meshes].slice(0, MANIFEST_ITEMS_MAX), bounds: l.bounds, ...(against === undefined && level === lowest ? { drift: null, notCompared: null } : comparedWith(model, soup(level))) }));
    const first = shown.filter((p) => p.level === lowest);
    const inside = first.every((p) => volumes.has(p.mesh)) ? first.reduce((n, p) => n + volumes.get(p.mesh)! * Math.abs(grownBy(standsAt(p.node))) * p.times, 0) : 0;
    const lists = [[...rows.values()], collision, materials, pictures.textures];
    return {
        notFinite: bad.some,
        sameNames: sameNames(document),
        picturesNotOpen: picturesNotOpen.some,
        triangles,
        zeroSize,
        levels: levelRows,
        meshes: [...rows.values()].slice(0, MANIFEST_ITEMS_MAX),
        collision: collision.slice(0, MANIFEST_ITEMS_MAX),
        volume: Number.isFinite(inside) && inside > 0 ? inside : null,
        materials: materials.slice(0, MANIFEST_ITEMS_MAX),
        textures: pictures.textures.slice(0, MANIFEST_ITEMS_MAX),
        twoUses: pictures.twoUses.some,
        edges,
        reversed,
        hollow: hollow.some,
        noNormals: noNormals.some,
        normalMapped,
        noTangents: noTangents.some,
        noUvs: noUvs.some,
        uvsOut: uvsOut.some,
        uvOverlap,
        uvTogether: togetherOf(maps, uvOverlap),
        lightmap: lightmap && { overlap: lightmap.overlap.percent, sampled: lightmap.overlap.sampled, margin: lightmap.margin, about: lightmap.overlap.about ?? lightmap.about },
        density: density.high > 0 ? density : null,
        skin: skinOf(meshes, skinned),
        clips: root.listAnimations().length,
        extensions: NOT_TAKEN.filter((n) => extensionsUsed.includes(n)),
        parts: Math.max(...lists.map((l) => l.length)),
    };
}

/** The first level of detail of another file. */
function soupIn(document: Document): Soup {
    const shown = placedIn(document).filter((p) => !p.collision);
    const first = Math.min(...shown.map((p) => p.level));
    const geometry = new Map<Mesh, Geometry>();
    return soupOf(shown.filter((p) => p.level === first), (mesh) => geometry.get(mesh) ?? geometry.set(mesh, geometryOf(mesh)).get(mesh)!);
}

/** Null when some corner of it is past what a float holds. */
function boundsOf(g: Geometry, m: readonly number[]): { low: Point; high: Point } | null {
    if (g.corners.length === 0) return null;
    const [low, high]: [Point, Point] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (let i = 0; i < g.corners.length; i++) {
        const p = pointAt(g, i, m);
        for (const k of [0, 1, 2] as const) {
            low[k] = Math.min(low[k], p[k]);
            high[k] = Math.max(high[k], p[k]);
        }
    }
    return [...low, ...high].every((n) => Number.isFinite(Math.fround(n))) ? { low, high } : null;
}

interface ValidatorReport {
    readonly issues: { readonly numErrors: number; readonly messages: ReadonlyArray<{ readonly code: string; readonly severity: number }> };
}
/** What the file says it is written with, and what it cannot be read without. */
export function extensionsIn(bytes: Uint8Array): { used: string[]; required: string[] } {
    const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(12, true);
    const said = JSON.parse(Buffer.from(bytes.subarray(20, 20 + length)).toString('utf8')) as { extensionsUsed?: unknown; extensionsRequired?: unknown };
    const names = (of: unknown): string[] => (Array.isArray(of) ? of.filter((n) => typeof n === 'string') : []);
    return { used: [...names(said.extensionsUsed), ...names(said.extensionsRequired)], required: names(said.extensionsRequired) };
}

/** The library says what it meets aloud, in the file's own words (an extension it does not know, by its name). Nothing of a file is written to a log. */
export const quietIo = (): WebIO => new WebIO().setLogger(new Logger(Logger.Verbosity.SILENT)) as WebIO;
export const isPacked = (required: readonly string[]): boolean => required.some((name) => PACKINGS.includes(name));
/** With the reader that has no way to the disk: the file is in memory, and it names no other (`prefilter.ts`). */
export const readGlb = (bytes: Uint8Array): Promise<Document> => quietIo().registerExtensions(ALL_EXTENSIONS.filter((e) => !PACKINGS.includes(e.EXTENSION_NAME))).readBinary(bytes);

/**
 * `bytes` has passed `prefilterGlb`: nothing here holds a file to a size again. `against`, of a file that is one level of
 * detail, is the model it was made from, which has passed it too; null when that one is not to be had.
 */
export async function measureGlb(bytes: Uint8Array, against?: Uint8Array | null): Promise<Measured> {
    let said: { errors: number; code: string | null } | null = null;
    let packed = false;
    try {
        const { issues } = (await validator.validateBytes(bytes, { format: 'glb', maxIssues: ISSUES_MAX, writeTimestamp: false })) as ValidatorReport;
        said = { errors: issues.numErrors, code: issues.messages.find((m) => m.severity === 0)?.code.slice(0, 64) ?? null };
        const { used, required } = extensionsIn(bytes);
        packed = isPacked(required);
        const model = against && (await readGlb(against).catch(() => null));
        return { ok: true, validator: said, facts: await factsOf(await readGlb(bytes), used, model) };
    } catch {
        return { ok: false, reason: packed ? 'PACKED_NOT_READ' : 'NOT_READABLE', found: null, about: null, validator: said };
    }
}
