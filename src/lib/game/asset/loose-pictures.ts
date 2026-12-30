/**
 * LOOSE PICTURES OF A SURFACE, AS OUR THREE MASTERS (Phase 14.6): the way in that 14.4 did not have. `enginePictures`
 * packs only what stands inside a GLB; a surface from a library, or from a folder, comes as pictures by themselves. They
 * become the same three a material here is made from: base colour (sRGB), normals with green meaning UP (as glTF means
 * it), and one packed picture of figures with occlusion in red, roughness in green and metal in blue. Built on 14.4's own
 * `pixelsOf`, `packedOf` and `turnedForUnreal`, so a master made here and one read out of a GLB are the same thing.
 *
 * A MAP THAT IS MISSING IS SAID, NOT MADE UP: `missing` names every one that did not come. Where the packed picture is
 * made at all, a channel nothing came for holds the figure glTF gives it with no picture (no shadow, fully rough, no
 * metal), and is still named as missing. With none of the three figures there is no packed picture.
 *
 * What an engine takes is made from these by 14.4, never here: a picture listed in a manifest's `prepared.beside` is for
 * one engine already and is no master (`masterPictures`). Node (sharp).
 */
import { colourOf, packedOf, pixelsOf, pngOf, turnedForUnreal, type Pixels } from './engine-pictures';
import type { GreenMeans } from './vocabulary';

export const MASTER_MAPS = ['BASE_COLOUR', 'NORMAL', 'PACKED'] as const;
export type MasterMap = (typeof MASTER_MAPS)[number];
export const SURFACE_PARTS = ['BASE_COLOUR', 'NORMAL', 'OCCLUSION', 'ROUGHNESS', 'METAL'] as const;
export type SurfacePart = (typeof SURFACE_PARTS)[number];

/** A PNG or a JPEG each (`pixelsOf` opens nothing else). */
export interface LooseSurface {
    readonly baseColour?: Uint8Array | null;
    readonly normal?: { readonly picture: Uint8Array; readonly green: GreenMeans } | null;
    /** Occlusion in red, roughness in green, metal in blue, where they came as one picture. */
    readonly packed?: Uint8Array | null;
    readonly occlusion?: Uint8Array | null;
    readonly roughness?: Uint8Array | null;
    readonly metal?: Uint8Array | null;
}
export interface LooseMaster {
    readonly map: MasterMap;
    readonly colourSpace: 'SRGB' | 'LINEAR';
    readonly green: GreenMeans | null;
    readonly width: number;
    readonly height: number;
    readonly png: Buffer;
}

/** One channel of `from` as the green and the blue of a picture of figures; the other of the two full. */
const asRoughMetal = (size: Pick<Pixels, 'width' | 'height'>, rough: Pixels | null, metal: Pixels | null): Pixels => {
    const data = new Uint8Array(size.width * size.height * 3).fill(255);
    for (let i = 0; i < size.width * size.height; i++) {
        if (rough) data[i * 3 + 1] = rough.data[i * rough.channels]!;
        if (metal) data[i * 3 + 2] = metal.data[i * metal.channels]!;
    }
    return { ...size, channels: 3, data };
};

export async function looseMasters(surface: LooseSurface): Promise<{ made: LooseMaster[]; missing: SurfacePart[] }> {
    const made: LooseMaster[] = [];
    const missing: SurfacePart[] = [];
    const master = async (map: MasterMap, pixels: Pixels, colourSpace: LooseMaster['colourSpace'], green: GreenMeans | null): Promise<void> => void made.push({ map, colourSpace, green, width: pixels.width, height: pixels.height, png: await pngOf(pixels) });

    if (surface.baseColour) await master('BASE_COLOUR', await colourOf({ pixels: await pixelsOf(surface.baseColour, 'COLOUR'), times: [1, 1, 1, 1] }), 'SRGB', null);
    else missing.push('BASE_COLOUR');

    if (surface.normal) {
        const pixels = await pixelsOf(surface.normal.picture, 'FIGURES');
        // Turning green over is its own undoing: a picture that means down by it is turned, and then means up.
        const up = surface.normal.green === 'UP' ? pixels : (await turnedForUnreal({ green: 'UP', pixels })).pixels;
        await master('NORMAL', up, 'LINEAR', 'UP');
    } else missing.push('NORMAL');

    if (surface.packed) await master('PACKED', await pixelsOf(surface.packed, 'FIGURES'), 'LINEAR', null);
    else {
        const first = surface.roughness ?? surface.metal ?? surface.occlusion;
        const size = first ? await pixelsOf(first, 'FIGURES') : null;
        const sized = async (picture: Uint8Array | null | undefined): Promise<Pixels | null> => (picture && size ? pixelsOf(picture, 'FIGURES', size) : null);
        const [occlusion, roughness, metal] = [await sized(surface.occlusion), await sized(surface.roughness), await sized(surface.metal)];
        if (!occlusion) missing.push('OCCLUSION');
        if (!roughness) missing.push('ROUGHNESS');
        if (!metal) missing.push('METAL');
        const packed = size && (await packedOf({ roughMetal: roughness || metal ? asRoughMetal(size, roughness, metal) : null, occlusion: occlusion && { pixels: occlusion, strength: 1 }, roughness: 1, metal: metal ? 1 : 0 }));
        if (packed) await master('PACKED', packed.pixels, 'LINEAR', null);
    }
    return { made, missing };
}
