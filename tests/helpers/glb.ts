/**
 * GLB files for the suites, written byte by byte, so that nothing between a test and the reader tidies them (Phase 14.1).
 * The hostile ones are the attacks the Blender runner is held to (`bridges/blender/tests/unit/test_job.py`), written again
 * here: that folder is another program, under another licence.
 */
import type { ByteSource } from '@/lib/game/asset/prefilter';

type Json = Record<string, unknown>;

export function packGlb(document: Json | string, binary: Uint8Array = new Uint8Array()): Buffer {
    const text = Buffer.from(typeof document === 'string' ? document : JSON.stringify(document), 'utf8');
    const pad = (n: number) => (4 - (n % 4)) % 4;
    const json = Buffer.concat([text, Buffer.alloc(pad(text.length), 0x20)]);
    const bin = Buffer.concat([binary, Buffer.alloc(pad(binary.length))]);
    const chunk = (kind: string, data: Buffer) => {
        const head = Buffer.alloc(8);
        head.writeUInt32LE(data.length, 0);
        head.write(kind, 4, 'latin1');
        return Buffer.concat([head, data]);
    };
    const chunks = Buffer.concat([chunk('JSON', json), ...(bin.length ? [chunk('BIN\0', bin)] : [])]);
    const head = Buffer.alloc(12);
    head.write('glTF', 0, 'latin1');
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(12 + chunks.length, 8);
    return Buffer.concat([head, chunks]);
}

/** A file in memory that counts what was read of it. */
export function counted(bytes: Uint8Array, size = bytes.length): ByteSource & { bytesRead(): number } {
    let read = 0;
    return {
        size,
        read(at, length) {
            const part = bytes.subarray(at, at + length);
            read += part.length;
            return part;
        },
        bytesRead: () => read,
    };
}

export interface Shape {
    readonly points: ReadonlyArray<readonly [number, number, number]>;
    readonly triangles: ReadonlyArray<readonly [number, number, number]>;
}
/** Eight points and twelve triangles, each facing outwards. */
export function box(low: readonly [number, number, number] = [-0.5, 0, -0.5], high: readonly [number, number, number] = [0.5, 1, 0.5]): Shape {
    const points = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? high[0] : low[0], i & 2 ? high[1] : low[1], i & 4 ? high[2] : low[2]] as const);
    const sides = [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]] as const;
    return { points, triangles: sides.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]] as const) };
}

export interface MeshOver {
    /** More attributes: a name, a type and the numbers of every point. */
    readonly attributes?: Readonly<Record<string, { type: 'VEC2' | 'VEC3' | 'VEC4'; of: readonly number[] }>>;
    readonly primitive?: Json;
}
/** A document under construction, with its packed bytes. */
export class Glb {
    readonly accessors: Json[] = [];
    readonly views: Json[] = [];
    readonly meshes: Json[] = [];
    readonly nodes: Json[] = [];
    private readonly parts: Buffer[] = [];
    private length = 0;

    view(data: Uint8Array): number {
        this.views.push({ buffer: 0, byteOffset: this.length, byteLength: data.length });
        const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
        this.parts.push(padded);
        this.length += padded.length;
        return this.views.length - 1;
    }
    floats(of: readonly number[], type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4', bounds = false): number {
        const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type];
        const axis = (pick: (...n: number[]) => number) => Array.from({ length: width }, (_, i) => Math.fround(of.reduce((best, n, j) => (j % width === i ? pick(best, n) : best), of[i]!)));
        this.accessors.push({ bufferView: this.view(Buffer.from(new Float32Array(of).buffer)), componentType: 5126, count: of.length / width, type, ...(bounds ? { min: axis(Math.min), max: axis(Math.max) } : {}) });
        return this.accessors.length - 1;
    }
    corners(of: readonly number[]): number {
        this.accessors.push({ bufferView: this.view(Buffer.from(new Uint32Array(of).buffer)), componentType: 5125, count: of.length, type: 'SCALAR' });
        return this.accessors.length - 1;
    }
    mesh(shape: Shape = box(), name: string | null = 'Thing', over: MeshOver = {}): number {
        const attributes: Json = { POSITION: this.floats(shape.points.flat(), 'VEC3', true) };
        for (const [k, a] of Object.entries(over.attributes ?? {})) attributes[k] = this.floats(a.of, a.type);
        this.meshes.push({ ...(name === null ? {} : { name }), primitives: [{ attributes, indices: this.corners(shape.triangles.flat()), ...over.primitive }] });
        return this.meshes.length - 1;
    }
    node(name: string, mesh: number | null, over: Json = {}): number {
        this.nodes.push({ name, ...(mesh === null ? {} : { mesh }), ...over });
        return this.nodes.length - 1;
    }
    bytes(over: Json = {}): Buffer {
        const binary = Buffer.concat(this.parts);
        const children = new Set(this.nodes.flatMap((n) => (n.children as number[] | undefined) ?? []));
        const document: Json = {
            asset: { version: '2.0' },
            scene: 0,
            scenes: [{ nodes: this.nodes.map((_, i) => i).filter((i) => !children.has(i)) }],
            nodes: this.nodes,
            meshes: this.meshes,
            accessors: this.accessors,
            bufferViews: this.views,
            buffers: [{ byteLength: binary.length }],
            ...over,
        };
        return packGlb(Object.fromEntries(Object.entries(document).filter(([, v]) => !Array.isArray(v) || v.length > 0)), binary);
    }
}

