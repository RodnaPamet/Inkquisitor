/**
 * THE MARKER MODEL (Phase 14.1, D77): the thing placed in a tool to find out which way that tool points. Written in our
 * frame (`transform.ts`), byte for byte the same on every machine, by code and from no file. Node: a GLB and a PNG.
 *
 * A wrong sign mirrors a level, and a symmetric thing hides it. So this one has no symmetry at all: one corner and three
 * arms of three lengths, each along one axis, each with an end of its own colour.
 *
 *     top (green), 2 m up         the block is 1 m wide (x), 2 m high (y) and 3 m long (z)
 *     #                           it stands on the ground: the origin is under the middle of its box
 *     #    front (blue), 3 m      +Z is its front, so +X is its own left
 *     # # # # # #
 *     #  left (red), 1 m
 *
 * Mirrored on any axis, turned any quarter, or with two axes changed over, an end is somewhere else (`MARKER_ENDS`).
 *
 * THE NORMAL-MAP PLATE is the second fixture. glTF's normal maps are +Y: more green means "leans up". Unreal reads the
 * other way unless it is told. The plate's upper half leans up and its lower half down, so with the light above the upper
 * half is the bright one, and with the green channel read the wrong way round it is the dark one.
 */
import { encodePng } from '@/lib/png';
import { turnAboutUp, type Place, type Vec3 } from './transform';

export const MARKER_NAME = 'ink_marker';
/** How large it is, in metres: (1, 2, 3), so no two axes can be taken for each other. */
export const MARKER_SIZE: Vec3 = { x: 1, y: 2, z: 3 };
/** How thick an arm is. */
const ARM = 0.5;
export const MARKER_TRIANGLES = 36;

export const MARKER_END_NAMES = ['left', 'top', 'front'] as const;
export type MarkerEnd = (typeof MARKER_END_NAMES)[number];
/** The middle of each arm's end, in the model's own space. What a tool is asked for once the block stands in it. */
export const MARKER_ENDS: Readonly<Record<MarkerEnd, Vec3>> = Object.freeze({
    left: { x: 0.5, y: 0.25, z: -1.25 },
    top: { x: -0.25, y: 2, z: -1.25 },
    front: { x: -0.25, y: 0.25, z: 1.5 },
});
const COLOURS: Readonly<Record<'body' | MarkerEnd, readonly [number, number, number]>> = { body: [0.6, 0.6, 0.6], left: [0.8, 0.05, 0.05], top: [0.05, 0.6, 0.1], front: [0.05, 0.15, 0.8] };

/** Where the block is put when a tool is measured. What each tool must then read is `tests/fixtures/game/marker-places.json`. */
export const MARKER_PLACE: Place = Object.freeze({ position: { x: 2, y: 0, z: 3 }, rotation: turnAboutUp(30), scale: { x: 1, y: 1, z: 1 } });

type Triple = readonly [number, number, number];
interface Quad {
    readonly corners: readonly [Triple, Triple, Triple, Triple];
    readonly normal: Triple;
    readonly part: 'body' | MarkerEnd;
}

/** The side of a box that faces along `axis`, in the order that makes it face outwards (glTF: anticlockwise from outside). */
function side(min: Triple, max: Triple, axis: 0 | 1 | 2, towards: 1 | -1, part: Quad['part']): Quad {
    const [u, v] = [((axis + 1) % 3) as 0 | 1 | 2, ((axis + 2) % 3) as 0 | 1 | 2];
    const at = (pu: number, pv: number): Triple => {
        const p: [number, number, number] = [0, 0, 0];
        p[axis] = towards === 1 ? max[axis] : min[axis];
        p[u] = pu;
        p[v] = pv;
        return p;
    };
    const round: Quad['corners'] = [at(min[u], min[v]), at(max[u], min[v]), at(max[u], max[v]), at(min[u], max[v])];
    const normal: [number, number, number] = [0, 0, 0];
    normal[axis] = towards;
    return { corners: towards === 1 ? round : [round[0], round[3], round[2], round[1]], normal, part };
}

