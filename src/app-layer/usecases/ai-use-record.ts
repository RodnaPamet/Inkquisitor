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
 * NO AUTHOR TEXT UNLESS ASKED: the record reads no encrypted column and names the book by its id. The book's title is
 * the one exception, and only when the author asks for it on this download (`includeTitle`, owner decision
 * 2026-12-10; off by default, `AI_USE_RECORD_TITLE_DEFAULT`): author text by consent. The audit row records only
 * whether it was asked (a boolean), never the title. `tests/integration/privacy-sinks.test.ts` plants a marker in
 * every kind of author text and finds none in the default file, and only the title in the one asked for.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { env } from '@/env';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { AiUseRecordRepository } from '@/app-layer/repositories/ai-use-record.repository';
import { retentionDays } from '@/lib/ai/call-log-retention';
import {
    AI_USE_RECORD_TITLE_DEFAULT,
    MATERIAL_LABELS,
    SCENE_VERSION_SOURCES,
    VERSION_SOURCES,
    renderAiUseRecord,
    type AiUseRecordData,
    type SceneSource,
    type VersionSource,
} from '@/lib/ai-use/record';
import { isShippedKind, kindInMedium, mediumOf } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { BOOK_MATERIAL_KINDS } from '@/lib/materials/vocabulary';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { requireBook } from './bible-common';

const isSource = (s: string): s is VersionSource => (VERSION_SOURCES as readonly string[]).includes(s);
const isSceneSource = (s: string): s is SceneSource => (SCENE_VERSION_SOURCES as readonly string[]).includes(s);

export interface AiUseRecordFile {
    bytes: Uint8Array;
    fileName: string;
    contentType: string;
}

/** The record's data for one book: the aggregates, read in one transaction. The caller has asked `books.export`. */
export interface AiUseRecordOptions {
    /** Name the book's title in the record: the author's choice on this download (default `AI_USE_RECORD_TITLE_DEFAULT`). */
    includeTitle?: boolean;
}

export async function readAiUseRecord(ctx: WorkspaceRequestContext, bookId: string, options: AiUseRecordOptions = {}): Promise<AiUseRecordData> {
    const includeTitle = options.includeTitle ?? AI_USE_RECORD_TITLE_DEFAULT;
    return runInWorkspaceContext(ctx, async (db) => {
        const book = await requireBook(db, ctx, bookId);
        const medium = mediumOf(book.medium);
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
            title: includeTitle ? book.title : null,
            callLogRetentionDays: retentionDays(env.AI_CALL_LOG_RETENTION_DAYS),
            calls,
            elementVersions,
            relationVersions,
            kinds: kinds.entries.flatMap((k) => (kindInMedium(medium, k.kind) ? [{ kind: k.kind, label: getTemplate(k.kind).label, entries: k.entries, withSource: withSource.get(k.kind) ?? {} }] : [])),
            unknownKindEntries: kinds.entries.reduce((n, k) => (isShippedKind(k.kind) ? n : n + k.entries), 0),
            liveScenes: manuscript.liveScenes,
            sceneVersions: manuscript.versions.filter((v): v is typeof v & { source: SceneSource } => isSceneSource(v.source)),
            materials,
        };
    });
}

/** The record as a Markdown file, with its audit row. */
export async function exportAiUseRecord(ctx: WorkspaceRequestContext, bookId: string, options: AiUseRecordOptions = {}): Promise<AiUseRecordFile> {
    await assertPermission(ctx, 'books.export');
    const includeTitle = options.includeTitle ?? AI_USE_RECORD_TITLE_DEFAULT;
    const data = await readAiUseRecord(ctx, bookId, { includeTitle });
    const markdown = renderAiUseRecord(data);
    await logEvent(ctx, {
        action: 'AI_USE_RECORD_EXPORTED',
        entityType: 'Book',
        entityId: bookId,
        details: {
            calls: data.calls.reduce((n, c) => n + c.count, 0),
            entryVersions: data.elementVersions.reduce((n, v) => n + v.count, 0),
            sceneVersions: data.sceneVersions.reduce((n, v) => n + v.count, 0),
            titleIncluded: includeTitle,
        },
    });
    return { bytes: new TextEncoder().encode(markdown), fileName: `ai-use-record-${bookId}.md`, contentType: 'text/markdown; charset=utf-8' };
}
