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

/** Stored field rows read per entry (a template has at most a few dozen), and entries or links read in one query. */
const FIELDS_PER_ENTRY = 200;
const READ_BATCH = 200;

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
    for (let i = 0; i < rows.length; i += READ_BATCH) {
        const ids = rows.slice(i, i + READ_BATCH).map((r) => r.id);
        // A key the template no longer has is left out, as every reader leaves it out.
        for (const f of await BibleFieldRepository.listForElements(db, ws, ids, FIELDS_PER_ENTRY)) {
            if (getFieldDef(kindById.get(f.elementId)!, f.key)) fieldsOf.get(f.elementId)!.set(f.key, decodeFieldValue(f.value));
        }
        for (const [id, version] of await BibleVersionRepository.latestNumbers(db, ws, ids)) versionOf.set(id, version);
    }

    const read = await BibleRelationRepository.listForBook(db, ws, book.id, BUNDLE_MAX_RELATIONS + 1);
    if (read.length > BUNDLE_MAX_RELATIONS) throw tooLarge('relations', BUNDLE_MAX_RELATIONS);
    // One to an entry this version does not know goes with that entry (12.2), and is counted beside it.
    const relations = read.filter((r) => kindById.has(r.fromElementId) && kindById.has(r.toElementId));
    const relationById = new Map(relations.map((r) => [r.id, r] as const));
    const linkFields = new Map<string, Map<string, FieldValue>>(relations.map((r) => [r.id, new Map()]));
    const linkVersion = new Map<string, number>();
    for (let i = 0; i < relations.length; i += READ_BATCH) {
        const ids = relations.slice(i, i + READ_BATCH).map((r) => r.id);
        for (const f of await BibleRelationFieldRepository.listForRelations(db, ws, ids, RELATION_FIELDS_MAX)) {
            const r = relationById.get(f.relationId)!;
            if (getRelationFieldDef(kindById.get(r.fromElementId)!, r.type, f.key)) linkFields.get(f.relationId)!.set(f.key, decodeFieldValue(f.value));
        }
        for (const [id, version] of await BibleRelationVersionRepository.latestNumbers(db, ws, ids)) linkVersion.set(id, version);
    }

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

/**
 * What stops a spec of this game, read as cheaply as it can be: the conditions alone are decrypted, not the game. The
 * exporter asks the same of the whole recorded game (`snapshotProblems`), so what changes in between is still caught.
 */
export async function readSpecProblems(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<SpecProblems> {
    const places = conditionPlaces();
    const fields = await BibleFieldRepository.listOfKeys(db, ctx.workspaceId, bookId, places.kinds, places.keys, BUNDLE_MAX_ELEMENTS + 1);
    if (fields.length > BUNDLE_MAX_ELEMENTS) throw tooLarge('elements', BUNDLE_MAX_ELEMENTS);
    const linkFields = await BibleRelationFieldRepository.listOfKeys(db, ctx.workspaceId, bookId, places.types, places.linkKeys, BUNDLE_MAX_RELATIONS + 1);
    if (linkFields.length > BUNDLE_MAX_RELATIONS) throw tooLarge('relations', BUNDLE_MAX_RELATIONS);

    const said = new Map<string, Pick<SpecProblemView, 'entry' | 'to' | 'label'>>();
    const conditions: GameCondition[] = [];
    const add = (c: GameCondition, label: string | undefined, entry: string, to: string | null) => {
        // A key two kinds share may be a condition on one of them alone.
        if (label === undefined) return;
        conditions.push(c);
        said.set(`${c.linkId ?? c.entryId}.${c.field}`, { entry, to, label });
    };
    for (const f of fields) {
        const def = getFieldDef(f.element.kind, f.key);
        add({ entryId: f.elementId, linkId: null, field: f.key, value: decodeFieldValue(f.value) }, def?.type === 'condition' ? def.label : undefined, f.element.name, null);
    }
    for (const f of linkFields) {
        const def = getRelationFieldDef(f.relation.from.kind, f.relation.type, f.key);
        add({ entryId: f.relation.fromElementId, linkId: f.relationId, field: f.key, value: decodeFieldValue(f.value) }, def?.type === 'condition' ? def.label : undefined, f.relation.from.name, f.relation.to.name);
    }
    const standing = new Set((await conditionEntries(db, ctx, bookId, conditions.map((c) => c.value))).filter((e) => isShippedKind(e.kind) && isGameKind(e.kind)).map((e) => e.id));
    const broken = brokenConditions(conditions, standing);
    return { problems: broken.slice(0, SPEC_PROBLEMS_MAX).map((p) => ({ ...p, ...said.get(`${p.linkId ?? p.entryId}.${p.field}`)! })), total: broken.length };
}
