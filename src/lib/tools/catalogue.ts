/**
 * THE COMMANDS (Phase 13.1, D77): fourteen, with the same ids in every tool. The name a tool gives the thing is its
 * adapter's business. A command is a name and typed values: no argument is code, a shell line, a web address or an
 * absolute path, and none names a tool of somebody else's.
 *
 * Each entry says what it takes (a strict schema), what it does to the project (`effectsOf`, worked out for the tool and
 * the arguments: never a fixed list, and a dry run may add to it), how long and how much it may answer, which files it
 * may write, and how we check that it happened. The effects and the checks are the table in section 5.1 of
 * `docs/game/research/game-spec-and-bridge-contract.md`.
 *
 * `args: 'LATER'`: the subphase that builds the command writes its schema and `writes` list here and moves
 * `COMMAND_CATALOGUE_VERSION`. Until then it is refused UNSUPPORTED_COMMAND (`checkCommand` in `command.ts`), and its
 * effects are what the table says of it, before a dry run adds to them. An empty `writes` list lets a command write nothing.
 *
 * The fake tool's own commands are not here (`fake/commands.ts`). The limits are first guesses, with no source.
 */
import { z } from 'zod';
import type { ProjectPath, Tool } from './contract';
import type { Effect } from './effects';
import { inkIdSchema, SCENE_OBJECTS_MAX } from './ink-id';
import { extensionOf, PROJECT_PATH_MAX_CHARS, projectPathProblem } from './path-text';

export { COMMAND_CATALOGUE_VERSION } from './catalogue-version';

export interface CatalogueEntry {
    readonly version: number;
    /** What it does, in words. */
    readonly does: string;
    readonly args: z.ZodType | 'LATER';
    effectsOf(tool: Tool, args: unknown): readonly Effect[];
    readonly timeLimitMs: number;
    /** The most an answer may weigh, in bytes. Larger data goes by a file in the job folder. */
    readonly answerMaxBytes: number;
    /** The file endings it may write in the project. Empty: none. */
    readonly writes: readonly string[];
    /** How we check that it happened, in words. */
    readonly readBack: string;
}
export type CommandCatalogue = Readonly<Record<string, CatalogueEntry>>;

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const KIB = 1_024;
const ANSWER_MAX_BYTES = 1_024 * KIB;

/** Things one command may name by our id. */
export const INK_IDS_MAX = 200;
/** The model files a command may open. */
export const MODEL_EXTENSIONS: readonly string[] = ['.glb', '.gltf', '.fbx'];
/** A scene file of a tool's own that we have written ourselves. Only a look may name one, and its adapter opens no other. */
export const SCENE_EXTENSIONS: readonly string[] = [...MODEL_EXTENSIONS, '.blend'];
/** Things of one level somebody moved by hand, each with an answer: as many as a layout may hold. */
export const HAND_EDITS_MAX = 4_000;
export const HAND_EDIT_CHOICES = ['PUT_BACK', 'LEAVE'] as const;
export type HandEditChoice = (typeof HAND_EDIT_CHOICES)[number];
/** The named places a picture is taken from. No command gives a camera a position of its own. */
export const VIEWS = ['FRONT', 'RIGHT', 'BACK', 'LEFT', 'TOP', 'THREE_QUARTER'] as const;
export const PICTURE_SIDE_MIN = 64;
export const PICTURE_SIDE_MAX = 4_096;

/** A file inside the project, by its path from the project folder. Whether it really stays inside is asked on the disk, before use. */
export const projectFileSchema = (extensions: readonly string[]): z.ZodType<ProjectPath, string> =>
    z
        .string()
        .max(PROJECT_PATH_MAX_CHARS)
        .refine((text) => projectPathProblem(text) === null, { message: 'not a path inside the project' })
        .refine((text) => extensions.includes(extensionOf(text)), { message: 'not a file ending this command takes' })
        .meta({ format: 'project-file', endings: [...extensions] }) as unknown as z.ZodType<ProjectPath, string>;

