/**
 * THE ASSET FILE, `inkquisitor-asset` version 1 (Phase 14.1, D77): one small JSON file for each version of each asset, as a
 * Zod schema and as the JSON Schema a reader in another language is handed (`docs/game/schemas/asset.schema.json`, written
 * by `npm run game:schemas`, never by hand). One file an asset and never one for all of them: one file for everything would
 * conflict on every merge of the author's own project.
 *
 * IT GOES INTO THE AUTHOR'S PROJECT AND THEIR GIT, so it holds ids, hashes, figures and codes, and NO SENTENCE OF THE BIBLE.
 * Whoever approved it is a role and a time, never a name. It does hold what came with a file: the names its maker gave to
 * its parts, its maker's own name and the address it came from.
 *
 * Every object is STRICT: an unknown member is refused. The frame and the metre are written in every file and may only be
 * ours (`transform.ts`), because a reader that has to guess will one day guess wrong. The figures in it are in that frame.
 *
 * WHAT THE PUBLISHED FILE CANNOT SAY, and `assetManifestSchema` does: target profiles are at most one an engine; a file's
 * path stays inside its folder on every system (`projectPathProblem`); no two files share a path; whatever was measured or
 * checked names a file that is there, and so does what is said of a file beside a GLB; a check that was not assessed says why, and one that must hold before an approval names
 * the profile it judges for and no file of another engine; an edited version has a parent.
 *
 * UNTIL A FILE IS WRITTEN INTO A PROJECT (15.4) nothing outside this application has read one, so a later subphase may add a
 * member here, with the published file and its tests in the same change. After that, a change of shape is version 2.
 *
 * Pure: no clock, no hash (`hash.ts`), no database.
 */
import { z } from 'zod';
import { OUR_FRAME, OUR_METRES_PER_UNIT } from '@/lib/game/transform';
import { TOOLS } from '@/lib/tools/contract';
import { PROJECT_PATH_MAX_CHARS, projectPathProblem } from '@/lib/tools/path-text';
import { ASSET_KEY_MAX, ASSET_KEY_PATTERN, isAssetKey } from './names';
import { ASSET_FILE_KINDS, ASSET_ORIGINS, CHECK_STAGES, CHECK_VERDICTS, ENGINE_MAPS, ENGINE_ROLES, FILE_FORMATS, GREEN_MEANS, LEVEL_NOT_MADE, oneProfileAnEngine, PREPARED_UVS, REPRESENTATION_ROLES, TARGET_PROFILE_IDS, TARGET_PROFILES } from './vocabulary';

export const ASSET_FORMAT = 'inkquisitor-asset';
export const ASSET_FORMAT_VERSION = 1;
export const ASSET_SCHEMA_ID = `urn:inkquisitor:asset:${ASSET_FORMAT_VERSION}`;

/** A GLB and an FBX for each engine and level, and the pictures beside them. */
export const REPRESENTATIONS_MAX = 64;
export const MANIFEST_ITEMS_MAX = 500;
export const RESULTS_MAX = 1_000;
export const DEPENDS_ON_MAX = 50;
export const RECIPE_COMMANDS_MAX = 200;
/** A name a file gives to one of its own parts, and a figure's largest text. */
export const PART_NAME_MAX = 200;
export const FILE_BYTES_MAX = 512 * 1024 * 1024;

const id = z.string().regex(/^[a-z0-9]{8,40}$/);
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const code = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/);
const count = z.int().min(0);
const number = z.int().min(1).max(2_147_483_647);
const partName = z.string().min(1).max(PART_NAME_MAX);
const metres = z.number().min(0);
const list = <T extends z.ZodType>(item: T, max = MANIFEST_ITEMS_MAX) => z.array(item).max(max);

export const budgetClassSchema = z.string().max(64).regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/);
export const licenceCodeSchema = z.string().max(64).regex(/^[a-z0-9]+([.-][a-z0-9]+)*$/);
export const assetKeySchema = z.string().max(ASSET_KEY_MAX).regex(ASSET_KEY_PATTERN).refine(isAssetKey);
export const targetProfilesSchema = z.array(z.enum(TARGET_PROFILE_IDS)).max(2).refine(oneProfileAnEngine);

/** Relative, with `/` between its parts. */
const filePath = z.string().min(1).max(PROJECT_PATH_MAX_CHARS).refine((p) => projectPathProblem(p) === null);

export const representationSchema = z.strictObject({
    role: z.enum(REPRESENTATION_ROLES),
    format: z.enum(FILE_FORMATS),
    sha256,
    bytes: z.int().min(1).max(FILE_BYTES_MAX),
    path: filePath,
});
export type AssetRepresentation = z.infer<typeof representationSchema>;

