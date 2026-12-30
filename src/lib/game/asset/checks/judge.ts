/**
 * WHAT THE FIGURES OF A VERSION COME TO (Phase 14.1): its files' measure against the limits (`check-limits.json`), the brief
 * and the engines it is for, as the results and the lists of the asset file. Pure: no file, no clock, no database.
 *
 *   SOURCE   of every file, before the version is CHECKED. A file that could not be read has one result that says why, and
 *            nothing else of it is guessed at. A model with no triangle is NOT ASSESSED: nothing was looked at, which is not
 *            the same as nothing being wrong (rule 6), and it holds the version back all the same
 *   READY    of each engine's own file, by that engine's profile, before an approval. A limit nobody has set, a figure the
 *            entry does not ask for and a check that does not apply to such an asset never hold a version back: the first two
 *            are said, and the third is left out. What must be true of a file and could not be found out does
 *            A FILE MADE HERE BESIDE A GLB (`beside`) is opened by nothing: its figures are that GLB's, which are measured and
 *            judged once, there. Here it passes where that GLB was read and, for an FBX, holds as many triangles as the job
 *            counted in it. Which way it stands in its engine is said to be unconfirmed (TOOL)
 *   TOOL     what only Blender or an engine can find out. It is named, so that nobody takes its silence for a pass
 *
 * A figure the ENTRY asks for (its triangles, its picture side) takes the place of the row's own.
 */
import type { AssetBrief } from '../hash';
import { CHECK_LIMITS, type CheckLimit, type CheckLimits } from '../check-limits';
import type { CheckId, CheckReason } from '../check-ids';
import { MANIFEST_ITEMS_MAX, NO_CONTENT, type AssetContent, type AssetOriginFacts, type AssetRepresentation, type CheckResult, type MadeBeside } from '../schema';
import { OWN_WORK } from '../licences';
import { ENGINE_ROLES, TARGET_PROFILES, type AssetType, type TargetProfile } from '../vocabulary';
import type { PreRead } from '../intake/pre-read';
import { notMeasured, type Bounds, type FileFacts, type Measured, type Some } from './facts';

export interface JudgedFile {
    readonly file: Pick<AssetRepresentation, 'path' | 'role' | 'format'>;
    readonly measured: Measured;
    /** It was made here beside a GLB of the same engine, and its bytes are those (14.4): it has no measure of its own. */
    readonly beside?: MadeBeside;
    /** A loose picture or a sky (14.6): what its first bytes said when the check read them again. It has no measure of a model's. */
    readonly loose?: PreRead;
}
export interface JudgeInput {
    readonly files: readonly JudgedFile[];
    readonly assetType: AssetType;
    readonly targetProfiles: readonly TargetProfile[];
    readonly budgetClass: string | null;
    readonly brief: AssetBrief;
    readonly origin: AssetOriginFacts;
    /** The author said that it is one solid thing, so that it has to be closed and has an inside (14.4). */
    readonly solid: boolean;
    /** Whether every UV of it was laid out here (`prepared` in the asset file): only then may no two parts share a place. */
    readonly unwrapped: boolean;
    /** Whether the licence asks for the maker's name. */
    readonly creditAsked: boolean;
    readonly limits?: CheckLimits;
}
export interface Judged {
    readonly checkSetVersion: number;
    readonly results: CheckResult[];
    readonly content: AssetContent;
}

type Found = number | string | null;
type Answer = Pick<CheckResult, 'verdict'> & Partial<Pick<CheckResult, 'reason' | 'found' | 'allowed' | 'about'>>;
const rounded = (n: number): number => Math.round(n * 1_000) / 1_000;
const tidy = (v: Found): Found => (typeof v === 'number' ? rounded(v) : v);
const passIf = (ok: boolean, rest: Omit<Answer, 'verdict'> = {}): Answer => ({ verdict: ok ? 'PASS' : 'FAIL', ...rest });
const notAssessed = (reason: CheckReason, rest: Omit<Answer, 'verdict' | 'reason'> = {}): Answer => ({ verdict: 'NOT_ASSESSED', reason, ...rest });
const atMost = (s: Some, allowed: number): Answer => passIf(s.count <= allowed, { found: s.count, allowed, about: s.about });
const asked = (value: string | number | null): number | null => (typeof value === 'number' && value > 0 ? value : null);

