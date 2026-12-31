/**
 * BROKEN MODELS, MADE BY CHANGING GOOD ONES (Phase 14.H, item 8). Each file is named by its seed alone: the same seed makes
 * the same bytes on every machine (mulberry32, `./random-graph.ts`), so a file that found something is kept as a number in
 * `FOUND_BY`, never as a file. A good model is taken, and one to three changes are made to it: to its bytes as they are (a
 * flip, a cut, a length in a header or a chunk), or to its JSON as a reader takes it (a value put where another stood, a
 * key taken away, a list that names itself, a key twice), and packed again.
 */
import { box, Glb, oneBox, packGlb, placed, pngClaiming } from './glb';
import { rng, type Rng } from './random-graph';

type Json = Record<string, unknown>;

/** The good models every broken one begins as. */
function textured(): Buffer {
    const g = new Glb();
    g.node('Box', g.mesh(box()));
    const view = g.view(pngClaiming(64, 64));
    return g.bytes({ images: [{ name: 'Bark', bufferView: view, mimeType: 'image/png' }], textures: [{ source: 0 }], materials: [{ name: 'Wood', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }] });
}
function branched(): Buffer {
    const g = new Glb();
    const mesh = g.mesh();
    const top = g.node('Top', mesh);
    const child = g.node('Child', mesh);
    g.nodes[top]!.children = [child];
    return g.bytes();
}
function moving(): Buffer {
    const g = new Glb();
    g.node('Box', g.mesh());
    const times = g.view(Buffer.from(new Float32Array([0, 1]).buffer));
    const scales = g.view(Buffer.from(new Float32Array([1, 1, 1, 2, 2, 2]).buffer));
    g.accessors.push({ bufferView: times, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] }, { bufferView: scales, componentType: 5126, count: 2, type: 'VEC3' });
    const [input, output] = [g.accessors.length - 2, g.accessors.length - 1];
    return g.bytes({ animations: [{ samplers: [{ input, output }], channels: [{ sampler: 0, target: { node: 0, path: 'scale' } }] }] });
}
export const GOOD_MODELS: ReadonlyArray<() => Buffer> = [() => oneBox(), () => placed(3), textured, branched, moving];

/** Values a field may be given that it should not hold. */
const HOSTILE_VALUES: readonly unknown[] = [
    -1, 0, 1, 2 ** 31, 2 ** 32 + 1, 2 ** 53, 2 ** 53 + 2, Number.MAX_SAFE_INTEGER, 1e308, -1e308, 0.5, -0.0, 1e-320,
    '', 'x', '0', '9', 'constructor', '__proto__', 'toString', 'data:', 'data:,x', 'data:image/png;base64,', '../a', 'C:\\a', '\\\\host\\share', 'file:///etc/passwd', 'https://example.com/a.bin',
    null, true, false, [], {}, [0], [0, 0], [-1], [2 ** 31], [[0]], { count: 1 }, { '__proto__': 1 }, { constructor: 1 },
    'a'.repeat(70_000),
];
const pick = <T>(next: Rng, from: readonly T[]): T => from[Math.floor(next() * from.length)]!;

/** Every place in a JSON value, by its path of keys and places. */
function places(value: unknown, at: (string | number)[] = [], into: (string | number)[][] = []): (string | number)[][] {
    if (at.length > 0) into.push(at);
    if (Array.isArray(value)) value.forEach((v, i) => places(v, [...at, i], into));
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) places(v, [...at, k], into);
    return into;
}
const parentOf = (doc: Json, at: readonly (string | number)[]): Record<string | number, unknown> =>
    at.slice(0, -1).reduce<unknown>((o, k) => (o as Record<string | number, unknown>)[k], doc) as Record<string | number, unknown>;

/** The JSON and the binary of a GLB `Glb` wrote. */
function unpack(bytes: Buffer): { doc: Json; bin: Buffer } {
    const length = bytes.readUInt32LE(12);
    const doc = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')) as Json;
    const at = 20 + length;
    return { doc, bin: at + 8 <= bytes.length ? bytes.subarray(at + 8, at + 8 + bytes.readUInt32LE(at)) : Buffer.alloc(0) };
}

