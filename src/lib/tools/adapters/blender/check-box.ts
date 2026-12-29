/**
 * A BOX WE KNOW, AS A GLB (Phase 14.2): one metre wide, two high and three deep. `project.check` sends it through Blender
 * and reads its size back, so that what is said of metres and axes was seen and not assumed. A record's throwaway project
 * gets one too. The same numbers give the same bytes.
 */
const chunk = (kind: 'JSON' | 'BIN\0', data: Buffer, fill: number): Buffer => {
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4, fill)]);
    const head = Buffer.alloc(8);
    head.writeUInt32LE(padded.length, 0);
    head.write(kind, 4, 'latin1');
    return Buffer.concat([head, padded]);
};

/** Metres, in glTF's axes: Y is up. It stands on the ground, in the middle. */
export function boxGlb([width, height, depth]: readonly [number, number, number], name = 'Box'): Buffer {
    const [x, z] = [width / 2, depth / 2];
    const points = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1 ? x : -x, i & 2 ? height : 0, i & 4 ? z : -z]);
    const corners = [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]].flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!]);
    const binary = Buffer.concat([Buffer.from(new Float32Array(points).buffer), Buffer.from(new Uint16Array(corners).buffer)]);
    const pointBytes = points.length * 4;
    const document = {
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ name, mesh: 0 }],
        meshes: [{ name, primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
        accessors: [
            { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-x, 0, -z].map(Math.fround), max: [x, height, z].map(Math.fround) },
            { bufferView: 1, componentType: 5123, count: corners.length, type: 'SCALAR' },
        ],
        bufferViews: [
            { buffer: 0, byteOffset: 0, byteLength: pointBytes },
            { buffer: 0, byteOffset: pointBytes, byteLength: binary.length - pointBytes },
        ],
        buffers: [{ byteLength: binary.length }],
    };
    const chunks = Buffer.concat([chunk('JSON', Buffer.from(JSON.stringify(document)), 0x20), chunk('BIN\0', binary, 0)]);
    const head = Buffer.alloc(12);
    head.write('glTF', 0, 'latin1');
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(12 + chunks.length, 8);
    return Buffer.concat([head, chunks]);
}
/** What `project.check` sends, and what has to come back in Blender's axes, where Z is up. */
export const CHECK_BOX = { gltf: [1, 2, 3], blender: [1, 3, 2] } as const;
