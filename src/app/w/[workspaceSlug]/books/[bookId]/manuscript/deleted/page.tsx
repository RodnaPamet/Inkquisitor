import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { DeletedScenesList } from '@/components/manuscript/DeletedScenesList';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { loadRecentlyDeletedPage } from '@/app-layer/usecases/manuscript-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('manuscript.meta');
    return { title: t('deletedScenes') };
}

/**
 * A manuscript's Recently deleted (Phase 5.H-a, issue #71; the D36 addendum, decision D): the parts, chapters and
 * scenes deleted in the last 30 days, each restorable whole until the date shown. Every reader sees the list; `canEdit` (`bible.edit`) restores. A book the workspace does not
 * hold is a 404.
 */
export default async function DeletedScenesPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { canEdit } = await bookEditAccess(ctx, bookId);
    const data = await orNotFound(loadRecentlyDeletedPage(ctx, bookId));
    return (
        <ClientMessages namespaces={['game.project', 'manuscript.deletedScenes', 'manuscript.reasons']}>
            <DeletedScenesList workspaceSlug={ctx.workspaceSlug} book={{ id: data.book.id, title: data.book.title, medium: data.book.medium }} items={data.items} truncated={data.truncated} canEdit={canEdit} />
        </ClientMessages>
    );
}
