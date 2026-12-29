/**
 * THE LEVEL LAYOUT FILE, `inkquisitor-level-layout` version 1 (Phase 14.3, D74, D77): what stands in one level, how things
 * stand to each other, and where code put them. A Zod schema, and the JSON Schema a reader in another language is handed
 * (`docs/game/schemas/level-layout.schema.json`, written by `npm run game:schemas`, never by hand). Blender builds it as a
 * grey level (14.3's second part), Unreal and Unity build the same one (15.3, 16.4).
 *
 * WHO OWNS WHAT. The author owns `pieces`, `markers`, `rules` and every `pin`. `solved` is code's: safe to throw away and
 * work out again. Neither is an entry of the bible, and nothing here moves one. A thing stands at its `pin`, and where it
 * has none at its `solved` place; both null is a thing with no room for it (`placeOf`).
 *
 * `proposedPin` is where somebody moved a thing BY HAND in a tool, with the receipt it was compared with. It is a question
 * to the author, not a place: the solver and `solver.inputSha256` leave it out until it is accepted.
 *
 * THE FRAME is ours (`src/lib/game/transform.ts`): metres, +Y up, a thing's front along +Z. A place's `position` is the
 * MIDDLE OF THE BASE, never the middle of the thing. A list of four is (qx, qy, qz, qw), the W LAST.
 *   RAMP and STAIRS are low at their front and high at their back: one walks up them towards their -Z.
 *   CYLINDER stands upright; its two sizes across may differ.
 *   MARKER_MODEL is the marker of `marker-model.ts`.
 *
 * ONE PIECE IS THE FLOOR and up to four are the walls round it. Their ids say so (`roomPartOf`); every other id is a thing's.
 * An id never comes from a name, so renaming an entry of the bible moves none.
 *
 * WHAT THIS CANNOT SAY is `check.ts`'s: that an id is used once, that a rule names things that are there and holds a figure
 * exactly when it needs one, and that there is a floor. Pure: no clock, no hash, no database.
 */
import { z } from 'zod';
import { OUR_FRAME } from '@/lib/game/transform';
import { inkIdSchema } from '@/lib/tools/ink-id';
import { LAYOUT_MARKERS_MAX, LAYOUT_PIECES_MAX, LAYOUT_RULES_MAX } from './limits';

export const LAYOUT_FORMAT = 'inkquisitor-level-layout';
export const LAYOUT_FORMAT_VERSION = 1;
export const LAYOUT_SCHEMA_ID = `urn:inkquisitor:level-layout:${LAYOUT_FORMAT_VERSION}`;

export const LAYOUT_SHAPES = ['BOX', 'RAMP', 'CYLINDER', 'STAIRS', 'MARKER_MODEL'] as const;
export type LayoutShape = (typeof LAYOUT_SHAPES)[number];
export const MARKER_TYPES = ['PLAYER_START', 'EXIT', 'SPAWN', 'PICKUP', 'OBJECTIVE', 'TRIGGER', 'CHECKPOINT', 'PATROL_POINT', 'VIEWPOINT', 'SOUND'] as const;
export type MarkerType = (typeof MARKER_TYPES)[number];
export const LAYOUT_RULES = ['NEAR', 'FAR_FROM', 'FACING', 'INSIDE', 'ON_TOP_OF', 'ALIGNED_WITH', 'NEXT_TO', 'REACHABLE_FROM', 'IN_VIEW_OF', 'HIDDEN_FROM'] as const;
export type RuleKind = (typeof LAYOUT_RULES)[number];
/** The unit of a rule's `value`; a rule that is not here takes none. */
export const RULE_VALUE_UNITS: Readonly<Partial<Record<RuleKind, 'metre' | 'degree'>>> = Object.freeze({ NEAR: 'metre', FAR_FROM: 'metre', NEXT_TO: 'metre', FACING: 'degree' });
export const SOLVER_STATES = ['NOT_SOLVED', 'SOLVED', 'PARTLY_SOLVED'] as const;
export type SolverState = (typeof SOLVER_STATES)[number];

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const vec3 = z.array(z.number()).length(3);
/** Three sides, each above zero: a negative one would mirror the thing. */
export const layoutSizeSchema = z.array(z.number().gt(0)).length(3);
const rotation = z.array(z.number().min(-1).max(1)).length(4);

export const layoutPlaceSchema = z.strictObject({ position: vec3, rotation, scale: layoutSizeSchema });
export type LayoutPlace = z.infer<typeof layoutPlaceSchema>;
export const proposedPinSchema = z.strictObject({ position: vec3, rotation, receiptId: z.string().min(1).max(64) });
export type ProposedPin = z.infer<typeof proposedPinSchema>;

const places = { pin: layoutPlaceSchema.nullable(), solved: layoutPlaceSchema.nullable(), proposedPin: proposedPinSchema.nullable() };

