/**
 * A GAME'S DESIGN DOCUMENT AS ONE MODEL (12.9, D74), made from a game as it was read (`GameSnapshot`) and from nothing
 * else: no clock, no database, no random source. The three renderers (`markdown.ts`, `docx.ts`, `pdf.ts`) lay out this
 * model and add nothing to it, so the three files hold the same entries, in the same order, under the same headings.
 *
 * EVERY SECTION IS THERE, in the order of `DOCUMENT_SECTION_IDS`; one with nothing in it says "Not written yet" (the
 * renderers' one line). Every stored kind has exactly one section (`SECTION_OF`; a test holds it to `STORED_KINDS`), so a
 * kind a later subphase ships (12.8's limits and looks) lands in its section with no change here.
 *
 * EVERY ENTRY CARRIES ITS VERSION, and a figure its unit. A condition is its sentence, with the names as the snapshot has
 * them; an entry it names that is not in the snapshot reads as deleted. THERE ARE NO SENTENCES OF OURS beyond the labels of
 * `headings.ts` and the templates' own.
 *
 * "STILL OPEN" lists, entry by entry: the required fields that hold nothing, a level or a quest that several things open
 * with nothing saying how they combine (`notDecided`, the rule the pages use), and a condition that needs an entry that is
 * gone.
 */
import { brokenAtoms, conditionSentence, notDecided, openersOf, type Condition } from '@/lib/bible/condition';
import type { FieldValue } from '@/lib/bible/field-values';
import { kindRank, type BibleKind, type ShippedKind } from '@/lib/bible/kinds';
import { compareRanks } from '@/lib/bible/story-order';
import { BUILT_IN_RELATION, getRelationType, getTemplate, relationFieldDefs } from '@/lib/bible/templates';
import type { FieldDef, RelationFieldDef } from '@/lib/bible/template-schema';
import { numberText } from '@/lib/bible/units';
import { isConditionValue } from '@/lib/bible/value-shape';
import { richTextLines } from '@/lib/bible/bundle-format';
import type { GameSnapshot, GameSnapshotEntry, GameSnapshotLink } from '@/lib/game/snapshot';
import { DOCUMENT_SECTION_IDS, DOCUMENT_WORDS as W, type DocumentSectionId } from './headings';

/** The section each stored kind is written in. Every kind has one; "Still open" takes none (it is worked out). */
export const SECTION_OF: Readonly<Record<BibleKind, Exclude<DocumentSectionId, 'STILL_OPEN'>>> = {
    PREMISE: 'WHAT_IT_IS',
    THEME: 'WHAT_IT_IS',
    CORE_LOOP: 'LOOP',
    SYSTEM: 'SYSTEMS',
    MECHANIC: 'SYSTEMS',
    RESOURCE: 'COUNTED',
    ABILITY: 'ABILITIES_ITEMS',
    ITEM: 'ABILITIES_ITEMS',
    ENEMY: 'ENEMIES',
    LEVEL: 'PLACES',
    ENCOUNTER: 'ENCOUNTERS_QUESTS',
    QUEST: 'ENCOUNTERS_QUESTS',
    CHARACTER: 'WORLD',
    FACTION: 'WORLD',
    SETTING: 'WORLD',
    WORLD_RULE: 'WORLD',
    TIMELINE_EVENT: 'WORLD',
    PLOT: 'WORLD',
    PLOT_BEAT: 'WORLD',
    OBJECT: 'WORLD',
    POV: 'WORLD',
    RESEARCH: 'WORLD',
    CUSTOM: 'WORLD',
    MOOD: 'LOOK_SOUND',
    TEXTURE: 'LOOK_SOUND',
    STYLE: 'LOOK_SOUND',
    ART_STYLE: 'LOOK_SOUND',
    AUDIO_CUE: 'LOOK_SOUND',
    UI_SCREEN: 'LOOK_SOUND',
    ASSET: 'TO_MAKE',
    TECH_BUDGET: 'LIMITS',
    ENGINE_TARGET: 'LIMITS',
};

