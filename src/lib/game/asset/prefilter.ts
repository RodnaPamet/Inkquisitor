/**
 * WHAT A GLB SAYS OF ITSELF, READ BEFORE ANYTHING OPENS IT (Phase 14.1, D77). It reads the header, the JSON and the first
 * bytes of each packed picture, and nothing else of the file.
 *
 * WHY. Two files of 436 and 416 bytes each used up a machine's memory: they said they held two billion and a hundred million
 * points, and gave none. The official validator passed one of them. A small list does the same when a few thousand parts of
 * the model name it, and so does a small mesh that is placed a hundred thousand times. So everything a file CLAIMS is added
 * up as often as it is USED, and past a bound the file goes no further. The Blender runner holds the same rules as a second
 * lock (`bridges/blender/runner/ink/glb.py`, another program under another licence: the rules are shared, and no line).
 *
 *   - the length in the header is the file's own, and the JSON has one reading (`strict-json.ts`): no key twice, no NaN, no
 *     infinity, no deep nesting
 *   - triangles are summed over the meshes, each as often as it is placed, and once if it never is
 *   - every list counts once for itself, unpacked, whether it has data, names another's or gives none: a reader copies each
 *     one, used or not. Points, corners and moments count again for each attribute, shape, primitive and movement that names
 *     their list, and a list packed with meshopt counts unpacked
 *   - Draco is refused: only the packing itself says how much is in it
 *   - no address leads outside: it starts with `data:` AND holds `;base64,`. Blender takes any other `data:` for a path, and
 *     glTF-Transform does not stop `../`
 *   - a node stands in one place of one tree, and a scene names only the tops of its trees, each once, so nothing that walks
 *     the scene walks it twice, or for ever
 *   - every picture says its size, and is no larger than the bound on a side; its packed bytes count too, for each picture
 *     that names them
 *
 * It answers codes and figures, and the file's own name for a part where one is to blame. Pure: the caller hands it bytes.
 */
import type { PrefilterReason } from './check-ids';
import { PART_NAME_MAX } from './schema';
import { pictureSize, type PictureSize } from './picture-size';
import { parseStrictJson } from './strict-json';

/** A file, read a piece at a time; fewer bytes than asked for at its end. */
export interface ByteSource {
    readonly size: number;
    read(at: number, length: number): Uint8Array;
}
/** The three bounds that are data (`check-limits.json`). */
export interface PrefilterBounds {
    readonly bytes: number;
    readonly triangles: number;
    readonly pictureSide: number;
}

/** Room for the JSON of any real model: more than this describes no mesh. */
export const JSON_BYTES_MAX = 16 * 1024 * 1024;
export const OBJECTS_MAX = 4_096;
/** About what a reader makes of a model's lists. */
export const HELD_BYTES_MAX = 2 * 1024 * 1024 * 1024;
/** All its pictures together, unpacked at four bytes a pixel, or as they are where that is more. */
export const PICTURE_BYTES_MAX = 1024 * 1024 * 1024;

export interface PrefilterFacts {
    readonly triangles: number;
    readonly objects: number;
    /** By the place of each picture in the file's list. */
    readonly pictures: readonly PictureSize[];
    readonly skinned: boolean;
    /** Whether it holds an animation: something of it is moved by keys. */
    readonly moves: boolean;
}
export type Prefiltered = { ok: true; facts: PrefilterFacts } | { ok: false; reason: PrefilterReason; found: number | null; about: string | null };

class Refused extends Error {
    constructor(
        readonly reason: PrefilterReason,
        readonly found: number | null = null,
        readonly about: string | null = null,
    ) {
        super(reason);
    }
}
const wrong = (): never => {
    throw new Refused('SHAPE_WRONG');
};