export const oneBox = (over: Json = {}, node: Json = {}): Buffer => {
    const g = new Glb();
    g.node('Box', g.mesh(), node);
    return g.bytes(over);
};

/** A square of ground of `side` × `side` metres in hills, `cells` × `cells` × 2 triangles: a large model, and an honest one. */
export function groundGlb(cells: number, side = 10): Buffer {
    const g = new Glb();
    const n = cells + 1;
    const points = new Float32Array(n * n * 3);
    const height = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 1.3) * Math.cos(z * 0.9);
    for (let i = 0; i < n * n; i++) {
        const [x, z] = [((i % n) / cells - 0.5) * side, (Math.floor(i / n) / cells - 0.5) * side];
        points.set([x, height(x, z), z], i * 3);
    }
    const corners = new Uint32Array(cells * cells * 6);
    for (let i = 0; i < cells * cells; i++) {
        const a = Math.floor(i / cells) * n + (i % cells);
        corners.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], i * 6);
    }
    g.accessors.push({ bufferView: g.view(Buffer.from(points.buffer)), componentType: 5126, count: n * n, type: 'VEC3', min: [-side / 2, 0, -side / 2], max: [side / 2, 1, side / 2] });
    g.accessors.push({ bufferView: g.view(Buffer.from(corners.buffer)), componentType: 5125, count: corners.length, type: 'SCALAR' });
    g.meshes.push({ name: 'Ground', primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] });
    g.node('Ground', 0);
    return g.bytes();
}

// ─── What a file may claim, and must not be believed ───────────────

/** A few hundred bytes that say they hold `count` points, and give none of them. */
export const claiming = (count: number): Buffer =>
    packGlb({ asset: { version: '2.0' }, nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ componentType: 5126, count, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] }] });
export const nested = (deep: number): Buffer => packGlb(`{"asset":${'['.repeat(deep)}${']'.repeat(deep)}}`);
export function placed(times: number): Buffer {
    const g = new Glb();
    const mesh = g.mesh();
    for (let i = 0; i < times; i++) g.node(`n${i}`, mesh);
    return g.bytes();
}
/** A million triangles' worth of points and as many moments, with no data; `over` names them again and again. */
const reusing = (over: Json): Buffer =>
    packGlb({ asset: { version: '2.0' }, nodes: [{ mesh: 0 }], accessors: [{ componentType: 5126, count: 2_999_997, type: 'VEC3' }, { componentType: 5126, count: 2_999_997, type: 'SCALAR' }], ...over });
const unused = (accessors: Json[]): Buffer => packGlb({ asset: { version: '2.0' }, buffers: [{ byteLength: 64 }], bufferViews: [{ buffer: 0, byteLength: 64 }], accessors }, Buffer.alloc(64));
const oneMesh = (primitive: Json, times = 1): Json[] => [{ primitives: Array.from({ length: times }, () => ({ attributes: { POSITION: 0 }, ...primitive })) }];
export function packedList(extension: string, about: Json): Buffer {
    const g = new Glb();
    g.node('n', g.mesh());
    g.views[0]!.extensions = { [extension]: about };
    return g.bytes({ extensionsUsed: [extension], extensionsRequired: [extension] });
}
const MOVEMENT = { samplers: [{ input: 1, output: 0 }], channels: [{ sampler: 0, target: { node: 0, path: 'scale' } }] };

