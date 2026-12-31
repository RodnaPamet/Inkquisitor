/**
 * READ-ONLY SHARE LINKS (Phase 7.3, decision D46): the OWNER shares one book's bible, or one of its maps, with anyone
 * holding a link — signed out, read only, expiring and revocable.
 *
 * THE TOKEN is 32 random bytes, handed out once and stored only as its SHA-256. The link is `/share#t=<token>`: the
 * token rides in the FRAGMENT, which no browser sends to a server, so it reaches no access log, proxy, trace or
 * `Referer`; the share page POSTs it to `POST /api/share` (a PUBLIC route, rate-limited as every mutation is). A link
 * lasts at most `SHARE_LINK_TTL_DAYS_MAX` days, a book holds at most `SHARE_LINKS_PER_BOOK_MAX` live ones, and the
 * OWNER (`books.share`) creates, lists and revokes them. Links are the Author and Pro plans' (D46 answer 2: the plan
 * feature `SHARE_LINKS`, not `COLLABORATORS`), asked when a link is made AND when one is opened. Expiry is judged by
 * the DATABASE's clock everywhere (`ShareLinkRepository.dbNow`, and `countView`'s own `now()`).
 *
 * OPENING ONE (`openShareLink`) reads the link by its hash outside row-level security (`share-link-resolution`: ids,
 * codes, dates and the link's two flags), refuses a revoked, expired or unknown link, a deleted book, a deleted
 * workspace and the sample book (`SAMPLE_BOOK_SHAREABLE`), then reads EXACTLY ONE BOOK under its workspace's row-level
 * security, through a context that holds `bible.view` and nothing else and is scoped to that book (`bookScope`). No
 * usecase that writes is reachable from it but the view count; no model is called; nothing is cached. A book
 * read-only on the plan may be shared.
 *
 * WHAT IT SHOWS — and no id of any row, ever (a map's ids are replaced by `n1`, `e1`, `c1` aliases): the book's title;
 * for a BIBLE link its elements (kind, name, summary) but never a RESEARCH or STYLE element (`SHARE_HIDDEN_KINDS`:
 * research notes and the house style are working papers), their fields as plain text, and their relations to each
 * other (the relation's label and the other end's name); for a MAP link its nodes and edges, never its scene cards.
 * RELATION NOTES (a relation's note and its fields) are shown only on a link made with `includeRelationNotes`, a map's
 * STICKY NOTES (their words as plain text, nothing else of the layer) only on a map link made with
 * `includeStickyNotes` (D46 answer 3; both off by default, stored on the link and never changed after). Never the
 * manuscript, answers, comments, materials or the author bio. Every list is bounded and says when it was cut.
 *
 * VIEWS (D46 answer 13): each open adds one to the link's `viewCount` by one atomic increment, shown to the owner on
 * the sharing page; nothing about the viewer — no date, address or agent — is stored.
 *
 * AUDIT: `SHARE_LINK_CREATED` (ids, codes, and `shows`: the flags set, as codes) and `SHARE_LINK_REVOKED`. An OPEN is not audited.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BibleElementRepository, BibleFieldRepository, BibleRelationFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { ShareLinkRepository } from '@/app-layer/repositories/collaboration.repository';
import { decodeFieldValue } from '@/lib/bible/field-values';
import { mediumOf, type BibleKind } from '@/lib/bible/kinds';
import { kindLabels } from '@/lib/interview/page-model';
import { getRelationType, getTemplate, relationFieldDefs } from '@/lib/bible/templates';
import { freeformNoteTexts } from '@/lib/canvas/freeform-text';
import { isShippedMapKind, mapInMedium, type ShippedMapKind } from '@/lib/canvas/map-kinds';
import {
    SAMPLE_BOOK_SHAREABLE,
    SHARE_ELEMENTS_MAX,
    SHARE_FIELD_BYTES_MAX,
    SHARE_HIDDEN_KINDS,
    SHARE_INCLUDE_RELATION_NOTES_DEFAULT,
    SHARE_INCLUDE_STICKY_NOTES_DEFAULT,
    SHARE_LINK_TTL_DAYS_DEFAULT,
    SHARE_LINK_TTL_DAYS_MAX,
    SHARE_LINKS_FEATURE,
    SHARE_LINKS_PER_BOOK_MAX,
    SHARE_RELATIONS_MAX,
    SHARE_STICKY_NOTES_MAX,
    SHARE_VIEWS_COUNTED,
    type ShareSubject,
} from '@/lib/collaboration/vocabulary';
import { booksScope, runInWorkspaceContext, runWithoutRls, type PrismaTx } from '@/lib/db/rls-middleware';
import { emailBaseUrl } from '@/lib/email/links';
import { ConflictError, GoneError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { getPermissionsForRole, type PermissionSet } from '@/lib/permissions';
import { HtmlTextReader } from '@/lib/search/plain-text';
import { storedValuePlainText } from '@/lib/search/value-plain-text';
import { requireBook, unknownKindEntries } from './bible-common';
import { assertFeature, featureAllowed } from './entitlements';
import { readSharedMapInTx, type StoryMapView } from './story-maps';
import { conditionNames } from './condition-names';
import type { FieldValue } from '@/lib/bible/field-values';

const DAY_MS = 24 * 60 * 60 * 1000;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
/** Fields read per element of a shared bible (every template holds fewer). */
const SHARE_FIELDS_PER_ELEMENT = 200;
/** Fields read per relation (a relation type declares at most four). */
const SHARE_FIELDS_PER_RELATION = 8;

