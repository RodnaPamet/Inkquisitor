import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ReadinessPage } from '@/components/readiness/ReadinessPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getBookReadiness } from '@/app-layer/usecases/readiness';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('readiness');
    return { title: t('title') };
}

/**
 * A book's Readiness page (Phase 6.1, D38): each stage's checklist and the final checklist of its publishing path,
 * computed from the book's rows on this request (never stored). A book the workspace does not hold is a 404.
 */
export default async function BookReadinessPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { canEdit } = await bookEditAccess(ctx, bookId);
    const book = await orNotFound(requireBookForPage(ctx, bookId));
    const initial = await orNotFound(getBookReadiness(ctx, bookId));
    return (
        <ClientMessages namespaces={['bible.errors', 'readiness', 'ui.recordStepper']}>
            <ReadinessPage workspaceSlug={ctx.workspaceSlug} book={{ id: book.id, title: book.title }} initial={initial} canEdit={canEdit} />
        </ClientMessages>
    );
}
