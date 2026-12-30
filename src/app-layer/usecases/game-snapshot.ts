/**
 * A GAME READ WHOLE (12.4, D74, D77): the one reader of what a recorded GAME version holds (`src/lib/game/snapshot.ts`),
 * and the cheaper read a spec's request makes to say what is not ready. Its own module, never part of `export-build.ts`:
 * the exporter records one when it builds a spec, 12.9 records one in a request, and nothing on the request path may
 * import the exporter's builder. Every function runs in a transaction its caller opened, after asking its permission. A
 * caller that RECORDS what it read opens it `isolationLevel: 'RepeatableRead'`: fields and version numbers are separate
 * statements, and a save between two of them would file new words under an old version.
 *
 * THE READ IS BOUNDED as the bible's bundle is (`readBibleBundle`): the stored bytes are summed before a value is
 * decrypted, and a game past the bundle's entries, links or bytes is refused `EXPORT_TOO_LARGE` (the exporter's
 * `BIBLE_TOO_LARGE`), never cut. It reads the bible alone: no scene, answer, comment, fact or person.
 *
 * ONE STATEMENT A TABLE, BY THE IDS JUST READ, NEVER THROUGH A JOIN (the fault of 2026-12-30). Over a game written a
 * minute ago the planner knows nothing of its tables: it planned a join from the fields to their entries as a pass over
 * the entries for every field, and answered each batch of ids by a pass over all the workspace's fields. So the entries
 * and the links are read first, and their fields and version numbers asked for once each, by all those ids: at the worst
 * one pass a table, and the same statements for a small game and a large one. The bounds above keep the lists of ids
 * within what one statement takes.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BibleElementRepository, BibleFieldRepository, BibleRelationFieldRepository, BibleRelationRepository, BibleRelationVersionRepository, BibleVersionRepository } from '@/app-layer/repositories/bible.repository';
import { BIBLE_EXPORT_MAX_STORED_BYTES, BUNDLE_MAX_ELEMENTS, BUNDLE_MAX_RELATIONS } from '@/app-layer/schemas/bible-transfer';
import { decodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { isGameKind, isShippedKind, SHIPPED_GAME_KINDS, type BibleElementStatus, type BibleKind, type ShippedKind } from '@/lib/bible/kinds';
import { RELATION_FIELDS_MAX } from '@/lib/bible/template-schema';
import { getFieldDef, getRelationFieldDef, getTemplate } from '@/lib/bible/templates';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ValidationError } from '@/lib/errors/types';
import { byId, type GameSnapshot, type GameSnapshotEntry, type GameSnapshotLink } from '@/lib/game/snapshot';
import { brokenConditions, SPEC_PROBLEMS_MAX, type GameCondition } from '@/lib/game/spec/refuse';
import { conditionEntries } from './condition-names';

/** Stored field rows read per entry (a template has at most a few dozen). */
const FIELDS_PER_ENTRY = 200;

function tooLarge(what: 'elements' | 'relations' | 'bytes', max: number): ValidationError {
    return new ValidationError('This game is too large to export in one file.', { reason: 'EXPORT_TOO_LARGE', what, max });
}