export type ShareLinkStatus = 'LIVE' | 'REVOKED' | 'EXPIRED';

export interface ShareLinkView {
    id: string;
    subject: ShareSubject;
    mapKind: ShippedMapKind | null;
    status: ShareLinkStatus;
    includeRelationNotes: boolean;
    includeStickyNotes: boolean;
    /** How many times the link was opened (D46 answer 13): a count, nothing about who. */
    viewCount: number;
    expiresAt: string;
    createdAt: string;
}

export function shareTokenHash(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function shareLinkUrl(token: string): string {
    return `${emailBaseUrl()}/share#t=${token}`;
}

type ShareRow = {
    id: string;
    subject: string;
    mapKind: string | null;
    expiresAt: Date;
    revokedAt: Date | null;
    includeRelationNotes: boolean;
    includeStickyNotes: boolean;
    viewCount: number;
    createdAt: Date;
};

function toView(r: ShareRow, now: Date): ShareLinkView {
    return {
        id: r.id,
        subject: r.subject === 'MAP' ? 'MAP' : 'BIBLE',
        mapKind: isShippedMapKind(r.mapKind ?? '') ? (r.mapKind as ShippedMapKind) : null,
        status: r.revokedAt ? 'REVOKED' : r.expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : 'LIVE',
        includeRelationNotes: r.includeRelationNotes,
        includeStickyNotes: r.includeStickyNotes,
        viewCount: r.viewCount,
        expiresAt: r.expiresAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
    };
}

export async function listShareLinks(ctx: WorkspaceRequestContext, bookId: string): Promise<{ links: ShareLinkView[]; truncated: boolean }> {
    await assertPermission(ctx, 'books.share');
    const max = SHARE_LINKS_PER_BOOK_MAX * 5;
    const { rows, now } = await runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        return { rows: await ShareLinkRepository.list(db, ctx.workspaceId, bookId, max + 1), now: await ShareLinkRepository.dbNow(db) };
    });
    return { links: rows.slice(0, max).map((r) => toView(r, now)), truncated: rows.length > max };
}

export interface CreateShareLinkInput {
    subject: ShareSubject;
    mapKind?: string;
    days?: number;
    /** D46 answer 3: show relation notes (a relation's note and fields). Off unless asked. */
    includeRelationNotes?: boolean;
    /** D46 answer 3: show a map's sticky notes as text. A map link only; off unless asked. */
    includeStickyNotes?: boolean;
}

