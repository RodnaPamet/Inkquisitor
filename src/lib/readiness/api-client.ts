/**
 * The browser's side of the readiness API (Phase 6.1, D38): the URL table over the bible's `bibleFetch` (a refusal
 * throws `BibleApiError` with its `details.reason`). Client-safe.
 */
import { bibleFetch } from '@/lib/bible/api-client';
import type { BookReadinessView, PublishingPath } from './vocabulary';

const enc = encodeURIComponent;
const book = (slug: string, bookId: string) => `/api/w/${enc(slug)}/books/${enc(bookId)}`;

export const READINESS_API = {
    readiness: (slug: string, bookId: string) => `${book(slug, bookId)}/readiness`,
    path: (slug: string, bookId: string) => `${book(slug, bookId)}/readiness/path`,
} as const;

export const readinessApi = {
    read: async (slug: string, bookId: string) => (await bibleFetch<{ readiness: BookReadinessView }>(READINESS_API.readiness(slug, bookId))).readiness,
    setPath: (slug: string, bookId: string, path: PublishingPath | null) => bibleFetch<{ path: PublishingPath | null }>(READINESS_API.path(slug, bookId), { method: 'PUT', body: { path } }),
};
