/**
 * A JOB FOR OUR BLENDER RUNNER, AND ITS RESULT, HELD HERE (Phase 14.2, D77). The runner is another program under another
 * licence (`bridges/blender`, D80): it has the one published schema and its own checks, and these are ours, written from
 * what that schema says and sharing no line. A job is judged before it is written, a result before a word of it is used.
 *
 * WHAT NO SCHEMA SAYS, and both sides hold: no key stands twice; every file a command reads is one of the inputs; no two
 * outputs differ only in their case; a file has the ending its command reads or writes; no id stands twice; a command that
 * opens a `.blend` is the job's first; and in a grey level a thing has a size exactly when it is a shape.
 *
 * Pure.
 */
import { z } from 'zod';
import { parseStrictJson } from '@/lib/game/asset/strict-json';
import { LAYOUT_SHAPES, MARKER_TYPES } from '@/lib/game/layout/schema';
import { sha256Schema } from '../../contract';
import { inkIdSchema } from '../../ink-id';

export const JOB_LIMITS = { seconds: 3_600, inputBytes: 536_870_912, triangles: 5_000_000, inputs: 64, commands: 64, sheetCell: { min: 64, max: 512 }, samples: 64, jobBytes: 4 * 1_024 * 1_024, places: 4_000 } as const;
export const RESULT_MAX_BYTES = 16 * 1_024 * 1_024;

/** What the runner may say went wrong. The first five are said before Blender sees a byte. */
export const RUNNER_CODES = ['JOB_UNREADABLE', 'JOB_TOO_LARGE', 'JOB_INVALID', 'INPUT_MISMATCH', 'PATH_REFUSED', 'BUDGET_EXCEEDED', 'OPERATOR_CANCELLED', 'OPERATOR_ERROR', 'OBJECT_NOT_FOUND', 'NOTHING_IMPORTED', 'OUTPUT_MISSING', 'OPENS_OTHER_FILES', 'INTERNAL'] as const;
export type RunnerCode = (typeof RUNNER_CODES)[number];

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
const inFile = z.string().regex(/^in\/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/);
const outFile = z.string().regex(/^out\/[A-Za-z0-9][A-Za-z0-9_-]{0,80}\.(?:blend|glb|fbx|png)$/);
const objects = z.array(id).min(1).max(64).refine((o) => new Set(o).size === o.length).optional();
const within = (max: number) => z.number().min(0).max(max).optional();
const checkLimits = z.strictObject({ looseVertices: z.int().min(0).max(1_000_000).optional(), rotationDeg: within(180), scaleError: within(1), pivotMetres: within(1_000), floatingGapFraction: within(1) });

const metres = z.number().min(-20_000).max(20_000);
const turn = z.number().min(-1.001).max(1.001);
const side = z.number().min(0.0001).max(2_000);
export const GREY_TONES = ['FLOOR', 'WALL', 'THING', 'MARKER'] as const;
/** One thing of a grey level, in BLENDER'S axes. `keep`: it stays as it is in the earlier file. */
const placeSchema = z.strictObject({
    inkId: inkIdSchema,
    kind: z.enum([...LAYOUT_SHAPES, ...MARKER_TYPES]),
    name: z.string().regex(/^[A-Z][A-Za-z0-9_]{0,62}$/),
    tone: z.enum(GREY_TONES),
    position: z.array(metres).length(3),
    rotation: z.strictObject({ x: turn, y: turn, z: turn, w: turn }),
    size: z.array(side).length(3).nullable(),
    keep: z.boolean(),
});
export type GreyPlace = z.infer<typeof placeSchema>;
const cellPixels = z.int().min(JOB_LIMITS.sheetCell.min).max(JOB_LIMITS.sheetCell.max).optional();
const samples = z.int().min(1).max(JOB_LIMITS.samples).optional();

const command = <N extends string, V extends number, P extends z.ZodType>(name: N, version: V, params: P) => z.strictObject({ id, name: z.literal(name), version: z.literal(version), params });
const commandSchema = z.discriminatedUnion('name', [
    command('scene.describe', 2, z.strictObject({ file: inFile.optional() })),
    command('asset.import', 1, z.strictObject({ file: inFile })),
    command('asset.validate', 1, z.strictObject({ objects, limits: checkLimits })),
    command('render.sheet', 1, z.strictObject({ objects, file: outFile, cellPixels, samples })),
    command('export.gltf', 1, z.strictObject({ objects, file: outFile })),
    command(
        'blockout.build',
        2,
        z.strictObject({ layoutSha256: sha256Schema, earlier: inFile.optional(), places: z.array(placeSchema).min(1).max(JOB_LIMITS.places), release: z.array(inkIdSchema).max(JOB_LIMITS.places), blend: outFile, glb: outFile, sheet: outFile, cellPixels, samples }),
    ),
]);
export type RunnerCommand = z.infer<typeof commandSchema>;