export async function createShareLink(ctx: WorkspaceRequestContext, bookId: string, input: CreateShareLinkInput): Promise<{ link: ShareLinkView; url: string }> {
    await assertPermission(ctx, 'books.share');
    const subject = input.subject;
    if (subject !== 'BIBLE' && subject !== 'MAP') throw new ValidationError('Choose what to share.', { reason: 'SHARE_SUBJECT_INVALID' });
    const mapKind = subject === 'MAP' ? input.mapKind : undefined;
    if (subject === 'MAP' && !isShippedMapKind(mapKind ?? '')) throw new ValidationError('Choose a map.', { reason: 'MAP_KIND_INVALID' });
    if (subject === 'BIBLE' && input.mapKind !== undefined) throw new ValidationError('A bible link names no map.', { reason: 'MAP_KIND_INVALID' });
    const days = input.days ?? SHARE_LINK_TTL_DAYS_DEFAULT;
    if (!Number.isInteger(days) || days < 1 || days > SHARE_LINK_TTL_DAYS_MAX) throw new ValidationError('Choose how long the link lasts.', { reason: 'DAYS_INVALID', max: SHARE_LINK_TTL_DAYS_MAX });
    const includeRelationNotes = input.includeRelationNotes ?? SHARE_INCLUDE_RELATION_NOTES_DEFAULT;
    const includeStickyNotes = input.includeStickyNotes ?? SHARE_INCLUDE_STICKY_NOTES_DEFAULT;
    if (includeStickyNotes && subject !== 'MAP') throw new ValidationError('Only a map has sticky notes.', { reason: 'STICKY_NOTES_NOT_A_MAP' });
    const token = randomBytes(32).toString('base64url');
    const { row, now } = await runInWorkspaceContext(ctx, async (db) => {
        await assertFeature(db, ctx, SHARE_LINKS_FEATURE);
        const book = await requireBook(db, ctx, bookId);
        // 12.6: a map this project does not have is no map to share.
        if (mapKind && isShippedMapKind(mapKind) && !mapInMedium(mapKind, mediumOf(book.medium))) throw new ValidationError('Choose a map.', { reason: 'MAP_KIND_INVALID' });
        if (!SAMPLE_BOOK_SHAREABLE && (await BookRepository.isSample(db, ctx.workspaceId, bookId))) throw new ConflictError('The sample book cannot be shared.', { reason: 'SAMPLE_BOOK_NOT_SHAREABLE' });
        const now = await ShareLinkRepository.dbNow(db);
        if ((await ShareLinkRepository.countLive(db, ctx.workspaceId, bookId, now)) >= SHARE_LINKS_PER_BOOK_MAX) {
            throw new ConflictError('This book has as many live links as it may.', { reason: 'SHARE_LINKS_FULL', max: SHARE_LINKS_PER_BOOK_MAX });
        }
        const row = await ShareLinkRepository.create(db, {
            workspaceId: ctx.workspaceId,
            bookId,
            subject,
            mapKind: mapKind ?? null,
            tokenHash: shareTokenHash(token),
            expiresAt: new Date(now.getTime() + days * DAY_MS),
            createdById: ctx.userId,
            includeRelationNotes,
            includeStickyNotes,
        });
        // What the link shows beyond the defaults, as codes (D46 answer 3).
        const shows = [...(includeRelationNotes ? ['RELATION_NOTES'] : []), ...(includeStickyNotes ? ['STICKY_NOTES'] : [])];
        await logEvent(
            ctx,
            { action: 'SHARE_LINK_CREATED', entityType: 'ShareLink', entityId: row.id, details: { bookId, subject, ...(mapKind ? { mapKind } : {}), days, shows } },
            { db },
        );
        return { row, now };
    });
    return { link: toView(row, now), url: shareLinkUrl(token) };
}

