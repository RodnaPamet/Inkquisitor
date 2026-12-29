/**
 * The story maps a project may hold (Phase 3.1, decision D18; a game's own since 12.2, D84). Client-safe: it mirrors the
 * `StoryMapKind` enum (prisma/schema/enums.prisma) rather than importing `@prisma/client`, and
 * `tests/unit/canvas/map-state.test.ts` fails if the two drift.
 *
 *   STORED_MAP_KINDS   every kind the database may hold, in the enum's order: a story's three, then a game's five.
 *   SHIPPED_MAP_KINDS  the ones this version draws: a story's relationship map, plot board and timeline. A game's map
 *                      joins it with its page (12.6). Only these are offered, and only these does a URL name.
 *
 * A map's URL names its kind in lower case (`…/maps/plot`); `mapKindFromSlug`
 * is the one reading of that segment, and anything else is no map at all.
 */
import type { BibleKind } from '@/lib/bible/kinds';

export const SHIPPED_MAP_KINDS = ['RELATIONSHIP', 'PLOT', 'TIMELINE'] as const;
export type ShippedMapKind = (typeof SHIPPED_MAP_KINDS)[number];

export const STORED_MAP_KINDS = ['RELATIONSHIP', 'PLOT', 'TIMELINE', 'LOOP', 'PROGRESSION', 'LEVEL_FLOW', 'QUEST_FLOW', 'ASSET_USE'] as const;
export type StoryMapKindValue = (typeof STORED_MAP_KINDS)[number];

/** A map kind this version draws. */
export function isShippedMapKind(value: unknown): value is ShippedMapKind {
    return typeof value === 'string' && (SHIPPED_MAP_KINDS as readonly string[]).includes(value);
}

const SLUG_OF: Readonly<Record<ShippedMapKind, string>> = {
    RELATIONSHIP: 'relationship',
    PLOT: 'plot',
    TIMELINE: 'timeline',
};

/** The URL segment for a kind. */
export function mapKindSlug(kind: ShippedMapKind): string {
    return SLUG_OF[kind];
}

/** The kind a URL segment names, or null (an unknown segment, or a map this version does not draw, is a 404, never a guess). */
export function mapKindFromSlug(slug: string): ShippedMapKind | null {
    for (const kind of SHIPPED_MAP_KINDS) if (SLUG_OF[kind] === slug) return kind;
    return null;
}

/**
 * The element kinds each map draws (Phase 3.2): the relationship map its
 * characters and factions, the plot board its plot beats, the timeline its
 * timeline events. `saveStoryMap` refuses any other (`KIND_NOT_ON_MAP`); the
 * picker offers only these.
 */
export const MAP_ELEMENT_KINDS: Readonly<Record<ShippedMapKind, readonly BibleKind[]>> = {
    RELATIONSHIP: ['CHARACTER', 'FACTION'],
    PLOT: ['PLOT_BEAT'],
    TIMELINE: ['TIMELINE_EVENT'],
};

export function mapTakesKind(map: ShippedMapKind, kind: string): boolean {
    return (MAP_ELEMENT_KINDS[map] as readonly string[]).includes(kind);
}

/** The maps that draw an element of `kind` (its page's embedded views). */
export function mapsDrawingKind(kind: string): ShippedMapKind[] {
    return SHIPPED_MAP_KINDS.filter((m) => mapTakesKind(m, kind));
}

/**
 * How a map places its nodes. `derived`: from the bible — the plot board's acts and order, the timeline's order — so a
 * node's position is never the map's own (`src/lib/canvas/lanes.ts`). `free`, every other map: wherever the author put
 * them.
 */
export type MapLayoutMode = 'free' | 'derived';

/** The maps whose layout is derived: exactly the two drawn over a story order. */
export type DerivedMapKind = 'PLOT' | 'TIMELINE';

export function isDerivedMap(map: StoryMapKindValue): map is DerivedMapKind {
    return map === 'PLOT' || map === 'TIMELINE';
}

export function mapLayoutMode(map: StoryMapKindValue): MapLayoutMode {
    return isDerivedMap(map) ? 'derived' : 'free';
}