const jobSchema = z.strictObject({
    schema: z.literal('blender-job/2'),
    jobId: id,
    budget: z.strictObject({ seconds: z.int().min(1).max(JOB_LIMITS.seconds), inputBytes: z.int().min(1).max(JOB_LIMITS.inputBytes), triangles: z.int().min(1).max(JOB_LIMITS.triangles) }),
    inputs: z.array(z.strictObject({ file: inFile, sha256: sha256Schema, bytes: z.int().min(0).max(JOB_LIMITS.inputBytes) })).max(JOB_LIMITS.inputs),
    commands: z.array(commandSchema).min(1).max(JOB_LIMITS.commands),
});
export type BlenderJob = z.infer<typeof jobSchema>;

/** The files a command names: those it reads, and those it writes, each with the ending it has to have. */
function filesOf(c: RunnerCommand): { reads: [string, string][]; writes: [string, string][] } {
    switch (c.name) {
        case 'asset.import':
            return { reads: [[c.params.file, '.glb']], writes: [] };
        case 'scene.describe':
            return { reads: c.params.file ? [[c.params.file, '.blend']] : [], writes: [] };
        case 'asset.validate':
            return { reads: [], writes: [] };
        case 'render.sheet':
            return { reads: [], writes: [[c.params.file, '.png']] };
        case 'export.gltf':
            return { reads: [], writes: [[c.params.file, '.glb']] };
        case 'blockout.build': {
            const { earlier, blend, glb, sheet } = c.params;
            return { reads: earlier ? [[earlier, '.blend']] : [], writes: [[blend, '.blend'], [glb, '.glb'], [sheet, '.png']] };
        }
    }
}
/** Whether it puts a whole scene in place of what was there. */
const opensScene = (c: RunnerCommand): boolean => c.name === 'blockout.build' || (c.name === 'scene.describe' && c.params.file !== undefined);
function placesHold({ places, release, earlier }: Extract<RunnerCommand, { name: 'blockout.build' }>['params']): boolean {
    const ids = [...places.map((p) => p.inkId), ...release];
    return new Set(ids).size === ids.length && places.every((p) => (p.size !== null) === (LAYOUT_SHAPES as readonly string[]).includes(p.kind)) && (earlier !== undefined || (release.length === 0 && !places.some((p) => p.keep)));
}
/** Names a Windows disk takes for a device, whatever stands behind them. */
const DEVICE = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;

export const outputsOf = (job: BlenderJob): string[] => job.commands.flatMap((c) => filesOf(c).writes.map(([file]) => file));

const once = (names: readonly string[]): boolean => new Set(names.map((n) => n.toLowerCase())).size === names.length;

/** A job from its text, or why it is none, in the runner's own words. (Of a key that stands twice the runner says JOB_INVALID.) */
export function readJob(bytes: Uint8Array): { ok: true; job: BlenderJob } | { ok: false; code: RunnerCode } {
    const no = (code: RunnerCode) => ({ ok: false, code }) as const;
    if (bytes.byteLength > JOB_LIMITS.jobBytes) return no('JOB_TOO_LARGE');
    const text = parseStrictJson(bytes);
    if (!text.ok) return no('JOB_UNREADABLE');
    const read = jobSchema.safeParse(text.value);
    if (!read.success) return no(read.error.issues.some((i) => ['file', 'earlier', 'blend', 'glb', 'sheet'].includes(String(i.path.at(-1)))) ? 'PATH_REFUSED' : 'JOB_INVALID');
    const job = read.data;
    const [inputs, outputs] = [job.inputs.map((i) => i.file), outputsOf(job)];
    const unsafe = (name: string) => DEVICE.test(name) || name.endsWith('.') || name.includes('..');
    if ([...inputs, ...outputs].some((f) => unsafe(f.slice(f.indexOf('/') + 1)))) return no('PATH_REFUSED');
    if (!once(inputs) || !once(outputs) || new Set(job.commands.map((c) => c.id)).size !== job.commands.length) return no('JOB_INVALID');
    for (const [at, c] of job.commands.entries()) {
        const { reads, writes } = filesOf(c);
        if ([...reads, ...writes].some(([file, ending]) => !file.endsWith(ending)) || reads.some(([file]) => !inputs.includes(file))) return no('JOB_INVALID');
        if ((at > 0 && opensScene(c)) || (c.name === 'blockout.build' && !placesHold(c.params))) return no('JOB_INVALID');
    }
    if (job.inputs.reduce((sum, i) => sum + i.bytes, 0) > job.budget.inputBytes) return no('BUDGET_EXCEEDED');
    return { ok: true, job };
}