export async function revokeShareLink(ctx: WorkspaceRequestContext, bookId: string, linkId: string): Promise<{ id: string; status: ShareLinkStatus }> {
    await assertPermission(ctx, 'books.share');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        const row = await ShareLinkRepository.find(db, ctx.workspaceId, bookId, linkId);
        if (!row) throw new NotFoundError('Link not found.');
        const now = await ShareLinkRepository.dbNow(db);
        if ((await ShareLinkRepository.revoke(db, ctx.workspaceId, bookId, linkId, now)) === 0) return { id: linkId, status: toView(row, now).status };
        await logEvent(ctx, { action: 'SHARE_LINK_REVOKED', entityType: 'ShareLink', entityId: linkId, details: { bookId, subject: row.subject } }, { db });
        return { id: linkId, status: 'REVOKED' };
    });
}

// ─── Opening a link (public) ─────────────────────────────────────────

export interface SharedField {
    label: string;
    text: string;
}

/** One relation as seen from an element: its label from that end, the other end's name, and — only on a link made with relation notes — its note and fields. */
export interface SharedRelation {
    label: string;
    other: string;
    note: string | null;
    fields: SharedField[];
}

export interface SharedElement {
    kind: BibleKind;
    kindLabel: string;
    name: string;
    summary: string | null;
    fields: SharedField[];
    relations: SharedRelation[];
}

/** A map edge's relation notes, on a link made with them: the two ends' names, its label, note and fields. */
export interface SharedMapRelationNote {
    from: string;
    label: string;
    to: string;
    note: string | null;
    fields: SharedField[];
}

export type SharedView =
    | { subject: 'BIBLE'; title: string; expiresAt: string; elements: SharedElement[]; /** 12.2: entries of a kind this version does not know, left out of `elements`. */ unknownKindEntries: number; truncated: boolean; relationsTruncated: boolean; relationNotes: boolean }
    | {
          subject: 'MAP';
          title: string;
          expiresAt: string;
          mapKind: ShippedMapKind;
          map: StoryMapView;
          kindLabels: Record<string, string>;
          /** Null unless the link was made with relation notes. */
          relationNotes: SharedMapRelationNote[] | null;
          /** True when the relation notes were cut at the field budget (`SHARE_FIELD_BYTES_MAX`). */
          relationNotesTruncated: boolean;
          /** The sticky notes' words; null unless the link was made with them. */
          stickyNotes: string[] | null;
          stickyNotesTruncated: boolean;
      };

/** The share's context: one workspace, one book, `bible.view` and nothing else. Never a person's. */
function shareContext(requestId: string, workspaceId: string, bookId: string): WorkspaceRequestContext {
    const reader = getPermissionsForRole('READER');
    const none = (bag: Record<string, boolean>) => Object.fromEntries(Object.keys(bag).map((k) => [k, false]));
    const permissions = Object.fromEntries(Object.entries(reader).map(([domain, bag]) => [domain, none(bag as Record<string, boolean>)])) as unknown as PermissionSet;
    permissions.bible.view = true;
    return { requestId, userId: '', workspaceId, workspaceSlug: '', role: 'READER', permissions, collaboratorKind: null, bookScope: booksScope([bookId]) };
}

function gone(reason: string): never {
    throw new GoneError('This link no longer opens.', { reason });
}

type RelationNotes = { note: string | null; fields: SharedField[] };

/**
 * How many of `items`, in order, fit `budget` stored bytes (audit A-115). The first is kept whatever its size (one
 * row's fields are bounded by its template's), so a link always shows something; the prefix stops at the first that
 * would pass the budget, so what is shown is a prefix and the cut is one fact.
 */
function prefixWithin<T extends { id: string }>(items: readonly T[], bytes: ReadonlyMap<string, number>, budget: number): number {
    let spent = 0;
    let kept = 0;
    for (const item of items) {
        const b = bytes.get(item.id) ?? 0;
        if (kept > 0 && spent + b > budget) break;
        spent += b;
        kept++;
    }
    return kept;
}

