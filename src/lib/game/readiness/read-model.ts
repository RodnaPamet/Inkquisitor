/**
 * WHAT A GAME'S CHECKLIST IS COMPUTED FROM (12.9, D74), read in one bounded pass by `getGameReadiness`
 * (`src/app-layer/usecases/game-readiness.ts`): counts by aggregate, the first few entries a list shows, and two reads of
 * ids, kinds, names, states and links, the structure checks' own (12.7) and the slice's. No sentence of the author's is in
 * it: names alone. Plain data, so the pure checklist (`checklist.ts`) is tested with no database.
 *
 * `structureRead` and `sliceRead` are the two pure steps between what was read and what the items ask: the usecase calls
 * them once the transaction is over.
 */
import type { StructureGame } from '@/lib/game/structure/game';
import type { StructureReport } from '@/lib/game/structure/checks';
import { CERTAIN_FINDINGS, type StructureCheckState, type StructureFindingId } from '@/lib/game/structure/vocabulary';
import type { GameLack } from './vocabulary';

/** Required (core) fields of a group of entries: filled of total, and the first entries that miss any. */
export interface GameCoreFieldsRead {
    elements: number;
    requiredTotal: number;
    requiredFilled: number;
    /** Entries that miss at least one (counted exactly). */
    incompleteElements: number;
    /** The first of them (kind order, then name), at most the shown bound. */
    incomplete: Array<{ id: string; kind: string; name: string; missingFields: number }>;
}

/** Entries of some kinds, and how many start a link of one type: the first that start none. */
export interface GameLinkedRead {
    total: number;
    linked: number;
    first: Array<{ id: string; kind: string; name: string }>;
}

export interface GameResourcesRead {
    total: number;
    /** Resources with no way in, no way out, or neither (counted exactly), and the first of them by name. */
    lacking: number;
    first: Array<{ id: string; name: string; lacks: GameLack[] }>;
}

export interface GameStructureRead {
    /** Entries or links were left unread (a bound, or a link to an entry of a kind this version does not know). */
    cut: boolean;
    levels: number;
    starts: number;
    endings: number;
    resources: GameResourcesRead;
    /** The three checks that are certain, as they were made. */
    certain: Array<{ id: StructureFindingId; state: StructureCheckState; found: number }>;
}

/** One level as the slice item reads it: what it lacks to be a slice, entry by entry. */
export interface GameSliceLevel {
    id: string;
    name: string;
    /** Entries the slice is made of (the level, its setting, its encounters and what is in them) that lack nothing. */
    done: number;
    total: number;
    /** What lacks something, the level first, then by kind and name; every one of them. */
    lacking: Array<{ id: string; kind: string; name: string; lacks: GameLack[] }>;
}

export interface GameSliceRead {
    cut: boolean;
    levels: number;
    /** The level nearest to done (fewest lacking, then the most made, then by name); null with no level. */
    best: GameSliceLevel | null;
}

export interface GameReadModel {
    bookId: string;
    premise: GameCoreFieldsRead;
    coreLoop: GameCoreFieldsRead;
    mechanics: GameCoreFieldsRead;
    levels: GameCoreFieldsRead;
    quests: GameCoreFieldsRead;
    assets: GameCoreFieldsRead;
    /** The shown name of every item, ability, enemy, level and quest, read as one required field of each. */
    shownNames: GameCoreFieldsRead;
    levelsSet: GameLinkedRead;
    shownByAsset: GameLinkedRead;
    facts: { live: number; contradictionsOpen: number };
    stale: { population: number; standing: number; firstStanding: Array<{ id: string; elementId: string; elementName: string | null; upstreamName: string | null }> };
    structure: GameStructureRead;
    slice: GameSliceRead;
    unknownKindEntries: number;
}