const TEXT_MAX = 2_000;
const checkSchema = z.strictObject({ id, result: z.enum(['PASS', 'WARN', 'FAIL', 'NOT_APPLICABLE', 'NOT_ASSESSED']), object: id.optional(), value: z.number().nullable().optional(), limit: z.number().nullable().optional(), reason: id.optional() });
export type RunnerCheck = z.infer<typeof checkSchema>;
const resultSchema = z.strictObject({
    schema: z.literal('blender-result/2'),
    jobId: id.nullable(),
    status: z.enum(['SUCCEEDED', 'REFUSED', 'FAILED']),
    blender: z.string().max(64),
    commands: z
        .array(
            z.strictObject({
                id,
                name: z.enum(['scene.describe', 'asset.import', 'asset.validate', 'render.sheet', 'export.gltf', 'blockout.build']),
                status: z.enum(['DONE', 'FAILED']),
                seconds: z.number().min(0),
                metrics: z.record(z.string(), z.unknown()).optional(),
                checks: z.array(checkSchema).max(10_000).optional(),
                warnings: z.array(z.string().max(TEXT_MAX)).max(100).optional(),
            }),
        )
        .max(JOB_LIMITS.commands),
    outputs: z.array(z.strictObject({ file: outFile, sha256: sha256Schema, bytes: z.int().min(1) })).max(3 * JOB_LIMITS.commands),
    error: z.strictObject({ code: z.enum(RUNNER_CODES), commandId: id.optional(), detail: z.string().max(TEXT_MAX).optional() }).nullable(),
});
export type BlenderResult = z.infer<typeof resultSchema>;

/** The runner's exit codes. None of them is believed alone. */
export const RUNNER_EXITS = { DONE: 0, USAGE: 2, PYTHON: 3, REFUSED: 4, FAILED: 5 } as const;
const EXIT_OF: Readonly<Record<BlenderResult['status'], number>> = { SUCCEEDED: RUNNER_EXITS.DONE, REFUSED: RUNNER_EXITS.REFUSED, FAILED: RUNNER_EXITS.FAILED };

export type ResultProblem = 'RESULT_UNREADABLE' | 'RESULT_OF_ANOTHER_JOB' | 'RESULT_DISAGREES';

/**
 * The result of this very job, or why it is not. It has to be whole, name the job, agree with how the program ended, and,
 * where it says that all is done, name every command as done and every output once. The files are held to their hashes by
 * the caller, who opens them.
 */
export function readResult(bytes: Uint8Array, job: BlenderJob, exitCode: number | null): { ok: true; result: BlenderResult } | { ok: false; why: ResultProblem } {
    const no = (why: ResultProblem) => ({ ok: false, why }) as const;
    const text = parseStrictJson(bytes);
    const read = text.ok ? resultSchema.safeParse(text.value) : null;
    if (!read?.success) return no('RESULT_UNREADABLE');
    const result = read.data;
    if (result.jobId !== job.jobId) return no('RESULT_OF_ANOTHER_JOB');
    if (exitCode !== EXIT_OF[result.status] || (result.error === null) !== (result.status === 'SUCCEEDED')) return no('RESULT_DISAGREES');
    if (result.status !== 'SUCCEEDED') return { ok: true, result };
    const done = result.commands.length === job.commands.length && result.commands.every((c, i) => c.id === job.commands[i]!.id && c.name === job.commands[i]!.name && c.status === 'DONE');
    const files = result.outputs.map((o) => o.file).sort().join('\n') === outputsOf(job).sort().join('\n');
    return done && files ? { ok: true, result } : no('RESULT_DISAGREES');
}
