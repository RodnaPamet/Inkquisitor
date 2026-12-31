/**
 * ONE JOB, FROM AN EMPTY FOLDER TO FILES WE HAVE LOOKED AT (Phase 14.2). The folder is new for every try: one that is
 * there already is refused, so a file of an earlier try is never taken for this one's. The inputs are copied in and
 * hashed, the job is written and read again by our own rules, and only then is anything started.
 *
 * AFTERWARDS nothing is believed for being said. The program has to have ended by itself; its result has to be this
 * job's and agree with how it ended (`readResult`); and every file has to be a plain file in `out/` with the bytes and the
 * hash that were said. Until all of that holds there is no output, and nobody has touched the project.
 *
 * A failure is a refusal with a code of ours or the runner's, and at most its first line, with what looks like a path
 * taken out.
 */
import { constants } from 'node:fs';
import { mkdir, open, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { refuse, ToolGone } from '../../channel';
import { sha256Of } from '../../command';
import type { AdapterErrorCode, Sha256 } from '../../contract';
import { ToolSlotTakenError } from '../../host/machine-lock';
import { LaunchRefusedError } from '../../launch';
import { JOB_LIMITS, readJob, readResult, RESULT_MAX_BYTES, RUNNER_EXITS, type BlenderJob, type BlenderResult, type RunnerCommand } from './job';
import { StartRefusedError, type RunnerEnd, type StartRunner } from './launch';

export interface JobInput {
    /** Its place in the job: `in/…`. */
    readonly file: string;
    readonly bytes: Uint8Array;
}
export interface JobDone {
    readonly result: BlenderResult;
    /** By their place in the job: `out/…`. */
    readonly outputs: ReadonlyMap<string, { bytes: Buffer; sha256: Sha256 }>;
}
export interface JobAsked {
    readonly folder: string;
    readonly executable: string;
    readonly inputs: readonly JobInput[];
    readonly commands: readonly RunnerCommand[];
    readonly seconds: number;
    readonly signal: AbortSignal;
}

/** The triangles a job of ours may hold. The runner prices the rest of a model by this. */
export const JOB_TRIANGLES_MAX = 1_000_000;
const OUTPUT_MAX_BYTES = 512 * 1_024 * 1_024;
const LINE_MAX = 200;

/**
 * The first line of what a program said, without anything that looks like a path. Still untrusted. A folder's name may hold
 * spaces, a person's among them, so only a closing quote ends a path that was found, and without one the line ends there.
 */
export const firstLine = (text: string): string =>
    (text.split(/[\r\n]/).find((l) => l.trim() !== '') ?? '')
        .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
        .replace(/(["'])(?:[A-Za-z]:)?[\\/][^"']*\1/g, '…')
        .replace(/(?:(?<![\p{L}\p{N}])[A-Za-z]:[\\/]|(?<![\p{L}\p{N}])[\\/]).*$/u, '…')
        .trim()
        .slice(0, LINE_MAX);

/** One plain file in a folder that was listed, at most `max` bytes; null for anything else in its place. */
async function plainFile(folder: string, name: string, max: number): Promise<Buffer | null> {
    const there = await readdir(folder, { withFileTypes: true }).catch(() => []);
    if (!there.some((e) => e.name === name && e.isFile())) return null;
    const handle = await open(path.join(folder, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch(() => null);
    if (!handle) return null;
    try {
        const about = await handle.stat();
        return about.isFile() && about.size <= max ? await handle.readFile() : null;
    } finally {
        await handle.close();
    }
}

const writeNew = async (file: string, bytes: Uint8Array): Promise<void> => {
    const handle = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
    try {
        await handle.writeFile(bytes);
    } finally {
        await handle.close();
    }
};

/** A disk or a quota that is full: what a write of the job folder says when there is no room left for it. */
const isDiskFull = (err: unknown): boolean => ['ENOSPC', 'EDQUOT'].includes((err as NodeJS.ErrnoException | null)?.code ?? '');

/** The runner's own word for what went wrong, as the contract says it. */
const CODE_OF: Readonly<Partial<Record<NonNullable<BlenderResult['error']>['code'], AdapterErrorCode>>> = { BUDGET_EXCEEDED: 'TOO_LARGE', NOTHING_IMPORTED: 'INVALID_ARGS', OPENS_OTHER_FILES: 'INVALID_ARGS', RIGGED_MODEL: 'INVALID_ARGS' };

/** Runs one job. Throws `ToolRefusal` when it did not come to a whole result, and `ToolGone` when nobody waits for it any more. */
export async function runBlenderJob(start: StartRunner, asked: JobAsked): Promise<JobDone> {
    const { folder, signal } = asked;
    const job: BlenderJob = {
        schema: 'blender-job/4',
        jobId: path.basename(folder),
        budget: { seconds: Math.min(Math.max(1, Math.ceil(asked.seconds)), JOB_LIMITS.seconds), inputBytes: JOB_LIMITS.inputBytes, triangles: JOB_TRIANGLES_MAX },
        inputs: asked.inputs.map((i) => ({ file: i.file, sha256: sha256Of(i.bytes), bytes: i.bytes.byteLength })),
        commands: [...asked.commands],
    };
    const text = Buffer.from(`${JSON.stringify(job, null, 1)}\n`);
    const held = readJob(text);
    if (!held.ok) return refuse(held.code === 'BUDGET_EXCEEDED' ? 'TOO_LARGE' : 'TOOL_ERROR', held.code);

    // Not `recursive`: that one takes a folder that is there for one it made.
    await mkdir(folder, { mode: 0o700 }).catch((err: unknown) => refuse('TOOL_ERROR', isDiskFull(err) ? 'NO_ROOM' : (err as NodeJS.ErrnoException | null)?.code === 'EEXIST' ? 'JOB_FOLDER_USED' : 'JOB_NOT_WRITTEN'));
    const privateFolder = `${folder}.home`;
    let started = false;
    let ended: RunnerEnd;
    try {
        await rm(privateFolder, { recursive: true, force: true });
        await mkdir(privateFolder, { mode: 0o700 });
        await mkdir(path.join(folder, 'in'));
        for (const i of asked.inputs) await writeNew(path.join(folder, ...i.file.split('/')), i.bytes);
        await writeNew(path.join(folder, 'job.json'), text);
        started = true;
        ended = await start(asked.executable, { jobFolder: folder, privateFolder }, { seconds: job.budget.seconds, signal });
    } catch (err) {
        if (signal.aborted) throw new ToolGone(true, 'CONNECTION_LOST');
        // The job could not be written (14.H, H7: a full disk; or a folder it may not write in, or no file left to open):
        // nothing was started, so this is a refusal, never a lost answer.
        if (!started) return refuse('TOOL_ERROR', isDiskFull(err) ? 'NO_ROOM' : 'JOB_NOT_WRITTEN');
        if (err instanceof ToolSlotTakenError) return refuse('BUSY', 'ANOTHER_PROGRAM');
        if (err instanceof StartRefusedError) return refuse('NOT_INSTALLED', 'NOT_SIGNED');
        if (err instanceof LaunchRefusedError) return refuse('NOT_INSTALLED', err.reason);
        throw err;
    } finally {
        await rm(privateFolder, { recursive: true, force: true }).catch(() => undefined);
    }
    if (signal.aborted) throw new ToolGone(true, 'CONNECTION_LOST');
    if (!ended.gone) return refuse('TOOL_ERROR', 'NOT_ENDED');
    if (ended.end !== 'EXITED') return refuse('TOOL_ERROR', ended.end);

    const said = await plainFile(folder, 'result.json', RESULT_MAX_BYTES);
    if (!said) return refuse('TOOL_ERROR', ended.exitCode === RUNNER_EXITS.PYTHON ? 'PYTHON_ERROR' : 'NO_RESULT');
    const read = readResult(said, job, ended.exitCode);
    if (!read.ok) return refuse('TOOL_ERROR', read.why);
    const { result } = read;
    if (result.error) {
        const { code, detail } = result.error;
        return refuse(CODE_OF[code] ?? 'TOOL_ERROR', detail ? `${code}: ${firstLine(detail)}` : code);
    }
    const top = await readdir(folder, { withFileTypes: true });
    const outputs = new Map<string, { bytes: Buffer; sha256: Sha256 }>();
    for (const o of result.outputs) {
        // `out` itself may be a link by now: what it leads to is nobody's output.
        const bytes = top.some((e) => e.name === 'out' && e.isDirectory()) ? await plainFile(path.join(folder, 'out'), o.file.slice('out/'.length), OUTPUT_MAX_BYTES) : null;
        if (!bytes || bytes.length !== o.bytes || sha256Of(bytes) !== o.sha256) return refuse('TOOL_ERROR', 'OUTPUT_DISAGREES');
        outputs.set(o.file, { bytes, sha256: o.sha256 });
    }
    return { result, outputs };
}
