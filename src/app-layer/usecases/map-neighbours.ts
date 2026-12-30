/**
 * "Add everything one step away" (12.6): the entries one relation from one card, which the map draws and does not hold
 * yet, with the relations that join them to it. A READ: it says how many there are, and the page shows that number before
 * anything is added; what the author then adds goes through the map's own save, under its version lock and its bounds.
 *
 * At most `MAP_NEIGHBOURS_MAX` at a time, by name, with `total` beside them, so a hub is added in handfuls and never cut
 * without being told. A game's maps only: a book's three stay as they are (12.6).
 *
 * `bible.view`. An entry that is not the project's, or that this map does not draw, is the 404 an unknown id gets.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BibleFieldRepository } from '@/app-layer/repositories/bible.repository';
import { MapBibleReads } from '@/app-layer/repositories/story-map.repository';
import { mediumOf, type BibleKind } from '@/lib/bible/kinds';
import { getFieldDef, getRelationType } from '@/lib/bible/templates';
import { MAP_NEIGHBOURS_MAX, MAP_NEIGHBOUR_RELATIONS_MAX } from '@/lib/canvas/limits';
import { MAP_ELEMENT_KINDS, isGameMap, mapInMedium, mapKindFromSlug, mapTakesKind } from '@/lib/canvas/map-kinds';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { NotFoundError } from '@/lib/errors/types';
import { requireBook } from './bible-common';
import type { MapRelationView } from './story-maps';

export interface MapNeighbourView {
    id: string;
    name: string;
    kind: BibleKind;
    customLabel: string | null;
    filledFieldCount: number;
}

export interface MapNeighbours {
    /** How many entries one step away are not on the map, all of them counted. */
    total: number;
    /** The first `MAP_NEIGHBOURS_MAX` of them, by name. */
    entries: MapNeighbourView[];
    /** The relations between the card and those entries, to be drawn with them. */
    relations: MapRelationView[];
}

/** Stored field rows read per entry when counting. */
const FIELD_KEYS_PER_ELEMENT = 200;

export async function getMapNeighbours(ctx: WorkspaceRequestContext, bookId: string, kindSlug: string, elementId: string): Promise<MapNeighbours> {
    await assertPermission(ctx, 'bible.view');
    const kind = mapKindFromSlug(kindSlug);
    if (!kind || !isGameMap(kind)) throw new NotFoundError('Map not found.');
    return runInWorkspaceContext(ctx, async (db) => {
        const book = await requireBook(db, ctx, bookId);
        if (!mapInMedium(kind, mediumOf(book.medium))) throw new NotFoundError('Map not found.');
        const [from] = await MapBibleReads.elements(db, ctx.workspaceId, bookId, [elementId]);
        if (!from || !mapTakesKind(kind, from.kind)) throw new NotFoundError('Element not found.');
        const { total, rows } = await MapBibleReads.neighbours(db, ctx.workspaceId, bookId, kind, elementId, MAP_ELEMENT_KINDS[kind], MAP_NEIGHBOURS_MAX);
        const ids = rows.map((r) => r.id);
        const kinds = new Map(rows.map((r) => [r.id, r.kind] as const));
        const filled = new Map<string, number>();
        for (const f of await BibleFieldRepository.keysForElements(db, ctx.workspaceId, ids, FIELD_KEYS_PER_ELEMENT)) {
            if (getFieldDef(kinds.get(f.elementId)!, f.key)) filled.set(f.elementId, (filled.get(f.elementId) ?? 0) + 1);
        }
        const relations = await MapBibleReads.relationsBetween(db, ctx.workspaceId, bookId, elementId, ids, MAP_NEIGHBOUR_RELATIONS_MAX);
        return {
            total,
            entries: rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, customLabel: r.customLabel, filledFieldCount: filled.get(r.id) ?? 0 })),
            relations: relations.map((r) => ({
                relationId: r.id,
                sourceElementId: r.fromElementId,
                targetElementId: r.toElementId,
                type: r.type,
                label: getRelationType(r.from.kind, r.type)?.label ?? r.type,
            })),
        };
    });
}