/** The corner and its three arms as one closed surface: no inner walls, and every edge shared by exactly two sides. */
function markerQuads(): Quad[] {
    const low: Triple = [-MARKER_SIZE.x / 2, 0, -MARKER_SIZE.z / 2];
    const inner: Triple = [low[0] + ARM, low[1] + ARM, low[2] + ARM];
    const high: Triple = [MARKER_SIZE.x / 2, MARKER_SIZE.y, MARKER_SIZE.z / 2];
    const ends: readonly MarkerEnd[] = ['left', 'top', 'front']; // the arms along x, y and z
    const quads: Quad[] = ([0, 1, 2] as const).map((axis) => side(low, inner, axis, -1, 'body'));
    for (const axis of [0, 1, 2] as const) {
        const min: [number, number, number] = [...low];
        const max: [number, number, number] = [...inner];
        min[axis] = inner[axis];
        max[axis] = high[axis];
        quads.push(side(min, max, axis, 1, ends[axis]));
        for (const across of [0, 1, 2] as const) if (across !== axis) quads.push(side(min, max, across, 1, 'body'), side(min, max, across, -1, 'body'));
    }
    return quads;
}

// ─── A GLB, by hand ────────────────────────────────────────────────

const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;

/** One binary chunk, its views and its accessors, each view starting on four bytes. */
class Packer {
    private readonly parts: Buffer[] = [];
    private length = 0;
    readonly views: object[] = [];
    readonly accessors: object[] = [];

    bytes(data: Buffer, target?: number): number {
        const pad = (4 - (this.length % 4)) % 4;
        this.parts.push(Buffer.alloc(pad), data);
        this.views.push({ buffer: 0, byteOffset: this.length + pad, byteLength: data.length, ...(target ? { target } : {}) });
        this.length += pad + data.length;
        return this.views.length - 1;
    }

    floats(rows: ReadonlyArray<readonly number[]>, type: 'VEC2' | 'VEC3' | 'VEC4', bounds = false): number {
        const width = { VEC2: 2, VEC3: 3, VEC4: 4 }[type];
        const data = Buffer.alloc(rows.length * width * 4);
        rows.forEach((row, i) => row.forEach((n, j) => data.writeFloatLE(n, (i * width + j) * 4)));
        const of = (pick: (...n: number[]) => number): number[] => Array.from({ length: width }, (_, j) => pick(...rows.map((r) => r[j])));
        this.accessors.push({ bufferView: this.bytes(data, ARRAY_BUFFER), componentType: FLOAT, count: rows.length, type, ...(bounds ? { min: of(Math.min), max: of(Math.max) } : {}) });
        return this.accessors.length - 1;
    }

    indices(list: readonly number[]): number {
        const data = Buffer.alloc(list.length * 2);
        list.forEach((n, i) => data.writeUInt16LE(n, i * 2));
        this.accessors.push({ bufferView: this.bytes(data, ELEMENT_ARRAY_BUFFER), componentType: UNSIGNED_SHORT, count: list.length, type: 'SCALAR' });
        return this.accessors.length - 1;
    }

    glb(json: Record<string, unknown>): Buffer {
        const bin = Buffer.concat([...this.parts, Buffer.alloc((4 - (this.length % 4)) % 4)]);
        const text = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: 'Inkquisitor' }, ...json, bufferViews: this.views, accessors: this.accessors, buffers: [{ byteLength: bin.length }] }), 'utf8');
        const body = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
        const head = Buffer.alloc(20);
        head.write('glTF', 0, 'latin1');
        head.writeUInt32LE(2, 4);
        head.writeUInt32LE(12 + 8 + body.length + 8 + bin.length, 8);
        head.writeUInt32LE(body.length, 12);
        head.write('JSON', 16, 'latin1');
        const binHead = Buffer.alloc(8);
        binHead.writeUInt32LE(bin.length, 0);
        binHead.write('BIN\0', 4, 'latin1');
        return Buffer.concat([head, body, binHead, bin]);
    }
}