type Json = Readonly<Record<string, unknown>>;
const object = (v: unknown): Json => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : wrong());
const optional = (v: unknown): Json => (v === undefined ? {} : object(v));
const list = (v: unknown): readonly unknown[] => (v === undefined ? [] : Array.isArray(v) ? v : wrong());
const objects = (v: unknown): Json[] => list(v).map(object);
const whole = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : wrong());
const at = <T>(of: readonly T[], index: unknown): T => {
    const i = whole(index);
    return i < of.length ? of[i]! : wrong();
};
const nameOf = (v: Json, what: string, i: number): string => (typeof v.name === 'string' && v.name.trim() !== '' ? v.name.slice(0, PART_NAME_MAX) : `${what} ${i}`);

const HEADER_BYTES = 20;
const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

/** The JSON, and where the packed bytes begin. */
function readDocument(file: ByteSource): { document: Json; binary: { at: number; length: number } | null } {
    const head = file.read(0, HEADER_BYTES);
    if (head.length < HEADER_BYTES) throw new Refused('NOT_GLB');
    const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const length = v.getUint32(12, true);
    if (v.getUint32(0, true) !== GLB_MAGIC || v.getUint32(4, true) !== 2 || v.getUint32(16, true) !== JSON_CHUNK || v.getUint32(8, true) !== file.size || length > file.size - HEADER_BYTES) throw new Refused('NOT_GLB');
    if (length > JSON_BYTES_MAX) throw new Refused('JSON_TOO_LARGE', length);
    const read = parseStrictJson(file.read(HEADER_BYTES, length));
    if (!read.ok) throw new Refused(read.problem);
    const next = HEADER_BYTES + length;
    const chunk = file.read(next, 8);
    if (chunk.length < 8) return { document: object(read.value), binary: null };
    const c = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    const size = c.getUint32(0, true);
    if (c.getUint32(4, true) !== BIN_CHUNK || size > file.size - next - 8) throw new Refused('NOT_GLB');
    return { document: object(read.value), binary: { at: next + 8, length: size } };
}

const DRACO = 'KHR_draco_mesh_compression';
const MESHOPT = ['EXT_meshopt_compression', 'KHR_meshopt_compression'];
const INSTANCING = 'EXT_mesh_gpu_instancing';
const TRIANGLES = 4;
const STRIPS_AND_FANS: readonly unknown[] = [5, 6];
/** A map and no object: a type called `constructor` is no type, and what it would find there is no number. */
const NUMBERS: ReadonlyMap<unknown, number> = new Map([['SCALAR', 1], ['VEC2', 2], ['VEC3', 3], ['VEC4', 4], ['MAT2', 4], ['MAT3', 9], ['MAT4', 16]]);
/** What a reader keeps for each point of each attribute, and for each moment of a movement. */
const ENTRY_BYTES = 16;
const MOMENT_BYTES = 256;

interface Lists {
    readonly accessors: readonly Json[];
    readonly meshes: readonly Json[];
    readonly nodes: readonly Json[];
}
const countOf = (l: Lists, accessor: unknown): number => whole(at(l.accessors, accessor).count);

function meshTriangles(l: Lists, mesh: Json): number {
    let total = 0;
    for (const p of objects(mesh.primitives)) {
        const attributes = object(p.attributes);
        const points = p.indices ?? attributes.POSITION;
        const corners = points === undefined ? 0 : countOf(l, points);
        const mode = p.mode ?? TRIANGLES;
        if (mode === TRIANGLES) total += Math.floor(corners / 3);
        else if (STRIPS_AND_FANS.includes(mode)) total += Math.max(corners - 2, 0);
    }
    return total;
}

/** How many objects a node is: one, or as many as it says it stands for. */
function placings(l: Lists, node: Json): number {
    const many = optional(node.extensions)[INSTANCING];
    if (many === undefined) return 1;
    return Object.values(object(object(many).attributes)).reduce((most: number, a) => Math.max(most, countOf(l, a)), 1);
}

