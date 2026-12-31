/**
 * BLENDER'S SIDE OF THE CHANNEL (Phase 14.2, D77). There is no open Blender to talk to: every question that needs one
 * starts our runner on a job folder and ends with it, so what "the tool holds" is the folder the author linked.
 *
 *   A LOOK (`project.check`, `scene.describe`, `views.capture`, `asset.validate`) opens one `.glb` of the project in a
 *   Blender of its own and leaves a report or a picture in the call's folder. Nothing in the project changes.
 *   `asset.prepare` (14.4) opens a model of the game's own assets, and no file of the project, and leaves what it made in the
 *   call's folder: a look too, by what it does here. The host takes the files away before the folder goes (`AssetDesk`).
 *   `asset.export` makes the file in Blender, out of a model of the project or of an approved version of an asset, and WE put
 *   it into the project: that copy is the write, and the only one. The dry run really makes it, so that what is approved is
 *   known, and the apply puts those bytes there, or makes them again.
 *   ITS PROOF is the hash of what lies there, and then a second Blender, which opens it and counts its triangles. An FBX says
 *   when it was made, so two of one model are held against each other by the hash of what is in them (`contentSha256`). Its
 *   proof says nothing of which way it stands in an engine.
 *   `level.greybox` (14.3) builds a layout as a `.blend` and a `.glb` of ours, into the folder of that level. Its dry run
 *   opens the last `.blend` and says what would change, and builds nothing; the apply builds, and copies both in.
 *   ITS PROOF is a second Blender that opens the file that lies there, and our own reading of the GLB (`levels.ts`).
 *
 * WHAT IS OPENED was looked at first: a `.glb`, and only one whose own claims fit (`prefilter.ts`), or a `.blend`, and only
 * where we built one last (`LevelDesk`). The runner looks again, by rules of its own, and refuses a `.blend` that would open
 * another file.
 *
 * WHAT IS OURS in the project is what `ledger.ts` says we wrote. Anything else at the place of an export stops it.
 *
 * WHO HANGS UP ends the Blender that runs, and is asked about once more right before the write. One question at a time.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, open, realpath, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { prefilterGlb, type PrefilterFacts } from '@/lib/game/asset/prefilter';
import type { EngineNames } from '@/lib/game/asset/name-rules';
import { buildRefusal } from '@/lib/game/layout/check';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import { answerText, notWritten, planStillHolds, refuse, ToolGone, type ToolRequest } from '../../channel';
import { COMMANDS, type CatalogueEntry } from '../../catalogue';
import { isVersionControl } from '../../checkpoint/caches';
import { realDisk } from '../../checkpoint/files';
import { takeManifest, type Manifest } from '../../checkpoint/manifest';
import { capabilityExceeded, sha256Of } from '../../command';
import type { AdapterError, Applied, Change, Command, CommandArgs, DryRun, Installation, Observed, Output, ProjectPath, Sha256, State } from '../../contract';
import { mergeEffects } from '../../effects';
import { SCENE_OBJECTS_MAX } from '../../ink-id';
import { caseRuleOf, readProjectFile, resolveProjectPath, writeProjectFile, type CaseRule } from '../../paths';
import { extensionOf } from '../../path-text';
import { LOCAL_FOLDER } from '../../plan-file';
import { MODEL_INPUT, picturesOf, prepareJob, preparedOf, PRESET_OF, type AssetDesk, type PrepareArgs } from './assets';
import { boxGlb, CHECK_BOX } from './check-box';
import { JOB_LIMITS, type RunnerCommand } from './job';
import type { StartRunner } from './launch';
import { WrittenLedger } from './ledger';
import { differencesOf, measuredOf, planLevel, seenIn, seenInGlb, standsOf, wantedOf, type LevelDesk, type LevelPlan, type LevelToBuild, type Seen, type Stand, type Thing } from './levels';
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
    /** The layouts and what was built from them; without it no level is built, and no `.blend` opened. */
    readonly levels?: LevelDesk;
    /** The files of the game's assets; without it none is made ready. */
    readonly assets?: AssetDesk;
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
const INPUT = MODEL_INPUT;
const SCENE_INPUT = 'in/level.blend';
const FBX_INPUT = 'in/model.fbx';
/** What a thing in a level is said to stand in: its name follows. The files are named whole, in `writes`. */
const IN_SCENE = 'level.blend';
const LEVEL_OUT = { blend: 'out/level.blend', glb: 'out/level.glb', sheet: 'out/sheet.png' } as const;
/** The views the runner's sheet has. */
const SHEET_VIEWS: readonly string[] = ['FRONT', 'RIGHT', 'BACK', 'THREE_QUARTER'];

