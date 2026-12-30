/**
 * THE PICTURES AN ENGINE READS BESIDE AN FBX (Phase 14.4, D77), made from the ones in the GLB of the same job. Node; the tool
 * host's alone.
 *
 * THE MASTERS are the GLB's own: the base colour, the normals (green means up), and one packed picture with occlusion in red,
 * roughness in green and metal in blue. Whatever an engine wants otherwise is made from them here, once, and never kept as a
 * second truth (`docs/game/research/asset-pipeline.md`, section 7):
 *
 *   Unity    base colour, normals as they are, and a MASK: metal, occlusion, detail (none), smoothness = 1 - roughness
 *   Unreal   base colour, normals with their green turned over, and the PACKED picture as it is
 *
 * TURNED OVER ONCE. A picture of normals carries which way its green means, and one that means down is never turned again: a
 * second time would light every dent as a bump, and nothing about the file would look wrong.
 *
 * COLOUR IS sRGB, EVERYTHING ELSE IS LINEAR, and no profile inside a picture is followed, as glTF asks. A figure a material
 * multiplies its picture by is worked into the pixels, because an FBX does not carry it to an engine; for a colour that is
 * done in linear light.
 *
 * ONE PICTURE, ONE SET OF UVS. Occlusion that a material reads on other UVs than its roughness and metal, or moved another
 * way, is left out of the packed picture (it reads as open to the light): packed with them it would shade the wrong places.
 *
 * It reads the JSON of a GLB that has passed `prefilterGlb`, and takes no name out of it but one of our own rules' making.
 */
import sharp from 'sharp';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import { pictureSize } from './picture-size';
import { mapName } from './name-rules';
import { glbDocument } from './prefilter';
import type { Engine, EngineMap, GreenMeans } from './vocabulary';

/** Of what is done here: it moves with any pixel that would come out otherwise. */
export const PICTURES_VERSION = 1;
/** Four times what either engine's budget here takes; its pixels, unpacked, are a quarter of a gigabyte. */
export const ENGINE_PICTURE_SIDE_MAX = 8_192;
/** How many pixels are gone through before anything else on this thread has its turn. */
const PIXELS_A_TURN = 1_048_576;
const DECODE_SECONDS = 60;

export interface Pixels {
    readonly width: number;
    readonly height: number;
    readonly channels: 3 | 4;
    readonly data: Uint8Array;
}
export interface Normals {
    readonly green: GreenMeans;
    readonly pixels: Pixels;
}
/** The packed master, whatever was missing of it filled in. */
export interface Packed {
    readonly is: 'PACKED';
    readonly pixels: Pixels;
}
export interface EnginePicture {
    readonly engine: Engine;
    /** By the rules of names, without an ending. */
    readonly name: string;
    readonly map: EngineMap;
    readonly colourSpace: 'SRGB' | 'LINEAR';
    readonly green: GreenMeans | null;
    readonly png: Buffer;
}
/** Why a GLB gives none. */
export type NoPictures = 'PICTURE_TOO_LARGE' | 'PICTURE_UNREADABLE';
export class PictureRefusedError extends Error {
    constructor(readonly reason: NoPictures) {
        super(reason);
    }
}

async function eachPixel(count: number, one: (i: number) => void): Promise<void> {
    for (let at = 0; at < count; ) {
        for (const end = Math.min(count, at + PIXELS_A_TURN); at < end; at++) one(at);
        if (at < count) await new Promise((go) => setImmediate(go));
    }
}
const byte = (n: number): number => Math.min(255, Math.max(0, Math.round(n)));

/** Green the other way: what means up means down afterwards. */
export async function turnedForUnreal(n: Normals): Promise<Normals> {
    if (n.green !== 'UP') throw new Error('these normals were turned over already');
    const { data, channels, width, height } = n.pixels;
    const out = Uint8Array.from(data);
    await eachPixel(width * height, (i) => (out[i * channels + 1] = 255 - out[i * channels + 1]!));
    return { green: 'DOWN', pixels: { ...n.pixels, data: out } };
}

/** Metal, occlusion, no detail, smoothness. */
export async function maskOf({ pixels: { data, channels, width, height } }: Packed): Promise<Pixels> {
    const out = new Uint8Array(width * height * 4);
    await eachPixel(width * height, (i) => {
        const [occlusion, roughness, metal] = [data[i * channels]!, data[i * channels + 1]!, data[i * channels + 2]!];
        out.set([metal, occlusion, 0, 255 - roughness], i * 4);
    });
    return { width, height, channels: 4, data: out };
}

/** One picture of a material and what the material does with it. */
export interface Masters {
    /** As in glTF: red, green, blue and alpha, in linear light. */
    readonly baseColour: { pixels: Pixels; times: readonly number[] } | null;
    readonly normal: { pixels: Pixels; strength: number } | null;
    /** Roughness in green, metal in blue. */
    readonly roughMetal: Pixels | null;
    /** In red. */
    readonly occlusion: { pixels: Pixels; strength: number } | null;
    readonly roughness: number;
    readonly metal: number;
}