/** Points closer than this may be made one, at most: a hand's breadth would melt a small thing. In metres. */
export const MERGE_METRES_MAX = 0.01;
export const LEVELS_MADE_MAX = 4;
const fileHash = z.string().regex(/^[0-9a-f]{64}$/);
/** What is done to a model to make it ready, each step with a version of its own (14.4). */
const prepareStep = z.discriminatedUnion('id', [
    /** The model onto its origin, with its sizes and turns worked into it. BASE_CENTRE: under the middle of it, on the ground. */
    z.strictObject({ id: z.literal('transform.normalise'), version: z.literal(1), pivot: z.enum(['KEEP', 'BASE_CENTRE']) }),
    z.strictObject({ id: z.literal('mesh.clean'), version: z.literal(1), mergeMetres: z.number().min(0).max(MERGE_METRES_MAX), normals: z.enum(['KEEP', 'OUTWARD']) }),
    /** MISSING lays out only the parts that have no UVs. */
    z.strictObject({ id: z.literal('uv.auto'), version: z.literal(1), angleDegrees: z.number().min(1).max(89), margin: z.number().min(0).max(0.1), where: z.enum(['MISSING', 'ALL']) }),
    /** Pictures of the same version, by their hashes. `packed`: occlusion in red, roughness in green, metal in blue. */
    z
        .strictObject({ id: z.literal('material.assign_maps'), version: z.literal(1), baseColour: fileHash.nullable(), normal: fileHash.nullable(), packed: fileHash.nullable() })
        .refine((s) => s.baseColour !== null || s.normal !== null || s.packed !== null, { message: 'no picture' }),
    /** How much of the model each smaller version keeps, the largest first. */
    z.strictObject({
        id: z.literal('mesh.lods'),
        version: z.literal(1),
        ratios: z
            .array(z.number().min(0.01).max(0.95))
            .min(1)
            .max(LEVELS_MADE_MAX)
            .refine((r) => r.every((n, i) => i === 0 || n < r[i - 1]!), { message: 'each smaller than the one before' }),
    }),
    /** One shape round the whole model, for a game to bump into. It takes the place of any the model brought. */
    z.strictObject({ id: z.literal('mesh.collision'), version: z.literal(1), shape: z.enum(['BOX', 'CONVEX']) }),
]);
export type PrepareStep = z.infer<typeof prepareStep>;
/** The order they are done in, whatever is left out. */
export const PREPARE_STEPS = ['transform.normalise', 'mesh.clean', 'uv.auto', 'material.assign_maps', 'mesh.lods', 'mesh.collision'] as const satisfies ReadonlyArray<PrepareStep['id']>;

/** The scene to look at: null for the one that is open, or a model file, which a tool with no window opens by itself. */
const subject = projectFileSchema(MODEL_EXTENSIONS).nullable();

const reads = (): readonly Effect[] => ['READ'];