/**
 * The relations' notes and fields as text, read only when the link was made with them: for the prefix of `all`
 * whose fields fit `SHARE_FIELD_BYTES_MAX` stored bytes, measured before any is decrypted (audit A-115); `kept`
 * says how long the prefix is.
 */
async function relationNotesOf(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    all: ReadonlyArray<{ id: string; type: string; fromKind: BibleKind; note?: string | null }>,
): Promise<{ notes: Map<string, RelationNotes>; kept: number }> {
    const kept = prefixWithin(all, await BibleRelationFieldRepository.storedBytesForRelations(db, ctx.workspaceId, all.map((r) => r.id)), SHARE_FIELD_BYTES_MAX);
    const relations = all.slice(0, kept);
    const stored = await BibleRelationFieldRepository.listForRelations(db, ctx.workspaceId, relations.map((r) => r.id), SHARE_FIELDS_PER_RELATION);
    const byRelation = new Map<string, Map<string, FieldValue>>();
    for (const f of stored) byRelation.set(f.relationId, (byRelation.get(f.relationId) ?? new Map<string, FieldValue>()).set(f.key, decodeFieldValue(f.value)));
    const entryNames = await conditionNames(db, ctx, bookId, [...byRelation.values()].flatMap((m) => [...m.values()]));
    const html = new HtmlTextReader();
    const out = new Map<string, RelationNotes>();
    for (const r of relations) {
        const values = byRelation.get(r.id) ?? new Map<string, FieldValue>();
        const fields = relationFieldDefs(r.fromKind, r.type).flatMap((def) => {
            const value = values.get(def.key);
            if (value === undefined) return [];
            const text = storedValuePlainText(def, value, html, entryNames);
            return text === '' ? [] : [{ label: def.label, text }];
        });
        out.set(r.id, { note: r.note ?? null, fields });
    }
    return { notes: out, kept };
}

/** A map with every id replaced by a short alias (`n1`, `e1`, `c1`): the preview needs keys, never the rows' ids. */
function aliasMap(map: StoryMapView): { map: StoryMapView; edgeIds: string[] } {
    const aliases = new Map<string, string>();
    let n = 0;
    let c = 0;
    const node = (id: string) => aliases.get(id) ?? (aliases.set(id, `n${++n}`), aliases.get(id)!);
    for (const x of map.nodes) node(x.elementId);
    const character = (id: string) => aliases.get(id) ?? (aliases.set(id, `c${++c}`), aliases.get(id)!);
    return {
        map: {
            ...map,
            nodes: map.nodes.map((x) => ({ ...x, elementId: node(x.elementId), element: { ...x.element, versionNumber: 0 } })),
            edges: map.edges.map((e, i) => ({ ...e, relationId: `e${i + 1}`, sourceElementId: node(e.sourceElementId), targetElementId: node(e.targetElementId) })),
            participants: map.participants.map((p) => ({ ...p, eventId: node(p.eventId), characterId: character(p.characterId) })),
        },
        edgeIds: map.edges.map((e) => e.relationId),
    };
}

