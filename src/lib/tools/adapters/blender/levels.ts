/**
 * WHAT A GREY LEVEL IS TO BE, AND WHAT STANDS THERE (Phase 14.3): the layout as a list for our runner, what a build would
 * change in the file we built last time, and whether what was read back is what was asked for. Pure; every place in here is
 * in BLENDER'S axes, and the layout's own come through `TRANSFORMS.BLENDER` alone.
 *
 * MOVED BY HAND. After each build we keep where everything stood (`LevelReceipt`). A thing that stands elsewhere now, and not
 * where the layout wants it either, was moved by somebody in Blender: nobody touches it until the author has said PUT_BACK or
 * LEAVE. A file that is byte for byte ours was moved by nobody. Three things are never asked about again: one whose new place
 * waits for the author as a proposed pin stays as it is; one that was left there and is in no layout any more is the
 * author's own from then on; and so is one that carries an id we never put there.
 *
 * TWO READINGS OF ONE BUILD. The `.blend` is described by a second Blender. The `.glb` is read here, from its own JSON, which
 * is in our axes: a sign that is wrong in our runner in both directions would show in this one.
 */
import { z } from 'zod';
import { glbDocument } from '@/lib/game/asset/prefilter';
import { placeOf, roomPartOf, shapeOf, type LayoutMarker, type LayoutPiece, type LevelLayout } from '@/lib/game/layout/schema';
import { degreesBetween, TRANSFORMS, type Quat, type Vec3 } from '@/lib/game/transform';
import type { HandEditChoice } from '../../catalogue';
import type { Change, ProjectPath, Sha256 } from '../../contract';
import { inkIdSchema } from '../../ink-id';
import type { GreyPlace } from './job';

/** How far a thing may be from where it was asked for. */
export const SAME_METRES = 0.001;
export const SAME_DEGREES = 0.1;

/** Where everything stood after a build, by its id, in OUR frame: position, turn (W last) and, for a shape, its size. */
export type MeasuredPlaces = Readonly<Record<string, readonly number[]>>;
/** The last build of a level in this project that was not taken back. */
export interface LevelReceipt {
    readonly id: string;
    /** The `.blend`. Its GLB lies beside it. */
    readonly enginePath: ProjectPath;
    readonly measured: MeasuredPlaces;
}
export interface LevelToBuild {
    readonly layout: LevelLayout;
    readonly sha256: Sha256;
    /** Where a level that was never built here goes: a folder of its own. */
    readonly folder: string;
    readonly last: LevelReceipt | null;
}
/** What a build turned out to be, for the receipt. */
export interface LevelBuilt {
    readonly documentId: string;
    readonly enginePath: ProjectPath;
    readonly measured: MeasuredPlaces;
    /** The things that were left where somebody had put them, and are in the file. */
    readonly left: readonly string[];
    /** The receipt they were compared with. */
    readonly comparedWith: string | null;
}
/** What the tool host knows and Blender's side does not: the layouts, and what was built from them. */
export interface LevelDesk {
    read(documentId: string): Promise<LevelToBuild | null>;
    /** Whether this file is the last build of a level: the only `.blend` that is ever opened. */
    isBuilt(file: ProjectPath): Promise<boolean>;
    built(of: LevelBuilt): void;
}

export interface Stand {
    readonly position: Vec3;
    readonly rotation: Quat;
    /** Null for a marker. */
    readonly size: Vec3 | null;
}
export interface Thing extends Stand {
    readonly inkId: string;
    readonly kind: GreyPlace['kind'];
    readonly name: string;
    readonly tone: GreyPlace['tone'];
}

const { BLENDER } = TRANSFORMS;
const xyz = ([x, y, z]: readonly number[]): Vec3 => ({ x: x!, y: y!, z: z! });
const quat = ([qx, qy, qz, qw]: readonly number[]): Quat => ({ qx: qx!, qy: qy!, qz: qz!, qw: qw! });
const list = ({ x, y, z }: Vec3): [number, number, number] => [x, y, z];

