/**
 * A JOB FOR OUR BLENDER RUNNER, AND ITS RESULT, HELD HERE (Phase 14.2, D77). The runner is another program under another
 * licence (`bridges/blender`, D80): it has the one published schema and its own checks, and these are ours, written from
 * what that schema says and sharing no line. A job is judged before it is written, a result before a word of it is used.
 *
 * WHAT NO SCHEMA SAYS, and both sides hold: no key stands twice; every file a command reads is one of the inputs; no two
 * outputs differ only in their case; an export's file has that export's ending; no id stands twice.
 *
 * Pure.
 */
import { z } from 'zod';
import { parseStrictJson } from '@/lib/game/asset/strict-json';
import { sha256Schema } from '../../contract';

export const JOB_LIMITS = { seconds: 3_600, inputBytes: 536_870_912, triangles: 5_000_000, inputs: 64, commands: 64, sheetCell: { min: 64, max: 512 }, samples: 64, jobBytes: 1_024 * 1_024 } as const;
export const RESULT_MAX_BYTES = 16 * 1_024 * 1_024;

/** What the runner may say went wrong. The first five are said before Blender sees a byte. */
export const RUNNER_CODES = ['JOB_UNREADABLE', 'JOB_TOO_LARGE', 'JOB_INVALID', 'INPUT_MISMATCH', 'PATH_REFUSED', 'BUDGET_EXCEEDED', 'OPERATOR_CANCELLED', 'OPERATOR_ERROR', 'OBJECT_NOT_FOUND', 'NOTHING_IMPORTED', 'OUTPUT_MISSING', 'INTERNAL'] as const;
export type RunnerCode = (typeof RUNNER_CODES)[number];

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
const inFile = z.string().regex(/^in\/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/);
const outFile = z.string().regex(/^out\/[A-Za-z0-9][A-Za-z0-9_-]{0,80}\.(?:glb|fbx|png)$/);
const objects = z.array(id).min(1).max(64).refine((o) => new Set(o).size === o.length).optional();
const within = (max: number) => z.number().min(0).max(max).optional();
const checkLimits = z.strictObject({ looseVertices: z.int().min(0).max(1_000_000).optional(), rotationDeg: within(180), scaleError: within(1), pivotMetres: within(1_000), floatingGapFraction: within(1) });

const command = <N extends string, P extends z.ZodType>(name: N, params: P) => z.strictObject({ id, name: z.literal(name), version: z.literal(1), params });
const commandSchema = z.discriminatedUnion('name', [
    command('scene.describe', z.strictObject({})),
    command('asset.import', z.strictObject({ file: inFile })),
    command('asset.validate', z.strictObject({ objects, limits: checkLimits })),
    command('render.sheet', z.strictObject({ objects, file: outFile, cellPixels: z.int().min(JOB_LIMITS.sheetCell.min).max(JOB_LIMITS.sheetCell.max).optional(), samples: z.int().min(1).max(JOB_LIMITS.samples).optional() })),
    command('export.gltf', z.strictObject({ objects, file: outFile })),
]);
export type RunnerCommand = z.infer<typeof commandSchema>;

const jobSchema = z.strictObject({
    schema: z.literal('blender-job/1'),
    jobId: id,
    budget: z.strictObject({ seconds: z.int().min(1).max(JOB_LIMITS.seconds), inputBytes: z.int().min(1).max(JOB_LIMITS.inputBytes), triangles: z.int().min(1).max(JOB_LIMITS.triangles) }),
    inputs: z.array(z.strictObject({ file: inFile, sha256: sha256Schema, bytes: z.int().min(0).max(JOB_LIMITS.inputBytes) })).max(JOB_LIMITS.inputs),
    commands: z.array(commandSchema).min(1).max(JOB_LIMITS.commands),
});
export type BlenderJob = z.infer<typeof jobSchema>;

