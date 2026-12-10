/**
 * READ-ONLY SHARE LINKS (Phase 7.3, decision D46): the OWNER shares one book's bible, or one of its maps, with anyone
 * holding a link — signed out, read only, expiring and revocable.
 *
 * THE TOKEN is 32 random bytes, handed out once and stored only as its SHA-256. The link is `/share#t=<token>`: the
 * token rides in the FRAGMENT, which no browser sends to a server, so it reaches no access log, proxy, trace or
 * `Referer`; the share page POSTs it to `POST /api/share` (a PUBLIC route, rate-limited as every mutation is). A link
 * lasts at most `SHARE_LINK_TTL_DAYS_MAX` days, a book holds at most `SHARE_LINKS_PER_BOOK_MAX` live ones, and the
 * OWNER (`books.share`) creates, lists and revokes them. Links, like collaborators, are the Pro plan's
 * (`SHARE_LINKS_NEED_COLLABORATORS`), asked when a link is made AND when one is opened.
 *
 * OPENING ONE (`openShareLink`) reads the link by its hash outside row-level security (`share-link-resolution`: ids,
 * codes and dates), refuses a revoked, expired or unknown link, a deleted book, a deleted workspace and the sample book
 * (`SAMPLE_BOOK_SHAREABLE`), then reads EXACTLY ONE BOOK under its workspace's row-level security, through a context
 * that holds `bible.view` and nothing else and is scoped to that book (`bookScope`). No usecase that writes is
 * reachable from it; no model is called; nothing is cached. A book read-only on the plan may be shared.
 *
 * WHAT IT SHOWS: the book's title; for a BIBLE link its elements (kind, name, summary) and their fields as plain text
 * — never relation notes (`SHARE_SHOWS_RELATION_NOTES`), never the manuscript, answers, comments or anything else; for
 * a MAP link its nodes and edges, never its sticky notes (`SHARE_SHOWS_STICKY_NOTES`) or scene cards. Every list is
 * bounded and says when it was cut.
 *
 * AUDIT: `SHARE_LINK_CREATED` and `SHARE_LINK_REVOKED` (ids and codes). An OPEN is not audited, by decision: a view
 * would be a row per visitor in the author's trail, with nothing of who viewed (an owner question: a view count).
 */
import { createHash, randomBytes } from 'node:crypto';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BibleElementRepository, BibleFieldRepository } from '@/app-layer/repositories/bible.repository';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { ShareLinkRepository } from '@/app-layer/repositories/collaboration.repository';
import { decodeFieldValue } from '@/lib/bible/field-values';
import type { BibleKind } from '@/lib/bible/kinds';
import { kindLabels } from '@/lib/interview/page-model';
import { getTemplate } from '@/lib/bible/templates';
import { STORY_MAP_KINDS, type StoryMapKindValue } from '@/lib/canvas/map-kinds';
import {
    SAMPLE_BOOK_SHAREABLE,
    SHARE_ELEMENTS_MAX,
    SHARE_LINK_TTL_DAYS_DEFAULT,
    SHARE_LINK_TTL_DAYS_MAX,
    SHARE_LINKS_NEED_COLLABORATORS,
    SHARE_LINKS_PER_BOOK_MAX,
    type ShareSubject,
} from '@/lib/collaboration/vocabulary';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { emailBaseUrl } from '@/lib/email/links';
import { ConflictError, GoneError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { getPermissionsForRole, type PermissionSet } from '@/lib/permissions';
import { fieldValuePlainText } from '@/lib/search/plain-text';
import { requireBook } from './bible-common';
import { assertFeature, featureAllowed } from './entitlements';
import { readSharedMapInTx, type StoryMapView } from './story-maps';

const DAY_MS = 24 * 60 * 60 * 1000;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
/** Fields read per element of a shared bible (every template holds fewer). */
const SHARE_FIELDS_PER_ELEMENT = 200;

export type ShareLinkStatus = 'LIVE' | 'REVOKED' | 'EXPIRED';

export interface ShareLinkView {
    id: string;
    subject: ShareSubject;
    mapKind: StoryMapKindValue | null;
    status: ShareLinkStatus;
    expiresAt: string;
    createdAt: string;
}

export function shareTokenHash(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function shareLinkUrl(token: string): string {
    return `${emailBaseUrl()}/share#t=${token}`;
}

function toView(r: { id: string; subject: string; mapKind: string | null; expiresAt: Date; revokedAt: Date | null; createdAt: Date }, now: Date): ShareLinkView {
    return {
        id: r.id,
        subject: r.subject === 'MAP' ? 'MAP' : 'BIBLE',
        mapKind: (STORY_MAP_KINDS as readonly string[]).includes(r.mapKind ?? '') ? (r.mapKind as StoryMapKindValue) : null,
        status: r.revokedAt ? 'REVOKED' : r.expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : 'LIVE',
        expiresAt: r.expiresAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
    };
}

export async function listShareLinks(ctx: WorkspaceRequestContext, bookId: string): Promise<{ links: ShareLinkView[]; truncated: boolean }> {
    await assertPermission(ctx, 'books.share');
    const max = SHARE_LINKS_PER_BOOK_MAX * 5;
    const rows = await runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        return ShareLinkRepository.list(db, ctx.workspaceId, bookId, max + 1);
    });
    const now = new Date();
    return { links: rows.slice(0, max).map((r) => toView(r, now)), truncated: rows.length > max };
}