/**
 * What the files hold, as measured, never as claimed. Empty lists until the checks have read them. One version may hold a file
 * for each engine, and one for each level of detail, so every row names the FILE it was measured in, by its path.
 */
export const assetContentSchema = z.strictObject({
    meshes: list(z.strictObject({ file: filePath, name: partName, triangles: count, vertices: count, placed: count, size: z.strictObject({ x: metres, y: metres, z: metres }) })),
    lods: list(z.strictObject({ file: filePath, level: z.int().min(0).max(15), triangles: count, meshes: list(partName) }), 16),
    collision: list(z.strictObject({ file: filePath, name: partName, vertices: count, closed: z.boolean(), convex: z.boolean() })),
    materials: list(z.strictObject({ file: filePath, name: partName, textures: list(partName, 16) })),
    textures: list(
        z.strictObject({
            file: filePath,
            name: partName,
            use: z.enum(['BASE_COLOUR', 'NORMAL', 'METAL_ROUGH', 'OCCLUSION', 'EMISSIVE', 'OTHER']),
            colourSpace: z.enum(['SRGB', 'LINEAR']),
            width: count,
            height: count,
            sha256,
        }),
    ),
});
export type AssetContent = z.infer<typeof assetContentSchema>;
export const NO_CONTENT: AssetContent = Object.freeze({ meshes: [], lods: [], collision: [], materials: [], textures: [] });

/** What made these bytes. The same recipe need not give the same bytes again: a tool may write its own date in them. */
export const recipeSchema = z.strictObject({
    tool: z.enum(TOOLS),
    toolVersion: z.string().min(1).max(64),
    /** Each command with its version and a hash of what it was told: another argument is another recipe. */
    commands: z.array(z.strictObject({ id: z.string().max(64).regex(/^[a-z]+(\.[a-z_]+)+$/), version: number, argsSha256: sha256 })).min(1).max(RECIPE_COMMANDS_MAX),
    /** The files it began from. */
    inputs: list(sha256),
    /** Of the four above (`recipeSha256`). */
    sha256,
});
export type AssetRecipe = z.infer<typeof recipeSchema>;

const madeBeside = { file: filePath, sha256, glb: filePath };
/**
 * A file no check opens, made beside a GLB of the same engine: `glb` is that one, and its figures are this file's. An FBX is
 * out of the same mesh and the same job; a picture is made from those in the GLB. It is known by its HASH, so another file
 * under its name is another file. `axes`: which way the model stands in its engine is not confirmed. Nobody has opened one
 * there, and neither Blender nor a validator can tell. 15.4 and 16.4 look, and only they may say otherwise.
 */
export const besideSchema = z.discriminatedUnion('is', [
    z.strictObject({ is: z.literal('MODEL'), ...madeBeside, triangles: count, axes: z.literal('UNCONFIRMED') }),
    /** `green`: which way a picture of normals means by it. Null for any other picture. */
    z.strictObject({ is: z.literal('PICTURE'), ...madeBeside, map: z.enum(ENGINE_MAPS), colourSpace: z.enum(['SRGB', 'LINEAR']), green: z.enum(GREEN_MEANS).nullable() }),
]);
export type MadeBeside = z.infer<typeof besideSchema>;

/**
 * What `asset.prepare` said of a version it made (14.4), where the files themselves do not say it: whose UVs these are,
 * which levels of detail were asked for and not made, and which files stand beside a GLB. No check believes it but for what
 * it leaves unasked.
 */
export const preparedSchema = z.strictObject({
    uvs: z.enum(PREPARED_UVS),
    notMade: list(z.strictObject({ level: z.int().min(1).max(15), reason: z.enum(LEVEL_NOT_MADE) }), 15),
    beside: list(besideSchema, REPRESENTATIONS_MAX),
});
export type AssetPrepared = z.infer<typeof preparedSchema>;

const figure = z.union([z.number(), z.string().max(PART_NAME_MAX)]).nullable();
export const checkResultSchema = z
    .strictObject({
        check: z.string().max(64).regex(/^[a-z][a-z0-9_]*$/),
        stage: z.enum(CHECK_STAGES),
        /** Whether a version is held back by it. One that only warns says false. */
        blocks: z.boolean(),
        /** Whose limits: null for what must hold of any file. */
        profile: z.enum(TARGET_PROFILE_IDS).nullable(),
        /** The file it looked at, by its path; null for what is asked of the version as a whole. */
        file: filePath.nullable(),
        verdict: z.enum(CHECK_VERDICTS),
        reason: code.nullable(),
        found: figure,
        allowed: figure,
        unit: z.string().max(32).nullable(),
        /** The part of the file it is about, by the file's own name for it. */
        about: partName.nullable(),
    })
    .refine((r) => r.verdict !== 'NOT_ASSESSED' || r.reason !== null, { path: ['reason'] })
    .refine((r) => r.stage !== 'READY' || r.profile !== null, { path: ['profile'] });
