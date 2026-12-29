/**
 * WHERE A LAYOUT BEGINS (Phase 14.3), read off the game by code: what the spec says of one level (`levelFacts`), and the rows
 * that follow from it (`startOf`). Node, for its hashes. No model has a part in it, and nothing is guessed: a level with no
 * size is asked for one.
 *
 *   the floor and four walls   from the level's width, length and height
 *   PLAYER_START               one
 *   EXIT                       one for each `leads_to` of this level. Its needs stay on the link: two doors on one share them
 *   PICKUP                     one for each `found_in` of an item, to this level or to an encounter it holds
 *   SPAWN                      one for each `appears_in` of an enemy, likewise, its amount read from the link
 *   OBJECTIVE                  one for each encounter the level holds
 *   SPAWN, for a CHARACTER     when an encounter the level holds serves a quest that involves them, unless an enemy that
 *                              stands here already is them. This is how a person of the story is in the game in one level
 *
 * AN ID IS MADE FROM WHERE THE ROW COMES FROM, never from a name: the same start gives the same ids, a renamed entry moves
 * none, and a level that is read again keeps every pin and rule about what is still there (`broughtUpToDate`).
 */
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import type { GameSpec, GameSpecLink } from '@/lib/game/spec/schema';
import { POSITION_DECIMALS, roundTo } from '@/lib/game/transform';
import { sha256Of } from '@/lib/tools/command';
import { FLOOR_THICK_M, PIECE_SIDE_MIN_M, ROOM_HEIGHT_MAX_M, ROOM_HEIGHT_MIN_M, ROOM_SIDE_MAX_M, ROOM_SIDE_MIN_M, WALL_THICK_M } from './limits';
import { authorsRow, ROOM_PARTS, roomPartOf, type LayoutMarker, type LayoutPart, type LayoutPiece, type MarkerType } from './schema';

export interface LevelSize {
    readonly width: number;
    readonly length: number;
    readonly height: number;
}
/** What a marker of the start stands for. */
export interface MarkerFact {
    readonly type: Extract<MarkerType, 'EXIT' | 'PICKUP' | 'SPAWN' | 'OBJECTIVE'>;
    readonly elementId: string;
    readonly relationId: string | null;
    /** How many, when the link says; null otherwise. */
    readonly amount: number | null;
    /** What a door needs. */
    readonly needs: unknown;
}
export interface LevelFacts {
    readonly levelId: string;
    /** As the entry holds it: null where it holds none. */
    readonly size: { readonly [k in keyof LevelSize]: number | null };
    readonly markers: readonly MarkerFact[];
}

const number = (value: unknown): number | null => (typeof value === 'object' && value !== null && 'n' in value ? (value.n as number) : null);

/** What the spec says of one level. Null when it holds no such level. */
export function levelFacts(spec: GameSpec, levelId: string): LevelFacts | null {
    const level = spec.rows.find((r) => r.id === levelId && r.kind === 'LEVEL');
    if (!level) return null;
    const kind = new Map([...spec.rows, ...spec.refs].map((r) => [r.id, r.kind] as const));
    const links = (type: string, fits: (l: GameSpecLink) => boolean): GameSpecLink[] => spec.links.filter((l) => l.type === type && fits(l));

    const held = links('holds', (l) => l.from === levelId && kind.get(l.to) === 'ENCOUNTER');
    const here = new Set([levelId, ...held.map((l) => l.to)]);
    const foes = links('appears_in', (l) => here.has(l.to) && kind.get(l.from) === 'ENEMY');
    const standing = new Set(foes.map((l) => l.from));
    const played = new Set(links('is_in_the_world', (l) => standing.has(l.from)).map((l) => l.to));
    const quests = new Set(links('serves', (l) => here.has(l.from) && l.from !== levelId).map((l) => l.to));
    const cast = new Set(links('involves', (l) => quests.has(l.from) && kind.get(l.to) === 'CHARACTER' && !played.has(l.to)).map((l) => l.to));

    const of = (type: MarkerFact['type'], end: 'from' | 'to') => (l: GameSpecLink): MarkerFact => ({ type, elementId: l[end], relationId: l.id, amount: number(l.fields.amount), needs: l.fields.needs ?? null });
    return {
        levelId,
        size: { width: number(level.fields.width_metres), length: number(level.fields.length_metres), height: number(level.fields.height_metres) },
        markers: [
            ...links('leads_to', (l) => l.from === levelId).map(of('EXIT', 'to')),
            ...links('found_in', (l) => here.has(l.to) && kind.get(l.from) === 'ITEM').map(of('PICKUP', 'from')),
            ...foes.map(of('SPAWN', 'from')),
            ...held.map(of('OBJECTIVE', 'to')),
            ...[...cast].sort().map((elementId): MarkerFact => ({ type: 'SPAWN', elementId, relationId: null, amount: null, needs: null })),
        ],
    };
}

/** A room code can lay out. */
export const isRoomSize = ({ width, length, height }: LevelSize): boolean =>
    Math.min(width, length) >= ROOM_SIDE_MIN_M && Math.max(width, length) <= ROOM_SIDE_MAX_M && height >= ROOM_HEIGHT_MIN_M && height <= ROOM_HEIGHT_MAX_M;

/** The level's own size, when its entry holds all three and a room can be made of them. */
export function sizeOf(facts: LevelFacts): LevelSize | null {
    const { width, length, height } = facts.size;
    if (width === null || length === null || height === null) return null;
    const size = { width, length, height };
    return isRoomSize(size) ? size : null;
}

