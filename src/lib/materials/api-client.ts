/**
 * The browser's side of the materials API (Phase 6.3, D40): the URL table over the bible's `bibleFetch` (a refusal
 * throws `BibleApiError` with its `details.reason`). Client-safe; types only from the usecase.
 */
import type { AuthorBioPage, MaterialCard, MaterialsPage, QueryVariantView, VersionsPage, VersionView } from '@/app-layer/usecases/materials';
import { bibleFetch } from '@/lib/bible/api-client';
import { materialSlug, type MaterialKind } from './vocabulary';

export type { AuthorBioPage, CitationView, DraftAvailability, MaterialCard, MaterialsPage, QuestionView, QueryVariantView, VersionsPage, VersionView } from '@/app-layer/usecases/materials';

const enc = encodeURIComponent;
const book = (slug: string, bookId: string) => `/api/w/${enc(slug)}/books/${enc(bookId)}/materials`;
const bio = (slug: string) => `/api/w/${enc(slug)}/author-bio`;

export const MATERIALS_API = {
    page: (slug: string, bookId: string) => book(slug, bookId),
    answers: (slug: string, bookId: string, kind: MaterialKind) => `${book(slug, bookId)}/${materialSlug(kind)}/answers`,
    draft: (slug: string, bookId: string, kind: MaterialKind) => `${book(slug, bookId)}/${materialSlug(kind)}/draft`,
    versions: (slug: string, bookId: string, kind: MaterialKind) => `${book(slug, bookId)}/${materialSlug(kind)}/versions`,
    version: (slug: string, bookId: string, kind: MaterialKind, n: number) => `${book(slug, bookId)}/${materialSlug(kind)}/versions/${n}`,
    variants: (slug: string, bookId: string) => `${book(slug, bookId)}/query-letters`,
    variant: (slug: string, bookId: string, id: string) => `${book(slug, bookId)}/query-letters/${enc(id)}`,
    bio: (slug: string) => bio(slug),
    bioAnswers: (slug: string) => `${bio(slug)}/answers`,
    bioDraft: (slug: string) => `${bio(slug)}/draft`,
    bioVersions: (slug: string) => `${bio(slug)}/versions`,
    bioVersion: (slug: string, n: number) => `${bio(slug)}/versions/${n}`,
} as const;

export interface EditItem {
    id?: string;
    text: string;
    para?: boolean;
}

/** What a material's card does: the book's materials and the bio share one shape, so they share one component. */
export interface MaterialActions {
    saveAnswers(answers: Array<{ key: string; text: string }>): Promise<void>;
    draft(confirmWorstCaseMicroUsd: number): Promise<void>;
    edit(baseVersion: number, items: EditItem[]): Promise<void>;
    versions(before: number | null): Promise<VersionsPage>;
    version(n: number): Promise<VersionView>;
}

export const materialsApi = {
    page: (slug: string, bookId: string) => bibleFetch<MaterialsPage>(MATERIALS_API.page(slug, bookId)),
    saveAnswers: (slug: string, bookId: string, kind: MaterialKind, answers: Array<{ key: string; text: string }>) => bibleFetch<MaterialCard>(MATERIALS_API.answers(slug, bookId, kind), { method: 'PUT', body: { answers } }),
    draft: (slug: string, bookId: string, kind: MaterialKind, confirmWorstCaseMicroUsd: number) => bibleFetch<MaterialCard>(MATERIALS_API.draft(slug, bookId, kind), { method: 'POST', body: { confirmWorstCaseMicroUsd } }),
    edit: (slug: string, bookId: string, kind: MaterialKind, baseVersion: number, items: EditItem[]) => bibleFetch<MaterialCard>(MATERIALS_API.versions(slug, bookId, kind), { method: 'POST', body: { baseVersion, items } }),
    versions: (slug: string, bookId: string, kind: MaterialKind, before: number | null) => bibleFetch<VersionsPage>(`${MATERIALS_API.versions(slug, bookId, kind)}${before ? `?before=${before}` : ''}`),
    version: (slug: string, bookId: string, kind: MaterialKind, n: number) => bibleFetch<VersionView>(MATERIALS_API.version(slug, bookId, kind, n)),
    createVariant: (slug: string, bookId: string, agentName: string, personalLine: string) => bibleFetch<{ variant: QueryVariantView }>(MATERIALS_API.variants(slug, bookId), { method: 'POST', body: { agentName, personalLine } }),
    updateVariant: (slug: string, bookId: string, id: string, body: { expectedVersion: number; agentName: string; personalLine: string; rebase?: boolean }) =>
        bibleFetch<{ variant: QueryVariantView }>(MATERIALS_API.variant(slug, bookId, id), { method: 'PATCH', body }),
    deleteVariant: (slug: string, bookId: string, id: string) => bibleFetch<{ deleted: true }>(MATERIALS_API.variant(slug, bookId, id), { method: 'DELETE' }),
    bio: (slug: string) => bibleFetch<AuthorBioPage>(MATERIALS_API.bio(slug)),
    saveBioAnswers: (slug: string, answers: Array<{ key: string; text: string }>) => bibleFetch<AuthorBioPage>(MATERIALS_API.bioAnswers(slug), { method: 'PUT', body: { answers } }),
    draftBio: (slug: string, confirmWorstCaseMicroUsd: number) => bibleFetch<AuthorBioPage>(MATERIALS_API.bioDraft(slug), { method: 'POST', body: { confirmWorstCaseMicroUsd } }),
    editBio: (slug: string, baseVersion: number, items: EditItem[]) => bibleFetch<AuthorBioPage>(MATERIALS_API.bioVersions(slug), { method: 'POST', body: { baseVersion, items } }),
    bioVersions: (slug: string, before: number | null) => bibleFetch<VersionsPage>(`${MATERIALS_API.bioVersions(slug)}${before ? `?before=${before}` : ''}`),
    bioVersion: (slug: string, n: number) => bibleFetch<VersionView>(MATERIALS_API.bioVersion(slug, n)),
};

/** A micro-dollar figure as the pages show it (4.3's wording). */
export function formatCost(micro: number): string {
    if (micro > 0 && micro < 10_000) return '< $0.01';
    return `$${(micro / 1_000_000).toFixed(2)}`;
}