const toLight = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLight = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export async function colourOf({ pixels, times }: NonNullable<Masters['baseColour']>): Promise<Pixels> {
    if (times.every((t) => t === 1)) return pixels;
    const { data, channels, width, height } = pixels;
    const table = times.slice(0, 3).map((t) => Uint8Array.from({ length: 256 }, (_, v) => byte(255 * fromLight(toLight(v / 255) * t))));
    const withAlpha = channels === 4 || times[3] !== 1;
    const to = withAlpha ? 4 : 3;
    const out = new Uint8Array(width * height * to);
    await eachPixel(width * height, (i) => {
        for (let k = 0; k < 3; k++) out[i * to + k] = table[k]![data[i * channels + k]!]!;
        if (withAlpha) out[i * to + 3] = byte((channels === 4 ? data[i * channels + 3]! : 255) * (times[3] ?? 1));
    });
    return { width, height, channels: to, data: out };
}
export async function normalsOf({ pixels, strength }: NonNullable<Masters['normal']>): Promise<Normals> {
    if (strength === 1) return { green: 'UP', pixels };
    const { data, channels, width, height } = pixels;
    const out = Uint8Array.from(data);
    await eachPixel(width * height, (i) => {
        const at = i * channels;
        const [x, y, z] = [(data[at]! / 127.5 - 1) * strength, (data[at + 1]! / 127.5 - 1) * strength, data[at + 2]! / 127.5 - 1];
        const long = Math.hypot(x, y, z) || 1;
        out.set([x, y, z].map((n) => byte((n / long + 1) * 127.5)), at);
    });
    return { green: 'UP', pixels: { ...pixels, data: out } };
}
/** Null where the material has neither picture: its two figures say all there is. Both have one size (`mastersOf`). */
export async function packedOf({ roughMetal, occlusion, roughness, metal }: Pick<Masters, 'roughMetal' | 'occlusion' | 'roughness' | 'metal'>): Promise<Packed | null> {
    const size = roughMetal ?? occlusion?.pixels;
    if (!size) return null;
    const { width, height } = size;
    const out = new Uint8Array(width * height * 3);
    await eachPixel(width * height, (i) => {
        const open = occlusion ? 255 + occlusion.strength * (occlusion.pixels.data[i * occlusion.pixels.channels]! - 255) : 255;
        const [rough, metallic] = roughMetal ? [roughMetal.data[i * roughMetal.channels + 1]!, roughMetal.data[i * roughMetal.channels + 2]!] : [255, 255];
        out.set([byte(open), byte(rough * roughness), byte(metallic * metal)], i * 3);
    });
    return { is: 'PACKED', pixels: { width, height, channels: 3, data: out } };
}

export const pngOf = ({ data, width, height, channels }: Pixels): Promise<Buffer> => sharp(data, { raw: { width, height, channels } }).png().toBuffer();

/** Its pixels at eight bits a channel, by no profile. Of a picture of figures its first three, at another size where one is asked for. */
export async function pixelsOf(picture: Uint8Array, as: 'COLOUR' | 'FIGURES', size?: Pick<Pixels, 'width' | 'height'> | null): Promise<Pixels> {
    const opened = () => sharp(picture, { failOn: 'warning', ignoreIcc: true, limitInputPixels: ENGINE_PICTURE_SIDE_MAX ** 2 });
    try {
        // What our own export writes is a PNG or a JPEG. The library opens much else by what the bytes look like (an SVG, which
        // it would draw; a GIF; a TIFF), and none of that is a picture of a model: its first bytes say so before it is asked.
        const type = pictureSize((at, n) => picture.subarray(at, at + n))?.type;
        if (type !== 'PNG' && type !== 'JPEG') throw new PictureRefusedError('PICTURE_UNREADABLE');
        const { width, height } = await opened().metadata();
        if (Math.max(width, height) > ENGINE_PICTURE_SIDE_MAX) throw new PictureRefusedError('PICTURE_TOO_LARGE');
        const image = opened().timeout({ seconds: DECODE_SECONDS }).toColourspace('srgb');
        if (as === 'FIGURES') image.removeAlpha();
        const whole = await image.raw().toBuffer({ resolveWithObject: true });
        // Only now, with its alpha gone: a picture that has one is weighed by it as it is scaled, and figures would come out black.
        const another = size && (size.width !== width || size.height !== height);
        const { data, info } = another ? await sharp(whole.data, { raw: whole.info }).resize({ width: size.width, height: size.height, fit: 'fill' }).raw().toBuffer({ resolveWithObject: true }) : whole;
        if (info.channels !== 3 && info.channels !== 4) throw new PictureRefusedError('PICTURE_UNREADABLE');
        return { width: info.width, height: info.height, channels: info.channels, data };
    } catch (err) {
        // A decoder's own words may quote the picture.
        throw err instanceof PictureRefusedError ? err : new PictureRefusedError('PICTURE_UNREADABLE');
    }
}

