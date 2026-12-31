/**
 * The browser's side of a game's milestones (12.9): the URL table over the bible's `bibleFetch` (a refusal throws
 * `BibleApiError` with its `details.reason`). Client-safe.
 */
import { bibleFetch } from '@/lib/bible/api-client';
import type { GameMilestoneView, GameStage, MilestoneChangesView } from './vocabulary';

const enc = encodeURIComponent;
const base = (slug: string, bookId: string) => `/api/w/${enc(slug)}/books/${enc(bookId)}/milestones`;

export const milestonesApi = {
    mark: async (slug: string, bookId: string, input: { stage: GameStage; title: string }) => (await bibleFetch<{ milestone: GameMilestoneView }>(base(slug, bookId), { method: 'POST', body: input })).milestone,
    remove: (slug: string, bookId: string, id: string) => bibleFetch<{ deleted: true }>(`${base(slug, bookId)}/${enc(id)}`, { method: 'DELETE' }),
    changes: (slug: string, bookId: string, id: string) => bibleFetch<MilestoneChangesView>(`${base(slug, bookId)}/${enc(id)}/changes`),
};
