/**
 * BLENDER'S SIDE OF THE CHANNEL (Phase 14.2, D77). There is no open Blender to talk to: every question that needs one
 * starts our runner on a job folder and ends with it, so what "the tool holds" is the folder the author linked.
 *
 *   A LOOK (`project.check`, `scene.describe`, `views.capture`, `asset.validate`) opens one `.glb` of the project in a
 *   Blender of its own and leaves a report or a picture in the call's folder. Nothing in the project changes.
 *   `asset.export` makes the file in Blender and WE put it into the project: that copy is the write, and the only one. The
 *   dry run really makes it, so that what is approved is known, and the apply puts those bytes there, or makes them again.
 *   ITS PROOF is the hash of what lies there, and then a second Blender, which opens it and counts its triangles.
 *
 * WHAT IS OPENED was looked at first: only a `.glb`, and only one whose own claims fit (`prefilter.ts`). The runner looks
 * again, by rules of its own.
 *
 * WHAT IS OURS in the project is what `ledger.ts` says we wrote. Anything else at the place of an export stops it.
 *
 * WHO HANGS UP ends the Blender that runs, and is asked about once more right before the write. One question at a time.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, open, realpath, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { prefilterGlb } from '@/lib/game/asset/prefilter';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import { answerText, notWritten, planStillHolds, refuse, ToolGone, type ToolRequest } from '../../channel';
import { COMMANDS, type CatalogueEntry } from '../../catalogue';
import { isVersionControl } from '../../checkpoint/caches';
import { realDisk } from '../../checkpoint/files';
import { takeManifest, type Manifest } from '../../checkpoint/manifest';
import { capabilityExceeded, sha256Of } from '../../command';
import type { Applied, Change, Command, CommandArgs, DryRun, Installation, Observed, Output, ProjectPath, Sha256, State } from '../../contract';
import { mergeEffects } from '../../effects';
import { SCENE_OBJECTS_MAX } from '../../ink-id';
import { caseRuleOf, readProjectFile, resolveProjectPath, writeProjectFile, type CaseRule } from '../../paths';
import { extensionOf } from '../../path-text';
import { LOCAL_FOLDER } from '../../plan-file';
import { boxGlb, CHECK_BOX } from './check-box';
import { JOB_LIMITS, type RunnerCommand } from './job';
import type { StartRunner } from './launch';
import { WrittenLedger } from './ledger';
import { firstLine, JOB_TRIANGLES_MAX, runBlenderJob, type JobDone } from './run-job';
import { isThatVersion } from './version';

export interface BlenderSideOptions {
    readonly projectRoot: string;
    /** Each call gets a folder of its own here. */
    readonly jobsRoot: string;
    /** Where what we wrote is remembered: ours, and outside the project. */
    readonly dataFolder: string;
    /** The folder of `runner.py`. */
    readonly runner: string;
    readonly start: StartRunner;
    /** Whether a program can be shut in here at all (Linux). */
    readonly canStart: () => boolean;
    /** A test's: how many of our files a look can show. */
    readonly shownMax?: number;
}

/** What a file of ours in the project may weigh: the most `writeProjectFile` holds against its hash. */
const PRODUCT_MAX_BYTES = 256 * 1_024 * 1_024;
/** What is kept of the files made so far, so that an approved one is not made again. */
const KEPT_MAX_BYTES = 512 * 1_024 * 1_024;
const PICTURE_SIDE_MAX = 16_384;
/** Blender's own time is up before the caller stops waiting. */
const MARGIN_MS = 2_000;
const INPUT = 'in/model.glb';
/** The views the runner's sheet has. */
const SHEET_VIEWS: readonly string[] = ['FRONT', 'RIGHT', 'BACK', 'THREE_QUARTER'];

type ExportArgs = CommandArgs['asset.export'];
interface Product {
    bytes: Buffer;
    sha256: Sha256;
    triangles: number;
    warnings: string[];
}
interface Planned {
    to: ProjectPath;
    product: Product;
    /** What lies at the place now. */
    there: Sha256 | null;
    change: Change | null;
}
/** One question: who asked, and until when. */
interface Asked {
    readonly gaveUp: AbortSignal;
    readonly until: number;
}

const figure = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : refuse('TOOL_ERROR', 'RESULT_UNREADABLE'));
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) && v.every((r) => r !== null && typeof r === 'object') ? (v as Record<string, unknown>[]) : refuse('TOOL_ERROR', 'RESULT_UNREADABLE'));
/** A file has no id of the bible's, so it gets one from its place: the same place is the same thing. */
const inkIdOf = (file: string): string => `glb${sha256Of(file.toLowerCase()).slice(0, 20)}`;