function heldBytes(l: Lists, document: Json): number {
    let total = 0;
    for (const a of l.accessors) {
        const count = whole(a.count);
        // The points a sparse list puts in place of its own are never more than it has.
        if (a.sparse !== undefined && whole(object(a.sparse).count) > count) wrong();
        total += count * 4 * (NUMBERS.get(a.type) ?? wrong());
    }
    for (const view of objects(document.bufferViews)) {
        for (const name of MESHOPT) {
            const packed = optional(view.extensions)[name];
            if (packed !== undefined) total += whole(object(packed).count) * whole(object(packed).byteStride);
        }
    }
    // A mesh is made once for each skeleton that wears it.
    const worn = new Map<number, Set<unknown>>();
    for (const n of l.nodes) if (n.mesh !== undefined) worn.set(whole(n.mesh), (worn.get(whole(n.mesh)) ?? new Set()).add(n.skin));
    for (const [i, mesh] of l.meshes.entries()) {
        let entries = 0;
        for (const p of objects(mesh.primitives)) {
            const attributes = object(p.attributes);
            const points = attributes.POSITION === undefined ? 0 : countOf(l, attributes.POSITION);
            const corners = p.indices === undefined ? points : countOf(l, p.indices);
            entries += Math.max(points, corners) * Object.keys(attributes).length + points * list(p.targets).length;
        }
        total += entries * ENTRY_BYTES * (worn.get(i)?.size ?? 1);
    }
    for (const animation of objects(document.animations)) {
        const samplers = objects(animation.samplers);
        for (const channel of objects(animation.channels)) {
            const s = at(samplers, channel.sampler);
            total += Math.max(countOf(l, s.input), countOf(l, s.output)) * MOMENT_BYTES;
        }
    }
    return total;
}

/** Every node has at most one parent, none is its own ancestor, and a scene names tops alone, each once. */
function assertTree(nodes: readonly Json[], scenes: readonly Json[]): void {
    const parent = new Int32Array(nodes.length).fill(-1);
    for (const [i, n] of nodes.entries()) {
        for (const child of list(n.children)) {
            at(nodes, child);
            if (parent[child as number] !== -1) throw new Refused('NODES_NOT_A_TREE');
            parent[child as number] = i;
        }
    }
    // Each has one parent at most, so a walk down from those that have none reaches every node, unless some stand in a ring.
    const walk = [...parent.keys()].filter((i) => parent[i] === -1);
    for (let i = 0; i < walk.length; i++) for (const child of list(nodes[walk[i]!]!.children)) walk.push(child as number);
    if (walk.length !== nodes.length) throw new Refused('NODES_NOT_A_TREE');
    for (const scene of scenes) {
        const tops = new Set<unknown>();
        for (const top of list(scene.nodes)) {
            at(nodes, top);
            if (parent[top as number] !== -1 || tops.has(top)) throw new Refused('NODES_NOT_A_TREE');
            tops.add(top);
        }
    }
}

const isPackedAddress = (uri: unknown): uri is string => typeof uri === 'string' && uri.startsWith('data:') && uri.includes(';base64,');
const packedBytes = (uri: string): Uint8Array => Buffer.from(uri.slice(uri.indexOf(';base64,') + 8), 'base64');
/** Addresses are wherever glTF puts one, and in whatever extension brings another. */
function assertNoAddress(value: unknown): void {
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) return value.forEach(assertNoAddress);
    for (const [key, inner] of Object.entries(value)) {
        if (key === 'extras') continue; // an author's notes: no reader follows them
        if (key === 'uri' && !isPackedAddress(inner)) throw new Refused('OUTSIDE_LINK', null, typeof inner === 'string' && inner !== '' ? inner.slice(0, PART_NAME_MAX) : null);
        assertNoAddress(inner);
    }
}

