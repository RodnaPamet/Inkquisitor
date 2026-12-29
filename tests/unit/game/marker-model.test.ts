/**
 * The marker and the normal-map plate (14.1), read back from their bytes by a reader of this file's own.
 */
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { MARKER_END_NAMES, MARKER_ENDS, MARKER_NAME, MARKER_SIZE, MARKER_TRIANGLES, markerModelGlb, NORMAL_PLATE_PIXELS, normalPlateGlb } from '@/lib/game/marker-model';

interface Gltf {
    nodes: Array<{ name: string; mesh: number }>;
    meshes: Array<{ primitives: Array<{ attributes: Record<string, number>; indices: number; material: number }> }>;
    materials: Array<{ name: string; normalTexture?: { index: number } }>;
    accessors: Array<{ bufferView: number; componentType: number; count: number; type: string; min?: number[]; max?: number[] }>;
    bufferViews: Array<{ byteOffset: number; byteLength: number }>;
    images?: Array<{ bufferView: number; mimeType: string; uri?: string }>;
    buffers: Array<{ byteLength: number; uri?: string }>;
}
function read(glb: Buffer): { json: Gltf; bin: Buffer } {
    expect([glb.toString('latin1', 0, 4), glb.readUInt32LE(4), glb.readUInt32LE(8)]).toEqual(['glTF', 2, glb.length]);
    const jsonLength = glb.readUInt32LE(12);
    expect(glb.toString('latin1', 16, 20)).toBe('JSON');
    const at = 20 + jsonLength;
    expect([jsonLength % 4, glb.toString('latin1', at + 4, at + 8), at + 8 + glb.readUInt32LE(at)]).toEqual([0, 'BIN\0', glb.length]);
    const json = JSON.parse(glb.toString('utf8', 20, at)) as Gltf;
    const bin = glb.subarray(at + 8);
    expect(json.buffers).toEqual([{ byteLength: bin.length }]); // packed in, never an address
    return { json, bin };
}
function floats({ json, bin }: ReturnType<typeof read>, accessor: number): number[][] {
    const a = json.accessors[accessor];
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]!;
    const view = json.bufferViews[a.bufferView];
    expect([view.byteOffset % 4, view.byteOffset + view.byteLength <= bin.length]).toEqual([0, true]);
    const size = a.componentType === 5126 ? 4 : 2;
    expect(view.byteLength).toBe(a.count * width * size);
    return Array.from({ length: a.count }, (_, i) => Array.from({ length: width }, (_, j) => (size === 4 ? bin.readFloatLE(view.byteOffset + (i * width + j) * 4) : bin.readUInt16LE(view.byteOffset + (i * width + j) * 2))));
}
const cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const minus = (a: number[], b: number[]): number[] => a.map((n, i) => n - b[i]);
const dot = (a: number[], b: number[]): number => a.reduce((s, n, i) => s + n * b[i], 0);

/** Every triangle with its material's name. */
function triangles(file: ReturnType<typeof read>): Array<{ part: string; corners: number[][]; normal: number[] }> {
    return file.json.meshes[0].primitives.flatMap((p) => {
        const positions = floats(file, p.attributes.POSITION);
        const normals = floats(file, p.attributes.NORMAL);
        const list = floats(file, p.indices).map(([i]) => i);
        return Array.from({ length: list.length / 3 }, (_, t) => ({ part: file.json.materials[p.material].name, corners: [0, 1, 2].map((k) => positions[list[t * 3 + k]]), normal: normals[list[t * 3]] }));
    });
}

