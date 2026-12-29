/**
 * A game's bible as its SPEC (12.4, D77): a pure function of the recorded game and of what was asked, so the same bible
 * gives the same bytes on any machine, on any day. No clock, no database, no random source, and no number of an export.
 *
 *   rows      every live entry of a shipped game kind, with its status. Every field of its template is written: a figure as
 *             `{ n, unit }`, the words a player reads as `{ textId, text }`, a choice as its option, a condition as it is
 *             stored, and AN EMPTY FIELD AS `null`, never left out (a reader keeps the old value of a field it is not told
 *             of). Design prose is written only `WITH_DESIGN_TEXT`; rich text then leaves as plain text.
 *   links     every link a game entry starts, by the type its template declares; `related_to` says nothing an engine can
 *             use and is counted instead.
 *   refs      the story's entries a written link points at: id, kind, key and name, nothing else.
 *   tags      `ink.kind.<kind>`, `ink.<tagKey>.<option>` for a choice whose template names one, and the author's own as
 *             `own.<words>`. One that folds to nothing is counted, never sent empty.
 *   leftOut   what the file does not hold, each with its count, zeros included.
 *
 * MATCH BY ID. A row's `id` and a text's `textId` never come from words, so a rename moves neither. `source` says which
 * version was read; it moves for a design note too, so a reader compares a row without it.
 *
 * A condition whose entry was deleted is written as it stands and `refuse.ts` refuses the file: it is never `null`, which
 * would read as "no lock".
 */
import { createHash } from 'node:crypto';
import { canonicalCondition, type Condition } from '@/lib/bible/condition';
import type { FieldValue } from '@/lib/bible/field-values';
import { isGameKind } from '@/lib/bible/kinds';
import { BUILT_IN_RELATION_KEY } from '@/lib/bible/template-schema';
import { getRelationType, getTemplate } from '@/lib/bible/templates';
import { isConditionValue } from '@/lib/bible/value-shape';
import { HtmlTextReader } from '@/lib/search/plain-text';
import { byId, type GameSnapshot, type GameSnapshotEntry, type GameSnapshotLink } from '../snapshot';
import { GAME_SPEC_FORMAT, GAME_SPEC_FORMAT_VERSION, isDesignText, isPlayerText, SPEC_LEFT_OUT, type GameSpec, type GameSpecLink, type GameSpecRow, type SpecDetail, type SpecFieldDef, type SpecLeftOut, type SpecValue } from './schema';

export interface GameSpecOptions {
    language: string;
    detail: SpecDetail;
}

/** The list field of every game kind that holds the author's own words for sorting: it leaves as `own.` tags. */
export const OWN_TAGS_FIELD = 'tags';

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The author's words as a tag's last part: accents dropped, lower case, everything else one `_`. Empty when nothing is left. */
export function foldTag(words: string): string {
    return words
        .normalize('NFKD')
        .replace(/\p{M}+/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
}

/** The id a player's text keeps through a rewrite and a rename. */
export function textIdOf(ownerId: string, fieldKey: string): string {
    return `${ownerId}.${fieldKey}`;
}

function filled(value: FieldValue | undefined): value is FieldValue {
    return value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0);
}

class SpecBuilder {
    private readonly html = new HtmlTextReader();
    private readonly counts = new Map<SpecLeftOut, number>(SPEC_LEFT_OUT.map((what) => [what, 0]));

    constructor(private readonly detail: SpecDetail) {}

    leave(what: SpecLeftOut, count = 1): void {
        this.counts.set(what, this.counts.get(what)! + count);
    }

    leftOut(): GameSpec['leftOut'] {
        return SPEC_LEFT_OUT.map((what) => ({ what, count: this.counts.get(what)! })).sort((a, b) => byCodeUnit(a.what, b.what));
    }

    private value(ownerId: string, def: SpecFieldDef, value: FieldValue | undefined): SpecValue {
        if (!filled(value)) return null;
        if (isPlayerText(def)) return { textId: textIdOf(ownerId, def.key), text: value as string };
        if (def.type === 'number') return { n: value as number, unit: def.unit };
        if (def.type === 'richtext' && typeof value === 'string') return this.html.read(value) || null;
        // Members in one order whatever the snapshot held them in; the author's order of a list is kept.
        if (isConditionValue(value)) return JSON.parse(canonicalCondition(value)) as Condition;
        return value;
    }

    /** `asTags`: the list that leaves as tags, so it is not left out. */
    fields(ownerId: string, defs: readonly SpecFieldDef[], held: Readonly<Record<string, FieldValue>>, asTags: string | null): Record<string, SpecValue> {
        const out: Record<string, SpecValue> = {};
        for (const def of defs) {
            const value = this.value(ownerId, def, held[def.key]);
            if (isDesignText(def) && this.detail === 'DATA_ONLY') {
                if (value !== null && def.key !== asTags) this.leave('DESIGN_TEXT');
            } else {
                out[def.key] = value;
            }
        }
        return out;
    }