function kindAndTone(t: LayoutPiece | LayoutMarker): Pick<Thing, 'kind' | 'tone'> & { called: string } {
    if ('type' in t) return { kind: t.type, tone: 'MARKER', called: t.type };
    const shape = shapeOf(t);
    const kind = shape === 'ASSET' ? 'BOX' : shape;
    const part = roomPartOf(t.id);
    if (part) return part === 'floor' ? { kind, tone: 'FLOOR', called: 'FLOOR' } : { kind, tone: 'WALL', called: `WALL_${part.toUpperCase()}` };
    return { kind, tone: kind === 'MARKER_MODEL' ? 'MARKER' : 'THING', called: shape };
}

/** What a thing is called where nothing but its id is known. */
const nameless = (id: string): string => `THING_${id.slice(-6)}`;

/** Everything of the layout that stands somewhere. A thing nothing had room for stands nowhere, and is not built. */
export function wantedOf(layout: LevelLayout): Thing[] {
    return [...layout.pieces, ...layout.markers].flatMap((t): Thing[] => {
        const place = placeOf(t);
        if (!place) return [];
        const { kind, tone, called } = kindAndTone(t);
        const size = 'size' in t ? BLENDER.size(xyz(t.size.map((s, i) => s * place.scale[i]!))) : null;
        return [{ inkId: t.id, kind, tone, name: `${called}_${t.id.slice(-6)}`, position: BLENDER.position(xyz(place.position)), rotation: BLENDER.rotation(quat(place.rotation)), size }];
    });
}

/** What is not the same: nothing, when the two stand together within the limits. */
export function apart(a: Stand, b: Stand): ('position' | 'rotation' | 'size')[] {
    const far = (p: Vec3, q: Vec3) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > SAME_METRES;
    const sides = (p: Vec3, q: Vec3) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y), Math.abs(p.z - q.z)) > SAME_METRES;
    return [
        ...(far(a.position, b.position) ? (['position'] as const) : []),
        ...(degreesBetween(a.rotation, b.rotation) > SAME_DEGREES ? (['rotation'] as const) : []),
        ...((a.size === null) !== (b.size === null) || (a.size && b.size && sides(a.size, b.size)) ? (['size'] as const) : []),
    ];
}

// ─── What was seen ─────────────────────────────────────────────────

const three = z.array(z.number()).length(3);
/** A side that somebody made nothing of is under what a place is counted in, and a thing without three sides has no size. */
const sizeOf = (sides: readonly number[]): Vec3 | null => (sides.every((s) => s >= 1e-4) ? xyz(sides) : null);
const seenSchema = z.array(
    z.looseObject({ inkId: inkIdSchema.nullable(), copyOf: inkIdSchema.nullable(), kind: z.string().nullable(), base: three, rotation: z.strictObject({ x: z.number(), y: z.number(), z: z.number(), w: z.number() }), size: three.nullable() }),
);
export interface Seen {
    readonly things: ReadonlyMap<string, Stand & { readonly kind: string | null }>;
    /** Ids that a copy of ours still carries. */
    readonly twice: ReadonlySet<string>;
}
/** The runner's list of what is in a `.blend`; null for one we cannot read. */
export function seenIn(objects: unknown): Seen | null {
    const read = seenSchema.safeParse(objects);
    if (!read.success) return null;
    const things = new Map<string, Stand & { kind: string | null }>();
    const twice = new Set<string>();
    for (const { inkId, copyOf, kind, base, rotation: r, size } of read.data) {
        if (copyOf) twice.add(copyOf);
        if (!inkId) continue;
        if (things.has(inkId)) twice.add(inkId);
        things.set(inkId, { kind, position: xyz(base), rotation: { qx: r.x, qy: r.y, qz: r.z, qw: r.w }, size: size && sizeOf(size) });
    }
    return { things, twice };
}