/** The ending of what each command reads, and of what it writes. */
const READS: Readonly<Partial<Record<RunnerCommand['name'], string>>> = { 'asset.import': '.glb' };
const WRITES: Readonly<Partial<Record<RunnerCommand['name'], string>>> = { 'render.sheet': '.png', 'export.gltf': '.glb' };
const fileOf = (c: RunnerCommand): string | null => ('file' in c.params ? c.params.file : null);
/** Names a Windows disk takes for a device, whatever stands behind them. */
const DEVICE = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;

export const outputsOf = (job: BlenderJob): string[] => job.commands.filter((c) => c.name in WRITES).map((c) => fileOf(c)!);

const once = (names: readonly string[]): boolean => new Set(names.map((n) => n.toLowerCase())).size === names.length;

/** A job from its text, or why it is none, in the runner's own words. (Of a key that stands twice the runner says JOB_INVALID.) */
export function readJob(bytes: Uint8Array): { ok: true; job: BlenderJob } | { ok: false; code: RunnerCode } {
    const no = (code: RunnerCode) => ({ ok: false, code }) as const;
    if (bytes.byteLength > JOB_LIMITS.jobBytes) return no('JOB_TOO_LARGE');
    const text = parseStrictJson(bytes);
    if (!text.ok) return no('JOB_UNREADABLE');
    const read = jobSchema.safeParse(text.value);
    if (!read.success) return no(read.error.issues.some((i) => i.path.at(-1) === 'file') ? 'PATH_REFUSED' : 'JOB_INVALID');
    const job = read.data;
    const [inputs, outputs] = [job.inputs.map((i) => i.file), outputsOf(job)];
    const unsafe = (name: string) => DEVICE.test(name) || name.endsWith('.') || name.includes('..');
    if ([...inputs, ...outputs].some((f) => unsafe(f.slice(f.indexOf('/') + 1)))) return no('PATH_REFUSED');
    if (!once(inputs) || !once(outputs) || new Set(job.commands.map((c) => c.id)).size !== job.commands.length) return no('JOB_INVALID');
    for (const c of job.commands) {
        const [reads, writes] = [READS[c.name], WRITES[c.name]];
        const ending = reads ?? writes;
        if (ending && !fileOf(c)!.endsWith(ending)) return no('JOB_INVALID');
        if (reads && !inputs.includes(fileOf(c)!)) return no('JOB_INVALID');
    }
    if (job.inputs.reduce((sum, i) => sum + i.bytes, 0) > job.budget.inputBytes) return no('BUDGET_EXCEEDED');
    return { ok: true, job };
}

const TEXT_MAX = 2_000;
const checkSchema = z.strictObject({ id, result: z.enum(['PASS', 'WARN', 'FAIL', 'NOT_APPLICABLE', 'NOT_ASSESSED']), object: id.optional(), value: z.number().nullable().optional(), limit: z.number().nullable().optional(), reason: id.optional() });
export type RunnerCheck = z.infer<typeof checkSchema>;
const resultSchema = z.strictObject({
    schema: z.literal('blender-result/1'),
    jobId: id.nullable(),
    status: z.enum(['SUCCEEDED', 'REFUSED', 'FAILED']),
    blender: z.string().max(64),
    commands: z
        .array(
            z.strictObject({
                id,
                name: z.enum(['scene.describe', 'asset.import', 'asset.validate', 'render.sheet', 'export.gltf']),
                status: z.enum(['DONE', 'FAILED']),
                seconds: z.number().min(0),
                metrics: z.record(z.string(), z.unknown()).optional(),
                checks: z.array(checkSchema).max(10_000).optional(),
                warnings: z.array(z.string().max(TEXT_MAX)).max(100).optional(),
            }),
        )
        .max(JOB_LIMITS.commands),
    outputs: z.array(z.strictObject({ file: outFile, sha256: sha256Schema, bytes: z.int().min(1) })).max(JOB_LIMITS.commands),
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