export class BlenderSide {
    private readonly instance = `blender-${randomBytes(8).toString('hex')}`;
    private readonly seenCalls = new Set<string>();
    private readonly made = new Map<string, Product>();
    private installation: Installation | null = null;
    private root: string | null = null;
    /** Where the job folders really are: the sandbox opens no folder through a link. */
    private jobs = '';
    private ground: { ledger: WrittenLedger; caseRule: CaseRule } | null = null;
    private last: Manifest | null = null;
    private turn: Promise<unknown> = Promise.resolve();

    constructor(private readonly o: BlenderSideOptions) {}

    send(request: ToolRequest, gaveUp: AbortSignal, timeMaxMs: number): Promise<string> {
        const asked = { gaveUp, until: Date.now() + timeMaxMs };
        const answer = this.turn.then(() => {
            if (gaveUp.aborted) throw new ToolGone(false, 'CONNECTION_LOST');
            return answerText(() => this.serve(request, asked));
        });
        this.turn = answer.catch(() => undefined);
        return answer;
    }

    private async serve(request: ToolRequest, asked: Asked): Promise<unknown> {
        if (request.op === 'CONNECT') return this.connect(request);
        if (request.instance !== this.instance || !this.root) refuse('NOT_CONNECTED', 'RESTARTED');
        if (request.op === 'READ') return this.look(request, asked);
        // No Blender of ours keeps a file open, so there is nothing to let go of and nothing to load again.
        if (request.op === 'RELEASE' || request.op === 'RELOAD') return this.look({ inkIds: null, limit: SCENE_OBJECTS_MAX }, asked);
        if (request.op === 'OBSERVE') return this.observe(request.command, request.callId, asked);
        const planned = request.command.id === 'asset.export' ? await this.plan(request.command.args as ExportArgs, asked, request.op === 'APPLY' ? request.callId : null) : null;
        if (request.op === 'DRY_RUN') return this.dryRun(request.command, planned, asked);
        if (request.op === 'READ_BACK') return this.readBack(planned, asked);
        return this.apply(request, planned, asked);
    }

    private async connect({ projectRoot, installation }: { projectRoot: string; installation: Installation }): Promise<{ instanceId: string }> {
        const [given, ours] = await Promise.all([realpath(projectRoot).catch(() => null), realpath(this.o.projectRoot).catch(() => null)]);
        if (!ours || given !== ours) return refuse('PROJECT_MISMATCH');
        if (!(await stat(path.join(this.o.runner, 'runner.py')).then((s) => s.isFile(), () => false))) refuse('BRIDGE_MISSING');
        if (!this.o.canStart()) refuse('NOT_INSTALLED', 'NO_SANDBOX');
        this.installation = installation;
        this.root = ours;
        this.jobs = await realpath(this.o.jobsRoot);
        this.ground = { ledger: new WrittenLedger(this.o.dataFolder, ours), caseRule: await caseRuleOf(ours) };
        return { instanceId: this.instance };
    }

    // --- One Blender ---

    private async blender(folder: string, files: readonly { file: string; bytes: Uint8Array }[], commands: readonly RunnerCommand[], asked: Asked): Promise<JobDone> {
        const { executable, toolVersion } = this.installation!;
        const seconds = Math.floor((asked.until - Date.now() - MARGIN_MS) / 1_000);
        const done = await runBlenderJob(this.o.start, { folder: path.join(this.jobs, folder), executable, inputs: files, commands, seconds, signal: asked.gaveUp });
        // What ran is what was found: an update in between is another version, and nobody has looked at that one.
        return isThatVersion(toolVersion, done.result.blender) ? done : refuse('VERSION_UNSUPPORTED', 'CHANGED');
    }

    /** A job whose folder nobody reads afterwards. */
    private async aside(files: readonly { file: string; bytes: Uint8Array }[], commands: readonly RunnerCommand[], asked: Asked): Promise<JobDone> {
        const folder = `own-${randomBytes(12).toString('hex')}`;
        try {
            return await this.blender(folder, files, commands, asked);
        } finally {
            await rm(path.join(this.jobs, folder), { recursive: true, force: true }).catch(() => undefined);
        }
    }