export const COMMANDS = {
    'project.check': {
        version: 1,
        does: 'Reads the versions of the tool and of our bridge, its units and axes, and whether anything is unsaved.',
        args: z.strictObject({}),
        effectsOf: reads,
        timeLimitMs: 2 * MINUTE,
        answerMaxBytes: 256 * KIB,
        writes: [],
        readBack: 'The figures themselves.',
    },
    'scene.describe': {
        version: 2,
        does: 'Lists what is in the scene, with our id where a thing carries one.',
        args: z.strictObject({ file: projectFileSchema(SCENE_EXTENSIONS).nullable(), inkIds: z.array(inkIdSchema).min(1).max(INK_IDS_MAX).nullable(), limit: z.int().min(1).max(SCENE_OBJECTS_MAX) }),
        effectsOf: reads,
        timeLimitMs: 2 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'The list of objects with our ids, and the state hash.',
    },
    'views.capture': {
        version: 1,
        does: 'Takes pictures of the scene from named places.',
        args: z.strictObject({
            file: subject,
            views: z.array(z.enum(VIEWS)).min(1).max(VIEWS.length).refine((v) => new Set(v).size === v.length, { message: 'a view named twice' }),
            width: z.int().min(PICTURE_SIDE_MIN).max(PICTURE_SIDE_MAX),
            height: z.int().min(PICTURE_SIDE_MIN).max(PICTURE_SIDE_MAX),
        }),
        effectsOf: reads,
        timeLimitMs: 10 * MINUTE,
        answerMaxBytes: 256 * KIB,
        writes: [],
        readBack: 'Every picture is there, has the size asked for, and is not one flat colour.',
    },
    'asset.validate': {
        version: 1,
        does: 'Measures one model file and checks it.',
        args: z.strictObject({ file: projectFileSchema(MODEL_EXTENSIONS) }),
        effectsOf: reads,
        timeLimitMs: 5 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'A result for each check.',
    },
    'asset.import': {
        version: 1,
        does: 'Brings an approved asset into the tool.',
        args: 'LATER',
        // into a job file in Blender, the open scene in Maya, a file in the two engines; the dry run adds DESTROY when it replaces something
        effectsOf: (tool) => (tool === 'BLENDER' ? ['READ'] : tool === 'MAYA' ? ['WRITE_SCENE'] : ['WRITE_FILE']),
        timeLimitMs: 10 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'Its size in metres, its triangles, its materials and its path.',
    },
    'asset.prepare': {
        version: 2,
        does: 'Makes a model ready for its engines, in the job folder.',
        args: z.strictObject({
            assetVersionId: inkIdSchema,
            /** The version as it was shown (`versionSha256`): another one stops it. */
            sha256: fileHash,
            steps: z
                .array(prepareStep)
                .min(1)
                .max(PREPARE_STEPS.length)
                .refine((s) => s.every((step, i) => i === 0 || PREPARE_STEPS.indexOf(step.id) > PREPARE_STEPS.indexOf(s[i - 1]!.id)), { message: 'each step once, in its order' })
                // A GLB holds one point once for each face with another normal: thinned like that, the surface comes apart.
                .refine((s) => !s.some((step) => step.id === 'mesh.lods') || s.some((step) => step.id === 'mesh.clean'), { message: 'smaller versions of a mesh nobody cleaned' }),
            /** An FBX for each engine beside its GLB. */
            fbx: z.boolean(),
        }),
        effectsOf: reads,
        timeLimitMs: 30 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'The output is opened in a second process and measured.',
    },
    'asset.export': {
        version: 2,
        does: 'Writes a model of the project, or an approved version of an asset, as a model file.',
        args: z
            .strictObject({
                file: projectFileSchema(['.glb']).nullable(),
                /** The version as it was shown (`versionSha256`): another one stops it. */
                asset: z.strictObject({ assetVersionId: inkIdSchema, sha256: fileHash }).nullable(),
                /** Whom an FBX is for: each engine reads another one. A GLB is the same for all. */
                engine: z.enum(['unity', 'unreal']).nullable(),
                to: projectFileSchema(['.glb', '.fbx']),
            })
            .refine((a) => (a.file === null) !== (a.asset === null), { message: 'one model, of the project or of the assets' })
            .refine((a) => (a.engine !== null) === (extensionOf(a.to) === '.fbx'), { message: 'an FBX is for one engine' })
            .refine((a) => a.file?.toLowerCase() !== a.to.toLowerCase(), { message: 'an export over the file it is made from' }),
        effectsOf: () => ['WRITE_FILE'],
        timeLimitMs: 10 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: ['.glb', '.fbx'],
        readBack: 'The file is opened in a second process and measured. Which way an FBX stands in an engine is not known from that.',
    },
    'rig.build': {
        version: 1,
        does: 'Builds a skeleton from our template, on a copy in the job folder.',
        args: 'LATER',
        effectsOf: reads,
        timeLimitMs: 30 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'The names and the number of the joints, against the template.',
    },
    'data.apply': {
        version: 1,
        does: "Writes the design's data into the project, in rows and tables that are ours.",
        args: 'LATER',
        effectsOf: () => ['WRITE_FILE', 'DESTROY'],
        timeLimitMs: 10 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'The data is exported again and every row compared.',
    },
    'level.greybox': {
        version: 1,
        does: 'Builds a grey version of a level from its layout.',
        args: z.strictObject({
            /** The layout, as it was stored: a later one is another document. */
            documentId: inkIdSchema,
            /** Build it although a rule that must hold does not. */
            buildPartly: z.boolean(),
            /** What the author said of each thing somebody moved by hand since the last time. One with no answer stops the build. */
            handEdits: z
                .array(z.strictObject({ inkId: inkIdSchema, choice: z.enum(HAND_EDIT_CHOICES) }))
                .max(HAND_EDITS_MAX)
                .refine((h) => new Set(h.map((e) => e.inkId)).size === h.length, { message: 'one thing answered twice' }),
        }),
        // Blender has no open scene of the author's: it builds in a job file, and the finished file is copied in
        effectsOf: (tool) => (tool === 'BLENDER' ? ['WRITE_FILE'] : ['WRITE_SCENE', 'WRITE_FILE']),
        timeLimitMs: 10 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: ['.glb', '.blend'],
        readBack: 'Every id once, each position within 1 mm and each turn within 0.1 degree.',
    },
    'level.assemble': {
        version: 1,
        does: 'Puts the finished assets in the places of the layout.',
        args: 'LATER',
        effectsOf: () => ['WRITE_SCENE', 'WRITE_FILE'],
        timeLimitMs: 20 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'Every id once, each position within 1 mm and each turn within 0.1 degree.',
    },
    'nav.bake': {
        version: 1,
        does: 'Works out where a character can walk.',
        args: 'LATER',
        effectsOf: () => ['WRITE_FILE'],
        timeLimitMs: 30 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'An area above zero, and a path from the start to each exit.',
    },
    'verify.run': {
        version: 1,
        does: "Runs the project's checks in the engine.",
        args: 'LATER',
        effectsOf: () => ['BUILD'],
        timeLimitMs: 60 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'The report, with more than zero tests run.',
    },
    'project.package': {
        version: 1,
        does: 'Makes a build of the game that can be started.',
        args: 'LATER',
        effectsOf: () => ['WRITE_FILE', 'BUILD'],
        timeLimitMs: 180 * MINUTE,
        answerMaxBytes: ANSWER_MAX_BYTES,
        writes: [],
        readBack: 'The exit code, the files and their hashes.',
    },
} as const satisfies CommandCatalogue;

export type CommandId = keyof typeof COMMANDS;
/** The arguments of each command. One that is LATER takes none anybody can write: `never`. */
export type CommandArgs = { readonly [C in CommandId]: (typeof COMMANDS)[C]['args'] extends z.ZodType<infer A> ? A : never };
