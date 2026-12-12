import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { SourcesPage } from '@/components/sources/SourcesPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { listSeriesSources } from '@/app-layer/usecases/source-library';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('sources');
    return { title: t('seriesTitle') };
}

/** The workspace's series library (Phase 4.0, D26): sources shared across the author's books, each opted into per book. */
export default async function SeriesLibraryPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    // Phase 7.3 (D46 answer 12): every member and a co-author read the series library; only a member changes it.
    if (!ctx.permissions.series.view) notFound();
    const listing = await listSeriesSources(ctx);
    return (
        <ClientMessages namespaces={['sources', 'ui.recordStepper']}>
            <SourcesPage workspaceSlug={ctx.workspaceSlug} book={null} sources={listing.sources} canEdit={ctx.permissions.bible.edit && ctx.permissions.workspace.shared} />
        </ClientMessages>
    );
}
