/**
 * WHAT A FILE TURNED OUT TO HOLD (Phase 14.1): the figures `measure.ts` takes in its worker, and `judge.ts` reads against
 * the limits. Plain data, so it crosses from one thread to the other; names are the file's own, cut to what the asset file
 * can hold.
 */
import { z } from 'zod';
import { CHECK_REASONS } from '../check-ids';
import { PART_NAME_MAX } from '../schema';

const name = z.string().min(1).max(PART_NAME_MAX);
const count = z.int().min(0);
const point = z.tuple([z.number(), z.number(), z.number()]);
/** How many, and the first of them by name. */
const some = z.strictObject({ count, about: name.nullable() });
export type Some = z.infer<typeof some>;
const bounds = z.strictObject({ low: point, high: point });
export type Bounds = z.infer<typeof bounds>;

/** What the official validator said: how many errors, and the code of the first. */
const validator = z.strictObject({ errors: count, code: z.string().max(64).nullable() });

export const fileFactsSchema = z.strictObject({
    /** Lists with a number that is none, or is past every bound. */
    notFinite: some,
    /** Names that stand twice among the parts of one sort, small and capital letters alike. */
    sameNames: some,
    picturesNotOpen: some,
    /** Of what stands in the scene, the shapes for collision left out. */
    triangles: count,
    zeroSize: count,
    levels: z.array(
        z.strictObject({
            level: z.int().min(0).max(15),
            triangles: count,
            meshes: z.array(name),
            bounds: bounds.nullable(),
            /** How far it is from the first level, both ways, in hundredths of that one's diagonal. Null for the first one, and where nothing was compared. */
            drift: z.strictObject({ percent: z.number().min(0), sampled: z.boolean() }).nullable(),
            /** Why it was not compared, for a level that should have been. */
            notCompared: z.enum(['TOO_MANY_TO_COMPARE', 'NOT_COMPARED']).nullable(),
        }),
    ),
    meshes: z.array(z.strictObject({ name, triangles: count, vertices: count, placed: count, size: point })),
    /** `volume`: in cubic metres, where it stands. */
    collision: z.array(z.strictObject({ name, vertices: count, triangles: count, closed: z.boolean(), convex: z.boolean(), volume: z.number() })),
    /** Of what is shown at the first level of detail, in cubic metres. Null where some of it is open, or holds nothing. */
    volume: z.number().min(0).nullable(),
    materials: z.array(z.strictObject({ name, textures: z.array(name) })),
    textures: z.array(
        z.strictObject({
            name,
            use: z.enum(['BASE_COLOUR', 'NORMAL', 'METAL_ROUGH', 'OCCLUSION', 'EMISSIVE', 'OTHER']),
            width: count,
            height: count,
            sha256: z.string().regex(/^[0-9a-f]{64}$/),
            type: z.enum(['PNG', 'JPEG', 'WEBP', 'KTX2']),
            /** Null for one we cannot open. */
            channels: count.nullable(),
        }),
    ),
    /** Pictures used both as a colour and as figures. */
    twoUses: some,
    /** Where a surface ends: with one triangle, or with an uneven number of more. */
    edges: z.strictObject({ open: count, about: name.nullable() }),
    reversed: z.strictObject({ closed: count, count, about: name.nullable() }),
    /** Closed, and with nothing inside: a sheet with two sides. */
    hollow: some,
    noNormals: some,
    normalMapped: count,
    noTangents: some,
    noUvs: some,
    uvsOut: some,
    /** Of the first set of UVs, of the mesh where it is most: how much of the map lies on itself. Null: too many to compare, or none. */
    uvOverlap: z.strictObject({ percent: z.number().min(0).nullable(), sampled: z.boolean(), about: name.nullable() }).nullable(),
    /** The same of every mesh's first set together, as one map: what a map made here has to be, whose parts all lie in one square. */
    uvTogether: z.strictObject({ percent: z.number().min(0).nullable(), sampled: z.boolean(), about: name.nullable() }).nullable(),
    /** Null where no mesh has a second set of UVs. */
    lightmap: z.strictObject({ overlap: z.number().min(0).nullable(), sampled: z.boolean(), margin: count.nullable(), about: name.nullable() }).nullable(),
    /** Pixels a metre, of the coarsest mesh and of the finest. Null where no picture lies on a mesh. */
    density: z.strictObject({ low: z.number().min(0), lowAbout: name.nullable(), high: z.number().min(0), highAbout: name.nullable() }).nullable(),
    skin: z.strictObject({ influences: count, influencesAbout: name.nullable(), offBy: z.number().min(0), offByAbout: name.nullable() }).nullable(),
    clips: count,
    /** Extensions an engine does not take from a GLB as it is. */
    extensions: z.array(z.string().min(1).max(PART_NAME_MAX)),
    /** Every part there is; the lists above stop at what the asset file can hold. */
    parts: count,
});
export type FileFacts = z.infer<typeof fileFactsSchema>;

/** What became of one file: its figures, or why there are none. */
export const measuredSchema = z.discriminatedUnion('ok', [
    z.strictObject({ ok: z.literal(true), validator, facts: fileFactsSchema }),
    z.strictObject({ ok: z.literal(false), reason: z.enum(CHECK_REASONS), found: z.number().nullable(), about: name.nullable(), validator: validator.nullable() }),
]);
export type Measured = z.infer<typeof measuredSchema>;
export const notMeasured = (reason: (typeof CHECK_REASONS)[number], found: number | null = null, about: string | null = null): Measured => ({ ok: false, reason, found, about, validator: null });