export interface DocumentField {
    label: string;
    lines: string[];
}
export interface DocumentLink {
    /** The link's label read from this entry (its inverse label from the other end). */
    label: string;
    other: string;
    note: string | null;
    fields: Array<{ label: string; text: string }>;
}
export interface DocumentEntry {
    id: string;
    kind: ShippedKind;
    kindLabel: string;
    name: string;
    status: string;
    version: number;
    summary: string[];
    fields: DocumentField[];
    links: DocumentLink[];
}
/** One entry under "Still open": what it lacks, a line each. */
export interface DocumentOpenEntry {
    id: string;
    kindLabel: string;
    name: string;
    version: number;
    lines: string[];
}
export interface DocumentSection {
    id: DocumentSectionId;
    heading: string;
    entries: DocumentEntry[];
    /** Only "Still open" has any. */
    open: DocumentOpenEntry[];
}
export interface DocumentModel {
    title: string;
    subtitle: string;
    sections: DocumentSection[];
    /** Entries of a kind this version does not know, and links to one (12.2): left out, and counted. */
    unknown: number;
}

type Names = ReadonlyMap<string, string>;

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A stored value as lines of plain text, worded by its template field. */
function valueLines(def: FieldDef | RelationFieldDef | undefined, value: FieldValue, names: Names): string[] {
    if (isConditionValue(value)) return [conditionSentence(value, names)];
    if (def?.type === 'number' && typeof value === 'number') return [numberText(value, def.unit)];
    if (Array.isArray(value)) return value.map(String);
    if (def?.type === 'richtext' && typeof value === 'string') return richTextLines(value);
    if (def?.type === 'choice' && typeof value === 'string') return [def.options.find((o) => o.value === value)?.label ?? value];
    if (def?.type === 'scale' && typeof value === 'number') return [W.scale(value, def.scaleLabels.low, def.scaleLabels.high)];
    return String(value)
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l !== '');
}

function kindLabel(e: GameSnapshotEntry): string {
    return e.kind === 'CUSTOM' ? (e.customLabel ?? W.ownKind) : getTemplate(e.kind).label;
}

/** Kind by kind in the enum's order, a placed beat or event by its place, then by name. */
function inOrder(a: GameSnapshotEntry, b: GameSnapshotEntry): number {
    if (a.kind !== b.kind) return kindRank(a.kind) - kindRank(b.kind);
    if (a.orderRank !== null && b.orderRank !== null && a.orderRank !== b.orderRank) return compareRanks(a.orderRank, b.orderRank);
    return compare(a.name.toLowerCase(), b.name.toLowerCase()) || compare(a.id, b.id);
}

function linkFields(fromKind: ShippedKind, l: GameSnapshotLink, names: Names): Array<{ label: string; text: string }> {
    return relationFieldDefs(fromKind, l.type).flatMap((def) => {
        const value = l.fields[def.key];
        return value === undefined ? [] : [{ label: def.label, text: valueLines(def, value, names).join(' ') }];
    });
}

