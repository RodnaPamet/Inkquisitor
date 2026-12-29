/**
 * MAKING AN ENGINE RECORD (Phase 13.1). A write with no record is refused, and a record needs writes. So this drives an
 * adapter itself, past no approval of anybody's, and ONLY in a throwaway project it makes in a new temporary folder and
 * removes afterwards. No argument of the script, and no member here, names a project: there is no way to point it at the
 * author's.
 *
 * One command PASSES when the tool did it, our own look afterwards MATCHED, and the same plan again changed nothing. A
 * reading command passes when it answered, was not cut short, and its outputs in the job folder have the hashes it gave.
 * A command the adapter does not have yet is NOT_RUN. Anything else is a FAIL.
 *
 * A tool joins with a recorder (`RECORDERS`): 14.2 adds Blender, 15.1 Unreal, 16.2 Unity, 18.1 Maya, and 11.8 the
 * application's own checks. Node only.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CommandId } from './catalogue';
import { capabilityText, commandSha256, sha256Of } from './command';
import type { CallOptions, Capability, Command, DryRun, EditorAdapter, Installation, Output, Session, Sha256, Tool } from './contract';
import { isExactlyRead, type Effect } from './effects';
import { writePlan } from './plan-file';
import { engineRecordSchema, RECORD_FORMAT_VERSION, RECORD_ROLES, type EngineRecord, type RecordFacts, type RecordResult, type RecordRole, type RecordSystem } from './records';

export interface RecordCase {
    /** The command with its arguments. The runner writes the plan. */
    readonly command: Command;
    readonly effects: readonly Effect[];
    /** A look at the outputs of its own, such as a picture that is not one colour. */
    readonly outputsHold?: (files: readonly { output: Output; bytes: Buffer }[]) => boolean | Promise<boolean>;
}

export interface Recorder {
    readonly tool: Tool;
    /** Fills the empty folder with a new project of the tool's. */
    makeProject(folder: string): Promise<void>;
    /** The adapter, for this project alone. */
    makeAdapter(at: { projectRoot: string; jobsRoot: string; verifyMac: (cap: Capability) => boolean }): EditorAdapter | Promise<EditorAdapter>;
    /** In order: a later case may build on an earlier one. */
    readonly cases: readonly RecordCase[];
}

/** The recorders there are. Filled as each tool's adapter lands. */
export const RECORDERS: Partial<Record<Tool, () => Promise<Recorder>>> = {
    BLENDER: async () => (await import('./adapters/blender/recorder')).blenderRecorder,
};

/** Who brings the recorder of a tool that has none. */
export const RECORDER_COMES_WITH: Readonly<Record<Tool | 'desktop', string>> = { BLENDER: '14.2', UNREAL: '15.1', UNITY: '16.2', MAYA: '18.1', desktop: '11.8' };

export interface RecordRun {
    readonly installation: Installation;
    readonly results: ReadonlyMap<string, RecordResult>;
    readonly pictures: readonly { name: string; sha256: Sha256 }[];
    /** Where the outputs are kept, so that the person can look at the pictures. */
    readonly jobsRoot: string;
}

/** A command with two cases is as good as its worse one. */
const WORST_FIRST: readonly RecordResult[] = ['FAIL', 'NOT_RUN', 'PASS'];

/** Runs every case of a recorder in a project made for it. Null when there is no tool to run, or the person stopped it: a case that was cut off says nothing of the tool. */
export async function runRecorder(recorder: Recorder, installationOf: (found: readonly Installation[]) => Installation | null, o: { signal: AbortSignal; deadlineMs: number }): Promise<RecordRun | null> {
    const throwaway = await realpath(await mkdtemp(path.join(os.tmpdir(), 'inkquisitor-record-project-')));
    const jobsRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'inkquisitor-record-jobs-')));
    const key = randomBytes(32);
    let ran = false;
    const macOf = (cap: Omit<Capability, 'mac'>) => createHmac('sha256', key).update(capabilityText(cap)).digest();
    try {
        await recorder.makeProject(throwaway);
        const adapter = await recorder.makeAdapter({
            projectRoot: throwaway,
            jobsRoot,
            verifyMac: (cap) => {
                const given = Buffer.from(cap.mac, 'hex');
                const wanted = macOf(cap);
                return given.length === wanted.length && timingSafeEqual(given, wanted);
            },
        });
        const installation = installationOf(await adapter.discover(o.signal));
        if (!installation) return null;
        const call = (): CallOptions => ({ callId: `rec-${randomBytes(12).toString('hex')}`, deadlineMs: o.deadlineMs, signal: o.signal });
        const results = new Map<string, RecordResult>();
        const pictures: { name: string; sha256: Sha256 }[] = [];
        const kept = async (callId: string, outputs: readonly Output[]) => {
            const files: { output: Output; bytes: Buffer }[] = [];
            for (const output of outputs) {
                const bytes = await readFile(path.join(jobsRoot, callId, output.jobPath));
                if (sha256Of(bytes) !== output.sha256) return null;
                files.push({ output, bytes });
            }
            return files;
        };
        const connected = await adapter.connect({ installation, projectRoot: throwaway }, call());
        for (const c of recorder.cases) {
            if (o.signal.aborted) break;
            const { id } = c.command;
            const at = connected.ok ? await runCase({ adapter, session: connected.value, projectRoot: throwaway, call, sign: (cap) => ({ ...cap, mac: macOf(cap).toString('hex') }), kept }, c).catch(() => ({ result: 'FAIL' as const, files: [] })) : { result: 'FAIL' as const, files: [] };
            const so = results.get(id);
            results.set(id, so && WORST_FIRST.indexOf(so) < WORST_FIRST.indexOf(at.result) ? so : at.result);
            for (const f of at.files) if (f.output.kind === 'PICTURE') pictures.push({ name: `${id}-${pictures.length + 1}.png`, sha256: f.output.sha256 });
        }
        if (connected.ok) await connected.value.close();
        if (o.signal.aborted) return null;
        ran = true;
        return { installation, results, pictures, jobsRoot };
    } finally {
        if (!ran) await rm(jobsRoot, { recursive: true, force: true });
        await rm(throwaway, { recursive: true, force: true });
    }
}