/** What each is, the file, and the code it is refused with. */
export const HOSTILE_GLBS: ReadonlyArray<readonly [string, () => Buffer, string]> = [
    ['two billion points in a few hundred bytes', () => claiming(2_000_000_000), 'TOO_MANY_TRIANGLES'],
    ['a hundred million points, all zero', () => claiming(100_000_000), 'TOO_MANY_TRIANGLES'],
    ['one small mesh placed 100,000 times', () => placed(100_000), 'TOO_MANY_OBJECTS'],
    ['one small mesh said to stand for a million', () => {
        const g = new Glb();
        g.accessors.push({ componentType: 5126, count: 1_000_000, type: 'VEC3' });
        g.node('many', g.mesh(), { extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 0 } } } });
        return g.bytes({ extensionsUsed: ['EXT_mesh_gpu_instancing'] });
    }, 'TOO_MANY_TRIANGLES'],
    ['more objects than a file may hold', () => placed(4_097), 'TOO_MANY_OBJECTS'],
    ['a picture outside the file', () => oneBox({ images: [{ uri: '../../etc/passwd' }] }), 'OUTSIDE_LINK'],
    ['a picture on the network', () => oneBox({ images: [{ uri: 'https://example.com/a.png' }] }), 'OUTSIDE_LINK'],
    ['a picture outside the file, called data', () => oneBox({ images: [{ uri: 'data:x/../../../secret.png' }] }), 'OUTSIDE_LINK'],
    ['a buffer outside the file, called data', () => packGlb({ asset: { version: '2.0' }, buffers: [{ uri: 'data:,/../../secret', byteLength: 9 }] }), 'OUTSIDE_LINK'],
    ['an address an extension brings', () => oneBox({ extensions: { MPEG_media: { media: [{ alternatives: [{ uri: 'file:///etc/passwd' }] }] } } }), 'OUTSIDE_LINK'],
    ['one list of points under 2,000 shapes', () => reusing({ meshes: oneMesh({ targets: Array.from({ length: 2_000 }, () => ({ POSITION: 0 })) }) }), 'TOO_MUCH_TO_HOLD'],
    ['one list of points in 2,000 sets of lines', () => reusing({ meshes: oneMesh({ mode: 1 }, 2_000) }), 'TOO_MUCH_TO_HOLD'],
    ['one list of moments in 80 movements', () => reusing({ meshes: oneMesh({}), animations: Array.from({ length: 80 }, () => MOVEMENT) }), 'TOO_MUCH_TO_HOLD'],
    // A reader makes an array of every list, used or not, and of every one that names the same bytes.
    ['forty lists of the same bytes, that nothing uses', () => unused(Array.from({ length: 40 }, () => ({ componentType: 5126, count: 1_000_000, type: 'MAT4', bufferView: 0 }))), 'TOO_MUCH_TO_HOLD'],
    ['a list whose type is a word every object knows', () => unused([{ componentType: 5126, count: 1_000, type: 'constructor' }, ...Array.from({ length: 40 }, () => ({ componentType: 5126, count: 1_000_000, type: 'MAT4' }))]), 'SHAPE_WRONG'],
    ['a list that puts more in place than it has', () => unused([{ componentType: 5126, count: 3, type: 'VEC3', sparse: { count: 2 ** 40, indices: { bufferView: 0, componentType: 5125 }, values: { bufferView: 0 } } }]), 'SHAPE_WRONG'],
    ['a packed list of eight gigabytes', () => packedList('EXT_meshopt_compression', { count: 2 ** 25, byteStride: 256 }), 'TOO_MUCH_TO_HOLD'],
    ['a packed list below nothing', () => packedList('KHR_meshopt_compression', { count: -1, byteStride: -(2 ** 40) }), 'SHAPE_WRONG'],
    ['a mesh whose size is inside its packing', () => reusing({ meshes: oneMesh({ extensions: { KHR_draco_mesh_compression: {} } }) }), 'PACKED_WITH_DRACO'],
    ['cut in the middle', () => oneBox().subarray(0, 200), 'NOT_GLB'],
    ['empty', () => Buffer.alloc(0), 'NOT_GLB'],
    ['plain glTF under a GLB’s name', () => Buffer.from('{"asset": {"version": "2.0"}, "buffers": [{"uri": "../secret"}]}'), 'NOT_GLB'],
    ['a key twice, so that two readers see two files', () => packGlb('{"asset":{"version":"2.0"},"images":[],"images":[{"uri":"../secret"}]}'), 'JSON_NOT_STRICT'],
    ['a key twice, once spelt with an escape', () => packGlb('{"asset":{"version":"2.0"},"images":[],"im\\u0061ges":[{"uri":"../secret"}]}'), 'JSON_NOT_STRICT'],
    ['50,000 nested brackets', () => nested(50_000), 'NESTED_TOO_DEEP'],
    ['NaN in its JSON', () => packGlb('{"asset":{"version":"2.0"},"nodes":[{"translation":[NaN,0,0]}]}'), 'JSON_NOT_STRICT'],
    ['a number past every float', () => packGlb('{"asset":{"version":"2.0"},"nodes":[{"translation":[1e999,0,0]}]}'), 'JSON_NOT_STRICT'],
    ['text that is no UTF-8', () => Buffer.from(packGlb('{"asset":{"version":"2.0","copyright":"~~"}}').map((b) => (b === 0x7e ? 0xff : b))), 'JSON_NOT_STRICT'],
    ['a count that is no number', () => packGlb({ asset: { version: '2.0' }, accessors: [{ count: '9' }] }), 'SHAPE_WRONG'],
    ['a mesh that is not there', () => packGlb({ asset: { version: '2.0' }, nodes: [{ mesh: 7 }] }), 'SHAPE_WRONG'],
    ['a JSON longer than the file', () => {
        const bytes = oneBox();
        bytes.writeUInt32LE(2 ** 31, 12);
        return bytes;
    }, 'NOT_GLB'],
    ['a node that is its own ancestor', () => packGlb({ asset: { version: '2.0' }, nodes: [{ children: [1] }, { children: [0] }] }), 'NODES_NOT_A_TREE'],
    ['a branch that hangs from two places', () => packGlb({ asset: { version: '2.0' }, nodes: [{ children: [2] }, { children: [2] }, {}] }), 'NODES_NOT_A_TREE'],
    ['a scene that names one node a thousand times', () => oneBox({ scenes: [{ nodes: Array.from({ length: 1_000 }, () => 0) }] }), 'NODES_NOT_A_TREE'],
    ['a scene that names a node which hangs from another', () => packGlb({ asset: { version: '2.0' }, scenes: [{ nodes: [0, 1] }], nodes: [{ children: [1] }, {}] }), 'NODES_NOT_A_TREE'],
    ['a small picture that says it is a hundred thousand wide', () => {
        const g = new Glb();
        g.node('Box', g.mesh());
        const view = g.view(pngClaiming(100_000, 4));
        return g.bytes({ images: [{ name: 'Bark', bufferView: view, mimeType: 'image/png' }] });
    }, 'PICTURE_TOO_LARGE'],
    ['pictures that are small alone, and too much together', () => {
        const g = new Glb();
        g.node('Box', g.mesh());
        const view = g.view(pngClaiming(16_384, 16_384));
        return g.bytes({ images: Array.from({ length: 2 }, () => ({ bufferView: view, mimeType: 'image/png' })) });
    }, 'PICTURE_TOO_LARGE'],
    ['a thousand small pictures, each of the same two megabytes', () => {
        const g = new Glb();
        g.node('Box', g.mesh());
        const view = g.view(Buffer.concat([pngClaiming(4, 4), Buffer.alloc(2 * 1024 * 1024)]));
        return g.bytes({ images: Array.from({ length: 1_000 }, () => ({ bufferView: view, mimeType: 'image/png' })) });
    }, 'PICTURE_TOO_LARGE'],
    ['a picture that is none', () => oneBox({ images: [{ uri: 'data:image/png;base64,AAAA' }] }), 'PICTURE_UNREADABLE'],
];

/** The first bytes of a PNG of this size, and no pixel. */
export function pngClaiming(width: number, height: number): Buffer {
    const b = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(b);
    b.write('IHDR', 12, 'latin1');
    b.writeUInt32BE(width, 16);
    b.writeUInt32BE(height, 20);
    b.set([8, 2, 0, 0, 0], 24);
    return b;
}
