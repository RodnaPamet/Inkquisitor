/** The browser's side of the economy's one route (12.7), over the bible's `bibleFetch`. Client-safe. */
import { bibleFetch } from '@/lib/bible/api-client';
import type { EconomyView } from './vocabulary';

/** The same rounds with another number of times a round. It reads, and keeps nothing. */
export const playEconomy = (slug: string, bookId: string, times: number) =>
    bibleFetch<EconomyView>(`/api/w/${encodeURIComponent(slug)}/books/${encodeURIComponent(bookId)}/structure/economy`, { method: 'POST', body: { times } });