function pictures(file: ByteSource, document: Json, binary: { at: number; length: number } | null, side: number): PictureSize[] {
    const buffers = objects(document.buffers);
    const views = objects(document.bufferViews);
    /** A buffer that is written out in the JSON, unpacked once however many pictures lie in it. */
    const written = new Map<string, Uint8Array>();
    const unpack = (uri: string): Uint8Array => written.get(uri) ?? written.set(uri, packedBytes(uri)).get(uri)!;
    let bytes = 0;
    return objects(document.images).map((image, i) => {
        const about = nameOf(image, 'picture', i);
        const inMemory = (from: Uint8Array, start: number, end: number) => (a: number, n: number) => from.subarray(start + a, Math.min(start + a + n, end));
        const open = (): { read: (a: number, n: number) => Uint8Array; packed: number } => {
            if (image.uri !== undefined) {
                const all = packedBytes(image.uri as string);
                return { read: inMemory(all, 0, all.length), packed: all.length };
            }
            const view = at(views, image.bufferView);
            const start = whole(view.byteOffset ?? 0);
            const length = whole(view.byteLength);
            const { uri } = at(buffers, view.buffer);
            if (uri !== undefined) return { read: inMemory(unpack(uri as string), start, start + length), packed: length };
            if (whole(view.buffer) !== 0 || !binary || start + length > binary.length) throw new Refused('PICTURE_UNREADABLE', null, about);
            return { read: (a, n) => (a >= length ? new Uint8Array() : file.read(binary.at + start + a, Math.min(n, length - a))), packed: length };
        };
        const { read, packed } = open();
        const size = pictureSize(read);
        if (!size || size.width === 0 || size.height === 0) throw new Refused('PICTURE_UNREADABLE', null, about);
        const longest = Math.max(size.width, size.height);
        bytes += Math.max(size.width * size.height * 4, packed);
        if (longest > side || bytes > PICTURE_BYTES_MAX) throw new Refused('PICTURE_TOO_LARGE', longest, about);
        return size;
    });
}

/** The JSON of a GLB, unjudged: for a file that `prefilterGlb` let in. Null for one that is none. */
export function glbDocument(file: ByteSource): Json | null {
    try {
        return readDocument(file).document;
    } catch (err) {
        if (err instanceof Refused) return null;
        throw err;
    }
}

export function prefilterGlb(file: ByteSource, bounds: PrefilterBounds): Prefiltered {
    try {
        if (file.size > bounds.bytes) throw new Refused('FILE_TOO_LARGE', file.size);
        const { document, binary } = readDocument(file);
        assertNoAddress(document);
        const l: Lists = { accessors: objects(document.accessors), meshes: objects(document.meshes), nodes: objects(document.nodes) };
        for (const mesh of l.meshes) for (const p of objects(mesh.primitives)) if (DRACO in optional(p.extensions)) throw new Refused('PACKED_WITH_DRACO');

        const placed = l.meshes.map(() => 0);
        let standing = 0;
        for (const n of l.nodes) {
            const times = placings(l, n);
            standing += times;
            if (n.mesh !== undefined) {
                at(l.meshes, n.mesh);
                placed[n.mesh as number]! += times;
            }
        }
        const triangles = l.meshes.reduce((sum, mesh, i) => sum + meshTriangles(l, mesh) * Math.max(placed[i]!, 1), 0);
        // A triangle has three corners: no list of a model within the bound is longer than three times it.
        const longest = l.accessors.reduce((most, a) => Math.max(most, whole(a.count)), 0);
        if (triangles > bounds.triangles || longest > 3 * bounds.triangles) throw new Refused('TOO_MANY_TRIANGLES', Math.max(triangles, Math.ceil(longest / 3)));
        if (standing > OBJECTS_MAX) throw new Refused('TOO_MANY_OBJECTS', standing);
        assertTree(l.nodes, objects(document.scenes));
        const held = heldBytes(l, document);
        if (held > HELD_BYTES_MAX) throw new Refused('TOO_MUCH_TO_HOLD', held);
        return { ok: true, facts: { triangles, objects: standing, pictures: pictures(file, document, binary, bounds.pictureSide), skinned: l.nodes.some((n) => n.skin !== undefined), moves: objects(document.animations).length > 0 } };
    } catch (err) {
        if (err instanceof Refused) return { ok: false, reason: err.reason, found: err.found, about: err.about };
        throw err;
    }
}