describe('the marker', () => {
    const file = read(markerModelGlb());
    const all = triangles(file);
    const points = all.flatMap((t) => t.corners);

    it('is 1 x 2 x 3 m, stands on the ground, and has the file say so', () => {
        const low = [0, 1, 2].map((k) => Math.min(...points.map((p) => p[k])));
        const high = [0, 1, 2].map((k) => Math.max(...points.map((p) => p[k])));
        expect(minus(high, low)).toEqual([MARKER_SIZE.x, MARKER_SIZE.y, MARKER_SIZE.z]);
        expect([low, high]).toEqual([[-0.5, 0, -1.5], [0.5, 2, 1.5]]);
        const said = file.json.meshes[0].primitives.map((p) => file.json.accessors[p.attributes.POSITION]);
        for (const [i, a] of said.entries()) {
            const own = floats(file, file.json.meshes[0].primitives[i].attributes.POSITION);
            expect([a.min, a.max]).toEqual([[0, 1, 2].map((k) => Math.min(...own.map((p) => p[k]))), [0, 1, 2].map((k) => Math.max(...own.map((p) => p[k])))]);
        }
        expect([file.json.nodes[0].name, all.length]).toEqual([MARKER_NAME, MARKER_TRIANGLES]);
    });

    it('is one closed body that faces outwards: every edge is used once each way', () => {
        const edges = new Map<string, number>();
        for (const { corners } of all) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) edges.set(`${corners[a]}>${corners[b]}`, (edges.get(`${corners[a]}>${corners[b]}`) ?? 0) + 1);
        for (const [edge, n] of edges) expect([edge, n, edges.get(edge.split('>').reverse().join('>'))]).toEqual([edge, 1, 1]);
        // The volume of the corner and its arms, and above zero, which is what facing outwards means.
        expect(all.reduce((v, { corners: [a, b, c] }) => v + dot(a, cross(b, c)) / 6, 0)).toBeCloseTo(0.5 ** 3 * (1 + 1 + 3 + 5), 6);
        for (const { corners: [a, b, c], normal } of all) expect(dot(cross(minus(b, a), minus(c, a)), normal)).toBeGreaterThan(0);
    });

    it('has three ends of their own colour, each where it says it is', () => {
        for (const end of MARKER_END_NAMES) {
            const own = all.filter((t) => t.part === `${MARKER_NAME}_${end}`).flatMap((t) => t.corners);
            const middle = [0, 1, 2].map((k) => (Math.min(...own.map((p) => p[k])) + Math.max(...own.map((p) => p[k]))) / 2);
            expect(middle).toEqual([MARKER_ENDS[end].x, MARKER_ENDS[end].y, MARKER_ENDS[end].z]);
        }
    });

    it('cannot be taken for itself mirrored or turned: no other of the 48 ways to lay the axes gives the same three ends', () => {
        const ends = MARKER_END_NAMES.map((e) => [MARKER_ENDS[e].x, MARKER_ENDS[e].y - MARKER_SIZE.y / 2, MARKER_ENDS[e].z]);
        const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
        const signs = [1, -1].flatMap((a) => [1, -1].flatMap((b) => [1, -1].map((c) => [a, b, c])));
        const same = orders.flatMap((o) => signs.filter((s) => ends.every((e) => o.every((from, k) => s[k] * e[from] === e[k]))));
        expect(same).toHaveLength(1);
        // Nor without its colours: the shape alone, with the ends in any order.
        const shape = (list: number[][]): string => list.map((p) => p.join()).sort().join(';');
        expect(orders.flatMap((o) => signs.filter((s) => shape(ends.map((e) => o.map((from, k) => s[k] * e[from] + 0))) === shape(ends)))).toHaveLength(1);
    });

    it('is the same bytes every time and on every machine', () => {
        expect(createHash('sha256').update(markerModelGlb()).digest('hex')).toBe('466846201a3ae6fd55bc90e6e79385f14031a9f63a70eaabaf782d6092bf0374');
    });
});

describe('the normal-map plate', () => {
    const file = read(normalPlateGlb());

    it('leans up where the picture is green, by its own tangents, and down where it is not', () => {
        const [p] = file.json.meshes[0].primitives;
        const [position, normal, tangent, uv] = ['POSITION', 'NORMAL', 'TANGENT', 'TEXCOORD_0'].map((k) => floats(file, p.attributes[k]));
        const view = file.json.bufferViews[file.json.images![0].bufferView];
        const png = file.bin.subarray(view.byteOffset, view.byteOffset + view.byteLength);
        expect([file.json.images![0].uri, png.readUInt32BE(16), png.readUInt32BE(20), [...png.subarray(24, 29)]]).toEqual([undefined, NORMAL_PLATE_PIXELS, NORMAL_PLATE_PIXELS, [8, 2, 0, 0, 0]]);
        const data = png.readUInt32BE(33);
        const rows = inflateSync(png.subarray(41, 41 + data));
        const stride = 1 + NORMAL_PLATE_PIXELS * 3;
        /** The world's direction at a corner: the picture's own vector, laid on the tangent, the bitangent and the normal. */
        const directionAt = (i: number): number[] => {
            const [u, v] = uv[i].map((n) => Math.min(NORMAL_PLATE_PIXELS - 1, Math.floor(n * NORMAL_PLATE_PIXELS)));
            const [r, g, b] = [0, 1, 2].map((c) => rows[v * stride + 1 + u * 3 + c] / 127.5 - 1);
            const t = tangent[i].slice(0, 3);
            const bitangent = cross(normal[i], t).map((n) => n * tangent[i][3]);
            return [0, 1, 2].map((k) => t[k] * r + bitangent[k] * g + normal[i][k] * b);
        };
        for (const i of [0, 1, 2, 3]) {
            const [x, y, z] = directionAt(i);
            expect([position[i][1], Math.sign(Math.round(y * 10)), z > 0.6, Math.abs(x) < 0.01]).toEqual([position[i][1], position[i][1] === 1 ? 1 : -1, true, true]);
        }
        expect(file.json.materials[0].normalTexture).toEqual({ index: 0 });
    });

    it('is the same bytes every time and on every machine', () => {
        expect(createHash('sha256').update(normalPlateGlb()).digest('hex')).toBe('8c618db4412bf939ae8252ce29be3d2fa5d6dec303c416e2919d89602f958955');
    });
});