export interface CreateShareLinkInput {
    subject: ShareSubject;
    mapKind?: string;
    days?: number;
}

export async function createShareLink(ctx: WorkspaceRequestContext, bookId: string, input: CreateShareLinkInput): Promise<{ link: ShareLinkView; url: string }> {
    await assertPermission(ctx, 'books.share');
    const subject = input.subject;
    if (subject !== 'BIBLE' && subject !== 'MAP') throw new ValidationError('Choose what to share.', { reason: 'SHARE_SUBJECT_INVALID' });
    const mapKind = subject === 'MAP' ? input.mapKind : undefined;
    if (subject === 'MAP' && !(STORY_MAP_KINDS as readonly string[]).includes(mapKind ?? '')) throw new ValidationError('Choose a map.', { reason: 'MAP_KIND_INVALID' });
    if (subject === 'BIBLE' && input.mapKind !== undefined) throw new ValidationError('A bible link names no map.', { reason: 'MAP_KIND_INVALID' });
    const days = input.days ?? SHARE_LINK_TTL_DAYS_DEFAULT;
    if (!Number.isInteger(days) || days < 1 || days > SHARE_LINK_TTL_DAYS_MAX) throw new ValidationError('Choose how long the link lasts.', { reason: 'DAYS_INVALID', max: SHARE_LINK_TTL_DAYS_MAX });
    const token = randomBytes(32).toString('base64url');
    const { row, now } = await runInWorkspaceContext(ctx, async (db) => {
        if (SHARE_LINKS_NEED_COLLABORATORS) await assertFeature(db, ctx, 'COLLABORATORS');
        await requireBook(db, ctx, bookId);
        if (!SAMPLE_BOOK_SHAREABLE && (await BookRepository.isSample(db, ctx.workspaceId, bookId))) throw new ConflictError('The sample book cannot be shared.', { reason: 'SAMPLE_BOOK_NOT_SHAREABLE' });
        const now = new Date();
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
        });
        await logEvent(ctx, { action: 'SHARE_LINK_CREATED', entityType: 'ShareLink', entityId: row.id, details: { bookId, subject, ...(mapKind ? { mapKind } : {}), days } }, { db });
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
        const now = new Date();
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

export interface SharedElement {
    kind: BibleKind;
    kindLabel: string;
    name: string;
    summary: string | null;
    fields: SharedField[];
}

export type SharedView =
    | { subject: 'BIBLE'; title: string; expiresAt: string; elements: SharedElement[]; truncated: boolean }
    | { subject: 'MAP'; title: string; expiresAt: string; mapKind: StoryMapKindValue; map: StoryMapView; kindLabels: Record<string, string> };

/** The share's context: one workspace, one book, `bible.view` and nothing else. Never a person's. */
function shareContext(requestId: string, workspaceId: string, bookId: string): WorkspaceRequestContext {
    const reader = getPermissionsForRole('READER');
    const none = (bag: Record<string, boolean>) => Object.fromEntries(Object.keys(bag).map((k) => [k, false]));
    const permissions = Object.fromEntries(Object.entries(reader).map(([domain, bag]) => [domain, none(bag as Record<string, boolean>)])) as unknown as PermissionSet;
    permissions.bible.view = true;
    return { requestId, userId: '', workspaceId, workspaceSlug: '', role: 'READER', permissions, collaboratorKind: null, bookScope: [bookId] };
}

function gone(reason: string): never {
    throw new GoneError('This link no longer opens.', { reason });
}

export async function openShareLink(requestId: string, token: string): Promise<SharedView> {
    if (typeof token !== 'string' || !TOKEN_SHAPE.test(token)) throw new NotFoundError('Link not found.', { reason: 'SHARE_NOT_FOUND' });
    const link = await runWithoutRls({ reason: 'share-link-resolution' }, (db) => ShareLinkRepository.findByTokenHash(db, shareTokenHash(token)));
    if (!link) throw new NotFoundError('Link not found.', { reason: 'SHARE_NOT_FOUND' });
    if (link.revokedAt) gone('SHARE_REVOKED');
    if (link.expiresAt.getTime() <= Date.now()) gone('SHARE_EXPIRED');
    if (link.workspace.deletedAt || link.book.deletedAt || (!SAMPLE_BOOK_SHAREABLE && link.book.sample)) gone('SHARE_GONE');
    const ctx = shareContext(requestId, link.workspaceId, link.bookId);
    return runInWorkspaceContext(ctx, async (db) => {
        if (SHARE_LINKS_NEED_COLLABORATORS && !(await featureAllowed(db, link.workspaceId, 'COLLABORATORS'))) gone('SHARE_GONE');
        const book = await requireBook(db, ctx, link.bookId);
        const expiresAt = link.expiresAt.toISOString();
        if (link.subject === 'MAP' && (STORY_MAP_KINDS as readonly string[]).includes(link.mapKind ?? '')) {
            const mapKind = link.mapKind as StoryMapKindValue;
            return { subject: 'MAP' as const, title: book.title, expiresAt, mapKind, map: await readSharedMapInTx(db, ctx, link.bookId, mapKind), kindLabels: kindLabels() };
        }
        const rows = await BibleElementRepository.listForExport(db, link.workspaceId, link.bookId, SHARE_ELEMENTS_MAX + 1);
        const listed = rows.slice(0, SHARE_ELEMENTS_MAX);
        const fields = await BibleFieldRepository.listForElements(db, link.workspaceId, listed.map((r) => r.id), SHARE_FIELDS_PER_ELEMENT);
        const byElement = new Map<string, Array<{ key: string; value: string }>>();
        for (const f of fields) byElement.set(f.elementId, [...(byElement.get(f.elementId) ?? []), f]);
        const elements: SharedElement[] = listed.map((r) => {
            const template = getTemplate(r.kind);
            const stored = new Map((byElement.get(r.id) ?? []).map((f) => [f.key, f.value] as const));
            return {
                kind: r.kind,
                kindLabel: r.customLabel ?? template.label,
                name: r.name,
                summary: r.summary,
                fields: template.fields.flatMap((def) => {
                    const raw = stored.get(def.key);
                    if (raw === undefined) return [];
                    const value = decodeFieldValue(raw);
                    const text = def.type === 'scale' && typeof value === 'number' ? `${value} / 5` : fieldValuePlainText(def, value);
                    return text === '' ? [] : [{ label: def.label, text }];
                }),
            };
        });
        return { subject: 'BIBLE' as const, title: book.title, expiresAt, elements, truncated: rows.length > SHARE_ELEMENTS_MAX };
    });
}