const nodeSchema = z.looseObject({
    mesh: z.int().min(0).optional(),
    translation: three.optional(),
    rotation: z.array(z.number()).length(4).optional(),
    scale: three.optional(),
    matrix: z.unknown().optional(),
    children: z.array(z.unknown()).optional(),
    extras: z.looseObject({ ink_id: inkIdSchema }).optional(),
});
const glbSchema = z.looseObject({
    nodes: z.array(nodeSchema),
    meshes: z.array(z.looseObject({ primitives: z.array(z.looseObject({ attributes: z.looseObject({ POSITION: z.int().min(0) }) })).min(1) })).default([]),
    accessors: z.array(z.looseObject({ min: z.array(z.number()).optional(), max: z.array(z.number()).optional() })).default([]),
});
/** What a GLB says stands in it, laid into Blender's axes. Null for one that no build of ours could have made. */
export function seenInGlb(bytes: Buffer): Seen | null {
    const read = glbSchema.safeParse(glbDocument({ size: bytes.length, read: (at, length) => bytes.subarray(at, at + length) }));
    if (!read.success) return null;
    const { nodes, meshes, accessors } = read.data;
    const things = new Map<string, Stand & { kind: string | null }>();
    const twice = new Set<string>();
    for (const n of nodes) {
        const id = n.extras?.ink_id;
        if (!id || n.matrix !== undefined || (n.children?.length ?? 0) > 0 || (n.scale ?? [1, 1, 1]).some((s) => Math.abs(s - 1) > 1e-4)) return null;
        let size: Vec3 | null = null;
        if (n.mesh !== undefined) {
            const boxes = (meshes[n.mesh]?.primitives ?? []).map((p) => accessors[p.attributes.POSITION]);
            if (boxes.length === 0 || boxes.some((b) => b?.min?.length !== 3 || b.max?.length !== 3)) return null;
            const low = [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b!.min![i]!)));
            const high = [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b!.max![i]!)));
            // the origin is the middle of the base, so the node's own place is the thing's
            if (Math.abs(low[1]!) > SAME_METRES || Math.abs(low[0]! + high[0]!) > 2 * SAME_METRES || Math.abs(low[2]! + high[2]!) > 2 * SAME_METRES) return null;
            const sides = sizeOf(high.map((h, i) => h - low[i]!));
            size = sides && BLENDER.size(sides);
        }
        if (things.has(id)) twice.add(id);
        things.set(id, { kind: null, position: BLENDER.position(xyz(n.translation ?? [0, 0, 0])), rotation: BLENDER.rotation(quat(n.rotation ?? [0, 0, 0, 1])), size });
    }
    return { things, twice };
}

export const measuredOf = (stands: ReadonlyMap<string, Stand>, ids: Iterable<string>): MeasuredPlaces => {
    const out: Record<string, readonly number[]> = {};
    for (const id of ids) {
        const s = stands.get(id);
        if (!s) continue;
        const q = BLENDER.back.rotation(s.rotation);
        out[id] = [...list(BLENDER.back.position(s.position)), q.qx, q.qy, q.qz, q.qw, ...(s.size ? list(BLENDER.back.size(s.size)) : [])];
    }
    return out;
};
/** A receipt's places in Blender's axes. One whose figures are no place is left out: it was never there. */
export function standsOf(measured: MeasuredPlaces): Map<string, Stand> {
    const out = new Map<string, Stand>();
    for (const [id, n] of Object.entries(measured)) {
        if (n.length !== 7 && n.length !== 10) continue;
        out.set(id, { position: BLENDER.position(xyz(n)), rotation: BLENDER.rotation(quat(n.slice(3))), size: n.length === 10 ? BLENDER.size(xyz(n.slice(7))) : null });
    }
    return out;
}

// ─── What a build would change ─────────────────────────────────────

export interface LevelPlan {
    readonly places: GreyPlace[];
    /** Ids of ours that become the author's own. */
    readonly release: string[];
    readonly changes: Change[];
    /** What stays although the layout has it elsewhere, by the author's word now or while a proposed place waits for it. */
    readonly staying: ReadonlySet<string>;
    /** Of those, the ones the author has just said LEAVE of. */
    readonly left: string[];
    /** Taken out of the file by hand, and left out. */
    readonly absent: string[];
}