function inKeyOrder(fields: ReadonlyMap<string, FieldValue>): Record<string, FieldValue> {
    return Object.fromEntries([...fields].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The whole game: every live entry and link, in id order. The caller has asked for the book. */
export async function readGameSnapshot(db: PrismaTx, ctx: WorkspaceRequestContext, book: { id: string; title: string }): Promise<GameSnapshot> {
    const ws = ctx.workspaceId;
    if ((await BibleElementRepository.storedBytesOfBook(db, ws, book.id)) > BIBLE_EXPORT_MAX_STORED_BYTES) throw tooLarge('bytes', BIBLE_EXPORT_MAX_STORED_BYTES);
    const rows = await BibleElementRepository.listForExport(db, ws, book.id, BUNDLE_MAX_ELEMENTS + 1);
    if (rows.length > BUNDLE_MAX_ELEMENTS) throw tooLarge('elements', BUNDLE_MAX_ELEMENTS);
    const kindById = new Map(rows.map((r) => [r.id, r.kind as ShippedKind] as const));
    const fieldsOf = new Map<string, Map<string, FieldValue>>(rows.map((r) => [r.id, new Map()]));
    const versionOf = new Map<string, number>();
    const ids = rows.map((r) => r.id);
    // A key the template no longer has is left out, as every reader leaves it out.
    for (const f of await BibleFieldRepository.listForElements(db, ws, ids, FIELDS_PER_ENTRY)) {
        if (getFieldDef(kindById.get(f.elementId)!, f.key)) fieldsOf.get(f.elementId)!.set(f.key, decodeFieldValue(f.value));
    }
    for (const [id, version] of await BibleVersionRepository.latestNumbers(db, ws, ids)) versionOf.set(id, version);

    const read = await BibleRelationRepository.listForBook(db, ws, book.id, BUNDLE_MAX_RELATIONS + 1);
    if (read.length > BUNDLE_MAX_RELATIONS) throw tooLarge('relations', BUNDLE_MAX_RELATIONS);
    // One to an entry this version does not know goes with that entry (12.2), and is counted beside it.
    const relations = read.filter((r) => kindById.has(r.fromElementId) && kindById.has(r.toElementId));
    const relationById = new Map(relations.map((r) => [r.id, r] as const));
    const linkFields = new Map<string, Map<string, FieldValue>>(relations.map((r) => [r.id, new Map()]));
    const linkVersion = new Map<string, number>();
    const linkIds = relations.map((r) => r.id);
    for (const f of await BibleRelationFieldRepository.listForRelations(db, ws, linkIds, RELATION_FIELDS_MAX)) {
        const r = relationById.get(f.relationId)!;
        if (getRelationFieldDef(kindById.get(r.fromElementId)!, r.type, f.key)) linkFields.get(f.relationId)!.set(f.key, decodeFieldValue(f.value));
    }
    for (const [id, version] of await BibleRelationVersionRepository.latestNumbers(db, ws, linkIds)) linkVersion.set(id, version);

    const entries: GameSnapshotEntry[] = rows.map((r) => ({
        id: r.id,
        kind: r.kind as ShippedKind,
        slug: r.slug,
        name: r.name,
        customLabel: r.customLabel,
        status: r.status as BibleElementStatus,
        orderRank: r.orderRank,
        version: versionOf.get(r.id) ?? 0,
        summary: r.summary,
        fields: inKeyOrder(fieldsOf.get(r.id)!),
    }));
    const links: GameSnapshotLink[] = relations.map((r) => ({
        id: r.id,
        type: r.type,
        fromId: r.fromElementId,
        toId: r.toElementId,
        version: linkVersion.get(r.id) ?? 0,
        note: r.note,
        fields: inKeyOrder(linkFields.get(r.id)!),
    }));
    const unknown = (await BibleElementRepository.countUnknownKinds(db, ws, book.id)) + (read.length - relations.length);
    return { v: 1, bookId: book.id, title: book.title, entries: entries.sort(byId), links: links.sort(byId), unknown };
}

/** One thing to settle before a spec can be made, with the words a page needs to say where it is. */
export interface SpecProblemView {
    code: 'BROKEN_CONDITION';
    entryId: string;
    entry: string;
    /** The link that holds the condition and the name of its other end; null when the entry itself holds it. */
    linkId: string | null;
    to: string | null;
    field: string;
    label: string;
}

export interface SpecProblems {
    /** At most `SPEC_PROBLEMS_MAX`. */
    problems: SpecProblemView[];
    /** How many there are in all. */
    total: number;
}

/** The field keys of the conditions the shipped game kinds declare, and the kinds and link types that hold one. */
function conditionPlaces(): { kinds: BibleKind[]; keys: string[]; types: string[]; linkKeys: string[] } {
    const kinds = SHIPPED_GAME_KINDS.filter((k) => getTemplate(k).fields.some((f) => f.type === 'condition'));
    const links = SHIPPED_GAME_KINDS.flatMap((k) => getTemplate(k).relationTypes.filter((r) => r.fields.some((f) => f.type === 'condition')));
    const keysOf = (fields: ReadonlyArray<{ type: string; key: string }>) => fields.filter((f) => f.type === 'condition').map((f) => f.key);
    return {
        kinds,
        keys: [...new Set(kinds.flatMap((k) => keysOf(getTemplate(k).fields)))],
        types: [...new Set(links.map((r) => r.key))],
        linkKeys: [...new Set(links.flatMap((r) => keysOf(r.fields)))],
    };
}

/** The ends of links asked about in one query, as `conditionEntries` asks. */
const ENDS_READ_BATCH = 1_000;

/**
 * What stops a spec of this game, read as cheaply as it can be: the conditions alone are decrypted, not the game. The
 * exporter asks the same of the whole recorded game (`snapshotProblems`), so what changes in between is still caught.
 *
 * BY THE IDS, NEVER THROUGH A JOIN: the entries and the links that may hold a condition are read first, and their
 * conditions asked for by those ids, as `readGameSnapshot` and the structure checks (12.7) read theirs. A join from the
 * fields to their entries was planned, over a game written a minute ago, as a pass over the entries for every field. The
 * bounds are the recorded game's own: a game past them is one the exporter refuses as too large whatever its conditions.
 */
export async function readSpecProblems(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<SpecProblems> {
    const ws = ctx.workspaceId;
    const places = conditionPlaces();
    const holders = places.keys.length === 0 || places.kinds.length === 0 ? [] : await BibleElementRepository.refsOfKinds(db, ws, bookId, places.kinds, BUNDLE_MAX_ELEMENTS + 1);
    if (holders.length > BUNDLE_MAX_ELEMENTS) throw tooLarge('elements', BUNDLE_MAX_ELEMENTS);
    const holderById = new Map(holders.map((e) => [e.id, e] as const));
    const fields = holders.length === 0 ? [] : await BibleFieldRepository.valuesOfKeys(db, ws, [...holderById.keys()], places.keys);
    const ways = places.linkKeys.length === 0 || places.types.length === 0 ? [] : await BibleRelationRepository.endsOfTypes(db, ws, bookId, places.types, BUNDLE_MAX_RELATIONS + 1);
    if (ways.length > BUNDLE_MAX_RELATIONS) throw tooLarge('relations', BUNDLE_MAX_RELATIONS);
    const wayById = new Map(ways.map((r) => [r.id, r] as const));
    const linkFields = ways.length === 0 ? [] : await BibleRelationFieldRepository.valuesOfKeys(db, ws, [...wayById.keys()], places.linkKeys);
    // The two ends of each link that holds one: the first end's kind says whether the key is a condition there, and both are named.
    const endIds = [...new Set(linkFields.flatMap((f) => [wayById.get(f.relationId)!.fromElementId, wayById.get(f.relationId)!.toElementId]))];
    const endById = new Map<string, { name: string; kind: BibleKind }>();
    for (let i = 0; i < endIds.length; i += ENDS_READ_BATCH) {
        for (const e of await BibleElementRepository.namesByIds(db, ws, bookId, endIds.slice(i, i + ENDS_READ_BATCH))) endById.set(e.id, e);
    }

    const said = new Map<string, Pick<SpecProblemView, 'entry' | 'to' | 'label'>>();
    const conditions: GameCondition[] = [];
    const add = (c: GameCondition, label: string | undefined, entry: string, to: string | null) => {
        // A key two kinds share may be a condition on one of them alone.
        if (label === undefined) return;
        conditions.push(c);
        said.set(`${c.linkId ?? c.entryId}.${c.field}`, { entry, to, label });
    };
    // In id order, then by key: what is found is listed the same way whenever it is asked.
    const inOrder = <T extends { key: string }>(rows: readonly T[], idOf: (row: T) => string): T[] =>
        [...rows].sort((a, b) => (idOf(a) === idOf(b) ? (a.key < b.key ? -1 : 1) : idOf(a) < idOf(b) ? -1 : 1));
    for (const f of inOrder(fields, (r) => r.elementId)) {
        const element = holderById.get(f.elementId)!;
        const def = getFieldDef(element.kind, f.key);
        add({ entryId: f.elementId, linkId: null, field: f.key, value: decodeFieldValue(f.value) }, def?.type === 'condition' ? def.label : undefined, element.name, null);
    }
    for (const f of inOrder(linkFields, (r) => r.relationId)) {
        const way = wayById.get(f.relationId)!;
        const [from, to] = [endById.get(way.fromElementId), endById.get(way.toElementId)];
        // An end that went while this was read took its link with it.
        if (!from || !to) continue;
        const def = getRelationFieldDef(from.kind, way.type, f.key);
        add({ entryId: way.fromElementId, linkId: f.relationId, field: f.key, value: decodeFieldValue(f.value) }, def?.type === 'condition' ? def.label : undefined, from.name, to.name);
    }
    const standing = new Set((await conditionEntries(db, ctx, bookId, conditions.map((c) => c.value))).filter((e) => isShippedKind(e.kind) && isGameKind(e.kind)).map((e) => e.id));
    const broken = brokenConditions(conditions, standing);
    return { problems: broken.slice(0, SPEC_PROBLEMS_MAX).map((p) => ({ ...p, ...said.get(`${p.linkId ?? p.entryId}.${p.field}`)! })), total: broken.length };
}