    /** A model of the project, once its own claims were held to the bounds. */
    private async model(file: string | null): Promise<{ bytes: Buffer; sha256: Sha256 }> {
        if (file === null) return refuse('INVALID_ARGS', 'NO_OPEN_SCENE');
        if (extensionOf(file) !== '.glb') return refuse('INVALID_ARGS', 'FORMAT');
        const read = await readProjectFile(this.root!, file, { maxBytes: JOB_LIMITS.inputBytes });
        if (!read.ok) return refuse(read.error.code, read.error.detail);
        const { bytes } = read.value;
        const seen = prefilterGlb({ size: bytes.length, read: (at, length) => bytes.subarray(at, at + length) }, { bytes: JOB_LIMITS.inputBytes, triangles: JOB_TRIANGLES_MAX, pictureSide: PICTURE_SIDE_MAX });
        if (!seen.ok) return refuse(/TOO_/.test(seen.reason) ? 'TOO_LARGE' : 'INVALID_ARGS', seen.reason);
        return read.value;
    }

    // --- Looking ---

    /** Over every file of the project but our own notes, and nothing of version control, not even that it is there; and those of ours among them. */
    private async state(asked: Asked): Promise<{ stateSha256: Sha256; objects: State['objects'] }> {
        const { ledger, caseRule } = this.ground!;
        const taken = await takeManifest({ root: this.root!, tool: 'BLENDER', caseRule, disk: realDisk, signal: asked.gaveUp, previous: this.last });
        if (!taken.ok) {
            if (taken.why === 'ABORTED') throw new ToolGone(true, 'CONNECTION_LOST');
            if (taken.why === 'PROJECT_MISSING') return refuse('PROJECT_MISMATCH');
            return refuse(taken.why === 'MOVING' ? 'BUSY' : taken.why === 'TOO_MANY_FILES' ? 'TOO_LARGE' : 'TOOL_ERROR', taken.why);
        }
        const { manifest } = taken.value;
        this.last = manifest;
        const entries = [...manifest.values()].filter((e) => !isVersionControl(e.path, caseRule)).map((e) => `${e.kind} ${e.path} ${e.kind === 'FILE' ? e.sha256 : e.kind === 'LINK' ? e.target : ''}`);
        const objects: State['objects'][number][] = [];
        for (const file of await ledger.paths()) {
            const there = manifest.get(file);
            if (there?.kind === 'FILE') objects.push({ inkId: inkIdOf(file), name: path.posix.basename(file).slice(0, 256), kind: 'GLB', where: file, editedByHand: !(await ledger.isOurs(file, there.sha256)) });
        }
        return { stateSha256: sha256Of(canonicalJsonStringify(entries)), objects };
    }

    private async look(q: { inkIds: readonly string[] | null; limit: number }, asked: Asked): Promise<State> {
        const { stateSha256, objects } = await this.state(asked);
        const wanted = objects.filter((o) => q.inkIds === null || q.inkIds.includes(o.inkId!));
        const most = Math.min(q.limit, this.o.shownMax ?? SCENE_OBJECTS_MAX);
        return { stateSha256, unsaved: false, busy: 'NO', objects: wanted.slice(0, most), truncated: wanted.length > most };
    }