export type CheckResult = z.infer<typeof checkResultSchema>;

/** An address a person can be sent to: https, no name or password in it. */
const webAddress = z.string().max(2_000).regex(/^https:\/\/[^\s/@\\]+(\/[^\s\\]*)?$/);

/**
 * Where the first file came from. A label on a repackaged file is not evidence, so the page it was got from, the day and the
 * hash of what was got stand beside the licence's name. `licence` is a row of `licences.json`, or null: nobody said.
 */
export const assetOriginSchema = z.strictObject({
    origin: z.enum(ASSET_ORIGINS),
    licence: licenceCodeSchema.nullable(),
    author: z.string().min(1).max(PART_NAME_MAX).nullable(),
    sourceUrl: webAddress.nullable(),
    sourceSha256: sha256.nullable(),
    obtainedAt: z.iso.date(),
});
export type AssetOriginFacts = z.infer<typeof assetOriginSchema>;

const shape = z
    .strictObject({
        format: z.literal(ASSET_FORMAT),
        formatVersion: z.literal(ASSET_FORMAT_VERSION),
        assetId: id,
        key: assetKeySchema,
        kind: z.enum(ASSET_FILE_KINDS),
        /** The ASSET entry and the version of it this was made for. Ids only. */
        bibleElementId: id,
        bibleVersionId: id,
        /** Of the figures the entry asks for, as they were then (`briefSha256`): not a word of it can be read back. */
        briefSha256: sha256,
        targetProfiles: targetProfilesSchema,
        budgetClass: budgetClassSchema.nullable(),
        /** The author said it is one solid thing: closed, with an inside. The checks judged it so. */
        solid: z.boolean(),
        version: number,
        parentVersion: number.nullable(),
        frame: z.literal(OUR_FRAME),
        metresPerUnit: z.literal(OUR_METRES_PER_UNIT),
        representations: z.array(representationSchema).min(1).max(REPRESENTATIONS_MAX),
        ...assetContentSchema.shape,
        /** Another asset's version, by the hash it had. */
        dependsOn: list(z.strictObject({ assetId: id, version: number, sha256 }), DEPENDS_ON_MAX),
        /** Null for a file that came as it is. */
        recipe: recipeSchema.nullable(),
        /** Null for a version that was not prepared here. */
        prepared: preparedSchema.nullable(),
        ...assetOriginSchema.shape,
        /** Both empty until the version has been checked. */
        checkSetVersion: number.nullable(),
        results: list(checkResultSchema, RESULTS_MAX),
        approval: z.strictObject({ role: z.enum(['OWNER', 'EDITOR']), at: z.iso.datetime() }).nullable(),
    });
export type AssetManifest = z.infer<typeof shape>;

/** Every file a measurement or a check names is one of the version's, and a check for an engine looks at no other engine's. */
function namesItsFiles(m: AssetManifest): boolean {
    const roles = new Map(m.representations.map((r) => [r.path, r.role]));
    const files = new Map(m.representations.map((r) => [r.path, r]));
    const beside = m.prepared?.beside ?? [];
    const besides = new Set(beside.map((b) => b.file)).size === beside.length && beside.every((b) => {
        const [own, glb] = [files.get(b.file), files.get(b.glb)];
        return own?.sha256 === b.sha256 && own.format === (b.is === 'MODEL' ? 'fbx' : 'png') && glb?.format === 'glb' && glb.role === own.role;
    });
    const measured = [...m.meshes, ...m.lods, ...m.collision, ...m.materials, ...m.textures];
    return (
        besides &&
        measured.every((row) => roles.has(row.file)) &&
        m.results.every((r) => r.file === null || (roles.has(r.file) && (r.stage !== 'READY' || r.profile === null || roles.get(r.file) === ENGINE_ROLES[TARGET_PROFILES[r.profile]])))
    );
}

export const assetManifestSchema = shape
    .refine(namesItsFiles, { path: ['representations'] })
    .refine((m) => new Set(m.representations.map((r) => r.path.toLowerCase())).size === m.representations.length, { path: ['representations'] })
    .refine((m) => m.parentVersion === null || m.parentVersion < m.version, { path: ['parentVersion'] })
    .refine((m) => m.origin !== 'EDITED' || m.parentVersion !== null, { path: ['parentVersion'] })
    .refine((m) => m.results.length === 0 || m.checkSetVersion !== null, { path: ['checkSetVersion'] });

export function assetJsonSchema(): Record<string, unknown> {
    const { $schema, ...rest } = z.toJSONSchema(assetManifestSchema) as Record<string, unknown>;
    return { $schema, $id: ASSET_SCHEMA_ID, title: 'Inkquisitor asset', ...rest };
}
