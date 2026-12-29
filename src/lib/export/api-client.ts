/**
 * The browser's side of the exports API (Phase 6.2, D39): the URL table over the bible's `bibleFetch` (a refusal
 * throws `BibleApiError` with its `details.reason`). Types only from the usecase. Client-safe.
 */
import { bibleDownload, bibleFetch, bibleUpload } from '@/lib/bible/api-client';
import type { CoverView, ExportsPageView, ExportView, IssuedDownload } from '@/app-layer/usecases/exports';
import type { SpecProblems } from '@/app-layer/usecases/game-snapshot';
import type { ExportRequest } from './options';

export type { CoverView, ExportsPageView, ExportView, IssuedDownload, SpecProblems };

const enc = encodeURIComponent;
const exportsOf = (slug: string, bookId: string) => `/api/w/${enc(slug)}/books/${enc(bookId)}/exports`;

export const EXPORTS_API = {
    page: exportsOf,
    one: (slug: string, bookId: string, exportId: string) => `${exportsOf(slug, bookId)}/${enc(exportId)}`,
    rebuild: (slug: string, bookId: string, exportId: string) => `${exportsOf(slug, bookId)}/${enc(exportId)}/rebuild`,
    download: (slug: string, bookId: string, exportId: string) => `${exportsOf(slug, bookId)}/${enc(exportId)}/download`,
    cover: (slug: string, bookId: string) => `${exportsOf(slug, bookId)}/cover`,
} as const;

export const exportsApi = {
    page: (slug: string, bookId: string) => bibleFetch<ExportsPageView>(EXPORTS_API.page(slug, bookId)),
    request: async (slug: string, bookId: string, request: ExportRequest) => (await bibleFetch<{ export: ExportView }>(EXPORTS_API.page(slug, bookId), { method: 'POST', body: request })).export,
    rebuild: async (slug: string, bookId: string, exportId: string) => (await bibleFetch<{ export: ExportView }>(EXPORTS_API.rebuild(slug, bookId, exportId), { method: 'POST' })).export,
    /** Issue the signed URL, then fetch the file from it (a refusal is shown, never saved as the file). */
    download: async (slug: string, bookId: string, exportId: string, fallbackName: string) => {
        const issued = await bibleFetch<IssuedDownload>(EXPORTS_API.download(slug, bookId, exportId), { method: 'POST' });
        return bibleDownload(issued.url, fallbackName);
    },
    uploadCover: async (slug: string, bookId: string, file: File) => (await bibleUpload<{ cover: CoverView }>(EXPORTS_API.cover(slug, bookId), file, file.type || 'application/octet-stream')).cover,
    removeCover: (slug: string, bookId: string) => bibleFetch<{ removed: number }>(EXPORTS_API.cover(slug, bookId), { method: 'DELETE' }),
};