/** What nobody asked for, set or marked cannot be failed, and holds nothing back. */
const NEVER_HOLDS: readonly string[] = ['NO_LIMIT_SET', 'NOT_IN_THE_BRIEF', 'NOT_MARKED_SOLID', 'UVS_NOT_MADE_HERE'] satisfies CheckReason[];
const CHANNELS: Readonly<Record<FileFacts['textures'][number]['use'], number>> = { BASE_COLOUR: 3, NORMAL: 3, METAL_ROUGH: 3, OCCLUSION: 1, EMISSIVE: 3, OTHER: 1 };

export function judgeAsset(input: JudgeInput): Judged {
    const limits = input.limits ?? CHECK_LIMITS;
    const results: CheckResult[] = [];

    /** One check of one file: nothing when no row stands for such an asset. */
    const say = (check: CheckId, file: string | null, profile: TargetProfile | null, answer: (allowed: number | null, row: CheckLimit) => Answer | null): void => {
        const row = limits.find(check, { profile, assetType: input.assetType, budgetClass: input.budgetClass });
        const a = row && answer(row.value, row);
        if (!row || !a) return;
        const blocks = row.blocks && !(a.reason && NEVER_HOLDS.includes(a.reason));
        results.push({ check, stage: row.stage, blocks, profile, file, verdict: a.verdict, reason: a.reason ?? null, found: tidy(a.found ?? null), allowed: tidy(a.allowed ?? null), unit: row.unit, about: a.about ?? null });
    };
    const must = (check: CheckId, file: string | null, profile: TargetProfile | null, answer: (allowed: number) => Answer | null): void =>
        say(check, file, profile, (allowed) => (allowed === null ? notAssessed('NO_LIMIT_SET') : answer(allowed)));

    say('origin_recorded', null, null, () => {
        const { origin } = input;
        const lacking: CheckReason | null = origin.licence === null ? 'LICENCE_MISSING' : origin.sourceUrl === null && origin.licence !== OWN_WORK ? 'SOURCE_MISSING' : origin.author === null && input.creditAsked ? 'AUTHOR_MISSING' : null;
        return passIf(lacking === null, { reason: lacking });
    });

    /** The GLB a file was made beside, as it was measured. */
    const glbOf = (b: MadeBeside): Measured => input.files.find((x) => x.file.path === b.glb && x.file.format === 'glb')?.measured ?? notMeasured('FILE_MISSING');

    for (const { file, measured, beside, loose } of input.files) {
        const at = file.path;
        if (beside) {
            const glb = glbOf(beside);
            say('opens', at, null, () => (glb.ok ? passIf(true, { reason: 'MEASURED_AS_GLB' }) : notAssessed(glb.reason)));
            continue;
        }
        if (loose) {
            // What a picture by itself can be asked: that it is what its name says, and no larger than may be opened.
            if (loose.ok) {
                const side = Math.max(loose.picture.width, loose.picture.height);
                say('opens', at, null, () => passIf(true));
                must('picture_side', at, null, (allowed) => passIf(side <= allowed, { found: side, allowed }));
            } else if (loose.reason === 'FILE_TOO_LARGE') must('file_bytes', at, null, (allowed) => passIf(false, { reason: loose.reason, found: loose.found, allowed }));
            else if (loose.reason === 'PICTURE_TOO_LARGE') must('picture_side', at, null, (allowed) => passIf(false, { reason: loose.reason, found: loose.found, allowed }));
            else say('opens', at, null, () => passIf(false, { reason: loose.reason }));
            continue;
        }
        if (!measured.ok) {
            // A bound it passed is a failure; what could not be found out is not assessed. Both hold the version back.
            const unknown: readonly CheckReason[] = ['FORMAT_NOT_READ', 'PACKED_NOT_READ', 'TOOK_TOO_LONG', 'TOO_MUCH_MEMORY', 'CHECK_BROKE'];
            const why = { found: measured.found, about: measured.about };
            if (measured.reason === 'FILE_TOO_LARGE') must('file_bytes', at, null, (allowed) => passIf(false, { reason: measured.reason, ...why, allowed }));
            else if (measured.reason === 'TOO_MANY_TRIANGLES') must('declared_triangles', at, null, (allowed) => passIf(false, { reason: measured.reason, ...why, allowed }));
            else if (measured.reason === 'PICTURE_TOO_LARGE') must('picture_side', at, null, (allowed) => passIf(false, { reason: measured.reason, ...why, allowed }));
            else if (measured.reason === 'OUTSIDE_LINK') must('outside_links', at, null, () => passIf(false, { reason: measured.reason, ...why }));
            else say('opens', at, null, () => (unknown.includes(measured.reason) ? notAssessed(measured.reason, why) : passIf(false, { reason: measured.reason, ...why })));
            const { validator } = measured;
            if (validator) must('validator_errors', at, null, (allowed) => passIf(validator.errors <= allowed, { found: validator.errors, allowed, about: validator.code }));
            continue;
        }
        const { facts: f, validator } = measured;
        say('opens', at, null, () => passIf(true));
        must('outside_links', at, null, (allowed) => passIf(true, { found: 0, allowed }));
        must('validator_errors', at, null, (allowed) => passIf(validator.errors <= allowed, { found: validator.errors, allowed, about: validator.code }));
        must('has_triangles', at, null, (allowed) => (f.triangles < allowed ? notAssessed('NOTHING_IN_IT', { found: f.triangles, allowed }) : passIf(true, { found: f.triangles, allowed })));
        must('finite_numbers', at, null, (allowed) => atMost(f.notFinite, allowed));
        must('names_unique', at, null, (allowed) => atMost(f.sameNames, allowed));
        must('pictures_open', at, null, (allowed) => atMost(f.picturesNotOpen, allowed));
        if (f.triangles > 0) must('zero_size_triangles', at, null, (allowed) => passIf((100 * f.zeroSize) / f.triangles <= allowed, { found: (100 * f.zeroSize) / f.triangles, allowed }));
        // Said only when it is so: that everything is listed is no news.
        must('parts_listed', at, null, (allowed) => (f.parts > allowed ? passIf(false, { found: f.parts, allowed }) : null));
    }
    // Each file may be under the bound, and their one list over it.
    const facts = input.files.flatMap(({ measured }) => (measured.ok ? [measured.facts] : []));
    const listed = Math.max(0, ...([(f) => f.meshes, (f) => f.collision, (f) => f.materials, (f) => f.textures] satisfies Array<(f: FileFacts) => readonly unknown[]>).map((of) => facts.reduce((n, f) => n + of(f).length, 0)));
    must('parts_listed', null, null, (allowed) => (listed > allowed && facts.every((f) => f.parts <= allowed) ? passIf(false, { found: listed, allowed }) : null));

    for (const profile of input.targetProfiles) {
        const role = ENGINE_ROLES[TARGET_PROFILES[profile]];
        const own = input.files.filter((x) => x.file.role === role);
        const read: Array<{ path: string; f: FileFacts }> = [];
        for (const { file, measured, beside } of own) {
            if (beside) say('figures_of_glb', file.path, profile, () => besideAnswer(beside, glbOf(beside)));
            else if (measured.ok && measured.facts.triangles > 0) read.push({ path: file.path, f: measured.facts });
            // A file that could not be read is not ready by having nothing said of it.
            else say('normals', file.path, profile, () => notAssessed(measured.ok ? 'NOTHING_IN_IT' : measured.reason));
        }
        for (const { path, f } of read) judgeForEngine(path, f, profile);
        if (read.length > 0) judgeTogether(read, profile);
    }

    /** An FBX holds everything its GLB does, the shapes to bump into among them. */
    function besideAnswer(beside: MadeBeside, glb: Measured): Answer {
        if (!glb.ok) return notAssessed(glb.reason);
        if (beside.is === 'PICTURE') return passIf(true, { reason: 'MEASURED_AS_GLB' });
        const allowed = glb.facts.triangles + glb.facts.collision.reduce((n, c) => n + c.triangles, 0);
        return passIf(beside.triangles === allowed, { reason: 'MEASURED_AS_GLB', found: beside.triangles, allowed });
    }

    function judgeForEngine(at: string, f: FileFacts, profile: TargetProfile): void {
        const ready = (check: CheckId, answer: (allowed: number) => Answer | null): void => must(check, at, profile, answer);
        ready('normals', (allowed) => atMost(f.noNormals, allowed));
        if (f.normalMapped > 0) ready('tangents', (allowed) => atMost(f.noTangents, allowed));
        ready('uvs', (allowed) => atMost(f.noUvs, allowed));
        ready('uv_range', (allowed) => atMost(f.uvsOut, allowed));
        ready((levelOf(at) ?? 0) > 0 ? 'lod_uv_overlap' : 'uv_overlap', (allowed) => {
            // What was laid out here lies in one square, all parts together; each mesh of an artist's may have a picture of its own.
            const o = input.unwrapped ? f.uvTogether : f.uvOverlap;
            if (!o) return null; // `uvs` has said so
            if (!input.unwrapped) return notAssessed('UVS_NOT_MADE_HERE', { found: o.percent, allowed, about: o.about });
            return shareOf(o.percent, o.sampled, o.about, allowed);
        });
        // One that is solid has an inside: a closed sheet with nothing between its sides faces no way at all.
        const inside = input.solid ? { count: f.reversed.count + f.hollow.count, about: f.reversed.about ?? f.hollow.about } : f.reversed;
        if (f.reversed.closed > 0) ready('reversed_faces', (allowed) => atMost(inside, allowed));
        ready('open_edges', (allowed) => (input.solid ? passIf(f.edges.open <= allowed, { found: f.edges.open, allowed, about: f.edges.about }) : notAssessed('NOT_MARKED_SOLID', { found: f.edges.open, about: f.edges.about })));
        ready('materials', (allowed) => passIf(f.materials.length <= allowed, { found: f.materials.length, allowed }));
        ready('lightmap_overlap', (allowed) => (!f.lightmap ? notAssessed('NO_SECOND_UVS') : shareOf(f.lightmap.overlap, f.lightmap.sampled, f.lightmap.about, allowed)));
        ready('lightmap_gutter', (allowed) => (!f.lightmap ? notAssessed('NO_SECOND_UVS') : f.lightmap.margin === null ? notAssessed('TOO_MANY_TO_COMPARE') : passIf(f.lightmap.margin >= allowed, { found: f.lightmap.margin, allowed, about: f.lightmap.about })));
        ready('texel_density', (allowed) => {
            if (!f.density) return notAssessed('NO_TEXTURE');
            const { low, lowAbout, high, highAbout } = f.density;
            // The one that is further from what is asked for, as many times too coarse or too fine.
            const [found, about] = allowed / low > high / allowed ? [low, lowAbout] : [high, highAbout];
            return passIf(low >= allowed * 0.5 && high <= allowed * 1.5, { found, allowed, about });
        });
        const pictures = (check: CheckId, wrong: (t: FileFacts['textures'][number]) => boolean): void => {
            if (f.textures.length === 0) return;
            const bad = f.textures.filter(wrong);
            ready(check, (allowed) => atMost({ count: new Set(bad.map((t) => t.name)).size, about: bad[0]?.name ?? null }, allowed));
        };
        const power = (n: number): boolean => Number.isInteger(Math.log2(n));
        pictures('texture_power_of_two', (t) => !power(t.width) || !power(t.height));
        pictures('texture_format', (t) => t.type !== 'PNG' && t.type !== 'JPEG');
        pictures('texture_channels', (t) => t.channels !== null && t.channels < CHANNELS[t.use]);
        if (f.textures.length > 0) {
            ready('colour_space', (allowed) => atMost(f.twoUses, allowed));
            ready('texture_side', (row) => {
                const allowed = asked(input.brief.texture_pixels) ?? row;
                const largest = f.textures.reduce((a, b) => (Math.max(b.width, b.height) > Math.max(a.width, a.height) ? b : a));
                const found = Math.max(largest.width, largest.height);
                return passIf(found <= allowed, { found, allowed, about: largest.name });
            });
        }
        ready('extensions', (allowed) => passIf(f.extensions.length <= allowed, { found: f.extensions.length, allowed, about: f.extensions[0] ?? null }));
        const { skin } = f;
        if (skin) {
            ready('skin_influences', (allowed) => passIf(skin.influences > 0 && skin.influences <= allowed, { found: skin.influences, allowed, about: skin.influencesAbout }));
            ready('skin_weights', (allowed) => passIf(skin.offBy <= allowed, { found: skin.offBy, allowed, about: skin.offByAbout }));
        }
        if (f.clips > 0) ready('clips', (allowed) => passIf(f.clips <= allowed, { found: f.clips, allowed }));
        // The size it has at its first level of detail.
        const first = f.levels[0]?.bounds ?? null;
        ready('height', (allowed) => {
            const height = asked(input.brief.height_metres);
            if (height === null) return notAssessed('NOT_IN_THE_BRIEF', first ? { found: first.high[1] - first.low[1] } : {});
            return first ? passIf(Math.abs(first.high[1] - first.low[1] - height) <= (height * allowed) / 100, { found: first.high[1] - first.low[1], allowed: height }) : notAssessed('NOTHING_IN_IT', { allowed: height });
        });
        if (first) ready('pivot', (allowed) => passIf(offPivot(first) <= allowed, { found: offPivot(first), allowed }));
    }

    /**
     * What is asked of an engine's files together: levels of detail may each stand in a file of their own. The shapes for
     * collision stand in one that is shown: a file with nothing but them has no triangle to show, and is not assessed.
     */
    function judgeTogether(read: ReadonlyArray<{ path: string; f: FileFacts }>, profile: TargetProfile): void {
        const levels = read.flatMap(({ path, f }) => f.levels.map((l) => ({ ...l, path, level: levelOf(path) ?? l.level }))).sort((a, b) => a.level - b.level);
        const main = levels[0]!.path;
        judgeTriangles(main, levels[0]!.triangles, profile);
        const { triangles: whole } = levels[0]!;
        const of = { profile, assetType: input.assetType, budgetClass: input.budgetClass };
        // A level keeps at most so much of the one before it, and may not have fewer than so many: some models are too small for one.
        // One more, because a step takes two triangles at once: `mesh.lods` draws the line in the same place.
        const tooSmall = (whole * (limits.find('lod_triangles', of)?.value ?? 100)) / 100 < (limits.find('lod_smallest', of)?.value ?? 0) + 1;
        must('lod_levels', main, profile, (allowed) => {
            const found = new Set(levels.map((l) => l.level)).size;
            return found < allowed && tooSmall ? passIf(true, { reason: 'TOO_SMALL_TO_REDUCE', found, allowed }) : passIf(found >= allowed, { found, allowed });
        });
        const pairs = levels.slice(1).map((next, i) => ({ before: levels[i]!, next }));
        if (pairs.length > 0) {
            const share = pairs.map(({ before, next }) => (100 * next.triangles) / Math.max(before.triangles, 1));
            must('lod_triangles', main, profile, (allowed) => passIf(Math.max(...share) <= allowed, { found: Math.max(...share), allowed }));
            const off = Math.max(...levels.slice(1).map((l) => differs(levels[0]!.bounds, l.bounds)));
            must('lod_bounds', main, profile, (allowed) => passIf(off <= allowed, { found: off, allowed }));
            const later = levels.slice(1);
            must('lod_drift', main, profile, (allowed) => {
                const silent = later.find((l) => l.drift === null);
                if (silent) return notAssessed(silent.notCompared ?? 'NOT_COMPARED', { allowed, about: silent.meshes[0] ?? null });
                const worst = later.reduce((a, b) => (b.drift!.percent > a.drift!.percent ? b : a));
                return passIf(worst.drift!.percent <= allowed, { found: worst.drift!.percent, allowed, about: worst.drift!.percent > allowed ? (worst.meshes[0] ?? null) : null, ...(later.some((l) => l.drift!.sampled) ? { reason: 'SAMPLED' } : {}) });
            });
            const smallest = later.reduce((a, b) => (b.triangles < a.triangles ? b : a));
            must('lod_smallest', main, profile, (allowed) => passIf(smallest.triangles >= allowed, { found: smallest.triangles, allowed, about: smallest.triangles < allowed ? (smallest.meshes[0] ?? null) : null }));
        }
        const parts = read.flatMap(({ f }) => f.collision);
        const count = (bad: ReadonlyArray<{ name: string }>): Some => ({ count: bad.length, about: bad[0]?.name ?? null });
        must('collision_parts', main, profile, (allowed) => passIf(parts.length >= 1 && parts.length <= allowed, { found: parts.length, allowed }));
        if (parts.length > 0) {
            must('collision_closed', main, profile, (allowed) => atMost(count(parts.filter((p) => !p.closed)), allowed));
            must('collision_convex', main, profile, (allowed) => atMost(count(parts.filter((p) => !p.convex)), allowed));
            must('collision_triangles', main, profile, (allowed) => {
                const most = parts.reduce((a, b) => (b.triangles > a.triangles ? b : a));
                return passIf(most.triangles <= allowed, { found: most.triangles, allowed, about: most.name });
            });
            must('collision_volume', main, profile, (allowed) => {
                const model = read.find((x) => x.path === main)!.f.volume;
                const found = model === null ? null : rounded((100 * parts.reduce((n, p) => n + p.volume, 0)) / model);
                return found === null ? notAssessed('NOT_CLOSED', { allowed }) : passIf(found <= allowed, { found, allowed });
            });
        }
    }

    /** A model's triangles, by the entry or by its budget. With neither they are counted, and nothing is held back. */
    function judgeTriangles(file: string, found: number, profile: TargetProfile): void {
        const { assetType, budgetClass } = input;
        if (!limits.find('height', { profile, assetType, budgetClass })) return; // not a model
        const allowed = asked(input.brief.triangle_limit) ?? limits.find('triangles', { profile, assetType, budgetClass })?.value ?? null;
        const answer = allowed === null ? notAssessed('NO_LIMIT_SET') : passIf(found <= allowed);
        results.push({ check: 'triangles' satisfies CheckId, stage: 'READY', blocks: allowed !== null, profile, file, verdict: answer.verdict, reason: answer.reason ?? null, found, allowed, unit: 'triangle', about: null });
    }

    for (const { file, measured, beside } of input.files) {
        if (beside?.is === 'MODEL') say('root_transform', file.path, null, () => notAssessed('AXES_UNCONFIRMED'));
        if (!measured.ok || !Object.values(ENGINE_ROLES).includes(file.role)) continue;
        say('root_transform', file.path, null, () => notAssessed('NOT_CHECKED_HERE'));
        say('round_trip', file.path, null, () => notAssessed('NOT_CHECKED_HERE'));
    }
    return { checkSetVersion: limits.version, results, content: contentOf(input.files) };
}

