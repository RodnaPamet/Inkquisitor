/**
 * The pictures of each engine (Phase 14.4), pixel by pixel on pictures of 4 by 4: which figure stands in which channel, that
 * smoothness is the other end of roughness, and that the green of a picture of normals is turned over once and never twice.
 */
import sharp from 'sharp';
import { colourOf, ENGINE_PICTURE_SIDE_MAX, enginePictures, maskOf, normalsOf, packedOf, PictureRefusedError, pixelsOf, pngOf, turnedForUnreal, type EnginePicture, type Pixels } from '@/lib/game/asset/engine-pictures';
import { crateGlb } from '../../../helpers/asset-files';
import type { Glb } from '../../../helpers/glb';

const SIDE = 4;
const never = new AbortController().signal;
const make = (one: (i: number) => number[], channels: 3 | 4 = 3): Pixels => ({ width: SIDE, height: SIDE, channels, data: Uint8Array.from(Array.from({ length: SIDE * SIDE }, (_, i) => one(i)).flat()) });
const rows = ({ data, channels }: Pixels): number[][] => Array.from({ length: data.length / channels }, (_, i) => [...data.subarray(i * channels, (i + 1) * channels)]);
/** Every pixel another one, in every channel. */
const wood = make((i) => [i * 3, 40 + i, 250 - i]);
const bumps = make((i) => [100 + i, 10 + i * 15, 200 + i]);
const roughMetal = make((i) => [7, i * 16, 255 - i * 10]);
const cracks = make((i) => [240 - i * 5, 1, 2]);

it('the packed master has occlusion in red, roughness in green and metal in blue', async () => {
    const packed = await packedOf({ roughMetal, occlusion: { pixels: cracks, strength: 1 }, roughness: 1, metal: 1 });
    expect(rows(packed!.pixels)).toEqual(Array.from({ length: 16 }, (_, i) => [240 - i * 5, i * 16, 255 - i * 10]));
    // What is missing is filled in: open to the light, and as rough and as metal as the material says.
    expect(rows((await packedOf({ roughMetal, occlusion: null, roughness: 0.5, metal: 0 }))!.pixels)[8]).toEqual([255, 64, 0]);
    expect(rows((await packedOf({ roughMetal: null, occlusion: { pixels: cracks, strength: 0.5 }, roughness: 0.2, metal: 1 }))!.pixels)[3]).toEqual([240, 51, 255]);
    expect(await packedOf({ roughMetal: null, occlusion: null, roughness: 0.2, metal: 1 })).toBeNull();
});

it('Unity’s mask has metal, occlusion, no detail, and smoothness, which is the other end of roughness', async () => {
    const packed = await packedOf({ roughMetal, occlusion: { pixels: cracks, strength: 1 }, roughness: 1, metal: 1 });
    expect(rows(await maskOf(packed!))).toEqual(Array.from({ length: 16 }, (_, i) => [255 - i * 10, 240 - i * 5, 0, 255 - i * 16]));
});

it('the normals of Unreal have their green turned over, and a second turn is refused', async () => {
    const down = await turnedForUnreal({ green: 'UP', pixels: bumps });
    expect(down.green).toBe('DOWN');
    expect(rows(down.pixels)).toEqual(rows(bumps).map(([r, g, b]) => [r, 255 - g!, b]));
    await expect(turnedForUnreal(down)).rejects.toThrow('turned over already');
    // The master is as it was.
    expect(rows(bumps)[1]).toEqual([101, 25, 201]);
});

it('a figure of the material is worked into the pixels: a colour in linear light, a slope before it is one long', async () => {
    expect(await colourOf({ pixels: wood, times: [1, 1, 1, 1] })).toBe(wood);
    // Half the light of white is 188 in sRGB, and not 128.
    expect(rows(await colourOf({ pixels: make(() => [255, 255, 0]), times: [0.5, 1, 1, 1] }))[0]).toEqual([188, 255, 0]);
    expect(rows(await colourOf({ pixels: make(() => [10, 20, 30, 200], 4), times: [1, 1, 1, 0.5] }))[0]).toEqual([10, 20, 30, 100]);
    expect(await normalsOf({ pixels: bumps, strength: 1 })).toEqual({ green: 'UP', pixels: bumps });
    // No slope at all is straight up.
    expect(rows((await normalsOf({ pixels: make(() => [255, 0, 255]), strength: 0 })).pixels)[0]).toEqual([128, 128, 255]);
});