export function planLevel(o: {
    wanted: readonly Thing[];
    /** What the file holds that we built last; null when none is opened. */
    seen: Seen | null;
    receipt: ReadonlyMap<string, Stand>;
    /** The file is not the one we wrote. */
    byHand: boolean;
    choices: ReadonlyMap<string, HandEditChoice>;
    /** Things with a proposed place the author has not decided on. */
    proposed: ReadonlySet<string>;
    where: string;
}): LevelPlan {
    const things = o.seen?.things ?? new Map<string, Stand & { kind: string | null }>();
    const plan = { places: [] as GreyPlace[], release: [] as string[], changes: [] as Change[], staying: new Set<string>(), left: [] as string[], absent: [] as string[] };
    const change = (op: Change['op'], inkId: string, name: string, fields: readonly string[], edited: boolean): void =>
        void plan.changes.push({ op, inkId, where: `${o.where}: ${name}`, fields: [...fields], editedByHand: edited && !o.choices.has(inkId) });
    const put = ({ inkId, kind, name, tone, position, rotation: r, size }: Thing, keep: boolean): void =>
        void plan.places.push({ inkId, kind, name, tone, position: list(position), rotation: { x: r.qx, y: r.qy, z: r.qz, w: r.qw }, size: size && list(size), keep });

    for (const w of o.wanted) {
        const have = things.get(w.inkId);
        const was = o.receipt.get(w.inkId);
        if (!have) {
            const takenOut = o.seen !== null && o.byHand && was !== undefined;
            if (takenOut && o.choices.get(w.inkId) === 'LEAVE') {
                plan.absent.push(w.inkId);
                continue;
            }
            change('CREATE', w.inkId, w.name, [], takenOut);
            put(w, false);
            continue;
        }
        const fields = [...apart(have, w), ...(have.kind === w.kind ? [] : ['kind'])];
        const moved = o.byHand && fields.length > 0 && (!was || apart(have, was).length > 0);
        const stays = moved ? o.choices.get(w.inkId) === 'LEAVE' : o.proposed.has(w.inkId);
        if (stays) {
            plan.staying.add(w.inkId);
            if (moved) plan.left.push(w.inkId);
        } else if (fields.length > 0) change('UPDATE', w.inkId, w.name, fields, moved);
        put(w, stays || fields.length === 0);
    }
    const asked = new Set(o.wanted.map((w) => w.inkId));
    for (const [id, have] of things) {
        if (asked.has(id)) continue;
        const was = o.receipt.get(id);
        const moved = o.byHand && was !== undefined && apart(have, was).length > 0;
        if ((o.byHand && !was) || (moved && o.choices.get(id) === 'LEAVE')) plan.release.push(id);
        else change('REMOVE', id, nameless(id), [], moved);
    }
    return plan;
}

/** What is not as it was asked for, of the things that have to be there. `staying`: these are only to be there. */
export function differencesOf(wanted: readonly Thing[], seen: Seen, o: { staying: ReadonlySet<string>; absent: ReadonlySet<string>; where: string }): { checked: number; expected: number; differences: Change[] } {
    const differences: Change[] = [];
    const say = (op: Change['op'], inkId: string, name: string, fields: string[]): void => void differences.push({ op, inkId, where: `${o.where}: ${name}`, fields, editedByHand: false });
    const expected = wanted.filter((w) => !o.absent.has(w.inkId));
    let checked = 0;
    for (const w of expected) {
        const have = seen.things.get(w.inkId);
        if (!have) {
            say('CREATE', w.inkId, w.name, []);
            continue;
        }
        checked += 1;
        const fields: string[] = o.staying.has(w.inkId) ? [] : apart(have, w);
        if (seen.twice.has(w.inkId)) fields.push('twice');
        if (fields.length > 0) say('UPDATE', w.inkId, w.name, fields);
    }
    const asked = new Set(expected.map((w) => w.inkId));
    for (const id of seen.things.keys()) if (!asked.has(id)) say('REMOVE', id, nameless(id), []);
    return { checked, expected: expected.length, differences };
}