/** How much of a UV map may lie on itself. */
const shareOf = (percent: number | null, sampled: boolean, about: string | null, allowed: number): Answer =>
    percent === null ? notAssessed('TOO_MANY_TO_COMPARE', { allowed, about }) : passIf(percent <= allowed, { found: percent, allowed, about: percent > allowed ? about : null, ...(sampled ? { reason: 'SAMPLED' as const } : {}) });

/**
 * `mill_LOD1.glb` is a level of its own, whatever the parts in it are called. In capitals, as we write it ourselves (`ask.ts`):
 * a path of a version is the asset's key, which is in small letters, and a key may end as a level does. `wall_lod1.glb` is
 * the model of the asset "Wall LOD1", and no first level of anything.
 */
export function levelOf(path: string): number | null {
    const found = /_LOD(\d{1,2})\.[a-z]+$/.exec(path);
    return found ? Math.min(Number(found[1]), 15) : null;
}
/** How far the origin is from under the middle of it, in metres. */
const offPivot = (b: Bounds): number => Math.max(Math.abs((b.low[0] + b.high[0]) / 2), Math.abs(b.low[1]), Math.abs((b.low[2] + b.high[2]) / 2));
/** How far two boxes are apart, in hundredths of the first one's longest side. */
function differs(a: Bounds | null, b: Bounds | null): number {
    if (!a || !b) return 100;
    const longest = Math.max(...a.high.map((n, k) => n - a.low[k]!)) || 1;
    return (100 * Math.max(...a.low.map((n, k) => Math.abs(n - b.low[k]!)), ...a.high.map((n, k) => Math.abs(n - b.high[k]!)))) / longest;
}