/** One change to the JSON as a reader takes it. */
function changeDocument(next: Rng, doc: Json): string | null {
    const all = places(doc);
    const way = Math.floor(next() * 8);
    if (way === 0 || way === 1 || way === 2) {
        const at = pick(next, all);
        parentOf(doc, at)[at[at.length - 1]!] = structuredClone(pick(next, HOSTILE_VALUES));
    } else if (way === 3) {
        const at = pick(next, all);
        const parent = parentOf(doc, at);
        if (Array.isArray(parent)) parent.splice(at[at.length - 1] as number, 1);
        else delete parent[at[at.length - 1]!];
    } else if (way === 4) {
        // a node that names itself, or its parent, as its child
        const nodes = Array.isArray(doc.nodes) ? (doc.nodes as Json[]) : [];
        if (nodes.length > 0) {
            const i = Math.floor(next() * nodes.length);
            nodes[i]!.children = [Math.floor(next() * nodes.length), ...(next() < 0.5 ? [i] : [])];
        }
    } else if (way === 5) {
        // a list made long, or many times used
        const key = pick(next, ['nodes', 'meshes', 'accessors', 'images', 'scenes', 'animations', 'materials', 'textures', 'bufferViews']);
        const list = Array.isArray(doc[key]) ? (doc[key] as unknown[]) : [];
        const times = pick(next, [2, 100, 5_000]);
        doc[key] = Array.from({ length: Math.min(times, 5_000) }, () => structuredClone(list[0] ?? {}));
    } else if (way === 6) {
        // an extension a reader may follow
        const at = pick(next, [[], ...all.filter((p) => parentOf(doc, [...p, 'x']) && typeof parentOf(doc, [...p, 'x']) === 'object')]);
        const into = (at.length === 0 ? doc : (parentOf(doc, [...at, 'x']) as Json));
        if (into && typeof into === 'object' && !Array.isArray(into)) into.extensions = { [pick(next, ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'EXT_mesh_gpu_instancing', 'KHR_texture_basisu', 'MPEG_media', 'X_unknown'])]: structuredClone(pick(next, HOSTILE_VALUES)) };
    } else {
        // text that is almost JSON: a key twice, a comment, a trailing comma, a lone surrogate
        const text = JSON.stringify(doc);
        return pick(next, [`${text.slice(0, -1)},"asset":{}}`, `${text.slice(0, -1)},}`, `/*x*/${text}`, text.split('"asset"').join('"\\ud800"'), text.split('2.0').join('2.0e999'), `${text}${text}`]);
    }
    return null;
}

/** One change to the bytes as they are. */
function changeBytes(next: Rng, bytes: Buffer): Buffer {
    const out = Buffer.from(bytes);
    const way = Math.floor(next() * 5);
    if (way === 0) {
        for (let n = 1 + Math.floor(next() * 8); n > 0; n--) out[Math.floor(next() * out.length)] = Math.floor(next() * 256);
        return out;
    }
    if (way === 1) return out.subarray(0, Math.floor(next() * out.length));
    const field = way === 2 ? 8 : way === 3 ? 12 : Math.min(out.length - 4, 20 + out.readUInt32LE(12));
    if (field + 4 <= out.length) out.writeUInt32LE(pick(next, [0, 1, 3, 0x7fffffff, 0xffffffff, out.length, out.length + 4, Math.floor(next() * 0xffffffff)]) >>> 0, field);
    return out;
}

/** The broken file of one seed. */
export function brokenGlb(seed: number): Buffer {
    const next = rng(seed);
    let bytes = pick(next, GOOD_MODELS)();
    for (let n = 1 + Math.floor(next() * 3); n > 0; n--) {
        if (next() < 0.6 && bytes.length >= 20 && bytes.toString('latin1', 0, 4) === 'glTF' && bytes.toString('latin1', 16, 20) === 'JSON') {
            try {
                const { doc, bin } = unpack(bytes);
                const text = changeDocument(next, doc);
                bytes = packGlb(text ?? doc, bin);
                continue;
            } catch {
                // a JSON an earlier change broke: change its bytes instead
            }
        }
        bytes = changeBytes(next, bytes);
    }
    return bytes;
}

/** The 500 seeds the set is made of. */
export const BROKEN_SEEDS: readonly number[] = Array.from({ length: 500 }, (_, i) => 0x14_4800 + i);