type ExportArgs = CommandArgs['asset.export'];
type LevelArgs = CommandArgs['level.greybox'];
interface Product {
    bytes: Buffer;
    sha256: Sha256;
    triangles: number;
    /** Of an FBX: the same for the same model at any hour. */
    content: string | null;
    warnings: string[];
}
interface Planned {
    to: ProjectPath;
    product: Product;
    /** What lies at the place now. */
    there: Sha256 | null;
    change: Change | null;
}
/** A level as it is to be built, and what lies where it goes. */
interface PlannedLevel {
    level: LevelToBuild;
    wanted: Thing[];
    plan: LevelPlan;
    blend: Lying;
    glb: Lying;
    /** The bytes of the last build, when it is the one to work on. */
    earlier: Buffer | null;
    /** Everything that would be done: the things, and the files where that is more. */
    changes: Change[];
}
/** A place for a file of ours, and what is there now. */
interface Lying {
    path: ProjectPath;
    there: { bytes: Buffer; sha256: Sha256 } | null;
    ours: boolean;
}
/** One question: who asked, and until when. */
interface Asked {
    readonly gaveUp: AbortSignal;
    readonly until: number;
}

const figure = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : refuse('TOOL_ERROR', 'RESULT_UNREADABLE'));
const contentOf = (v: unknown): string => (typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) ? v : refuse('TOOL_ERROR', 'RESULT_UNREADABLE'));
const readable = (seen: Seen | null): Seen => seen ?? refuse('TOOL_ERROR', 'RESULT_UNREADABLE');
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) && v.every((r) => r !== null && typeof r === 'object') ? (v as Record<string, unknown>[]) : refuse('TOOL_ERROR', 'RESULT_UNREADABLE'));
/** A file has no id of the bible's, so it gets one from its place: the same place is the same thing. */
const inkIdOf = (file: string): string => `glb${sha256Of(file.toLowerCase()).slice(0, 20)}`;