export function buildDesignDocument(game: GameSnapshot): DocumentModel {
    const byId = new Map(game.entries.map((e) => [e.id, e] as const));
    const names: Names = new Map(game.entries.map((e) => [e.id, e.name] as const));
    const from = new Map<string, GameSnapshotLink[]>();
    const into = new Map<string, GameSnapshotLink[]>();
    const push = (map: Map<string, GameSnapshotLink[]>, key: string, l: GameSnapshotLink) => {
        const list = map.get(key);
        if (list) list.push(l);
        else map.set(key, [l]);
    };
    for (const l of game.links) {
        if (!byId.has(l.fromId) || !byId.has(l.toId)) continue;
        push(from, l.fromId, l);
        push(into, l.toId, l);
    }

    const linksOf = (e: GameSnapshotEntry): DocumentLink[] => {
        const out: Array<DocumentLink & { sort: string }> = [];
        for (const l of from.get(e.id) ?? []) {
            const type = getRelationType(e.kind, l.type) ?? BUILT_IN_RELATION;
            const other = byId.get(l.toId)!;
            out.push({ label: type.label, other: other.name, note: l.note, fields: linkFields(e.kind, l, names), sort: `0 ${type.label} ${other.name.toLowerCase()} ${l.id}` });
        }
        for (const l of into.get(e.id) ?? []) {
            // A link from an entry to itself is said once, from its start.
            if (l.fromId === e.id) continue;
            const other = byId.get(l.fromId)!;
            const type = getRelationType(other.kind, l.type) ?? BUILT_IN_RELATION;
            out.push({ label: type.inverseLabel, other: other.name, note: l.note, fields: linkFields(other.kind, l, names), sort: `1 ${type.inverseLabel} ${other.name.toLowerCase()} ${l.id}` });
        }
        return out.sort((a, b) => compare(a.sort, b.sort)).map((l) => ({ label: l.label, other: l.other, note: l.note, fields: l.fields }));
    };

    const entryOf = (e: GameSnapshotEntry): DocumentEntry => ({
        id: e.id,
        kind: e.kind,
        kindLabel: kindLabel(e),
        name: e.name,
        status: W.statuses[e.status],
        version: e.version,
        summary: e.summary === null ? [] : e.summary.split('\n').map((l) => l.trim()).filter((l) => l !== ''),
        fields: getTemplate(e.kind).fields.flatMap((def) => {
            const value = e.fields[def.key];
            return value === undefined ? [] : [{ label: def.label, lines: valueLines(def, value, names) }];
        }),
        links: linksOf(e),
    });

    const ordered = [...game.entries].sort(inOrder);

    // ─── Still open ──────────────────────────────────────────────────────────────────────────────────────────────
    const openLinks = game.links.map((l) => ({ type: l.type, fromElementId: l.fromId, toElementId: l.toId }));
    const condition = (value: FieldValue | undefined): Condition | null => (value !== undefined && isConditionValue(value) ? value : null);
    const open: DocumentOpenEntry[] = [];
    for (const e of ordered) {
        const lines: string[] = [];
        const empty = getTemplate(e.kind).fields.filter((def) => def.required && e.fields[def.key] === undefined).map((def) => def.label);
        if (empty.length > 0) lines.push(`${W.open.emptyFields}: ${empty.join(', ')}`);
        if (e.kind === 'QUEST' && notDecided(condition(e.fields.needs), openersOf(e.id, openLinks))) lines.push(W.open.notDecided);
        if (e.kind === 'LEVEL') {
            const ways = (into.get(e.id) ?? []).filter((l) => l.type === 'leads_to');
            // Every way to a level that names no condition is decided by what opens the level: said of the level, once.
            if (ways.some((l) => condition(l.fields.needs) === null) && notDecided(null, openersOf(e.id, openLinks))) lines.push(W.open.notDecided);
        }
        const broken = new Set<string>();
        for (const def of getTemplate(e.kind).fields) {
            const c = condition(e.fields[def.key]);
            if (c !== null && brokenAtoms(c, names).length > 0) broken.add(def.label);
        }
        for (const l of from.get(e.id) ?? []) {
            for (const def of relationFieldDefs(e.kind, l.type)) {
                const c = condition(l.fields[def.key]);
                if (c !== null && brokenAtoms(c, names).length > 0) broken.add(`${(getRelationType(e.kind, l.type) ?? BUILT_IN_RELATION).label} ${byId.get(l.toId)!.name}`);
            }
        }
        if (broken.size > 0) lines.push(`${W.open.broken}: ${[...broken].join(', ')}`);
        if (lines.length > 0) open.push({ id: e.id, kindLabel: kindLabel(e), name: e.name, version: e.version, lines });
    }

    return {
        title: game.title,
        subtitle: W.subtitle,
        sections: DOCUMENT_SECTION_IDS.map((id) => ({
            id,
            heading: W.headings[id],
            entries: id === 'STILL_OPEN' ? [] : ordered.filter((e) => SECTION_OF[e.kind] === id).map(entryOf),
            open: id === 'STILL_OPEN' ? open : [],
        })),
        unknown: game.unknown,
    };
}

/** The line under an entry's name: its kind, its state and its version. */
export function entryLine(e: Pick<DocumentEntry, 'kindLabel' | 'status' | 'version'>): string {
    return `${e.kindLabel} · ${e.status} · ${W.version(e.version)}`;
}

/** The ids of every entry the document writes, section by section: what the three forms must agree on. */
export function documentEntryIds(model: DocumentModel): string[] {
    return model.sections.flatMap((s) => s.entries.map((e) => e.id));
}