const png = (p: Pixels) => pngOf(p);
const back = async (p: EnginePicture) => rows(await pixelsOf(p.png, 'COLOUR'));
/** The crate under the names of a job of ours, wearing four pictures. */
async function dressed(over: { occlusion?: Buffer; name?: string; occlusionSlot?: object; roughMetalSlot?: object } = {}): Promise<Buffer> {
    const pictures = [await png(wood), await png(bumps), await png(roughMetal), over.occlusion ?? (await png(cracks))];
    const views: number[] = [];
    return crateGlb({
        picture: null,
        also: (g: Glb) => void views.push(...pictures.map((p) => g.view(p))),
        material: { name: over.name ?? 'M_Old_Mill', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2, ...over.roughMetalSlot } }, normalTexture: { index: 1 }, occlusionTexture: { index: 3, ...over.occlusionSlot } },
        document: { textures: pictures.map((_, source) => ({ source })), get images() { return views.map((bufferView, i) => ({ name: `../${i}`, bufferView, mimeType: 'image/png' })); } },
    });
}

it('a model gives each engine what it reads, under names of ours', async () => {
    const made = await enginePictures(await dressed(), ['unreal', 'unity'], never);
    expect(made.map((p) => [p.engine, p.map, p.name, p.colourSpace, p.green])).toEqual([
        ['unreal', 'BASE_COLOUR', 'T_Old_Mill_BC', 'SRGB', null],
        ['unity', 'BASE_COLOUR', 'T_Old_Mill_BC', 'SRGB', null],
        ['unreal', 'NORMAL', 'T_Old_Mill_N', 'LINEAR', 'DOWN'],
        ['unity', 'NORMAL', 'T_Old_Mill_N', 'LINEAR', 'UP'],
        ['unreal', 'PACKED', 'T_Old_Mill_ORM', 'LINEAR', null],
        ['unity', 'MASK', 'T_Old_Mill_MASK', 'LINEAR', null],
    ]);
    const [, colour, down, up, packed, mask] = await Promise.all(made.map(back));
    expect(colour).toEqual(rows(wood));
    expect(up).toEqual(rows(bumps));
    expect(down).toEqual(rows(bumps).map(([r, g, b]) => [r, 255 - g!, b]));
    expect(packed).toEqual(Array.from({ length: 16 }, (_, i) => [240 - i * 5, i * 16, 255 - i * 10]));
    expect(mask).toEqual(packed!.map(([o, r, m]) => [m, o, 0, 255 - r!]));
    // The same model once more is the same bytes.
    expect((await enginePictures(await dressed(), ['unreal', 'unity'], never)).map((p) => p.png.toString('hex'))).toEqual(made.map((p) => p.png.toString('hex')));
});

it('pictures of two sizes come to one, and grey is three figures alike', async () => {
    const grey = await sharp(Buffer.alloc(4, 90), { raw: { width: 2, height: 2, channels: 1 } }).png().toBuffer();
    const made = await enginePictures(await dressed({ occlusion: grey }), ['unreal'], never);
    expect((await back(made.find((p) => p.map === 'PACKED')!)).map(([o]) => o)).toEqual(Array.from({ length: 16 }, () => 90));
});

it('figures under a picture’s own alpha are the figures of the picture, at another size too', async () => {
    const clear = await sharp(Buffer.from(Array.from({ length: 4 }, () => [90, 20, 30, 0]).flat()), { raw: { width: 2, height: 2, channels: 4 } }).png().toBuffer();
    const made = await enginePictures(await dressed({ occlusion: clear }), ['unreal'], never);
    expect((await back(made.find((p) => p.map === 'PACKED')!)).map(([o]) => o)).toEqual(Array.from({ length: 16 }, () => 90));
});

it('occlusion that is drawn on other UVs than roughness and metal is left out of their picture, and one drawn as they are is in it', async () => {
    const packedOfModel = async (over: Parameters<typeof dressed>[0]) => back((await enginePictures(await dressed(over), ['unreal'], never)).find((p) => p.map === 'PACKED')!);
    const open = Array.from({ length: 16 }, (_, i) => [255, i * 16, 255 - i * 10]);
    const shaded = Array.from({ length: 16 }, (_, i) => [240 - i * 5, i * 16, 255 - i * 10]);
    // A shadow baked on the second UVs, beside roughness on the first: one picture cannot be read by both.
    expect(await packedOfModel({ occlusionSlot: { texCoord: 1 } })).toEqual(open);
    expect(await packedOfModel({ occlusionSlot: { extensions: { KHR_texture_transform: { scale: [2, 2] } } } })).toEqual(open);
    expect(await packedOfModel({ occlusionSlot: { texCoord: 1 }, roughMetalSlot: { texCoord: 1 } })).toEqual(shaded);
    expect(await packedOfModel({ occlusionSlot: { texCoord: 0 } })).toEqual(shaded);
    // Unity's mask is made from the same picture: its occlusion, in green, is open too.
    const mask = await back((await enginePictures(await dressed({ occlusionSlot: { texCoord: 1 } }), ['unity'], never)).find((p) => p.map === 'MASK')!);
    expect(mask.map(([, o]) => o)).toEqual(Array.from({ length: 16 }, () => 255));
});