const byName = (a: { name: string; id: string }, b: { name: string; id: string }): number => {
    const x = a.name.toLowerCase();
    const y = b.name.toLowerCase();
    return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/**
 * What the checklist asks of the structure checks' read (12.7): the flow's marks, each resource's way in and way out, and
 * the three certain checks. A resource has a WAY IN when it has a source (a start amount, or a link that gives it), and a
 * WAY OUT when something uses it up, is paid for with it, is made from it, is opened by it, or asks for it in a condition.
 */
export function structureRead(game: StructureGame, report: StructureReport, shown: number): GameStructureRead {
    const { graph } = report;
    const asked = new Set<string>();
    for (const l of [...graph.ways, ...graph.quests]) if (l.lock.by === 'CONDITION') collectAtoms(l.lock.needs, asked);
    const resources = game.entries.filter((e) => e.kind === 'RESOURCE');
    const lacking = resources
        .map((e) => {
            const lacks: GameLack[] = [];
            if (graph.sourceless.has(e.id)) lacks.push('WAY_IN');
            const out = graph.into(e.id, 'consumes').length + graph.from(e.id, 'pays_for').length + graph.from(e.id, 'converts_to').length + graph.from(e.id, 'opens').length;
            if (out === 0 && !asked.has(e.id)) lacks.push('WAY_OUT');
            return { id: e.id, name: e.name, lacks };
        })
        .filter((e) => e.lacks.length > 0)
        .sort(byName);
    const levels = game.entries.filter((e) => e.kind === 'LEVEL');
    return {
        cut: game.cut,
        levels: levels.length,
        starts: levels.filter((e) => e.flowRole === 'start').length,
        endings: levels.filter((e) => e.flowRole === 'ending').length,
        resources: { total: resources.length, lacking: lacking.length, first: lacking.slice(0, shown) },
        certain: CERTAIN_FINDINGS.map((id) => {
            const check = report.checks.find((c) => c.id === id)!;
            return { id, state: check.state, found: check.found };
        }),
    };
}

type Tree = { all: Tree[] } | { any: Tree[] } | { id: string };
function collectAtoms(c: Tree, into: Set<string>): void {
    if ('all' in c) for (const x of c.all) collectAtoms(x, into);
    else if ('any' in c) for (const x of c.any) collectAtoms(x, into);
    else into.add(c.id);
}

export interface SliceEntryRow {
    id: string;
    kind: string;
    name: string;
    status: string;
}
export interface SliceLinkRow {
    type: string;
    fromElementId: string;
    toElementId: string;
}

/** The kinds the slice read asks for, and the links that say what a level is set in, holds, and is shown by. */
export const SLICE_KINDS = ['LEVEL', 'SETTING', 'ENCOUNTER', 'ITEM', 'ENEMY'] as const;
export const SLICE_LINK_TYPES = ['set_in', 'holds', 'found_in', 'appears_in', 'shown_by'] as const;
/** The kinds a `shown_by` link is asked of here. */
const SHOWN_KINDS: ReadonlySet<string> = new Set(['LEVEL', 'ITEM', 'ENEMY']);
const KIND_ORDER: readonly string[] = ['LEVEL', 'SETTING', 'ENCOUNTER', 'ITEM', 'ENEMY'];

/**
 * THE SLICE, level by level: a level is one when it is SETTLED and shown by an asset, is set in a setting that is SETTLED,
 * holds at least one encounter, and every encounter it holds, and every item and enemy found in it or in one of them, is
 * SETTLED (and, an item or an enemy, shown by an asset). The level nearest to that is answered, with all it lacks.
 */
export function sliceRead(entries: readonly SliceEntryRow[], links: readonly SliceLinkRow[], cut: boolean): GameSliceRead {
    const byId = new Map(entries.map((e) => [e.id, e] as const));
    const outOf = new Map<string, SliceLinkRow[]>();
    const into = new Map<string, SliceLinkRow[]>();
    const push = (map: Map<string, SliceLinkRow[]>, key: string, l: SliceLinkRow) => {
        const list = map.get(key);
        if (list) list.push(l);
        else map.set(key, [l]);
    };
    for (const l of links) {
        push(outOf, l.fromElementId, l);
        push(into, l.toElementId, l);
    }
    const shown = (id: string) => (outOf.get(id) ?? []).some((l) => l.type === 'shown_by');
    const lacksOf = (e: SliceEntryRow): GameLack[] => [...(e.status === 'SETTLED' ? [] : ['NOT_SETTLED' as const]), ...(SHOWN_KINDS.has(e.kind) && !shown(e.id) ? ['ASSET' as const] : [])];
    const levels = entries.filter((e) => e.kind === 'LEVEL');
    let best: GameSliceLevel | null = null;
    for (const level of levels) {
        const own = outOf.get(level.id) ?? [];
        const settings = own.filter((l) => l.type === 'set_in').map((l) => l.toElementId);
        const encounters = own.filter((l) => l.type === 'holds').map((l) => l.toElementId);
        const places = new Set([level.id, ...encounters]);
        const inIt = new Set<string>();
        for (const place of places) for (const l of into.get(place) ?? []) if (l.type === 'found_in' || l.type === 'appears_in') inIt.add(l.fromElementId);
        const parts = [...new Set([...settings, ...encounters, ...inIt])].flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
        const lacking: GameSliceLevel['lacking'] = [];
        const levelLacks: GameLack[] = [...lacksOf(level), ...(settings.length === 0 ? ['SETTING' as const] : []), ...(encounters.length === 0 ? ['ENCOUNTER' as const] : [])];
        if (levelLacks.length > 0) lacking.push({ id: level.id, kind: level.kind, name: level.name, lacks: levelLacks });
        const rest = parts
            .map((e) => ({ id: e.id, kind: e.kind, name: e.name, lacks: lacksOf(e) }))
            .filter((e) => e.lacks.length > 0)
            .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || byName(a, b));
        lacking.push(...rest);
        const total = 1 + parts.length;
        const candidate: GameSliceLevel = { id: level.id, name: level.name, done: total - lacking.length, total, lacking };
        if (best === null || nearer(candidate, best)) best = candidate;
    }
    return { cut, levels: levels.length, best };
}

function nearer(a: GameSliceLevel, b: GameSliceLevel): boolean {
    if (a.lacking.length !== b.lacking.length) return a.lacking.length < b.lacking.length;
    if (a.total !== b.total) return a.total > b.total;
    return byName(a, b) < 0;
}

/** Nothing read of a group: a game with no entry of it. */
export function noCoreFields(): GameCoreFieldsRead {
    return { elements: 0, requiredTotal: 0, requiredFilled: 0, incompleteElements: 0, incomplete: [] };
}
