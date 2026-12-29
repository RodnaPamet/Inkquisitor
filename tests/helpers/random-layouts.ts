/** Seeded random levels for the solver's tests (14.3): every shape, marker and rule, pins straight, crooked and in each other's way. */
import { LAYOUT_RULES, LAYOUT_SHAPES, MARKER_TYPES, RULE_VALUE_UNITS, type LayoutMarker, type LayoutPart, type LayoutPiece, type LayoutPlace, type LayoutRule, type RoomPart } from '@/lib/game/layout/schema';
import { FLOOR_THICK_M, WALL_THICK_M } from '@/lib/game/layout/limits';
import { layoutProblems } from '@/lib/game/layout/check';
import { roundTo } from '@/lib/game/transform';
import { rng, type Rng } from './random-graph';

const nowhere = { pin: null, solved: null, proposedPin: null };
const int = (next: Rng, lo: number, hi: number): number => lo + Math.floor(next() * (hi - lo + 1));
const pick = <T>(next: Rng, items: readonly T[]): T => items[Math.floor(next() * items.length)]!;

export const roomId = (part: RoomPart, n = 0): string => `${part}${String(n).padStart(24, '0')}`;
/** The floor and the four walls of a level of this size, as the start makes them. */
export function roomPieces(width: number, length: number, height: number, n = 0): LayoutPiece[] {
    const box = (part: RoomPart, size: number[]): LayoutPiece => ({ id: roomId(part, n), what: { shape: 'BOX' }, size, ...nowhere });
    return [
        box('floor', [width, FLOOR_THICK_M, length]),
        box('north', [width + 2 * WALL_THICK_M, height, WALL_THICK_M]),
        box('south', [width + 2 * WALL_THICK_M, height, WALL_THICK_M]),
        box('east', [WALL_THICK_M, height, length]),
        box('west', [WALL_THICK_M, height, length]),
    ];
}
export const piece = (id: string, size: number[], over: Partial<LayoutPiece> = {}): LayoutPiece => ({ id, what: { shape: 'BOX' }, size, ...nowhere, ...over });
export const marker = (id: string, type: LayoutMarker['type'], over: Partial<LayoutMarker> = {}): LayoutMarker => ({ id, type, elementId: null, relationId: type === 'EXIT' ? 'linkaaaa1' : null, radius: 0, ...nowhere, ...over });
export const rule = (id: string, kind: LayoutRule['rule'], a: string, b: string, value: number | null = null, must = true): LayoutRule => ({ id, rule: kind, a, b, value, must });
export const placed = (x: number, y: number, z: number, degrees = 0, scale = 1): LayoutPlace => ({ position: [x, y, z], rotation: [0, roundTo(Math.sin((degrees * Math.PI) / 360), 6), 0, roundTo(Math.cos((degrees * Math.PI) / 360), 6)], scale: [scale, scale, scale] });

export function randomLayout(seed: number): LayoutPart {
    const next = rng(seed);
    const [width, length, height] = [int(next, 16, 56) / 4, int(next, 16, 56) / 4, int(next, 12, 24) / 4];
    const pin = (): LayoutPlace | null =>
        next() < 0.2 ? placed(roundTo((next() - 0.5) * width, 4), next() < 0.8 ? 0 : 1, roundTo((next() - 0.5) * length, 4), next() < 0.5 ? 90 * int(next, 0, 3) : int(next, 0, 359), next() < 0.8 ? 1 : 1.5) : null;
    const things = Array.from({ length: int(next, 1, 9) }, (_, i): LayoutPiece => {
        const shape = pick(next, [...LAYOUT_SHAPES, 'ASSET'] as const);
        const size = [int(next, 1, 10) / 4, int(next, 1, 8) / 4, int(next, 1, 12) / 4];
        return piece(`piece${String(i).padStart(4, '0')}`, size, { what: shape === 'ASSET' ? { assetId: 'asset0001' } : { shape }, pin: pin() });
    });
    const markers = Array.from({ length: int(next, 1, 7) }, (_, i) => marker(`place${String(i).padStart(4, '0')}`, pick(next, MARKER_TYPES), { radius: next() < 0.4 ? int(next, 1, 4) : 0, pin: pin() }));
    const ids = [...things, ...markers].map((t) => t.id);
    const rules: LayoutRule[] = [];
    const pieces = [...roomPieces(width, length, height), ...things];
    const wanted = int(next, 0, 14);
    for (let tries = 0; rules.length < wanted && tries < 200; tries++) {
        const kind = pick(next, LAYOUT_RULES);
        const unit = RULE_VALUE_UNITS[kind];
        const one = rule(`rule${String(rules.length).padStart(5, '0')}`, kind, pick(next, ids), pick(next, [...ids, roomId('north'), roomId('floor')]), unit === 'metre' ? int(next, 0, 24) / 4 : unit === 'degree' ? int(next, 1, 18) * 5 : null, next() < 0.6);
        if (layoutProblems({ pieces, markers, rules: [one] }).length === 0) rules.push(one);
    }
    return { pieces, markers, rules, seed: int(next, 0, 1_000_000) };
}
