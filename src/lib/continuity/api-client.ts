/**
 * The browser's side of the Continuity API (Phase 4.2, D28): the URL table over
 * the bible's `bibleFetch` (a refusal throws `BibleApiError` with its
 * `details.reason`, which the page words through next-intl). Types only from
 * the usecases. Client-safe.
 */
import { bibleFetch } from '@/lib/bible/api-client';
import type { ContinuityPage, ContinuitySettingsView, DecideLaterView, SelectionFactView, SelectionSubjectView, StaleFlagView, ThreadProposalView, ThreadView } from '@/app-layer/usecases/continuity';
import type { FactProposalDecision } from '@/lib/facts/vocabulary';
import type { FactMoment, PairWhy } from './pair-view';
import type { ThreadKind } from './vocabulary';

export type { ContinuityPage, ContinuitySettingsView, DecideLaterView, FactMoment, PairWhy, SelectionFactView, SelectionSubjectView, StaleFlagView, ThreadProposalView, ThreadView };

const enc = encodeURIComponent;
const book = (slug: string, bookId: string) => `/api/w/${enc(slug)}/books/${enc(bookId)}`;

export const CONTINUITY_API = {
    page: (slug: string, bookId: string) => `${book(slug, bookId)}/continuity`,
    threads: (slug: string, bookId: string) => `${book(slug, bookId)}/threads`,
    thread: (slug: string, bookId: string, threadId: string) => `${book(slug, bookId)}/threads/${enc(threadId)}`,
    threadProposal: (slug: string, bookId: string, proposalId: string) => `${book(slug, bookId)}/thread-proposals/${enc(proposalId)}/decision`,
    contradiction: (slug: string, bookId: string, proposalId: string) => `${book(slug, bookId)}/fact-proposals/${enc(proposalId)}/decision`,
    dismissStale: (slug: string, bookId: string, flagId: string) => `${book(slug, bookId)}/stale-flags/${enc(flagId)}/dismiss`,
    settings: (slug: string, bookId: string) => `${book(slug, bookId)}/continuity/settings`,
    explanationDismissals: (slug: string, bookId: string) => `${book(slug, bookId)}/continuity/explanations/dismissals`,
} as const;

export interface ThreadDraft {
    kind: ThreadKind;
    title: string;
    note: string | null;
}

export const continuityApi = {
    page: (slug: string, bookId: string) => bibleFetch<ContinuityPage>(CONTINUITY_API.page(slug, bookId)),
    decideContradiction: (slug: string, bookId: string, proposalId: string, decision: FactProposalDecision, explanation?: string) =>
        bibleFetch<{ proposal: { id: string; status: string } }>(CONTINUITY_API.contradiction(slug, bookId, proposalId), { method: 'POST', body: explanation === undefined ? { decision } : { decision, explanation } }),
    createThread: (slug: string, bookId: string, draft: ThreadDraft) => bibleFetch<{ thread: ThreadView }>(CONTINUITY_API.threads(slug, bookId), { method: 'POST', body: draft }),
    updateThread: (slug: string, bookId: string, threadId: string, body: { baseVersion: number; title?: string; note?: string | null; state?: string; dropReason?: string | null }) =>
        bibleFetch<{ thread: ThreadView }>(CONTINUITY_API.thread(slug, bookId, threadId), { method: 'PATCH', body }),
    deleteThread: (slug: string, bookId: string, threadId: string, baseVersion: number) => bibleFetch<{ id: string }>(`${CONTINUITY_API.thread(slug, bookId, threadId)}?baseVersion=${baseVersion}`, { method: 'DELETE' }),
    decideThreadProposal: (slug: string, bookId: string, proposalId: string, decision: 'ACCEPT' | 'REJECT') =>
        bibleFetch<{ proposal: { id: string; status: string } }>(CONTINUITY_API.threadProposal(slug, bookId, proposalId), { method: 'POST', body: { decision } }),
    dismissStale: (slug: string, bookId: string, flagId: string) => bibleFetch<{ flag: { id: string } }>(CONTINUITY_API.dismissStale(slug, bookId, flagId), { method: 'POST' }),
    /** D35 addendum A: whether the nightly deep check also reads the draft. */
    saveSettings: (slug: string, bookId: string, settings: ContinuitySettingsView) => bibleFetch<ContinuitySettingsView>(CONTINUITY_API.settings(slug, bookId), { method: 'PUT', body: settings }),
    /** I4.H: hide one subject's explanation while later nights explain the same pairs. */
    dismissExplanation: (slug: string, bookId: string, explained: { subjectKey: string; contentKey: string }) => bibleFetch<{ subjectKey: string; dismissed: true }>(CONTINUITY_API.explanationDismissals(slug, bookId), { method: 'POST', body: { subjectKey: explained.subjectKey, contentKey: explained.contentKey } }),
    /** I4.H: show every dismissed explanation of the book again. */
    clearExplanationDismissals: (slug: string, bookId: string) => bibleFetch<{ cleared: number }>(CONTINUITY_API.explanationDismissals(slug, bookId), { method: 'DELETE' }),
};