const oneMesh = (name: string) => ({ scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name, mesh: 0 }] });
const TWO_TRIANGLES = [0, 1, 2, 0, 2, 3] as const;

/** The marker as a `.glb`: one node, one mesh, a part for each colour. */
export function markerModelGlb(): Buffer {
    const pack = new Packer();
    const quads = markerQuads();
    const parts = ['body', ...MARKER_END_NAMES] as const;
    // A square of its own on the texture for every side, six across, so nothing overlaps if a tool asks for one.
    const uv = (quad: number): number[][] => {
        const [u, v] = [(quad % 6) / 6, Math.floor(quad / 6) / 3];
        const [w, h, gap] = [1 / 6, 1 / 3, 1 / 64];
        return [[u + gap, v + h - gap], [u + w - gap, v + h - gap], [u + w - gap, v + gap], [u + gap, v + gap]];
    };
    const primitives = parts.map((part, material) => {
        const own = quads.map((q, i) => ({ q, i })).filter(({ q }) => q.part === part);
        return {
            attributes: {
                POSITION: pack.floats(own.flatMap(({ q }) => q.corners), 'VEC3', true),
                NORMAL: pack.floats(own.flatMap(({ q }) => q.corners.map(() => q.normal)), 'VEC3'),
                TEXCOORD_0: pack.floats(own.flatMap(({ i }) => uv(i)), 'VEC2'),
            },
            indices: pack.indices(own.flatMap((_, k) => TWO_TRIANGLES.map((c) => k * 4 + c))),
            material,
        };
    });
    return pack.glb({
        ...oneMesh(MARKER_NAME),
        meshes: [{ name: MARKER_NAME, primitives }],
        materials: parts.map((part) => ({ name: `${MARKER_NAME}_${part}`, pbrMetallicRoughness: { baseColorFactor: [...COLOURS[part], 1], metallicFactor: 0, roughnessFactor: 0.8 } })),
    });
}

export const NORMAL_PLATE_NAME = 'ink_normal_plate';
export const NORMAL_PLATE_PIXELS = 64;
/** One pixel of the plate's map: the direction as glTF writes it, red for right, green for up, blue for out. */
export function normalPlatePixel(_x: number, y: number): readonly [number, number, number] {
    const lean = Math.SQRT1_2; // 45 degrees
    const byte = (n: number): number => Math.round((n * 0.5 + 0.5) * 255);
    return [byte(0), byte(y < NORMAL_PLATE_PIXELS / 2 ? lean : -lean), byte(lean)];
}

/** A plate 1 m square standing on the ground and facing the front, with a normal map of two halves and nothing else. */
export function normalPlateGlb(): Buffer {
    const pack = new Packer();
    const corners = [[-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0]];
    const attributes = {
        POSITION: pack.floats(corners, 'VEC3', true),
        NORMAL: pack.floats(corners.map(() => [0, 0, 1]), 'VEC3'),
        // Said, not left to each tool to work out: right on the picture is +X, and up on it is +Y.
        TANGENT: pack.floats(corners.map(() => [1, 0, 0, 1]), 'VEC4'),
        TEXCOORD_0: pack.floats(corners.map(([x, y]) => [x + 0.5, 1 - y]), 'VEC2'), // a picture's first row is its top
    };
    const indices = pack.indices(TWO_TRIANGLES);
    const picture = pack.bytes(encodePng(NORMAL_PLATE_PIXELS, NORMAL_PLATE_PIXELS, 3, normalPlatePixel, { packed: false }));
    return pack.glb({
        ...oneMesh(NORMAL_PLATE_NAME),
        meshes: [{ name: NORMAL_PLATE_NAME, primitives: [{ attributes, indices, material: 0 }] }],
        materials: [{ name: NORMAL_PLATE_NAME, normalTexture: { index: 0 }, pbrMetallicRoughness: { baseColorFactor: [0.7, 0.7, 0.7, 1], metallicFactor: 0, roughnessFactor: 0.9 } }],
        textures: [{ source: 0 }],
        images: [{ name: NORMAL_PLATE_NAME, mimeType: 'image/png', bufferView: picture }],
    });
}