async function sharedMap(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    mapKind: ShippedMapKind,
    link: { includeRelationNotes: boolean; includeStickyNotes: boolean },
): Promise<Pick<Extract<SharedView, { subject: 'MAP' }>, 'map' | 'relationNotes' | 'relationNotesTruncated' | 'stickyNotes' | 'stickyNotesTruncated'>> {
    const read = await readSharedMapInTx(db, ctx, bookId, mapKind);
    const { map, edgeIds } = aliasMap(read.map);
    let relationNotes: SharedMapRelationNote[] | null = null;
    let relationNotesTruncated = false;
    if (link.includeRelationNotes && edgeIds.length > 0) {
        // One more than are listed, so a map drawing more relations than a link lists (it may draw 1,500) says its notes
        // were cut, as the budget's cut does (the final review's exports-3).
        const readRows = await BibleRelationRepository.listForShareByIds(db, ctx.workspaceId, bookId, edgeIds, SHARE_RELATIONS_MAX + 1);
        const rows = readRows.slice(0, SHARE_RELATIONS_MAX);
        const { notes, kept } = await relationNotesOf(db, ctx, bookId, rows.map((r) => ({ id: r.id, type: r.type, fromKind: r.fromKind, note: r.note })));
        relationNotesTruncated = readRows.length > rows.length || kept < rows.length;
        const nameOf = new Map(read.map.nodes.map((x) => [x.elementId, x.element.name]));
        const byId = new Map(rows.map((r) => [r.id, r]));
        relationNotes = read.map.edges.flatMap((e) => {
            const r = byId.get(e.relationId);
            const n = notes.get(e.relationId);
            if (!r || !n || (n.note === null && n.fields.length === 0)) return [];
            return [{ from: nameOf.get(e.sourceElementId) ?? '', label: e.label, to: nameOf.get(e.targetElementId) ?? '', note: n.note, fields: n.fields }];
        });
    } else if (link.includeRelationNotes) {
        relationNotes = [];
    }
    const sticky = link.includeStickyNotes ? freeformNoteTexts(read.freeform, SHARE_STICKY_NOTES_MAX) : null;
    return { map, relationNotes, relationNotesTruncated, stickyNotes: sticky?.notes ?? null, stickyNotesTruncated: sticky?.truncated ?? false };
}