    private tags(entry: GameSnapshotEntry): string[] {
        const tags = new Set([`ink.kind.${entry.kind.toLowerCase()}`]);
        for (const def of getTemplate(entry.kind).fields) {
            const value = entry.fields[def.key];
            if (def.type === 'choice' && def.tagKey && typeof value === 'string' && value !== '') tags.add(`ink.${def.tagKey}.${value}`);
        }
        const own = entry.fields[OWN_TAGS_FIELD];
        for (const words of Array.isArray(own) ? own : []) {
            const folded = foldTag(words);
            if (folded === '') this.leave('UNWRITABLE_TAG');
            else tags.add(`own.${folded}`);
        }
        return [...tags].sort(byCodeUnit);
    }

    row(entry: GameSnapshotEntry): GameSpecRow {
        if (filled(entry.summary ?? undefined)) this.leave('SUMMARY');
        return {
            id: entry.id,
            kind: entry.kind,
            key: entry.slug,
            name: entry.name,
            status: entry.status,
            source: { id: entry.id, version: entry.version },
            tags: this.tags(entry),
            fields: this.fields(entry.id, getTemplate(entry.kind).fields, entry.fields, OWN_TAGS_FIELD),
        };
    }

    link(link: GameSnapshotLink, defs: readonly SpecFieldDef[]): GameSpecLink {
        // A link's note has no field in the file, whatever was asked for: it is prose, and it is counted as prose.
        if (filled(link.note ?? undefined)) this.leave('DESIGN_TEXT');
        return {
            id: link.id,
            type: link.type,
            from: link.fromId,
            to: link.toId,
            source: { id: link.id, version: link.version },
            fields: this.fields(link.id, defs, link.fields, null),
        };
    }
}

/** The spec of the game this snapshot recorded. Ask `refuseGameSpec` of the answer before it is handed out. */
export function buildGameSpec(snapshot: GameSnapshot, options: GameSpecOptions): GameSpec {
    const build = new SpecBuilder(options.detail);
    const entries = new Map(snapshot.entries.map((e) => [e.id, e] as const));
    build.leave('NOT_KNOWN', snapshot.unknown);

    const rows = snapshot.entries.filter((e) => isGameKind(e.kind)).sort(byId).map((e) => build.row(e));

    const links: GameSpecLink[] = [];
    const pointedAt = new Set<string>();
    for (const link of [...snapshot.links].sort(byId)) {
        const from = entries.get(link.fromId);
        const to = entries.get(link.toId);
        if (!from || !to || !(isGameKind(from.kind) || isGameKind(to.kind))) continue;
        if (link.type === BUILT_IN_RELATION_KEY) {
            build.leave('RELATED_LINK');
            continue;
        }
        const type = getRelationType(from.kind, link.type);
        // A type this version's template does not declare (a later release wrote it): not known, so not written.
        if (!type) {
            build.leave('NOT_KNOWN');
            continue;
        }
        links.push(build.link(link, type.fields));
        if (!isGameKind(to.kind)) pointedAt.add(to.id);
    }

    const story = snapshot.entries.filter((e) => !isGameKind(e.kind)).sort(byId);
    for (const e of story) {
        if (e.kind === 'CUSTOM') build.leave('CUSTOM_ENTRY');
        else if (!pointedAt.has(e.id)) build.leave('UNLINKED_STORY_ENTRY');
    }

    return {
        format: GAME_SPEC_FORMAT,
        formatVersion: GAME_SPEC_FORMAT_VERSION,
        bookId: snapshot.bookId,
        language: options.language,
        detail: options.detail,
        rows,
        links,
        refs: story.filter((e) => pointedAt.has(e.id)).map((e) => ({ id: e.id, kind: e.kind, key: e.slug, name: e.name })),
        leftOut: build.leftOut(),
    };
}

function sorted(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sorted);
    if (typeof value !== 'object' || value === null) return value;
    const from = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(from).sort(byCodeUnit).map((k) => [k, sorted(from[k])] as const));
}

/** JSON as this product writes a file another program reads: keys in order, two spaces, `\n`, one at the end. */
export function serialiseSorted(value: unknown): string {
    return `${JSON.stringify(sorted(value), null, 2)}\n`;
}

/** The file's text (UTF-8 when it is written). */
export function serialiseGameSpec(spec: GameSpec): string {
    return serialiseSorted(spec);
}

/** The SHA-256 of the file's bytes, in hex: what a spec is named by. */
export function specSha256(serialised: string): string {
    return createHash('sha256').update(serialised, 'utf8').digest('hex');
}