export class BlenderSide {
    private readonly instance = `blender-${randomBytes(8).toString('hex')}`;
    private readonly seenCalls = new Set<string>();
    private readonly made = new Map<string, Product>();
    /** The last scene that was described, by its bytes: a dry run is asked for three times over one file. */
    private described: { sha256: Sha256; seen: Seen } | null = null;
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
        if (request.command.id === 'level.greybox') return this.serveLevel(request, request.command.args as LevelArgs, asked);
        const planned = request.command.id === 'asset.export' ? await this.plan(request.command.args as ExportArgs, asked, request.op === 'APPLY' ? request.callId : null, request.op === 'READ_BACK') : null;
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
        this.claimsOf(read.value.bytes);
        return read.value;
    }

    /** What we put into the project, brought in again. An FBX is opened only where we wrote it, and by its hash. */
    private async bringIn(file: ProjectPath, asked: Asked): Promise<{ triangles: number; content: string | null }> {
        const isFbx = extensionOf(file) === '.fbx';
        const read = isFbx ? await readProjectFile(this.root!, file, { maxBytes: PRODUCT_MAX_BYTES }) : ({ ok: true, value: await this.model(file) } as const);
        if (!read.ok) return refuse(read.error.code, read.error.detail);
        if (isFbx && !(await this.ground!.ledger.isOurs(file, read.value.sha256))) return refuse('INVALID_ARGS', 'NOT_BUILT_HERE');
        const input = isFbx ? FBX_INPUT : INPUT;
        const { result } = await this.aside([{ file: input, bytes: read.value.bytes }], [{ id: 'import', name: 'asset.import', version: 2, params: { file: input } }], asked);
        const { triangles, contentSha256 } = result.commands[0]!.metrics ?? {};
        return { triangles: figure(triangles), content: isFbx ? contentOf(contentSha256) : null };
    }

    /** What a model says it holds, once that was held to the bounds of a job. */
    private claimsOf(bytes: Buffer): PrefilterFacts {
        const seen = prefilterGlb({ size: bytes.length, read: (at, length) => bytes.subarray(at, at + length) }, { bytes: JOB_LIMITS.inputBytes, triangles: JOB_TRIANGLES_MAX, pictureSide: PICTURE_SIDE_MAX });
        return seen.ok ? seen.facts : refuse(/TOO_/.test(seen.reason) ? 'TOO_LARGE' : 'INVALID_ARGS', seen.reason);
    }

    /** A `.blend` of the project. Only the last build of a level is ever opened. */
    private async scene(file: ProjectPath): Promise<{ bytes: Buffer; sha256: Sha256 }> {
        if (!(await this.o.levels?.isBuilt(file))) return refuse('INVALID_ARGS', 'NOT_BUILT_HERE');
        const read = await readProjectFile(this.root!, file, { maxBytes: PRODUCT_MAX_BYTES });
        return read.ok ? read.value : refuse(read.error.code, read.error.detail);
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
        const brought: RunnerCommand = { id: 'import', name: 'asset.import', version: 2, params: { file: INPUT } };

        if (c.id === 'project.check') {
            const done = await this.blender(callId, [{ file: INPUT, bytes: boxGlb(CHECK_BOX.gltf) }], [brought, { id: 'scene', name: 'scene.describe', version: 2, params: {} }], asked);
            const size = done.result.commands[1]!.metrics?.sizeMetres;
            if (!Array.isArray(size) || size.length !== 3 || size.some((v, i) => Math.abs(figure(v) - CHECK_BOX.blender[i]!) > 1e-3)) refuse('TOOL_ERROR', 'MEASURES_DISAGREE');
            await report('project.json', { tool: 'BLENDER', toolVersion: done.result.blender, metresPerUnit: 1, up: 'Z', unsaved: false }, done);
        } else if (c.id === 'scene.describe') {
            const args = c.args as CommandArgs['scene.describe'];
            const isScene = args.file !== null && extensionOf(args.file) === '.blend';
            const { bytes, sha256 } = isScene ? await this.scene(args.file!) : await this.model(args.file);
            const done = isScene
                ? await this.blender(callId, [{ file: SCENE_INPUT, bytes }], [{ id: 'scene', name: 'scene.describe', version: 2, params: { file: SCENE_INPUT } }], asked)
                : await this.blender(callId, [{ file: INPUT, bytes }], [brought, { id: 'scene', name: 'scene.describe', version: 2, params: {} }], asked);
            const metrics = done.result.commands.at(-1)!.metrics ?? {};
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
        } else if (c.id === 'asset.prepare') {
            const { content, done, models } = await this.prepare(c.args as PrepareArgs, callId, asked);
            outputs.push(...models);
            await report('prepared.json', content, done);
        } else refuse('UNSUPPORTED_COMMAND');
        return { outputs, stateSha256: (await this.state(asked)).stateSha256, truncated };
    }

    // --- An asset (14.4) ---

    private async prepare(args: PrepareArgs, callId: string, asked: Asked): Promise<{ content: object; done: JobDone; models: Output[] }> {
        const desk = this.o.assets ?? refuse('INVALID_ARGS', 'NO_ASSETS');
        const read = await desk.read({ assetVersionId: args.assetVersionId, sha256: args.sha256, pictures: picturesOf(args.steps) });
        if (!read.ok) return refuse('INVALID_ARGS', read.reason);
        // Said before anything starts: its bones and its motion are not lost by a step that never saw them.
        const claims = this.claimsOf(read.asset.model);
        if (claims.skinned || claims.moves) return refuse('INVALID_ARGS', 'RIGGED_MODEL');
        const { inputs, commands } = prepareJob(args, read.asset);
        const done = await this.blender(callId, inputs, commands, asked);
        const made = preparedOf(args, commands, done.result, done.outputs, read.asset) ?? refuse('TOOL_ERROR', 'RESULT_UNREADABLE');
        for (const [file, out] of done.outputs) if (extensionOf(file) === '.glb') this.claimsOf(out.bytes);
        desk.made(made);
        const steps = done.result.commands.map(({ name, metrics }) => ({ name, ...metrics }));
        return { content: { assetVersionId: args.assetVersionId, ...made.prepared, names: made.names, files: made.files, steps }, done, models: made.files.map((f) => ({ kind: 'MODEL', jobPath: f.jobPath, sha256: f.sha256, bytes: f.bytes })) };
    }

    // --- Changing ---

    /** What the export would put where, with the file really made. */
    private async plan(args: ExportArgs, asked: Asked, callId: string | null, readBack = false): Promise<Planned> {
        const found = await resolveProjectPath(this.root!, args.to);
        if (!found.ok) return refuse(found.error.code, found.error.detail);
        // our notes are left out of the state, so a change there could not be told from none
        if (`${args.to.toLowerCase()}/`.startsWith(`${LOCAL_FOLDER}/`)) return refuse('PATH_REFUSED', 'LOCAL');
        const product = await this.make(args, asked, callId, readBack);
        if (found.value.kind === 'MISSING') return { to: args.to, product, there: null, change: { op: 'CREATE', inkId: inkIdOf(args.to), where: args.to, fields: ['file'], editedByHand: false } };
        if (found.value.kind === 'FOLDER') return refuse('PATH_REFUSED', 'NOT_A_FILE');
        const now = await readProjectFile(this.root!, args.to, { maxBytes: PRODUCT_MAX_BYTES });
        if (!now.ok) return refuse(now.error.code, now.error.detail);
        const there = now.value.sha256;
        if (there === product.sha256) return { to: args.to, product, there, change: null };
        const ours = await this.ground!.ledger.isOurs(args.to, there);
        // Made at another hour, and the same all the same.
        if (ours && product.content !== null && (await this.bringIn(args.to, asked)).content === product.content) return { to: args.to, product, there, change: null };
        return { to: args.to, product, there, change: { op: 'UPDATE', inkId: inkIdOf(args.to), where: args.to, fields: ['file'], editedByHand: !ours } };
    }

    /** What an export is made from: a model of the project, or that of a version the author has approved. */
    private async toExport({ file, asset, engine }: ExportArgs, readBack = false): Promise<{ bytes: Buffer; sha256: Sha256; names: EngineNames | null }> {
        if (!asset) return { ...(await this.model(file)), names: null };
        const read = await (this.o.assets ?? refuse('INVALID_ARGS', 'NO_ASSETS')).read({ ...asset, pictures: [], approved: true, engine, ...(readBack ? { readBack: true as const } : {}) });
        if (!read.ok) return refuse('INVALID_ARGS', read.reason);
        const { model, names } = read.asset;
        this.claimsOf(model);
        return { bytes: model, sha256: sha256Of(model), names };
    }

    private async make(args: ExportArgs, asked: Asked, callId: string | null, readBack = false): Promise<Product> {
        const model = await this.toExport(args, readBack);
        const names = model.names ? { names: model.names } : {};
        const key = canonicalJsonStringify([args.engine, model.sha256, names]);
        const held = this.made.get(key);
        if (held) return held;
        const input = [{ file: INPUT, bytes: model.bytes }];
        const file = args.engine ? 'out/model.fbx' : 'out/model.glb';
        const commands: RunnerCommand[] = [
            { id: 'import', name: 'asset.import', version: 2, params: { file: INPUT } },
            args.engine ? { id: 'export', name: 'export.fbx', version: 1, params: { file, preset: PRESET_OF[args.engine], ...names } } : { id: 'export', name: 'export.gltf', version: 3, params: { file, ...names } },
        ];
        const done = callId ? await this.blender(callId, input, commands, asked) : await this.aside(input, commands, asked);
        const { bytes, sha256 } = done.outputs.get(file)!;
        if (bytes.length > PRODUCT_MAX_BYTES) return refuse('TOO_LARGE', 'PRODUCT');
        const { triangles, contentSha256 } = done.result.commands[1]!.metrics ?? {};
        const product = { bytes, sha256, triangles: figure(triangles), content: args.engine ? contentOf(contentSha256) : null, warnings: done.result.commands.flatMap((r) => (r.warnings ?? []).map(firstLine)) };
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

    private async apply(request: Extract<ToolRequest, { op: 'APPLY' }>, planned: Planned | null, asked: Asked): Promise<Applied> {
        const { callId } = request;
        const now = await this.mayApply(request, () => this.dryRun(request.command, planned, asked));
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
            if ((await this.bringIn(to, asked)).triangles !== product.triangles) differences = [{ op: 'UPDATE', inkId: inkIdOf(to), where: to, fields: ['triangles'], editedByHand: false }];
        }
        return { checked: 1, expected: 1, differences, stateSha256: (await this.state(asked)).stateSha256 };
    }

    // --- A grey level (14.3) ---

    private async serveLevel(request: Extract<ToolRequest, { op: 'DRY_RUN' | 'APPLY' | 'READ_BACK' }>, args: LevelArgs, asked: Asked): Promise<unknown> {
        if (request.op === 'READ_BACK') return this.readBackLevel(args, asked);
        const planned = await this.planLevel(args, asked);
        return request.op === 'DRY_RUN' ? this.dryRunLevel(planned, asked) : this.applyLevel(request, planned, asked);
    }

    private async lying(file: ProjectPath): Promise<Lying> {
        const found = await resolveProjectPath(this.root!, file);
        if (!found.ok) return refuse(found.error.code, found.error.detail);
        if (found.value.kind === 'MISSING') return { path: file, there: null, ours: false };
        if (found.value.kind === 'FOLDER') return refuse('PATH_REFUSED', 'NOT_A_FILE');
        const read = await readProjectFile(this.root!, file, { maxBytes: PRODUCT_MAX_BYTES });
        if (!read.ok) return refuse(read.error.code, read.error.detail);
        return { path: file, there: read.value, ours: await this.ground!.ledger.isOurs(file, read.value.sha256) };
    }

    /** What stands in a `.blend`, by a Blender that opens it with its scripts off. */
    private async describe({ bytes, sha256 }: { bytes: Buffer; sha256: Sha256 }, asked: Asked): Promise<Seen> {
        const done = await this.aside([{ file: SCENE_INPUT, bytes }], [{ id: 'scene', name: 'scene.describe', version: 2, params: { file: SCENE_INPUT } }], asked);
        const seen = readable(seenIn(done.result.commands[0]!.metrics?.objects));
        this.described = { sha256, seen };
        return seen;
    }

    private async levelOf(args: LevelArgs): Promise<{ level: LevelToBuild; wanted: Thing[]; blend: Lying; glb: Lying }> {
        const level = (await this.o.levels?.read(args.documentId)) ?? refuse('INVALID_ARGS', 'NO_LAYOUT');
        const no = buildRefusal(level.layout, args.buildPartly);
        if (no) refuse('INVALID_ARGS', no);
        const blend = level.last?.enginePath ?? (`${level.folder}/level.blend` as ProjectPath);
        const glb = `${blend.slice(0, -'.blend'.length)}.glb` as ProjectPath;
        return { level, wanted: wantedOf(level.layout), blend: await this.lying(blend), glb: await this.lying(glb) };
    }

    private async planLevel(args: LevelArgs, asked: Asked): Promise<PlannedLevel> {
        const { level, wanted, blend, glb } = await this.levelOf(args);
        const choices = new Map(args.handEdits.map((h) => [h.inkId, h.choice]));
        const opened = level.last ? blend.there : null;
        const seen = opened && (this.described?.sha256 === opened.sha256 ? this.described.seen : await this.describe(opened, asked));
        const receipt = level.last ? standsOf(level.last.measured) : new Map<string, Stand>();
        const proposed = new Set([...level.layout.pieces, ...level.layout.markers].filter((t) => t.proposedPin).map((t) => t.id));
        const plan = planLevel({ wanted, seen, receipt, byHand: opened !== null && !blend.ours, choices, proposed, where: IN_SCENE });

        const changes = [...plan.changes];
        const file = (at: Lying, more: { fields: string[] } | null): void => {
            const inkId = inkIdOf(at.path);
            if (!at.there) changes.push({ op: 'CREATE', inkId, where: at.path, fields: ['file'], editedByHand: false });
            else if (!at.ours) changes.push({ op: 'UPDATE', inkId, where: at.path, fields: ['file'], editedByHand: choices.get(inkId) !== 'PUT_BACK' });
            else if (more) changes.push({ op: 'UPDATE', inkId, where: at.path, ...more, editedByHand: false });
        };
        // A `.blend` nobody of us built is the author's. One we built last may hold their work: that is what `plan` is about.
        if (!opened) file(blend, null);
        // Somebody copied a thing of ours, its id with it. An id stands once, so the copy loses it and is theirs.
        else if (seen!.twice.size > 0) changes.push({ op: 'UPDATE', inkId: inkIdOf(blend.path), where: blend.path, fields: ['copies'], editedByHand: false });
        file(glb, glb.there && this.glbStands(glb.there.bytes, wanted, plan) ? null : { fields: ['places'] });
        if (plan.left.length > 0 && !changes.some((c) => c.where === glb.path)) changes.push({ op: 'UPDATE', inkId: inkIdOf(glb.path), where: glb.path, fields: ['places'], editedByHand: false });
        return { level, wanted, plan, blend, glb, earlier: opened?.bytes ?? null, changes };
    }

    /** Whether our own GLB still shows this layout: it is left behind when a write stopped between the two files. */
    private glbStands(bytes: Buffer, wanted: readonly Thing[], { staying, absent }: Pick<LevelPlan, 'staying'> & { absent: Iterable<string> }): boolean {
        const seen = seenInGlb(bytes);
        return seen !== null && differencesOf(wanted, seen, { staying, absent: new Set(absent), where: IN_SCENE }).differences.length === 0;
    }

    private async dryRunLevel({ changes, blend, glb }: PlannedLevel, asked: Asked): Promise<DryRun> {
        const { stateSha256, truncated } = await this.look({ inkIds: null, limit: SCENE_OBJECTS_MAX }, asked);
        const writes = changes.length > 0;
        return { stateSha256, effects: mergeEffects(['WRITE_FILE'], writes && (blend.there || glb.there) ? ['DESTROY'] : []), changes, writes: writes ? [blend.path, glb.path] : [], truncated };
    }

    /** What every change of a project asks last, right before anything is made. */
    private async mayApply({ command: c, capability, callId }: Extract<ToolRequest, { op: 'APPLY' }>, dryRun: () => Promise<DryRun>): Promise<DryRun> {
        if (this.seenCalls.has(callId)) refuse('CAPABILITY_REFUSED', 'CALL_USED');
        await planStillHolds(this.root!, c);
        const now = await dryRun();
        if (now.changes.some((ch) => ch.editedByHand)) refuse('EDITED_BY_HAND');
        if (now.truncated) refuse('TOO_LARGE', 'TRUNCATED');
        if (now.stateSha256 !== capability.stateSha256) refuse('STATE_CHANGED');
        const exceeded = capabilityExceeded(capability, now);
        if (exceeded) refuse(exceeded.code, exceeded.detail);
        return now;
    }

    private async applyLevel(request: Extract<ToolRequest, { op: 'APPLY' }>, planned: PlannedLevel, asked: Asked): Promise<Applied & { error?: Pick<AdapterError, 'code' | 'detail'> }> {
        const { callId } = request;
        const { level, plan, blend, glb, earlier, changes } = planned;
        const now = await this.mayApply(request, () => this.dryRunLevel(planned, asked));
        if (changes.length === 0) {
            this.seenCalls.add(callId);
            return { changes: [], wrote: [], outputs: [], stateSha256: now.stateSha256 };
        }
        const params = { layoutSha256: level.sha256, places: plan.places, release: plan.release, ...LEVEL_OUT };
        const done = earlier
            ? await this.blender(callId, [{ file: SCENE_INPUT, bytes: earlier }], [{ id: 'build', name: 'blockout.build', version: 2, params: { ...params, earlier: SCENE_INPUT } }], asked)
            : await this.blender(callId, [], [{ id: 'build', name: 'blockout.build', version: 2, params }], asked);
        const made = (name: keyof typeof LEVEL_OUT) => done.outputs.get(LEVEL_OUT[name])!;
        const files = [blend, glb].map((at) => ({ ...at, made: at === blend ? made('blend') : made('glb') }));
        if (files.some((f) => f.made.bytes.length > PRODUCT_MAX_BYTES)) refuse('TOO_LARGE', 'PRODUCT');
        const { metrics, warnings = [] } = done.result.commands[0]!;
        const report = await keep(path.join(this.jobs, callId), 'level.json', { layoutNumber: level.layout.layoutNumber, layoutSha256: level.sha256, ...metrics, warnings: warnings.map(firstLine) });
        const outputs: Output[] = [{ kind: 'PICTURE', jobPath: LEVEL_OUT.sheet as ProjectPath, sha256: made('sheet').sha256, bytes: made('sheet').bytes.length }, report];
        for (const f of files) await this.ground!.ledger.note(f.path, f.made.sha256);
        if (asked.gaveUp.aborted) throw new ToolGone(true, 'CONNECTION_LOST'); // nobody waits any more, and nothing was written

        this.seenCalls.add(callId);
        const wrote: { path: ProjectPath; sha256: Sha256 }[] = [];
        const applied = async (): Promise<Applied> => {
            const after = await this.state({ ...asked, gaveUp: new AbortController().signal }).catch(() => {
                throw new Error('written, and the project could not be read again');
            });
            return { changes, wrote, outputs, stateSha256: after.stateSha256 };
        };
        for (const f of files) {
            const written = await writeProjectFile(this.root!, f.path, f.made.bytes, { rule: { extensions: COMMANDS['level.greybox'].writes, maxBytes: PRODUCT_MAX_BYTES, text: false }, expected: f.there?.sha256 ?? null });
            if (written.ok) wrote.push({ path: f.path, sha256: written.value.sha256 });
            else if (wrote.length === 0 || written.mayHaveChanged) return notWritten(written);
            else return { ...(await applied()), error: { code: written.error.code, detail: written.error.detail } };
        }
        return applied();
    }

    /** By a Blender of its own, over the bytes that lie there: nothing of what the build said is asked. */
    private async readBackLevel(args: LevelArgs, asked: Asked): Promise<unknown> {
        const { level, wanted, blend, glb } = await this.levelOf(args);
        const left = new Set(args.handEdits.filter((h) => h.choice === 'LEAVE').map((h) => h.inkId));
        const seen = blend.there ? await this.describe(blend.there, asked) : null;
        const staying = new Set([...left, ...[...level.layout.pieces, ...level.layout.markers].filter((t) => t.proposedPin).map((t) => t.id)]);
        const absent = new Set([...left].filter((id) => !seen?.things.has(id)));
        const back = differencesOf(wanted, seen ?? { things: new Map(), twice: new Set() }, { staying, absent, where: IN_SCENE });
        const wrong = (at: Lying, field: string): void => void back.differences.push({ op: at.there ? 'UPDATE' : 'CREATE', inkId: inkIdOf(at.path), where: at.path, fields: [field], editedByHand: false });
        if (!blend.there) wrong(blend, 'file');
        if (!glb.there || !glb.ours) wrong(glb, 'file');
        else if (!this.glbStands(glb.there.bytes, wanted, { staying, absent })) wrong(glb, 'places');
        if (seen) {
            const last = level.last?.measured ?? {};
            const kept = Object.fromEntries([...absent].flatMap((id) => (last[id] ? [[id, last[id]]] : [])));
            this.o.levels!.built({
                documentId: args.documentId,
                enginePath: blend.path,
                // What was taken out by hand keeps the place it had, so that the next build asks about it again.
                measured: { ...measuredOf(seen.things, wanted.map((w) => w.inkId)), ...kept },
                left: [...left].filter((id) => seen.things.has(id)),
                comparedWith: level.last?.id ?? null,
            });
        }
        return { ...back, stateSha256: (await this.state(asked)).stateSha256 };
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