it('a material that stands twice in a file under one name gives its pictures once', async () => {
    const once = await dressed();
    const long = once.readUInt32LE(12);
    const json = JSON.parse(once.subarray(20, 20 + long).toString('utf8')) as { materials: object[] };
    const text = Buffer.from(JSON.stringify({ ...json, materials: [...json.materials, ...json.materials] }));
    const twice = Buffer.concat([once.subarray(0, 20), text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20), once.subarray(20 + long)]);
    twice.writeUInt32LE(twice.length, 8);
    twice.writeUInt32LE(Math.ceil(text.length / 4) * 4, 12);
    const names = async (glb: Buffer) => (await enginePictures(glb, ['unity', 'unreal'], never)).map((p) => `${p.engine} ${p.name}`);
    expect(await names(twice)).toEqual(await names(once));
});

it('no profile inside a picture is followed, and sixteen bits come to eight', async () => {
    const wide = await sharp(Buffer.from(wood.data), { raw: { width: 4, height: 4, channels: 3 } }).withIccProfile('p3').png().toBuffer();
    const kept = await sharp(wide).metadata();
    expect(kept.icc).toBeDefined();
    const plain = await sharp(wide, { ignoreIcc: true }).raw().toBuffer();
    expect([...(await pixelsOf(wide, 'FIGURES')).data]).toEqual([...plain]);
    const deep = await sharp(Buffer.from(wood.data), { raw: { width: 4, height: 4, channels: 3 } }).toColourspace('rgb16').png().toBuffer();
    expect([...(await pixelsOf(deep, 'FIGURES')).data]).toEqual([...wood.data]);
});

it('a picture that is too large, cut off or not there stops the work by name', async () => {
    const large = await sharp({ create: { width: ENGINE_PICTURE_SIDE_MAX + 1, height: 1, channels: 3, background: 'black' } }).png().toBuffer();
    for (const [picture, why] of [
        [large, 'PICTURE_TOO_LARGE'],
        [(await png(cracks)).subarray(0, 60), 'PICTURE_UNREADABLE'],
        [Buffer.from('no picture'), 'PICTURE_UNREADABLE'],
    ] as const)
        await expect(enginePictures(await dressed({ occlusion: Buffer.from(picture) }), ['unity'], never)).rejects.toEqual(new PictureRefusedError(why));
    await expect(enginePictures(Buffer.from('no model'), ['unity'], never)).rejects.toEqual(new PictureRefusedError('PICTURE_UNREADABLE'));
    // The library would draw an SVG and open a WebP or a GIF by their first bytes. A model of ours holds a PNG or a JPEG.
    const red = { create: { width: 2, height: 2, channels: 3, background: 'red' } } as const;
    for (const other of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="red"/></svg>'), await sharp(red).webp().toBuffer(), await sharp(red).gif().toBuffer(), await sharp(red).tiff().toBuffer()])
        await expect(pixelsOf(other, 'FIGURES')).rejects.toEqual(new PictureRefusedError('PICTURE_UNREADABLE'));
    const [r, g, b] = (await pixelsOf(await sharp(red).jpeg({ quality: 100 }).toBuffer(), 'FIGURES')).data;
    expect([r! > 250, g! < 5, b! < 5]).toEqual([true, true, true]);
    // A material no job of ours named would give a file the name somebody else chose.
    await expect(enginePictures(await dressed({ name: '../../etc' }), ['unity'], never)).rejects.toThrow('without a name of ours');
    await expect(enginePictures(await dressed(), ['unity'], AbortSignal.abort())).rejects.toThrow();
});

it('a material without a picture gives none', async () => {
    expect(await enginePictures(crateGlb({ picture: null }), ['unity', 'unreal'], never)).toEqual([]);
});
