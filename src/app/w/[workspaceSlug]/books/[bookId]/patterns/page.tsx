import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { BookPatternsPage } from '@/components/patterns/plans/BookPatternsPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getBookPatternsPage } from '@/app-layer/usecases/recombination-plan-page';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('patterns.plans');
    return { title: `${t('title')} — Inkquisitor` };
}

/**
 * A book's story plans (Phase 8.3c; D55): `bible.view` reads; `patterns.plan` changes, in a writable book, on a plan
 * that holds the feature. A 404 while PATTERNS is off, and for a book the viewer does not reach.
 */
export default async function BookPatternsRoute({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const view = await orNotFound(getBookPatternsPage(ctx, bookId));
    const book = await orNotFound(requireBookForPage(ctx, bookId));
    return (
        <ClientMessages namespaces={['billing', 'patterns.plans']}>
            <BookPatternsPage workspaceSlug={ctx.workspaceSlug} book={{ id: book.id, title: book.title }} view={view} canManageBilling={ctx.permissions.workspace.billing} />
        </ClientMessages>
    );
}
