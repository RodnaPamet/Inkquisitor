/**
 * A book's AI-use record, exported (Phase 7.4; roadmap 7.4: "an exportable per-book record drawn from AiCallLog and
 * version sources"). One Markdown file, `renderAiUseRecord` over aggregates read in one transaction
 * (`AiUseRecordRepository`), downloaded from the book's Exports page.
 *
 * `books.export` (every full member who exports, and a co-author for the books granted to them, D46), and the book in
 * the caller's scope (`requireBook`). Free on every plan: it is a Markdown file about the product's own conduct, not
 * an export of the book. Nothing stored; one audit row (counts and codes, no text). A sample book's record is
 * allowed (an export, never a write).
 *
 * NO AUTHOR TEXT: the record reads no encrypted column and names the book by its id unless the owner allows its title
 * (`AI_USE_RECORD_SHOWS_TITLE`); `tests/integration/privacy-sinks.test.ts` plants a marker in every kind of author
 * text and finds none in the file.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { env } from '@/env';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { AiUseRecordRepository } from '@/app-layer/repositories/ai-use-record.repository';
import { retentionDays } from '@/lib/ai/call-log-retention';
import {
    AI_USE_RECORD_SHOWS_TITLE,
    MATERIAL_LABELS,
    SCENE_VERSION_SOURCES,
    VERSION_SOURCES,
    renderAiUseRecord,
    type AiUseRecordData,
    type SceneSource,
    type VersionSource,
} from '@/lib/ai-use/record';
import { BIBLE_KINDS, type BibleKind } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { BOOK_MATERIAL_KINDS } from '@/lib/materials/vocabulary';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { requireBook } from './bible-common';

const isSource = (s: string): s is VersionSource => (VERSION_SOURCES as readonly string[]).includes(s);
const isSceneSource = (s: string): s is SceneSource => (SCENE_VERSION_SOURCES as readonly string[]).includes(s);
const isKind = (s: string): s is BibleKind => (BIBLE_KINDS as readonly string[]).includes(s);

export interface AiUseRecordFile {
    bytes: Uint8Array;
    fileName: string;
    contentType: string;
}

/** The record's data for one book: the aggregates, read in one transaction. The caller has asked `books.export`. */
export async function readAiUseRecord(ctx: WorkspaceRequestContext, bookId: string): Promise<AiUseRecordData> {
    return runInWorkspaceContext(ctx, async (db) => {
        const book = await requireBook(db, ctx, bookId);
        const calls = await AiUseRecordRepository.calls(db, ctx.workspaceId, bookId);
        const elementVersions = (await AiUseRecordRepository.elementVersions(db, ctx.workspaceId, bookId)).filter((v): v is typeof v & { source: VersionSource } => isSource(v.source));
        const relationVersions = (await AiUseRecordRepository.relationVersions(db, ctx.workspaceId, bookId)).filter((v): v is typeof v & { source: VersionSource } => isSource(v.source));
        const kinds = await AiUseRecordRepository.kinds(db, ctx.workspaceId, bookId);
        const manuscript = await AiUseRecordRepository.manuscript(db, ctx.workspaceId, bookId);
        const materialRows = await AiUseRecordRepository.materials(db, ctx.workspaceId, bookId);

        const withSource = new Map<string, Partial<Record<VersionSource, number>>>();
        for (const r of kinds.withSource) if (isSource(r.source)) withSource.set(r.kind, { ...withSource.get(r.kind), [r.source]: r.elements });

        const materials = BOOK_MATERIAL_KINDS.map((kind) => {
            const rows = materialRows.filter((r) => r.kind === kind);
            const newest = rows.reduce<(typeof rows)[number] | null>((a, r) => (!a || r.newestVersion > a.newestVersion ? r : a), null);
            return {
                kind,
                label: MATERIAL_LABELS[kind],
                drafts: rows.filter((r) => r.origin === 'DRAFT').reduce((n, r) => n + r.count, 0),
                edits: rows.filter((r) => r.origin === 'EDIT').reduce((n, r) => n + r.count, 0),
                newestOrigin: newest ? (newest.origin === 'EDIT' ? ('EDIT' as const) : ('DRAFT' as const)) : null,
                last: newest?.last ?? null,
            };
        });

        return {
            bookId: book.id,
            title: AI_USE_RECORD_SHOWS_TITLE ? book.title : null,
            callLogRetentionDays: retentionDays(env.AI_CALL_LOG_RETENTION_DAYS),
            calls,
            elementVersions,
            relationVersions,
            kinds: kinds.entries.filter((k) => isKind(k.kind)).map((k) => ({ kind: k.kind, label: getTemplate(k.kind as BibleKind).label, entries: k.entries, withSource: withSource.get(k.kind) ?? {} })),
            liveScenes: manuscript.liveScenes,
            sceneVersions: manuscript.versions.filter((v): v is typeof v & { source: SceneSource } => isSceneSource(v.source)),
            materials,
        };
    });
}

/** The record as a Markdown file, with its audit row. */
export async function exportAiUseRecord(ctx: WorkspaceRequestContext, bookId: string): Promise<AiUseRecordFile> {
    await assertPermission(ctx, 'books.export');
    const data = await readAiUseRecord(ctx, bookId);
    const markdown = renderAiUseRecord(data);
    await logEvent(ctx, {
        action: 'AI_USE_RECORD_EXPORTED',
        entityType: 'Book',
        entityId: bookId,
        details: {
            calls: data.calls.reduce((n, c) => n + c.count, 0),
            entryVersions: data.elementVersions.reduce((n, v) => n + v.count, 0),
            sceneVersions: data.sceneVersions.reduce((n, v) => n + v.count, 0),
        },
    });
    return { bytes: new TextEncoder().encode(markdown), fileName: `ai-use-record-${bookId}.md`, contentType: 'text/markdown; charset=utf-8' };
}