export const layoutPieceSchema = z.strictObject({
    id: inkIdSchema,
    /** One of our shapes, or an asset of the game (14.1), a grey box of `size` until it has an approved version. */
    what: z.union([z.strictObject({ shape: z.enum(LAYOUT_SHAPES) }), z.strictObject({ assetId: inkIdSchema })]),
    size: layoutSizeSchema,
    ...places,
});
export type LayoutPiece = z.infer<typeof layoutPieceSchema>;

export const layoutMarkerSchema = z.strictObject({
    id: inkIdSchema,
    type: z.enum(MARKER_TYPES),
    /** The entry of the bible it stands for. */
    elementId: inkIdSchema.nullable(),
    /** The link it stands for. An EXIT always names its `leads_to`: two doors on one link share its `needs`. */
    relationId: inkIdSchema.nullable(),
    radius: z.number().min(0),
    ...places,
});
export type LayoutMarker = z.infer<typeof layoutMarkerSchema>;

export const layoutRuleSchema = z.strictObject({
    id: inkIdSchema,
    rule: z.enum(LAYOUT_RULES),
    a: inkIdSchema,
    b: inkIdSchema,
    /** Metres for NEAR, FAR_FROM and NEXT_TO, degrees for FACING, otherwise null. */
    value: z.number().nullable(),
    /** False is a wish: missed, it is listed and nothing waits for it. */
    must: z.boolean(),
});
export type LayoutRule = z.infer<typeof layoutRuleSchema>;

export const levelLayoutSchema = z.strictObject({
    format: z.literal(LAYOUT_FORMAT),
    formatVersion: z.literal(LAYOUT_FORMAT_VERSION),
    bookId: inkIdSchema,
    levelId: inkIdSchema,
    layoutNumber: z.int().min(1),
    /** Of the game spec it was made beside: a record, never the test for "out of date", which is `solver.inputSha256`. */
    specSha256: sha256,
    frame: z.literal(OUR_FRAME),
    pieces: z.array(layoutPieceSchema).max(LAYOUT_PIECES_MAX),
    markers: z.array(layoutMarkerSchema).max(LAYOUT_MARKERS_MAX),
    rules: z.array(layoutRuleSchema).max(LAYOUT_RULES_MAX),
    solver: z.strictObject({
        version: z.string().min(1).max(32),
        seed: z.int().min(0).max(2_147_483_647),
        inputSha256: sha256,
        state: z.enum(SOLVER_STATES),
        /** The rules that do not hold, wishes among them, and those that could not be shown to within the step count. */
        unmet: z.array(inkIdSchema).max(LAYOUT_RULES_MAX),
    }),
});
export type LevelLayout = z.infer<typeof levelLayoutSchema>;

/** What the author owns of a layout, and the seed: all the solver is given. */
export type LayoutPart = Pick<LevelLayout, 'pieces' | 'markers' | 'rules'> & { readonly seed: number };
export const partOf = (l: LevelLayout): LayoutPart => ({ pieces: l.pieces, markers: l.markers, rules: l.rules, seed: l.solver.seed });

export function layoutJsonSchema(): Record<string, unknown> {
    const { $schema, ...rest } = z.toJSONSchema(levelLayoutSchema) as Record<string, unknown>;
    return { $schema, $id: LAYOUT_SCHEMA_ID, title: 'Inkquisitor level layout', ...rest };
}

// ─── Reading one ───────────────────────────────────────────────────

/** Where a thing stands: the author's pin, else where code put it. Null when there was no room for it, or nothing was solved. */
export const placeOf = (thing: Pick<LayoutPiece, 'pin' | 'solved'>): LayoutPlace | null => thing.pin ?? thing.solved;

export const ROOM_PARTS = ['floor', 'north', 'south', 'east', 'west'] as const;
export type RoomPart = (typeof ROOM_PARTS)[number];
const ROOM_PART_ID = /^(floor|north|south|east|west)[0-9a-f]{24}$/;
/** The floor or a wall, by its id; null for a thing. North is -Z and east is +X, as the plan is drawn. */
export const roomPartOf = (id: string): RoomPart | null => (ROOM_PART_ID.exec(id)?.[1] as RoomPart | undefined) ?? null;

export const shapeOf = (piece: Pick<LayoutPiece, 'what'>): LayoutShape | 'ASSET' => ('shape' in piece.what ? piece.what.shape : 'ASSET');

/** A row the author adds. Random, so two copies of a level never share one; never a room part's. */
export function newLayoutId(random: (bytes: Uint8Array) => Uint8Array): string {
    // 32 of the 36 letters and digits, so that every byte falls on one evenly.
    return `own${Array.from(random(new Uint8Array(24)), (b) => 'abcdefghijklmnopqrstuvwxyz012345'[b % 32]).join('')}`;
}

/** A thing as the author has it: without where code put it, and without a place somebody proposed. */
export function authorsRow<T extends LayoutPiece | LayoutMarker>(thing: T): Omit<T, 'solved' | 'proposedPin'> {
    const row: Partial<T> = { ...thing };
    delete row.solved;
    delete row.proposedPin;
    return row as Omit<T, 'solved' | 'proposedPin'>;
}