interface CaseTools {
    adapter: EditorAdapter;
    session: Session;
    projectRoot: string;
    call: () => CallOptions;
    sign: (cap: Omit<Capability, 'mac'>) => Capability;
    kept: (callId: string, outputs: readonly Output[]) => Promise<{ output: Output; bytes: Buffer }[] | null>;
}
type CaseEnd = { result: RecordResult; files: readonly { output: Output; bytes: Buffer }[] };

async function runCase(t: CaseTools, c: RecordCase): Promise<CaseEnd> {
    const fail: CaseEnd = { result: 'FAIL', files: [] };
    const ended = async (callId: string, outputs: readonly Output[], needsOutput: boolean): Promise<CaseEnd> => {
        const files = await t.kept(callId, outputs);
        if (!files || (needsOutput && files.length === 0)) return fail;
        return { result: (await c.outputsHold?.(files)) === false ? 'FAIL' : 'PASS', files };
    };
    if (isExactlyRead(c.effects)) {
        const o = t.call();
        const seen = await t.adapter.observe(t.session, c.command, o);
        if (!seen.ok) return seen.error.code === 'UNSUPPORTED_COMMAND' ? { result: 'NOT_RUN', files: [] } : fail;
        return seen.value.truncated ? fail : ended(o.callId, seen.value.outputs, true);
    }
    const planned = await writePlan(t.projectRoot, c.command);
    if (!planned.ok) return fail;
    const command = planned.value;
    const apply = async (dry: DryRun) => {
        const o = t.call();
        const cap = t.sign({
            callId: o.callId,
            instanceId: t.session.instanceId,
            commandSha256: commandSha256(command),
            stateSha256: dry.stateSha256,
            checkpointId: 'throwaway', // the whole project is thrown away
            effects: dry.effects,
            writes: dry.writes,
            expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
        });
        return { o, outcome: await t.adapter.apply(t.session, command, cap, o) };
    };
    const first = await t.adapter.dryRun(t.session, command, t.call());
    if (!first.ok) return first.error.code === 'UNSUPPORTED_COMMAND' ? { result: 'NOT_RUN', files: [] } : fail;
    const done = await apply(first.value);
    if (done.outcome.outcome !== 'EXECUTED') return fail;
    const back = await t.adapter.readBack(t.session, command, t.call());
    if (!back.ok || back.value.verdict !== 'MATCHED') return fail;
    const again = await t.adapter.dryRun(t.session, command, t.call());
    if (!again.ok || again.value.changes.length > 0) return fail;
    return ended(done.o.callId, done.outcome.value.outputs, false);
}

/** A run as a record, or null when a hash it needs cannot be worked out: there is no bridge folder, or a command is not the catalogue's. */
export function recordOf(run: Pick<RecordRun, 'installation' | 'results' | 'pictures'>, about: { os: RecordSystem; release: string; date: string; role: RecordRole }, facts: Pick<RecordFacts, 'bridgeSha256' | 'contractSha256'>): EngineRecord | null {
    const { tool, toolVersion } = run.installation;
    const commands = Object.fromEntries([...run.results].map(([id, result]) => [id, { result, contractSha256: facts.contractSha256(id as CommandId) }]));
    const parsed = engineRecordSchema.safeParse({
        formatVersion: RECORD_FORMAT_VERSION,
        tool,
        version: toolVersion,
        os: { ...about.os, release: about.release },
        date: about.date,
        role: about.role,
        bridgeSha256: facts.bridgeSha256(tool),
        pictures: run.pictures,
        commands,
    });
    return parsed.success ? parsed.data : null;
}

export type RecordArgs = { ok: true; tool: Tool | 'desktop'; role: RecordRole; version: string | null } | { ok: false; why: string };

const TOOL_NAMES: Readonly<Record<string, Tool | 'desktop'>> = { blender: 'BLENDER', maya: 'MAYA', unity: 'UNITY', unreal: 'UNREAL', desktop: 'desktop' };

/** The script's arguments: `--tool`, `--role` and, with two versions installed, `--version`. Nothing else, and nothing that names a folder. */
export function readRecordArgs(argv: readonly string[]): RecordArgs {
    const given = new Map<string, string>();
    for (let i = 0; i < argv.length; i += 2) {
        const [name, value] = [argv[i], argv[i + 1]];
        if (!['--tool', '--role', '--version'].includes(name)) return { ok: false, why: 'The script takes --tool, --role and --version. It makes its own project and works in no other.' };
        if (value === undefined || given.has(name)) return { ok: false, why: `${name} takes one value, once.` };
        given.set(name, value);
    }
    const tool = Object.hasOwn(TOOL_NAMES, given.get('--tool') ?? '') ? TOOL_NAMES[given.get('--tool')!] : undefined;
    if (!tool) return { ok: false, why: `--tool is one of ${Object.keys(TOOL_NAMES).join(', ')}.` };
    const role = RECORD_ROLES.find((r) => r === given.get('--role'));
    if (!role) return { ok: false, why: `--role is one of ${RECORD_ROLES.join(', ')}: a role, never a name.` };
    return { ok: true, tool, role, version: given.get('--version') ?? null };
}
