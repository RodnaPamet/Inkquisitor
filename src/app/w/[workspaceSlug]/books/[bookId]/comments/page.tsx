import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { BookComments } from '@/components/collaboration/BookComments';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { listThreads } from '@/app-layer/usecases/comments';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { APP_ROUTES } from '@/lib/app-routes';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('collaboration.comments');
    return { title: t('pageTitle') };
}

/** Every comment thread on a book, newest activity first (Phase 7.3, D46): `comments.view`; a 404 for anyone else. */
export default async function BookCommentsPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const t = await getTranslations('collaboration.comments');
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!ctx.permissions.comments.view) notFound();
    const book = await orNotFound(requireBookForPage(ctx, bookId));
    const { canComment } = await bookEditAccess(ctx, bookId);
    const threads = await orNotFound(listThreads(ctx, bookId, null));
    return (
        <ClientMessages namespaces={['collaboration']}>
            <div className="space-y-section" data-testid="book-comments-page">
                <PageHeader back={{ href: APP_ROUTES.book(ctx.workspaceSlug, bookId), label: book.title }} title={t('pageTitle')} description={t('pageDescription')} />
                <BookComments workspaceSlug={ctx.workspaceSlug} bookId={bookId} initial={threads} canWrite={canComment} canResolve={canComment && ctx.permissions.comments.resolve} />
            </div>
        </ClientMessages>
    );
}