    private async observe(c: Command, callId: string, asked: Asked): Promise<Observed> {
        const outputs: Output[] = [];
        let truncated = false;
        const report = async (name: string, content: object, done: JobDone) => {
            const warnings = done.result.commands.flatMap((r) => (r.warnings ?? []).map(firstLine));
            outputs.push(await keep(path.join(this.jobs, callId), name, { ...content, warnings }));
        };
        const brought: RunnerCommand = { id: 'import', name: 'asset.import', version: 1, params: { file: INPUT } };

        if (c.id === 'project.check') {
            const done = await this.blender(callId, [{ file: INPUT, bytes: boxGlb(CHECK_BOX.gltf) }], [brought, { id: 'scene', name: 'scene.describe', version: 1, params: {} }], asked);
            const size = done.result.commands[1]!.metrics?.sizeMetres;
            if (!Array.isArray(size) || size.length !== 3 || size.some((v, i) => Math.abs(figure(v) - CHECK_BOX.blender[i]!) > 1e-3)) refuse('TOOL_ERROR', 'MEASURES_DISAGREE');
            await report('project.json', { tool: 'BLENDER', toolVersion: done.result.blender, metresPerUnit: 1, up: 'Z', unsaved: false }, done);
        } else if (c.id === 'scene.describe') {
            const args = c.args as CommandArgs['scene.describe'];
            const { bytes, sha256 } = await this.model(args.file);
            const done = await this.blender(callId, [{ file: INPUT, bytes }], [brought, { id: 'scene', name: 'scene.describe', version: 1, params: {} }], asked);
            const metrics = done.result.commands[1]!.metrics ?? {};
            const all = rows(metrics.objects);
            const nameOf = new Map(all.map((o) => [o.id, o.name]));
            const wanted = all.filter((o) => args.inkIds === null || args.inkIds.includes(String(o.inkId)));
            truncated = wanted.length > args.limit;
            await report('scene.json', { file: args.file, sha256, sizeMetres: metrics.sizeMetres, triangles: metrics.triangles, objects: wanted.slice(0, args.limit).map((o) => ({ ...o, parent: nameOf.get(o.parent) ?? null })), truncated }, done);
        } else if (c.id === 'views.capture') {
            const args = c.args as CommandArgs['views.capture'];
            const missing = args.views.find((v) => !SHEET_VIEWS.includes(v));
            if (missing) refuse('INVALID_ARGS', `VIEW_NOT_MADE_${missing}`);
            if (args.width !== args.height || args.width > JOB_LIMITS.sheetCell.max) refuse('INVALID_ARGS', 'PICTURE_SIZE');
            const { bytes } = await this.model(args.file);
            const done = await this.blender(callId, [{ file: INPUT, bytes }], [brought, { id: 'sheet', name: 'render.sheet', version: 1, params: { file: 'out/sheet.png', cellPixels: args.width } }], asked);
            const sheet = done.outputs.get('out/sheet.png')!;
            outputs.push({ kind: 'PICTURE', jobPath: 'out/sheet.png' as ProjectPath, sha256: sheet.sha256, bytes: sheet.bytes.length });
        } else if (c.id === 'asset.validate') {
            const { file } = c.args as CommandArgs['asset.validate'];
            const { bytes, sha256 } = await this.model(file);
            const done = await this.blender(callId, [{ file: INPUT, bytes }], [brought, { id: 'checks', name: 'asset.validate', version: 1, params: { limits: {} } }], asked);
            const nameOf = new Map(rows(done.result.commands[0]!.metrics?.objects).map((o) => [o.id, o.name]));
            const { checks, metrics } = done.result.commands[1]!;
            if (!checks?.length) refuse('TOOL_ERROR', 'NO_CHECKS');
            await report('asset.json', { file, sha256, bytes: bytes.length, triangles: metrics?.triangles, checks: checks!.map(({ object, ...k }) => ({ ...k, object: object === undefined ? null : (nameOf.get(object) ?? null) })) }, done);
        } else refuse('UNSUPPORTED_COMMAND');
        return { outputs, stateSha256: (await this.state(asked)).stateSha256, truncated };
    }

    // --- Changing ---

    /** What the export would put where, with the file really made. */
    private async plan(args: ExportArgs, asked: Asked, callId: string | null): Promise<Planned> {
        const found = await resolveProjectPath(this.root!, args.to);
        if (!found.ok) return refuse(found.error.code, found.error.detail);
        // our notes are left out of the state, so a change there could not be told from none
        if (`${args.to.toLowerCase()}/`.startsWith(`${LOCAL_FOLDER}/`)) return refuse('PATH_REFUSED', 'LOCAL');
        const product = await this.make(args, asked, callId);
        if (found.value.kind === 'MISSING') return { to: args.to, product, there: null, change: { op: 'CREATE', inkId: inkIdOf(args.to), where: args.to, fields: ['file'], editedByHand: false } };
        if (found.value.kind === 'FOLDER') return refuse('PATH_REFUSED', 'NOT_A_FILE');
        const now = await readProjectFile(this.root!, args.to, { maxBytes: PRODUCT_MAX_BYTES });
        if (!now.ok) return refuse(now.error.code, now.error.detail);
        const there = now.value.sha256;
        if (there === product.sha256) return { to: args.to, product, there, change: null };
        const ours = await this.ground!.ledger.isOurs(args.to, there);
        return { to: args.to, product, there, change: { op: 'UPDATE', inkId: inkIdOf(args.to), where: args.to, fields: ['file'], editedByHand: !ours } };
    }

    private async make(args: ExportArgs, asked: Asked, callId: string | null): Promise<Product> {
        const model = await this.model(args.file);
        const key = `${args.format} ${model.sha256}`;
        const held = this.made.get(key);
        if (held) return held;
        const input = [{ file: INPUT, bytes: model.bytes }];
        const commands: RunnerCommand[] = [
            { id: 'import', name: 'asset.import', version: 1, params: { file: INPUT } },
            { id: 'export', name: 'export.gltf', version: 1, params: { file: 'out/model.glb' } },
        ];
        const done = callId ? await this.blender(callId, input, commands, asked) : await this.aside(input, commands, asked);
        const { bytes, sha256 } = done.outputs.get('out/model.glb')!;
        if (bytes.length > PRODUCT_MAX_BYTES) return refuse('TOO_LARGE', 'PRODUCT');
        const product = { bytes, sha256, triangles: figure(done.result.commands[1]!.metrics?.triangles), warnings: done.result.commands.flatMap((r) => (r.warnings ?? []).map(firstLine)) };
        this.made.set(key, product);
        for (const oldest of this.made.keys()) if (oldest !== key && [...this.made.values()].reduce((n, p) => n + p.bytes.length, 0) > KEPT_MAX_BYTES) this.made.delete(oldest);
        return product;
    }