/** The lists of the asset file, every row with the file it was measured in. */
function contentOf(files: readonly JudgedFile[]): AssetContent {
    const read = files.flatMap(({ file, measured }) => (measured.ok ? [{ file: file.path, f: measured.facts }] : []));
    if (read.length === 0) return NO_CONTENT;
    const rows = <T, R>(of: (f: FileFacts) => readonly T[], row: (t: T, file: string) => R, most = MANIFEST_ITEMS_MAX): R[] => read.flatMap(({ file, f }) => of(f).map((t) => row(t, file))).slice(0, most);
    return {
        meshes: rows((f) => f.meshes, ({ size: [x, y, z], ...m }, file) => ({ file, ...m, size: { x: rounded(x), y: rounded(y), z: rounded(z) } })),
        lods: rows((f) => f.levels, (l, file) => ({ file, level: levelOf(file) ?? l.level, triangles: l.triangles, meshes: l.meshes }), 16),
        collision: rows((f) => f.collision, ({ name, vertices, closed, convex }, file) => ({ file, name, vertices, closed, convex })),
        materials: rows((f) => f.materials, (m, file) => ({ file, name: m.name, textures: m.textures.slice(0, 16) })),
        textures: rows((f) => f.textures, (t, file) => ({ file, name: t.name, use: t.use, colourSpace: t.use === 'BASE_COLOUR' || t.use === 'EMISSIVE' ? ('SRGB' as const) : ('LINEAR' as const), width: t.width, height: t.height, sha256: t.sha256 })),
    };
}
