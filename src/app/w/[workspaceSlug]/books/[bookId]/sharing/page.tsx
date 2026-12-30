import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { ShareLinksPanel } from '@/components/collaboration/ShareLinksPanel';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { listShareLinks } from '@/app-layer/usecases/share-links';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { getPlanAccess } from '@/app-layer/usecases/billing';
import { mediumOf } from '@/lib/bible/kinds';
import { orNotFound } from '@/lib/bible/page-data';
import { planAllows, planUnlocking } from '@/lib/billing/plans';
import { APP_ROUTES } from '@/lib/app-routes';
import { SHARE_LINKS_FEATURE } from '@/lib/collaboration/vocabulary';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('collaboration.sharing');
    return { title: t('metaTitle') };
}

/** A book's read-only share links (Phase 7.3, D46): the OWNER's (`books.share`), a 404 for anyone else. */
export default async function BookSharingPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const t = await getTranslations('collaboration.sharing');
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!ctx.permissions.books.share) notFound();
    const book = await orNotFound(requireBookForPage(ctx, bookId));
    const [links, access] = await Promise.all([orNotFound(listShareLinks(ctx, bookId)), getPlanAccess(ctx)]);
    // A full member's page: the plan is always told to one (null only for a collaborator, who never reaches here).
    if (!access) notFound();
    return (
        <ClientMessages namespaces={['billing', 'canvas.kinds', 'collaboration', 'game.maps.kinds', 'ui.combobox']}>
            <div className="space-y-section" data-testid="sharing-page">
                <PageHeader back={{ href: APP_ROUTES.book(ctx.workspaceSlug, bookId), label: book.title }} title={t('title')} description={t('description')} />
                <ShareLinksPanel
                    workspaceSlug={ctx.workspaceSlug}
                    bookId={bookId}
                    sample={book.sample}
                    medium={mediumOf(book.medium)}
                    initial={links.links}
                    allowed={planAllows(access.plan, SHARE_LINKS_FEATURE)}
                    unlockedBy={planUnlocking(SHARE_LINKS_FEATURE)}
                    canManageBilling={access.canManageBilling}
                />
            </div>
        </ClientMessages>
    );
}
