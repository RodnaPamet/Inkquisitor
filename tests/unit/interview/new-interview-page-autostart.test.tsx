/**
 * The new-interview page starts an interview on its own only when it was reached from this site (audit A-82): its
 * GET would otherwise let any link — on another site, in an email, typed — start a session and spend the author's
 * model budget and question allowance. The page reads `Sec-Fetch-Site` and hands the session `autoStart`.
 */
const requestHeaders = { value: new Headers() };
jest.mock('next/headers', () => ({ headers: async () => requestHeaders.value }));
jest.mock('next/navigation', () => ({
    redirect: (to: string) => {
        throw Object.assign(new Error('NEXT_REDIRECT'), { to });
    },
}));
jest.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
jest.mock('@/app-layer/context', () => ({
    getWorkspacePageCtx: async () => ({ ctx: { workspaceSlug: 'ada', workspaceId: 'ws_1', userId: 'u_1' } }),
}));
jest.mock('@/app-layer/usecases/book-writability', () => ({ bookEditAccess: async () => ({ canEdit: true }) }));
jest.mock('@/app-layer/usecases/source-pages', () => ({ requireBookForPage: async () => ({ id: 'book_1', medium: 'BOOK' }) }));
jest.mock('@/app-layer/usecases/interview-pages', () => ({
    loadNewInterviewPage: async () => ({ book: { id: 'book_1', title: 'A Book', medium: 'BOOK' }, elements: [] }),
}));
jest.mock('@/lib/i18n/client-messages', () => ({ ClientMessages: ({ children }: { children: unknown }) => children }));
jest.mock('@/components/interview/InterviewSession', () => ({ InterviewSession: () => null }));

import type { ReactElement } from 'react';
import NewInterviewPage from '@/app/w/[workspaceSlug]/books/[bookId]/interviews/new/page';

async function autoStartFor(site: string | null): Promise<unknown> {
    requestHeaders.value = new Headers(site === null ? {} : { 'sec-fetch-site': site });
    const page = (await NewInterviewPage({
        params: Promise.resolve({ workspaceSlug: 'ada', bookId: 'book_1' }),
        searchParams: Promise.resolve({ scope: 'BOOK' }),
    })) as ReactElement<{ children: ReactElement<{ initial: { kind: string; autoStart?: boolean } }> }>;
    const initial = page.props.children.props.initial;
    expect(initial.kind).toBe('start');
    return initial.autoStart;
}

it('starts at once from an in-app navigation, and waits for a click from anywhere else', async () => {
    expect(await autoStartFor('same-origin')).toBe(true);
    for (const site of ['cross-site', 'same-site', 'none', null]) expect(await autoStartFor(site)).toBe(false);
});