/** The size a layout was made with, which the author may have typed for it alone. Null when it holds no room. */
export function roomSizeOf({ pieces }: Pick<LayoutPart, 'pieces'>): LevelSize | null {
    const [floor, wall] = [pieces.find((p) => roomPartOf(p.id) === 'floor'), pieces.find((p) => roomPartOf(p.id) !== null && roomPartOf(p.id) !== 'floor')];
    return floor && wall ? { width: floor.size[0], length: floor.size[2], height: wall.size[1] } : null;
}

const idFrom = (prefix: string, levelId: string, of: string): string => prefix + sha256Of(`${levelId}:${of}`).slice(0, 24);
const nowhere = { pin: null, solved: null, proposedPin: null } as const;

function roomOf(levelId: string, { width, length, height }: LevelSize): LayoutPiece[] {
    const along = width + 2 * WALL_THICK_M;
    const sizes = { floor: [width, FLOOR_THICK_M, length], north: [along, height, WALL_THICK_M], south: [along, height, WALL_THICK_M], east: [WALL_THICK_M, height, length], west: [WALL_THICK_M, height, length] };
    return ROOM_PARTS.map((part) => ({ id: idFrom(part, levelId, part), what: { shape: 'BOX' }, size: sizes[part], ...nowhere }));
}

/** The markers of the start: no size has a part in them. */
export function markersOf({ levelId, markers }: LevelFacts): LayoutMarker[] {
    const start: LayoutMarker = { id: idFrom('start', levelId, 'PLAYER_START'), type: 'PLAYER_START', elementId: null, relationId: null, radius: 0, ...nowhere };
    return [start, ...markers.map((m) => ({ id: idFrom('from', levelId, m.relationId ?? m.elementId), type: m.type, elementId: m.elementId, relationId: m.relationId, radius: 0, ...nowhere }))];
}

/** The ids `startOf` gives: a row the author adds may take none of them, and one of them may stand for nothing else. */
const STARTED = /^(start|from)[0-9a-f]{24}$/;
export const isOfTheStart = (id: string): boolean => roomPartOf(id) !== null || STARTED.test(id);

export function startOf(facts: LevelFacts, size: LevelSize): Pick<LayoutPart, 'pieces' | 'markers' | 'rules'> {
    return { pieces: roomOf(facts.levelId, size), markers: markersOf(facts), rules: [] };
}

/** An asset a piece may name: the height its entry gives, null when that says none. One that is gone has no row at all. */
export interface AssetFact {
    readonly assetId: string;
    readonly heightMetres: number | null;
}

/**
 * The same layout over what the bible says now. The room takes the new size, and a model the height its entry gives now;
 * what the bible holds since is added; a marker of the start whose link or entry went goes, with the rules about it.
 * Everything the author made, pinned or moved stays.
 */
export function broughtUpToDate(before: Pick<LayoutPart, 'pieces' | 'markers' | 'rules'>, facts: LevelFacts, size: LevelSize, assets: readonly AssetFact[]): Pick<LayoutPart, 'pieces' | 'markers' | 'rules'> {
    const start = startOf(facts, size);
    const heights = new Map(assets.map((a) => [a.assetId, a.heightMetres] as const));
    const asHighAsNow = (p: LayoutPiece): LayoutPiece => {
        const height = 'assetId' in p.what ? heights.get(p.what.assetId) : undefined;
        if (!height || height === p.size[1]) return p;
        const across = (n: number): number => Math.max(PIECE_SIDE_MIN_M, roundTo((n * height) / p.size[1], POSITION_DECIMALS));
        return { ...p, size: [across(p.size[0]), height, across(p.size[2])] };
    };
    const [pieces, markers] = [new Map(before.pieces.map((p) => [p.id, p])), new Map(before.markers.map((m) => [m.id, m]))];
    const next = {
        pieces: [...start.pieces.map((p) => ({ ...(pieces.get(p.id) ?? p), size: p.size })), ...before.pieces.filter((p) => !isOfTheStart(p.id)).map(asHighAsNow)],
        markers: [...start.markers.map((m) => markers.get(m.id) ?? m), ...before.markers.filter((m) => !isOfTheStart(m.id))],
    };
    const standing = new Set([...next.pieces, ...next.markers].map((t) => t.id));
    return { ...next, rules: before.rules.filter((r) => standing.has(r.a) && standing.has(r.b)) };
}

// ─── Out of date ───────────────────────────────────────────────────

/**
 * WHAT A LAYOUT WAS WORKED OUT FROM: what the author said in it, the seed, and what this level, the links and the assets it
 * names say. Another figure is a layout that is out of date. A name, a goal or an entry of another level moves nothing; nor
 * does a place somebody proposed, or where code put things.
 */
export function inputSha256(part: LayoutPart, facts: LevelFacts, assets: readonly AssetFact[]): string {
    const named = new Set(part.pieces.flatMap((p) => ('assetId' in p.what ? [p.what.assetId] : [])));
    return sha256Of(
        canonicalJsonStringify({
            seed: part.seed,
            pieces: part.pieces.map(authorsRow),
            markers: part.markers.map(authorsRow),
            rules: part.rules,
            level: { size: facts.size, markers: [...facts.markers].sort((a, b) => ((a.relationId ?? a.elementId) < (b.relationId ?? b.elementId) ? -1 : 1)) },
            assets: assets.filter((a) => named.has(a.assetId)).map(({ assetId, heightMetres }) => ({ assetId, heightMetres })).sort((a, b) => (a.assetId < b.assetId ? -1 : 1)),
        }),
    );
}