export async function openShareLink(requestId: string, token: string): Promise<SharedView> {
    if (typeof token !== 'string' || !TOKEN_SHAPE.test(token)) throw new NotFoundError('Link not found.', { reason: 'SHARE_NOT_FOUND' });
    const { link, now } = await runWithoutRls({ reason: 'share-link-resolution' }, async (db) => ({
        link: await ShareLinkRepository.findByTokenHash(db, shareTokenHash(token)),
        now: await ShareLinkRepository.dbNow(db),
    }));
    if (!link) throw new NotFoundError('Link not found.', { reason: 'SHARE_NOT_FOUND' });
    if (link.revokedAt) gone('SHARE_REVOKED');
    if (link.expiresAt.getTime() <= now.getTime()) gone('SHARE_EXPIRED');
    if (link.workspace.deletedAt || link.book.deletedAt || (!SAMPLE_BOOK_SHAREABLE && link.book.sample)) gone('SHARE_GONE');
    const ctx = shareContext(requestId, link.workspaceId, link.bookId);
    return runInWorkspaceContext(ctx, async (db) => {
        if (!(await featureAllowed(db, link.workspaceId, SHARE_LINKS_FEATURE))) gone('SHARE_GONE');
        const book = await requireBook(db, ctx, link.bookId);
        // 12.2: a map of a kind this version does not know. Named, and never the whole bible in the map's place.
        // 12.6: so is one the project's medium does not have, which no link is made for (`createShareLink`).
        const mapKind = isShippedMapKind(link.mapKind) && mapInMedium(link.mapKind, mediumOf(book.medium)) ? link.mapKind : null;
        if (link.subject === 'MAP' && mapKind === null) gone('SHARE_MAP_NOT_KNOWN');
        // The view is counted only while the link still opens by the database's clock (a revoke or expiry since the read: gone).
        if (SHARE_VIEWS_COUNTED && (await ShareLinkRepository.countView(db, link.workspaceId, link.id)) === 0) gone('SHARE_EXPIRED');
        const expiresAt = link.expiresAt.toISOString();
        if (link.subject === 'MAP' && mapKind !== null) {
            return { subject: 'MAP' as const, title: book.title, expiresAt, mapKind, kindLabels: kindLabels(), ...(await sharedMap(db, ctx, link.bookId, mapKind, link)) };
        }
        const rows = await BibleElementRepository.listForShare(db, link.workspaceId, link.bookId, SHARE_HIDDEN_KINDS, SHARE_ELEMENTS_MAX + 1);
        const read = rows.slice(0, SHARE_ELEMENTS_MAX);
        // The fields' stored bytes before any field is decrypted (audit A-115; every key, so `skipKeys` is empty):
        // the elements past the budget are cut.
        const listed = read.slice(0, prefixWithin(read, await BibleFieldRepository.storedBytesForSearch(db, link.workspaceId, read.map((r) => r.id), []), SHARE_FIELD_BYTES_MAX));
        const ids = listed.map((r) => r.id);
        const fields = await BibleFieldRepository.listForElements(db, link.workspaceId, ids, SHARE_FIELDS_PER_ELEMENT);
        const byElement = new Map<string, Array<{ key: string; value: FieldValue }>>();
        for (const f of fields) byElement.set(f.elementId, [...(byElement.get(f.elementId) ?? []), { key: f.key, value: decodeFieldValue(f.value) }]);
        // 12.3: a condition is shown as its sentence, by its entries' names: a link shows no id.
        const entryNames = await conditionNames(db, ctx, link.bookId, [...byElement.values()].flat().map((f) => f.value));
        const relations = await BibleRelationRepository.listForShare(db, link.workspaceId, link.bookId, ids, link.includeRelationNotes, SHARE_RELATIONS_MAX + 1);
        const kindOf = new Map(listed.map((r) => [r.id, r.kind]));
        const nameOf = new Map(listed.map((r) => [r.id, r.name]));
        const listedRelations = relations.slice(0, SHARE_RELATIONS_MAX);
        const relationNotes = link.includeRelationNotes
            ? await relationNotesOf(
                  db,
                  ctx,
                  link.bookId,
                  listedRelations.map((r) => ({ id: r.id, type: r.type, fromKind: kindOf.get(r.fromElementId)!, note: (r as { note?: string | null }).note ?? null })),
              )
            : { notes: new Map<string, RelationNotes>(), kept: listedRelations.length };
        const notes = relationNotes.notes;
        // A relation whose notes the budget cut is cut with them: never shown without the note its link shows.
        const shownRelations = listedRelations.slice(0, relationNotes.kept);
        const relationsOf = new Map<string, SharedRelation[]>();
        for (const r of shownRelations) {
            const type = getRelationType(kindOf.get(r.fromElementId)!, r.type);
            const n = notes.get(r.id) ?? { note: null, fields: [] };
            const push = (at: string, label: string, other: string) => relationsOf.set(at, [...(relationsOf.get(at) ?? []), { label, other: nameOf.get(other) ?? '', note: n.note, fields: n.fields }]);
            push(r.fromElementId, type?.label ?? r.type, r.toElementId);
            push(r.toElementId, type?.inverseLabel ?? r.type, r.fromElementId);
        }
        const html = new HtmlTextReader();
        const elements: SharedElement[] = listed.map((r) => {
            const template = getTemplate(r.kind);
            const stored = new Map((byElement.get(r.id) ?? []).map((f) => [f.key, f.value] as const));
            return {
                kind: r.kind,
                kindLabel: r.customLabel ?? template.label,
                name: r.name,
                summary: r.summary,
                fields: template.fields.flatMap((def) => {
                    const value = stored.get(def.key);
                    if (value === undefined) return [];
                    const text = def.type === 'scale' && typeof value === 'number' ? `${value} / 5` : storedValuePlainText(def, value, html, entryNames);
                    return text === '' ? [] : [{ label: def.label, text }];
                }),
                relations: relationsOf.get(r.id) ?? [],
            };
        });
        return {
            subject: 'BIBLE' as const,
            title: book.title,
            expiresAt,
            elements,
            unknownKindEntries: await unknownKindEntries(db, link.workspaceId, book),
            truncated: rows.length > SHARE_ELEMENTS_MAX || listed.length < read.length,
            relationsTruncated: relations.length > SHARE_RELATIONS_MAX || shownRelations.length < listedRelations.length,
            relationNotes: link.includeRelationNotes,
        };
    });
}
