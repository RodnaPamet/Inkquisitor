/**
 * WHAT IS DIFFERENT BETWEEN TWO LAYOUTS (Phase 14.3), by id. For a level that is about to be brought up to date, for a save
 * that would change nothing, and for a level built again (14.3's second part). Pure and client-safe.
 */
import { authorsRow, placeOf, type LayoutMarker, type LayoutPart, type LayoutPiece } from './schema';

export interface LayoutDiff {
    readonly added: string[];
    readonly removed: string[];
    /** It is something else: another shape or size, another entry, another radius. */
    readonly changed: string[];
    /** It is the same thing somewhere else. */
    readonly moved: string[];
    readonly rules: { readonly added: string[]; readonly removed: string[]; readonly changed: string[] };
}
type Body = Pick<LayoutPart, 'pieces' | 'markers' | 'rules'>;

/** Members in one order, so two equal rows read alike whatever made them. */
function text(value: unknown): string {
    return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
}
const itself = (thing: LayoutPiece | LayoutMarker): string => text({ ...authorsRow(thing), pin: null });

function compared<T extends { readonly id: string }>(before: readonly T[], after: readonly T[], same: (a: T, b: T) => boolean): { added: string[]; removed: string[]; changed: string[] } {
    const [was, is] = [new Map(before.map((t) => [t.id, t])), new Map(after.map((t) => [t.id, t]))];
    return {
        added: after.filter((t) => !was.has(t.id)).map((t) => t.id),
        removed: before.filter((t) => !is.has(t.id)).map((t) => t.id),
        changed: after.filter((t) => was.has(t.id) && !same(was.get(t.id)!, t)).map((t) => t.id),
    };
}

export function layoutDiff(before: Body, after: Body): LayoutDiff {
    const things = (l: Body): Array<LayoutPiece | LayoutMarker> => [...l.pieces, ...l.markers];
    const was = new Map(things(before).map((t) => [t.id, t]));
    return {
        ...compared(things(before), things(after), (a, b) => itself(a) === itself(b)),
        moved: things(after).filter((t) => was.has(t.id) && text(placeOf(was.get(t.id)!)) !== text(placeOf(t))).map((t) => t.id),
        rules: compared(before.rules, after.rules, (a, b) => text(a) === text(b)),
    };
}

/** Whether two layouts are the same rows in the same order: `solved` and what was proposed among them. */
export const sameLayout = (a: LayoutPart, b: LayoutPart): boolean => text([a.pieces, a.markers, a.rules, a.seed]) === text([b.pieces, b.markers, b.rules, b.seed]);