type Json = Readonly<Record<string, unknown>>;
const object = (v: unknown): Json => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);
const number = (v: unknown, otherwise: number): number => (typeof v === 'number' ? v : otherwise);

/** The bytes of a picture a slot of a material names; null for an empty slot. */
function pictureOf(glb: Buffer, document: Json, slot: unknown): Uint8Array | null {
    if (slot === undefined) return null;
    const no = (): never => {
        throw new PictureRefusedError('PICTURE_UNREADABLE');
    };
    const { source } = object(list(document.textures)[number(object(slot).index, -1)]);
    const { bufferView } = object(list(document.images)[number(source, -1)]);
    const view = object(list(document.bufferViews)[number(bufferView, -1)]);
    // What our own export writes: every picture in the one binary part behind the JSON.
    if (view.buffer !== 0 || object(list(document.buffers)[0]).uri !== undefined) return no();
    const start = 20 + glb.readUInt32LE(12) + 8 + number(view.byteOffset, 0);
    const bytes = glb.subarray(start, start + number(view.byteLength, 0));
    return bytes.length === view.byteLength ? bytes : no();
}

/** Where a material reads a picture: on which UVs, and moved how. An empty slot reads as the first UVs, unmoved. */
const drawnAs = (slot: unknown): string => canonicalJsonStringify([number(object(slot).texCoord, 0), object(object(slot).extensions).KHR_texture_transform ?? null]);

async function mastersOf(glb: Buffer, document: Json, material: Json): Promise<Masters> {
    const pbr = object(material.pbrMetallicRoughness);
    const read = async (slot: unknown, as: 'COLOUR' | 'FIGURES' = 'FIGURES', size: Pixels | null = null): Promise<Pixels | null> => {
        const bytes = pictureOf(glb, document, slot);
        return bytes && pixelsOf(bytes, as, size);
    };
    const base = await read(pbr.baseColorTexture, 'COLOUR');
    const normal = await read(material.normalTexture);
    const roughMetal = await read(pbr.metallicRoughnessTexture);
    // One picture is read by one set of UVs. Occlusion that is drawn on others than roughness and metal are (a second set, as
    // a baked shadow often is) cannot stand in their picture: it is left out, and is right in the GLB alone.
    const occlusion = drawnAs(material.occlusionTexture) === drawnAs(pbr.metallicRoughnessTexture) ? await read(material.occlusionTexture, 'FIGURES', roughMetal) : null;
    const times = list(pbr.baseColorFactor);
    return {
        baseColour: base && { pixels: base, times: [0, 1, 2, 3].map((k) => number(times[k], 1)) },
        normal: normal && { pixels: normal, strength: number(object(material.normalTexture).scale, 1) },
        roughMetal,
        occlusion: occlusion && { pixels: occlusion, strength: number(object(material.occlusionTexture).strength, 1) },
        roughness: number(pbr.roughnessFactor, 1),
        metal: number(pbr.metallicFactor, 1),
    };
}

/** Every picture each engine needs, a material at a time. Throws `PictureRefusedError`, and what the signal says. */
export async function enginePictures(glb: Buffer, engines: readonly Engine[], signal: AbortSignal): Promise<EnginePicture[]> {
    const document = glbDocument({ size: glb.length, read: (at, length) => glb.subarray(at, at + length) });
    if (!document) throw new PictureRefusedError('PICTURE_UNREADABLE');
    const made: EnginePicture[] = [];
    const done = new Set<unknown>();
    for (const material of list(document.materials).map(object)) {
        signal.throwIfAborted();
        // Blender writes a material once for each way its parts lie on it, always under its one name and with its pictures.
        if (done.has(material.name)) continue;
        done.add(material.name);
        const masters = await mastersOf(glb, document, material);
        const add = (engine: Engine, map: EngineMap, png: Buffer, green: GreenMeans | null = null): void => {
            const name = mapName(typeof material.name === 'string' ? material.name : '', map);
            if (name === null) throw new Error('a material of ours without a name of ours');
            made.push({ engine, name, map, green, colourSpace: map === 'BASE_COLOUR' ? 'SRGB' : 'LINEAR', png });
        };
        if (masters.baseColour) {
            const png = await pngOf(await colourOf(masters.baseColour));
            for (const engine of engines) add(engine, 'BASE_COLOUR', png);
        }
        if (masters.normal) {
            const normals = await normalsOf(masters.normal);
            for (const engine of engines) {
                const own = engine === 'unreal' ? await turnedForUnreal(normals) : normals;
                add(engine, 'NORMAL', await pngOf(own.pixels), own.green);
            }
        }
        const packed = await packedOf(masters);
        if (packed) for (const engine of engines) add(engine, engine === 'unreal' ? 'PACKED' : 'MASK', await pngOf(engine === 'unreal' ? packed.pixels : await maskOf(packed)));
    }
    return made;
}