    private async dryRun(c: Command, planned: Planned | null, asked: Asked): Promise<DryRun> {
        const { stateSha256, truncated } = await this.look({ inkIds: null, limit: SCENE_OBJECTS_MAX }, asked);
        const change = planned?.change;
        return {
            stateSha256,
            effects: mergeEffects((COMMANDS[c.id] as CatalogueEntry).effectsOf('BLENDER', c.args), change && planned.there ? ['DESTROY'] : []),
            changes: change ? [change] : [],
            writes: change ? [planned.to] : [],
            truncated,
        };
    }

    private async apply({ command: c, capability, callId }: Extract<ToolRequest, { op: 'APPLY' }>, planned: Planned | null, asked: Asked): Promise<Applied> {
        if (this.seenCalls.has(callId)) refuse('CAPABILITY_REFUSED', 'CALL_USED');
        await planStillHolds(this.root!, c);
        const now = await this.dryRun(c, planned, asked);
        if (now.changes.some((ch) => ch.editedByHand)) refuse('EDITED_BY_HAND');
        if (now.truncated) refuse('TOO_LARGE', 'TRUNCATED');
        if (now.stateSha256 !== capability.stateSha256) refuse('STATE_CHANGED');
        const exceeded = capabilityExceeded(capability, now);
        if (exceeded) refuse(exceeded.code, exceeded.detail);
        if (!planned?.change) {
            this.seenCalls.add(callId);
            return { changes: [], wrote: [], outputs: [], stateSha256: now.stateSha256 };
        }
        const { to, product, there, change } = planned;
        // What Blender said while it made the file, kept before the write: afterwards nothing may fail for a report.
        const report = await keep(path.join(this.jobs, callId), 'export.json', { file: to, sha256: product.sha256, bytes: product.bytes.length, triangles: product.triangles, warnings: product.warnings });
        await this.ground!.ledger.note(to, product.sha256);
        if (asked.gaveUp.aborted) throw new ToolGone(true, 'CONNECTION_LOST'); // nobody waits any more, and nothing was written
        this.seenCalls.add(callId);
        const written = await writeProjectFile(this.root!, to, product.bytes, { rule: { extensions: COMMANDS['asset.export'].writes, maxBytes: PRODUCT_MAX_BYTES, text: false }, expected: there });
        if (!written.ok) return notWritten(written);
        // From here on the file is there, so nothing may read as a refusal.
        const after = await this.state({ ...asked, gaveUp: new AbortController().signal }).catch(() => {
            throw new Error('written, and the project could not be read again');
        });
        return { changes: [change], wrote: [{ path: to, sha256: written.value.sha256 }], outputs: [report], stateSha256: after.stateSha256 };
    }

    private async readBack(planned: Planned | null, asked: Asked): Promise<unknown> {
        if (!planned) return { checked: 0, expected: 0, differences: [], stateSha256: (await this.state(asked)).stateSha256 };
        const { to, product, change } = planned;
        let differences = change ? [change] : [];
        if (!change) {
            const { bytes } = await this.model(to);
            const second = await this.aside([{ file: INPUT, bytes }], [{ id: 'import', name: 'asset.import', version: 1, params: { file: INPUT } }], asked);
            if (figure(second.result.commands[0]!.metrics?.triangles) !== product.triangles) differences = [{ op: 'UPDATE', inkId: inkIdOf(to), where: to, fields: ['triangles'], editedByHand: false }];
        }
        return { checked: 1, expected: 1, differences, stateSha256: (await this.state(asked)).stateSha256 };
    }
}

/** A report of ours, beside what Blender left in the call's folder, under a name it has not taken. Its words are the tool's. */
async function keep(folder: string, name: string, content: object): Promise<Output> {
    const bytes = Buffer.from(`${JSON.stringify(content, null, 1)}\n`);
    await mkdir(folder, { recursive: true });
    const handle = await open(path.join(folder, name), 'wx', 0o600);
    try {
        await handle.writeFile(bytes);
    } finally {
        await handle.close();
    }
    return { kind: 'REPORT', jobPath: name as ProjectPath, sha256: sha256Of(bytes), bytes: bytes.length };
}
